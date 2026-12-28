import crypto from "node:crypto";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import { env } from "../config/keys.js";
import { auth, authDb } from "../config/auth.js";
import authUserModel from "../models/auth-user.model.js";
import memberModel from "../models/member.model.js";
import { normalizeEmail } from "../libs/email-normalize.js";
import { destroyUserSessions } from "../libs/session.js";
import { recordAudit } from "../services/audit.service.js";
import {
  STAFF_ROLES,
  type StaffRole,
  type UserRole,
} from "../types/auth.js";
import type { AuditActorRole } from "../types/audit.js";

const ROLE_RANK: Record<UserRole, number> = {
  user: 0,
  admin: 1,
  super_admin: 2,
};

export type GrantAction = "create" | "promote" | "unchanged" | "refuse";

export type GrantAuditActor = {
  actorId: string | null;
  actorRole: AuditActorRole;
  ip?: string;
  userAgent?: string;
};

export type GrantResult = {
  action: GrantAction;
  userId?: string;
  email: string;
  role: StaffRole;
  message: string;
  /** Present only once when a new account is created (never in dry-run). */
  oneTimePassword?: string;
};

const auditAttribution = (actor?: GrantAuditActor) =>
  actor
    ? {
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        ...(actor.ip && { ip: actor.ip }),
        ...(actor.userAgent && { userAgent: actor.userAgent }),
      }
    : { actorId: null, actorRole: "system" as const };

const isValidEmail = (value: string): boolean => {
  if (value.length === 0 || value.length > 254) return false;
  let atIndex = -1;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 64) {
      if (atIndex !== -1) return false;
      atIndex = index;
    } else if (code <= 32 || code === 127) {
      return false;
    }
  }
  if (atIndex <= 0 || atIndex === value.length - 1) return false;
  const domain = value.slice(atIndex + 1);
  const dotIndex = domain.indexOf(".");
  return dotIndex > 0 && dotIndex < domain.length - 1;
};

/**
 * Core admin bootstrap. Exported so tests can call it without spawning a
 * process. Creates a staff account with no organization/member/tenant rows,
 * or promotes a member-less existing account without changing its password.
 */
