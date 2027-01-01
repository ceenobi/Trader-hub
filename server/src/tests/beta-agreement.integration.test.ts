import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { Types } from "mongoose";
import {
  setBetaAgreementCatalogForTests,
  type ActiveBetaAgreement,
  type BetaAgreementDocument,
} from "../libs/beta-agreement.js";
import { connectTestDb } from "./test-db.js";

// Test-only fixture; never added to the shipped production catalog.
const activeFixtureDocument: BetaAgreementDocument = {
  version: "fixture-v1",
  effectiveDate: "2027-01-01",
  title: "Fixture Beta Agreement",
  sections: [
    {
      heading: "Test section",
      paragraphs: ["Fixture paragraph for unit tests only."],
    },
  ],
};
const activeFixture: ActiveBetaAgreement = {
  enabled: true,
  ...activeFixtureDocument,
};
const disabledFixture: ActiveBetaAgreement = { enabled: false };
const REQUIRED_MESSAGE =
  "Review and accept the current Beta Agreement to continue.";

const uniqueEmail = (prefix: string) =>
  `${prefix}-${randomBytes(5).toString("hex")}@example.com`;
const uniquePhone = () =>
  `+234${Math.floor(100_000_0000 + Math.random() * 8_999_999_999)}`.slice(
    0,
    15,
  );
const uniqueToken = () => randomBytes(24).toString("hex");

