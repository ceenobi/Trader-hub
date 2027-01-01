import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { createAccessControl } from "better-auth/plugins/access";
import { emailOTP } from "better-auth/plugins/email-otp";
import { organization } from "better-auth/plugins/organization";
import { twoFactor } from "better-auth/plugins/two-factor";
import mongoose from "mongoose";
import { env } from "./keys.js";
import { hashPassword, verifyPassword } from "../libs/password.js";
import { EmailService, queueEmail } from "../services/email.service.js";
import tenantModel from "../models/tenant.model.js";
import { businessSlug } from "../libs/slug.js";
import { idVariants } from "../libs/object-id.js";
import { isStaffRole } from "../types/auth.js";
import { auditAuthAfter, auditAuthBefore } from "./auth-audit.js";
import { normalizeEmail } from "../libs/email-normalize.js";
import { oneTimeCodeTemplate } from "../libs/email-templates.js";
import { BLOCKED_SIGN_IN_MESSAGE } from "../libs/auth-messages.js";
import { betaAgreementEnabled } from "../libs/beta-agreement.js";
import { resolveGoogleSocialProvider } from "../libs/auth-providers.js";

// Better Auth talks to the database through the native driver, while the rest
// of the app keeps using Mongoose on the same connection string. The client is
// lazy: it connects on the first query, like Mongoose does.
const mongoClient = new mongoose.mongo.MongoClient(env.MONGO_URI);
const db = mongoClient.db(env.DB_NAME);

/**
 * A Google sign-up has no Ownashop registration step, so it gets its workspace
 * here. Idempotent: an existing membership (an invited or returning user) is
 * left alone.
 */
const ensureWorkspace = async (userId: string): Promise<void> => {
  const userObjectId = new mongoose.mongo.ObjectId(userId);
  const member = await db.collection("member").findOne({ userId: userObjectId });
  if (member) return;

  const user = await db.collection("user").findOne({ _id: userObjectId });
  if (!user) return;

  const organizationId = new mongoose.mongo.ObjectId();
  const businessName = `${String(user.name)}'s business`;
  await db.collection("organization").insertOne({
    _id: organizationId,
    name: businessName,
    slug: businessSlug(businessName, organizationId.toString()),
    createdAt: new Date(),
  });
  await db.collection("member").insertOne({
    _id: new mongoose.mongo.ObjectId(),
    organizationId,
    userId: userObjectId,
    role: "owner",
    status: "active",
    createdAt: new Date(),
  });
  await tenantModel.updateOne(
    { _id: organizationId },
    {
      $setOnInsert: {
        name: businessName,
        owner: userObjectId,
        isActive: true,
      },
    },
    { upsert: true },
  );
};

/**
 * What a role may do inside a business. The Express route guards still decide
 * access for the app's own endpoints; these permissions protect the Better Auth
 * organization endpoints (invite, remove, change role) and encode the same
 * intent as `requireTenantRole`.
 */