export const grantAdmin = async ({
  email,
  name,
  role = "admin",
  dryRun = false,
  existingAccount = "promote",
  actor,
  auditAction = "admin_granted",
}: {
  email: string;
  name?: string;
  role?: StaffRole;
  dryRun?: boolean;
  /** API creation refuses any existing account instead of promoting it. */
  existingAccount?: "promote" | "refuse";
  /** Attributed when called from the staff-management API (CLI stays system). */
  actor?: GrantAuditActor;
  auditAction?: "admin_granted" | "staff_created";
}): Promise<GrantResult> => {
  const normalizedEmail = normalizeEmail(email);
  if (!isValidEmail(normalizedEmail)) {
    return {
      action: "refuse",
      email: normalizedEmail,
      role,
      message: "Enter a valid email address.",
    };
  }
  if (!STAFF_ROLES.includes(role)) {
    return {
      action: "refuse",
      email: normalizedEmail,
      role,
      message: "Role must be admin or super_admin.",
    };
  }

  const existing = await authUserModel.findOne({ email: normalizedEmail }).lean();
  if (existing) {
    const hasMemberRow = await memberModel.exists({ userId: existing._id });
    if (hasMemberRow) {
      return {
        action: "refuse",
        email: normalizedEmail,
        role,
        message:
          "This email belongs to a business account. Admin accounts must not be tenant members.",
      };
    }

    if (existingAccount === "refuse") {
      return {
        action: "refuse",
        userId: existing._id.toString(),
        email: normalizedEmail,
        role,
        message: "An account with this email already exists.",
      };
    }

    const currentRole = (existing.role as UserRole) ?? "user";
    if (currentRole === role) {
      return {
        action: "unchanged",
        userId: existing._id.toString(),
        email: normalizedEmail,
        role,
        message: "This account already has the requested admin role.",
      };
    }
    if (ROLE_RANK[currentRole] > ROLE_RANK[role]) {
      return {
        action: "refuse",
        userId: existing._id.toString(),
        email: normalizedEmail,
        role,
        message: `The script will not demote an existing ${currentRole} account.`,
      };
    }
    if (dryRun) {
      return {
        action: "promote",
        userId: existing._id.toString(),
        email: normalizedEmail,
        role,
        message: `Would promote ${normalizedEmail} from ${currentRole} to ${role} (password unchanged).`,
      };
    }

    await authUserModel.updateOne(
      { _id: existing._id, role: { $nin: ["admin", "super_admin"] } },
      { $set: { role, emailVerified: true } },
    );
    await destroyUserSessions(existing._id.toString());
    await recordAudit({
      tenantId: null,
      ...auditAttribution(actor),
      action: auditAction,
      targetType: "user",
      targetId: existing._id.toString(),
      summary: `Granted platform ${role} access to ${normalizedEmail}`,
      metadata: { role, outcome: "promoted" },
    });
    return {
      action: "promote",
      userId: existing._id.toString(),
      email: normalizedEmail,
      role,
      message: `Promoted ${normalizedEmail} to ${role}. Password unchanged; existing sessions revoked.`,
    };
  }

  if (!name?.trim()) {
    return {
      action: "refuse",
      email: normalizedEmail,
      role,
      message: "A name (--name) is required when creating a new admin account.",
    };
  }
  if (dryRun) {
    return {
      action: "create",
      email: normalizedEmail,
      role,
      message: `Would create a verified ${role} account for ${normalizedEmail}.`,
    };
  }

  const generatedPassword = crypto.randomBytes(24).toString("base64url");
  const created = await auth.api.signUpEmail({
    body: { email: normalizedEmail, name: name.trim(), password: generatedPassword },
  });
  if (!created?.user?.id) {
    return {
      action: "refuse",
      email: normalizedEmail,
      role,
      message: "Account creation did not return a user.",
    };
  }
  await authUserModel.updateOne(
    { _id: created.user.id },
    { $set: { role, emailVerified: true, isOnboarded: false } },
  );
  await recordAudit({
    tenantId: null,
    ...auditAttribution(actor),
    action: auditAction,
    targetType: "user",
    targetId: created.user.id,
    summary: `Created platform ${role} account for ${normalizedEmail}`,
    metadata: { role, outcome: "created" },
  });
  return {
    action: "create",
    userId: created.user.id,
    email: normalizedEmail,
    role,
    message: `Created verified ${role} account for ${normalizedEmail}. Store this one-time password now; it will not be shown again.`,
    oneTimePassword: generatedPassword,
  };
};

const runCli = async (): Promise<void> => {
  let parsed;
  try {
    parsed = parseArgs({
      options: {
        email: { type: "string" },
        name: { type: "string" },
        role: { type: "string", default: "admin" },
        "dry-run": { type: "boolean", default: false },
      },
      strict: true,
      allowPositionals: false,
    });
  } catch (error) {
    console.error(
      `Invalid arguments: ${error instanceof Error ? error.message : "unknown"}`,
    );
    process.exitCode = 1;
    return;
  }

  const { email, name, role, "dry-run": dryRun } = parsed.values;
  if (!email) {
    console.error(
      'Usage: npm run admin:grant -- --email <email> [--name "Full Name"] [--role admin|super_admin] [--dry-run]',
    );
    process.exitCode = 1;
    return;
  }
  if (role !== "admin" && role !== "super_admin") {
    console.error("Role must be admin or super_admin.");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(env.MONGO_URI, { dbName: env.DB_NAME });
  try {
    await Promise.all([
      authUserModel.init(),
      memberModel.init(),
    ]);
    const result = await grantAdmin({
      email,
      name,
      role,
      dryRun,
    });
    console.log(`[${dryRun ? "dry-run" : result.action}] ${result.message}`);
    if (result.oneTimePassword) {
      // The local bootstrap CLI intentionally prints the one-time password
      // once to stdout; it is never logged through pino or written to a file.
      process.stdout.write(`One-time password: ${result.oneTimePassword}\n`);
      console.log("Change this password after first sign-in.");
    }
    if (result.action === "refuse") process.exitCode = 1;
  } finally {
    await mongoose.disconnect().catch(() => undefined);
    await authDb.client.close().catch(() => undefined);
  }
};

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  runCli().catch((error) => {
    console.error(
      `admin:grant failed: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    process.exitCode = 1;
  });
}