test("beta agreement gate: disabled behavior, active enforcement, evidence, cleanup and export", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { registerUserService },
      { acceptTenantInviteService },
      { getBetaAgreementStatusService },
      { exportAccountService },
      { default: authUserModel },
      { default: invitationModel },
      { default: memberModel },
      { default: tenantModel },
      { hashToken },
      { initTestModels, initAuthIndexes },
      fixtures,
      { withServer, request, createTestActor },
    ] = await Promise.all([
      import("../services/auth.service.js"),
      import("../services/invite.service.js"),
      import("../services/legal.service.js"),
      import("../services/account.service.js"),
      import("../models/auth-user.model.js"),
      import("../models/invitation.model.js"),
      import("../models/member.model.js"),
      import("../models/tenant.model.js"),
      import("../libs/utils.js"),
      import("./test-db.js"),
      import("./fixtures.js"),
      import("./http-harness.js"),
    ]);

    await initTestModels();
    await initAuthIndexes();

    const makeInvite = async ({
      tenantId,
      email,
      inviterId,
      token,
    }: {
      tenantId: Types.ObjectId;
      email: string;
      inviterId: Types.ObjectId;
      token: string;
    }) =>
      invitationModel.create({
        organizationId: tenantId,
        email: email.toLowerCase(),
        role: "staff",
        status: "pending",
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        inviterId,
        tokenHash: hashToken(token),
      });

    await t.test("disabled register and invite paths write no agreement fields", async () => {
      const email = uniqueEmail("disabled-register");
      const phone = uniquePhone();
      const result = await registerUserService(
        {
          name: "Disabled Register",
          email,
          password: "StrongPass123!",
          phone,
          betaAgreementVersion: "ignored-while-disabled",
        },
        disabledFixture,
      );
      assert.equal(result.success, true);
      const user = await authUserModel.findOne({ email }).lean();
      assert.ok(user);
      assert.equal(user.betaAgreementVersion, undefined);
      assert.equal(user.betaAgreementAcceptedAt, undefined);

      const owner = await fixtures.makeUser({ name: "Disabled Owner" });
      const tenant = await fixtures.makeTenant({
        owner: owner._id,
        name: "Disabled Invite Biz",
      });
      const invitee = await fixtures.makeUser({
        name: "Disabled Invitee",
        email: uniqueEmail("disabled-invitee"),
      });
      const token = uniqueToken();
      await makeInvite({
        tenantId: tenant._id,
        email: invitee.email,
        inviterId: owner._id,
        token,
      });

      const accepted = await acceptTenantInviteService({
        token,
        sessionUserId: invitee._id.toString(),
        betaAgreementVersion: "ignored-while-disabled",
        activeAgreement: disabledFixture,
      });
      assert.equal(accepted.success, true);
      const updatedUser = await authUserModel.findById(invitee._id).lean();
      assert.equal(updatedUser?.isOnboarded, true);
      assert.equal(updatedUser?.betaAgreementVersion, undefined);
      assert.equal(updatedUser?.betaAgreementAcceptedAt, undefined);
      const updatedInvite = await invitationModel.findOne({
        tokenHash: hashToken(token),
      }).lean();
      assert.equal(updatedInvite?.status, "accepted");
      assert.ok(updatedInvite?.acceptedAt);
      assert.equal(updatedInvite?.betaAgreementVersion, undefined);
      assert.equal(updatedInvite?.betaAgreementAcceptedAt, undefined);
    });

    await t.test("active registration requires the exact version and records server evidence", async () => {
      const email = uniqueEmail("active-register");
      const phone = uniquePhone();
      const base = {
        name: "Active Register",
        email,
        password: "StrongPass123!",
        phone,
      };

      for (const submitted of [undefined, "old-version", "FIXTURE-V1"]) {
        const rejected = await registerUserService(
          { ...base, ...(submitted ? { betaAgreementVersion: submitted } : {}) },
          activeFixture,
        );
        assert.equal(rejected.success, false);
        if (!rejected.success) {
          assert.equal(rejected.status, 400);
          assert.equal(rejected.message, REQUIRED_MESSAGE);
        }
        assert.equal(await authUserModel.countDocuments({ email }), 0);
        assert.equal(
          await tenantModel.countDocuments({ name: `${base.name}'s business` }),
          0,
        );
      }

      const before = Date.now();
      const accepted = await registerUserService(
        { ...base, betaAgreementVersion: activeFixture.version },
        activeFixture,
      );
      assert.equal(accepted.success, true);
      if (accepted.success) {
        assert.match(accepted.message, /If these details/);
      }
      const user = await authUserModel.findOne({ email }).lean();
      assert.ok(user);
      assert.equal(user.betaAgreementVersion, activeFixture.version);
      assert.ok(user.betaAgreementAcceptedAt instanceof Date);
      const acceptedAt = user.betaAgreementAcceptedAt.getTime();
      assert.ok(acceptedAt >= before && acceptedAt <= Date.now());
      assert.ok(
        await memberModel.exists({ userId: user._id.toString() }),
        "workspace membership created",
      );
      assert.ok(
        await tenantModel.exists({ owner: user._id }),
        "tenant created",
      );

      // A duplicate registration must not overwrite existing acceptance evidence.
      const duplicate = await registerUserService(
        { ...base, betaAgreementVersion: activeFixture.version },
        activeFixture,
      );
      assert.equal(duplicate.success, true);
      const afterDuplicate = await authUserModel.findOne({ email }).lean();
      assert.equal(
        afterDuplicate?.betaAgreementAcceptedAt?.getTime(),
        acceptedAt,
      );
      assert.equal(
        afterDuplicate?.betaAgreementVersion,
        activeFixture.version,
      );
    });

    await t.test("active new-account invitation validates before claim and releases evidence on failure", async () => {
      const owner = await fixtures.makeUser({ name: "New Invite Owner" });
      const tenant = await fixtures.makeTenant({
        owner: owner._id,
        name: "New Invite Biz",
      });
      const email = uniqueEmail("new-invitee");
      const token = uniqueToken();
      await makeInvite({
        tenantId: tenant._id,
        email,
        inviterId: owner._id,
        token,
      });

      for (const submitted of [undefined, "old-version"]) {
        const rejected = await acceptTenantInviteService({
          token,
          name: "New Invitee",
          phone: uniquePhone(),
          password: "StrongPass123!",
          ...(submitted ? { betaAgreementVersion: submitted } : {}),
          activeAgreement: activeFixture,
        });
        assert.equal(rejected.success, false);
        if (!rejected.success) {
          assert.equal(rejected.status, 400);
          assert.equal(rejected.message, REQUIRED_MESSAGE);
        }
        const pending = await invitationModel.findOne({
          tokenHash: hashToken(token),
        }).lean();
        assert.equal(pending?.status, "pending");
        assert.equal(pending?.betaAgreementVersion, undefined);
        assert.equal(pending?.betaAgreementAcceptedAt, undefined);
        assert.equal(await authUserModel.countDocuments({ email }), 0);
      }

      // Invalid password fails downstream of the atomic claim; release must
      // restore the invite to pending and clear its agreement evidence.
      const failedDownstream = await acceptTenantInviteService({
        token,
        name: "New Invitee",
        phone: uniquePhone(),
        password: "short",
        betaAgreementVersion: activeFixture.version,
        activeAgreement: activeFixture,
      });
      assert.equal(failedDownstream.success, false);
      if (!failedDownstream.success) {
        assert.equal(failedDownstream.status, 409);
      }
      const released = await invitationModel.findOne({
        tokenHash: hashToken(token),
      }).lean();
      assert.equal(released?.status, "pending");
      assert.equal(released?.acceptedAt, undefined);
      assert.equal(released?.betaAgreementVersion, undefined);
      assert.equal(released?.betaAgreementAcceptedAt, undefined);
      assert.equal(await authUserModel.countDocuments({ email }), 0);

      const accepted = await acceptTenantInviteService({
        token,
        name: "New Invitee",
        phone: uniquePhone(),
        password: "StrongPass123!",
        betaAgreementVersion: activeFixture.version,
        activeAgreement: activeFixture,
      });
      assert.equal(accepted.success, true);
      if (accepted.success) {
        assert.equal(accepted.requiresLogin, false);
        assert.ok(accepted.user);
      }
      const user = await authUserModel.findOne({ email }).lean();
      const invite = await invitationModel.findOne({
        tokenHash: hashToken(token),
      }).lean();
      assert.ok(user);
      assert.ok(invite);
      assert.equal(invite.status, "accepted");
      assert.equal(invite.betaAgreementVersion, activeFixture.version);
      assert.equal(user.betaAgreementVersion, activeFixture.version);
      assert.ok(invite.betaAgreementAcceptedAt instanceof Date);
      assert.ok(user.betaAgreementAcceptedAt instanceof Date);
      assert.equal(
        invite.betaAgreementAcceptedAt.getTime(),
        user.betaAgreementAcceptedAt.getTime(),
      );
      assert.equal(
        invite.acceptedAt?.getTime(),
        invite.betaAgreementAcceptedAt.getTime(),
      );
      const membership = await memberModel
        .findOne({ userId: user._id.toString() })
        .lean();
      assert.equal(membership?.organizationId.toString(), tenant._id.toString());
      assert.equal(membership?.role, "staff");
    });

    await t.test("active existing-account invitation records evidence and handles already-member invites", async () => {
      const owner = await fixtures.makeUser({ name: "Existing Invite Owner" });
      const tenant = await fixtures.makeTenant({
        owner: owner._id,
        name: "Existing Invite Biz",
      });
      const existing = await fixtures.makeUser({
        name: "Existing Invitee",
        email: uniqueEmail("existing-invitee"),
      });
      const token = uniqueToken();
      await makeInvite({
        tenantId: tenant._id,
        email: existing.email,
        inviterId: owner._id,
        token,
      });

      for (const submitted of [undefined, "old-version"]) {
        const rejected = await acceptTenantInviteService({
          token,
          sessionUserId: existing._id.toString(),
          ...(submitted ? { betaAgreementVersion: submitted } : {}),
          activeAgreement: activeFixture,
        });
        assert.equal(rejected.success, false);
        if (!rejected.success) {
          assert.equal(rejected.status, 400);
          assert.equal(rejected.message, REQUIRED_MESSAGE);
        }
        const pending = await invitationModel.findOne({
          tokenHash: hashToken(token),
        }).lean();
        assert.equal(pending?.status, "pending");
        assert.equal(
          await memberModel.countDocuments({
            userId: existing._id.toString(),
          }),
          0,
        );
      }

      const joined = await acceptTenantInviteService({
        token,
        sessionUserId: existing._id.toString(),
        betaAgreementVersion: activeFixture.version,
        activeAgreement: activeFixture,
      });
      assert.equal(joined.success, true);
      const user = await authUserModel.findById(existing._id).lean();
      const invite = await invitationModel.findOne({
        tokenHash: hashToken(token),
      }).lean();
      assert.equal(user?.betaAgreementVersion, activeFixture.version);
      assert.ok(user?.betaAgreementAcceptedAt instanceof Date);
      assert.equal(invite?.status, "accepted");
      assert.equal(invite?.betaAgreementVersion, activeFixture.version);
      assert.ok(invite?.betaAgreementAcceptedAt instanceof Date);
      assert.equal(
        invite?.betaAgreementAcceptedAt?.getTime(),
        user?.betaAgreementAcceptedAt?.getTime(),
      );
      assert.equal(
        await memberModel.countDocuments({ userId: existing._id.toString() }),
        1,
      );

      // Already-member short-circuit still requires acceptance and updates
      // evidence without duplicating the membership row.
      const alreadyToken = uniqueToken();
      await makeInvite({
        tenantId: tenant._id,
        email: existing.email,
        inviterId: owner._id,
        token: alreadyToken,
      });
      const rejectedAlready = await acceptTenantInviteService({
        token: alreadyToken,
        sessionUserId: existing._id.toString(),
        activeAgreement: activeFixture,
      });
      assert.equal(rejectedAlready.success, false);
      if (!rejectedAlready.success) {
        assert.equal(rejectedAlready.status, 400);
      }
      const oldTime = new Date("2020-01-01T00:00:00.000Z");
      await authUserModel.updateOne(
        { _id: existing._id },
        {
          $set: {
            betaAgreementVersion: "older-version",
            betaAgreementAcceptedAt: oldTime,
          },
        },
      );
      const alreadyAccepted = await acceptTenantInviteService({
        token: alreadyToken,
        sessionUserId: existing._id.toString(),
        betaAgreementVersion: activeFixture.version,
        activeAgreement: activeFixture,
      });
      assert.equal(alreadyAccepted.success, true);
      if (alreadyAccepted.success) {
        assert.equal(alreadyAccepted.alreadyMember, true);
        assert.equal(alreadyAccepted.user, null);
      }
      const updatedUser = await authUserModel.findById(existing._id).lean();
      const updatedInvite = await invitationModel.findOne({
        tokenHash: hashToken(alreadyToken),
      }).lean();
      assert.equal(updatedUser?.betaAgreementVersion, activeFixture.version);
      assert.ok(updatedUser?.betaAgreementAcceptedAt instanceof Date);
      assert.equal(updatedInvite?.status, "accepted");
      assert.equal(updatedInvite?.betaAgreementVersion, activeFixture.version);
      assert.equal(
        updatedInvite?.betaAgreementAcceptedAt?.getTime(),
        updatedUser?.betaAgreementAcceptedAt?.getTime(),
      );
      assert.equal(
        await memberModel.countDocuments({ userId: existing._id.toString() }),
        1,
      );
    });

    await t.test("legal status service returns the injected active document", () => {
      assert.deepEqual(
        getBetaAgreementStatusService(activeFixture),
        activeFixture,
      );
      assert.deepEqual(getBetaAgreementStatusService(disabledFixture), {
        enabled: false,
      });
    });

    await t.test("disabled legal endpoint is public, no-store, and account export includes agreement evidence", async () => {
      const previousVersion = process.env.BETA_AGREEMENT_VERSION;
      delete process.env.BETA_AGREEMENT_VERSION;
      try {
        await withServer(async (baseUrl) => {
          const status = await request(baseUrl, "/v1/legal/beta-agreement");
          assert.equal(status.status, 200);
          assert.match(
            status.headers.get("cache-control") ?? "",
            /no-store/,
          );
          assert.deepEqual(status.json, {
            success: true,
            message: "Beta agreement retrieved.",
            body: { enabled: false },
          });

          const actor = await createTestActor({ name: "Export Owner" });
          const acceptedAt = new Date("2027-01-02T03:04:05.000Z");
          await authUserModel.updateOne(
            { _id: new Types.ObjectId(actor.userId) },
            {
              $set: {
                betaAgreementVersion: activeFixture.version,
                betaAgreementAcceptedAt: acceptedAt,
              },
            },
          );
          await invitationModel.create({
            organizationId: new Types.ObjectId(actor.tenantId),
            email: uniqueEmail("export-invite"),
            role: "staff",
            status: "accepted",
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
            inviterId: new Types.ObjectId(actor.userId),
            tokenHash: uniqueToken(),
            acceptedAt,
            betaAgreementVersion: activeFixture.version,
            betaAgreementAcceptedAt: acceptedAt,
          });

          const exported = await request(
            baseUrl,
            "/v1/auth/account/export",
            { cookie: actor.cookie },
          );
          assert.equal(exported.status, 200);
          assert.equal(
            exported.json.body.account.betaAgreementVersion,
            activeFixture.version,
          );
          assert.equal(
            exported.json.body.account.betaAgreementAcceptedAt,
            acceptedAt.toISOString(),
          );
          assert.equal(exported.json.body.invites.length, 1);
          assert.equal(
            exported.json.body.invites[0].betaAgreementVersion,
            activeFixture.version,
          );
          assert.equal(
            exported.json.body.invites[0].betaAgreementAcceptedAt,
            acceptedAt.toISOString(),
          );
        });
      } finally {
        if (previousVersion === undefined) {
          delete process.env.BETA_AGREEMENT_VERSION;
        } else {
          process.env.BETA_AGREEMENT_VERSION = previousVersion;
        }
      }
    });

    await t.test("organization plugin HTTP endpoints are blocked with the gate off", async () => {
      const previousVersion = process.env.BETA_AGREEMENT_VERSION;
      const previousGoogleId = process.env.GOOGLE_CLIENT_ID;
      const previousGoogleSecret = process.env.GOOGLE_CLIENT_SECRET;
      delete process.env.BETA_AGREEMENT_VERSION;
      process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
      process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";
      try {
        await withServer(async (baseUrl) => {
          const providers = await request(baseUrl, "/v1/auth/providers");
          assert.equal(providers.status, 200);
          assert.equal(providers.json.body.google, true);

          const list = await request(
            baseUrl,
            "/api/auth/organization/list-user-invitations?email=test%40example.com",
          );
          assert.equal(list.status, 403);
          assert.match(list.headers.get("cache-control") ?? "", /no-store/);

          const create = await request(baseUrl, "/api/auth/organization/create", {
            method: "POST",
            body: { name: "Plugin Business", slug: "plugin-business" },
          });
          assert.equal(create.status, 403);
        });
      } finally {
        if (previousVersion === undefined) {
          delete process.env.BETA_AGREEMENT_VERSION;
        } else {
          process.env.BETA_AGREEMENT_VERSION = previousVersion;
        }
        if (previousGoogleId === undefined) {
          delete process.env.GOOGLE_CLIENT_ID;
        } else {
          process.env.GOOGLE_CLIENT_ID = previousGoogleId;
        }
        if (previousGoogleSecret === undefined) {
          delete process.env.GOOGLE_CLIENT_SECRET;
        } else {
          process.env.GOOGLE_CLIENT_SECRET = previousGoogleSecret;
        }
      }
    });

    await t.test("active gate blocks direct auth bypasses and plugin invitation acceptance", async () => {
      const previousVersion = process.env.BETA_AGREEMENT_VERSION;
      const previousGoogleId = process.env.GOOGLE_CLIENT_ID;
      const previousGoogleSecret = process.env.GOOGLE_CLIENT_SECRET;
      process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
      process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";
      const owner = await createTestActor({ name: "Plugin Invite Owner" });
      const invitee = await createTestActor({ name: "Plugin Invitee" });
      const token = uniqueToken();
      await makeInvite({
        tenantId: new Types.ObjectId(owner.tenantId),
        email: invitee.email,
        inviterId: new Types.ObjectId(owner.userId),
        token,
      });
      const invite = await invitationModel.findOne({
        tokenHash: hashToken(token),
      }).lean();
      assert.ok(invite);

      process.env.BETA_AGREEMENT_VERSION = activeFixture.version;
      setBetaAgreementCatalogForTests({
        [activeFixture.version]: activeFixtureDocument,
      });
      try {
        await withServer(async (baseUrl) => {
          const legal = await request(baseUrl, "/v1/legal/beta-agreement");
          assert.equal(legal.status, 200);
          assert.equal(legal.json.body.enabled, true);
          assert.equal(legal.json.body.version, activeFixture.version);
          assert.equal(legal.json.body.title, activeFixture.title);

          const providers = await request(baseUrl, "/v1/auth/providers");
          assert.equal(providers.status, 200);
          assert.equal(providers.json.body.google, false);

          const signUpEmail = uniqueEmail("direct-signup");
          const direct = await request(baseUrl, "/api/auth/sign-up/email", {
            method: "POST",
            body: {
              email: signUpEmail,
              name: "Direct Signup",
              password: "StrongPass123!",
            },
          });
          assert.equal(direct.status, 403);
          assert.match(direct.headers.get("cache-control") ?? "", /no-store/);
          assert.equal(direct.json.message, REQUIRED_MESSAGE);
          assert.equal(
            await authUserModel.countDocuments({ email: signUpEmail }),
            0,
          );

          const otpEmail = uniqueEmail("otp-signup");
          const sendOtp = await request(
            baseUrl,
            "/api/auth/email-otp/send-verification-otp",
            {
              method: "POST",
              body: { email: otpEmail, type: "sign-in" },
            },
          );
          assert.equal(sendOtp.status, 403);
          assert.equal(sendOtp.json.message, REQUIRED_MESSAGE);
          const signInOtp = await request(
            baseUrl,
            "/api/auth/sign-in/email-otp",
            {
              method: "POST",
              body: { email: otpEmail, otp: "000000" },
            },
          );
          assert.equal(signInOtp.status, 403);
          assert.equal(signInOtp.json.message, REQUIRED_MESSAGE);
          assert.equal(
            await authUserModel.countDocuments({ email: otpEmail }),
            0,
          );

          const social = await request(baseUrl, "/api/auth/sign-in/social", {
            method: "POST",
            body: {
              provider: "google",
              callbackURL: "http://localhost/dashboard",
            },
          });
          assert.equal(social.status, 403);
          assert.equal(social.json.message, REQUIRED_MESSAGE);

          const pluginAccept = await request(
            baseUrl,
            "/api/auth/organization/accept-invitation",
            {
              method: "POST",
              cookie: invitee.cookie,
              body: { invitationId: invite._id.toString() },
            },
          );
          assert.equal(pluginAccept.status, 403);

          const pluginList = await request(
            baseUrl,
            "/api/auth/organization/list-user-invitations",
            { cookie: invitee.cookie },
          );
          assert.equal(pluginList.status, 403);

          const pending = await invitationModel.findById(invite._id).lean();
          assert.equal(pending?.status, "pending");
          assert.equal(pending?.acceptedAt, undefined);
          assert.equal(
            await memberModel.countDocuments({
              userId: new Types.ObjectId(invitee.userId),
            }),
            1,
          );
          assert.equal(
            await memberModel.countDocuments({
              organizationId: new Types.ObjectId(owner.tenantId),
              userId: new Types.ObjectId(invitee.userId),
            }),
            0,
          );
        });
      } finally {
        setBetaAgreementCatalogForTests(null);
        if (previousVersion === undefined) {
          delete process.env.BETA_AGREEMENT_VERSION;
        } else {
          process.env.BETA_AGREEMENT_VERSION = previousVersion;
        }
        if (previousGoogleId === undefined) {
          delete process.env.GOOGLE_CLIENT_ID;
        } else {
          process.env.GOOGLE_CLIENT_ID = previousGoogleId;
        }
        if (previousGoogleSecret === undefined) {
          delete process.env.GOOGLE_CLIENT_SECRET;
        } else {
          process.env.GOOGLE_CLIENT_SECRET = previousGoogleSecret;
        }
      }
    });

    await t.test("email OTP sign-in cannot create an account even with the gate off", async () => {
      const previousVersion = process.env.BETA_AGREEMENT_VERSION;
      delete process.env.BETA_AGREEMENT_VERSION;
      try {
        await withServer(async (baseUrl) => {
          const email = uniqueEmail("otp-off");
          const send = await request(
            baseUrl,
            "/api/auth/email-otp/send-verification-otp",
            {
              method: "POST",
              body: { email, type: "sign-in" },
            },
          );
          assert.equal(send.status, 200);
          assert.equal(await authUserModel.countDocuments({ email }), 0);

          const signIn = await request(baseUrl, "/api/auth/sign-in/email-otp", {
            method: "POST",
            body: { email, otp: "000000" },
          });
          assert.notEqual(signIn.status, 200);
          assert.equal(await authUserModel.countDocuments({ email }), 0);
        });
      } finally {
        if (previousVersion === undefined) {
          delete process.env.BETA_AGREEMENT_VERSION;
        } else {
          process.env.BETA_AGREEMENT_VERSION = previousVersion;
        }
      }
    });
  } finally {
    await db.close();
  }
});