const statement = {
  organization: ["read", "update", "delete"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  billing: ["manage"],
  store: ["create", "update", "delete"],
  product: ["create", "update", "delete"],
  customer: ["create", "update", "delete"],
  invoice: ["create", "void"],
  payment: ["create"],
  transfer: ["create"],
} as const;

const ac = createAccessControl(statement);

const owner = ac.newRole({
  // Organization rename/delete must go through Ownashop's own endpoints, which
  // keep the Tenant record and its business data in sync.
  organization: ["read"],
  member: ["update", "delete"],
  invitation: ["create", "cancel"],
  billing: ["manage"],
  store: ["create", "update", "delete"],
  product: ["create", "update", "delete"],
  customer: ["create", "update", "delete"],
  invoice: ["create", "void"],
  payment: ["create"],
  transfer: ["create"],
});

const manager = ac.newRole({
  organization: ["read"],
});

const staff = ac.newRole({
  organization: ["read"],
});

export const TENANT_ROLE_NAMES = ["owner", "manager", "staff"] as const;

export const auth = betterAuth({
  appName: "Ownashop",
  baseURL: env.BETTER_AUTH_URL || `http://localhost:${process.env.PORT ?? 3800}`,
  basePath: "/api/auth",
  secret: env.BETTER_AUTH_SECRET,
  database: mongodbAdapter(db, { client: mongoClient }),
  trustedOrigins: [
    env.CLIENT_URL,
    env.PUBLIC_API_URL,
    ...(env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(",") : []),
  ].filter(Boolean),
  emailAndPassword: {
    enabled: true,
    // The app keeps its own "unverified users may sign in, then are routed to
    // verification" behavior, so this stays false.
    requireEmailVerification: false,
    // Registration does not sign anyone in; verifying the OTP does.
    autoSignIn: false,
    password: {
      hash: hashPassword,
      verify: ({ hash, password }) => verifyPassword(password, hash),
    },
    sendResetPassword: async ({ user, token }) => {
      // Eligible platform staff recover through the admin portal, not the
      // trader reset page. A staff role with a member row is a trader account
      // and follows the trader path.
      const hasMembership = await db.collection("member").findOne(
        { userId: { $in: idVariants(String(user.id)) } },
        { projection: { _id: 1 } },
      );
      const isAdminStaff =
        isStaffRole((user as { role?: unknown }).role) && !hasMembership;
      const resetPath = isAdminStaff
        ? "/admin/reset-password"
        : "/reset-password";
      await EmailService.sendPasswordResetEmail({
        user,
        resetLink: `${env.CLIENT_URL}${resetPath}?token=${encodeURIComponent(token)}`,
      });
    },
    revokeSessionsOnPasswordReset: true,
  },
  emailVerification: {
    // The 6-digit OTP proves inbox control, so verifying signs the user in
    // (the old flow did the same) and the controller forwards the cookie.
    autoSignInAfterVerification: true,
  },
  socialProviders: resolveGoogleSocialProvider({
    // Only registered when both values exist and the beta agreement gate is
    // off. Google OAuth cannot collect acceptance before creating the account,
    // so it is disabled while the gate is active; /v1/auth/providers tells the
    // client whether to show the Google button.
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    betaAgreementEnabled: betaAgreementEnabled(env.BETA_AGREEMENT_VERSION),
  }),
  user: {
    additionalFields: {
      phone: { type: "string", required: false },
      role: {
        type: "string",
        required: false,
        defaultValue: "user",
        input: false,
      },
      isOnboarded: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
      isSuspended: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
      lastLoginAt: { type: "date", required: false, input: false },
    },
  },
  session: {
    // Matches the old `_ownashop` cookie lifetime.
    expiresIn: 60 * 60 * 24,
    updateAge: 60 * 60,
  },
  rateLimit: {
    enabled: true,
    // Shared across instances through MongoDB; Upstash is optional in this app.
    storage: "database",
  },
  advanced: {
    cookiePrefix: "ownashop",
    useSecureCookies: env.NODE_ENV === "production",
    // The client (Vercel) and API (Render) are different sites, so a Lax
    // cookie would never be sent on API calls from the browser. SameSite=None
    // requires Secure, which production HTTPS provides.
    defaultCookieAttributes:
      env.NODE_ENV === "production"
        ? { sameSite: "none", secure: true }
        : { sameSite: "lax", secure: false },
  },
  // Auth events feed the audit trail. They live here rather than in the
  // controllers so every entry point is covered: the app calls `auth.api.*`,
  // which runs this same pipeline.
  hooks: {
    before: auditAuthBefore,
    after: auditAuthAfter,
  },
  databaseHooks: {
    user: {
      create: {
        // Registration already lowercases, but OAuth sign-ups enter through
        // Better Auth directly. Store every account with the same canonical
        // address so login, invites, and exports agree.
        before: async (user) => ({
          data: {
            ...user,
            email: normalizeEmail(String(user.email ?? "")),
          },
        }),
      },
    },
    account: {
      create: {
        after: async (account) => {
          // A first Google sign-in has no registration step to create the
          // business; invited or returning Google users already have a member
          // row and are left alone.
          if (account.providerId === "google") {
            await ensureWorkspace(account.userId);
          }
        },
      },
    },
    session: {
      create: {
        // One business per user for now: the session always starts scoped to
        // the user's single organization.
        before: async (session) => {
          const userId = new mongoose.mongo.ObjectId(String(session.userId));
          const user = await db
            .collection("user")
            .findOne({ _id: userId }, { projection: { isSuspended: 1 } });
          if (user?.isSuspended === true) {
            throw new APIError("FORBIDDEN", {
              message: BLOCKED_SIGN_IN_MESSAGE,
            });
          }

          const member = await db
            .collection("member")
            .findOne(
              {
                userId: { $in: [userId, String(session.userId)] },
                status: { $ne: "removed" },
              },
              { projection: { organizationId: 1, status: 1 } },
            );
          if (member) {
            const organizationId = new mongoose.mongo.ObjectId(
              String(member.organizationId),
            );
            const tenant = await db
              .collection("tenants")
              .findOne(
                { _id: organizationId },
                { projection: { suspendedAt: 1 } },
              );
            if (tenant?.suspendedAt) {
              throw new APIError("FORBIDDEN", {
                message: BLOCKED_SIGN_IN_MESSAGE,
              });
            }
          }

          return {
            data: {
              ...session,
              // Members stay scoped to their single organization; staff have
              // no member row, so it stays unset.
              activeOrganizationId: member?.organizationId?.toString(),
            },
          };
        },
      },
    },
  },
  plugins: [
    twoFactor({
      issuer: "Ownashop",
      otpOptions: {
        async sendOTP({ user, otp }) {
          await queueEmail(
            user.email,
            "Your Ownashop sign-in code",
            oneTimeCodeTemplate({
              code: otp,
              title: "Your sign-in code",
              intro: "Enter this code to finish signing in to Ownashop.",
              expiryText:
                "It expires shortly. If this wasn’t you, change your password.",
            }),
          );
        },
      },
    }),
    emailOTP({
      otpLength: 6,
      expiresIn: 60 * 15,
      allowedAttempts: 5,
      // Ownashop uses email OTP only to verify an existing registration.
      // Without this, the plugin's sign-in-OTP flow creates a verified account
      // with no registration or beta agreement acceptance.
      disableSignUp: true,
      async sendVerificationOTP({ email, otp, type }) {
        const user = await db
          .collection("user")
          .findOne({ email: email.toLowerCase() });
        const payload = { email, name: user?.name ?? "there" };
        if (type === "email-verification") {
          await EmailService.sendVerifyAccountEmail({
            user: payload,
            otp,
            link: `${env.CLIENT_URL}/verify-account?email=${encodeURIComponent(email)}`,
          });
          return;
        }
        // Sign-in and password OTPs are not exposed by the app yet; send the
        // code plainly so an accidental trigger is never silent.
        await queueEmail(
          email,
          "Your Ownashop verification code",
          oneTimeCodeTemplate({
            code: otp,
            title: "Your verification code",
            intro: "Enter this code to continue in Ownashop.",
            expiryText: "This code expires in 15 minutes.",
          }),
        );
      },
    }),
    organization({
      ac,
      roles: { owner, manager, staff },
      creatorRole: "owner",
      organizationLimit: 1,
      // Ownashop creates businesses and handles invitations itself so it can
      // enforce beta consent, store scoping and audit logging. The plugin HTTP
      // routes are blocked in app.ts; these options are defense in depth for
      // any direct server-side auth.api call.
      allowUserToCreateOrganization: false,
      organizationHooks: {
        beforeCreateOrganization: async () => {
          throw new APIError("FORBIDDEN", {
            message: "Use Ownashop's workspace setup flow.",
          });
        },
        beforeCreateInvitation: async () => {
          throw new APIError("FORBIDDEN", {
            message: "Use Ownashop's team and invitation endpoints.",
          });
        },
        beforeAcceptInvitation: async () => {
          throw new APIError("FORBIDDEN", {
            message: "Use Ownashop's team and invitation endpoints.",
          });
        },
      },
      invitationExpiresIn: 60 * 60 * 24 * 7,
      sendInvitationEmail: async ({ email, organization: org, inviter, invitation }) => {
        await EmailService.sendTenantInviteEmail({
          email,
          inviteLink: `${env.CLIENT_URL}/invite/accept?inviteId=${invitation.id}`,
          inviterName: inviter.user.name,
          tenantName: org.name,
          role: invitation.role,
          tenantId: org.id,
        });
      },
      schema: {
        member: {
          additionalFields: {
            // Removed members keep their row so /access-removed can explain
            // what happened; they are excluded from active access.
            status: {
              type: "string",
              required: false,
              defaultValue: "active",
              input: false,
            },
            removedAt: { type: "date", required: false, input: false },
          },
        },
      },
    }),
  ],
});

export { db as authDb };
