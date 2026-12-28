import { describe, expect, it } from "vitest";
import {
  ADMIN_STAFF_CONTROLS,
  adminStaffMutationPath,
  buildAdminStaffMutationRequest,
  canManageStaffControls,
  staffActionAvailability,
  type StaffActionTarget,
} from "./admin-staff";
import {
  adminCreateStaffSchema,
  adminDemoteStaffSchema,
  adminPromoteStaffSchema,
  adminResetStaffTwoFactorSchema,
  adminRestoreStaffSchema,
  adminRevokeStaffSessionsSchema,
  adminSuspendStaffSchema,
} from "./validations";
import type { AdminStaffMutationAction, IUser } from "@/types";

const REASON_MESSAGE = "Enter a reason of up to 300 characters.";

const firstIssue = (result: {
  success: boolean;
  error?: { issues: Array<{ path: PropertyKey[]; message: string }> };
}) => (result.success ? null : result.error?.issues[0] ?? null);

const session = (overrides: Partial<IUser> = {}): IUser =>
  ({
    role: "super_admin",
    tenantId: "",
    twoFactorEnabled: true,
    ...overrides,
  }) as IUser;

const target = (
  overrides: Partial<StaffActionTarget> = {},
): StaffActionTarget => ({
  id: "64b000000000000000000001",
  role: "admin",
  isSuspended: false,
  twoFactorEnabled: true,
  ...overrides,
});

const ALL_ACTIONS: AdminStaffMutationAction[] = [
  "promote",
  "demote",
  "suspend",
  "restore",
  "revoke-sessions",
  "reset-2fa",
];

describe("canManageStaffControls", () => {
  it("allows only super_admin staff sessions without a tenant membership", () => {
    expect(canManageStaffControls(session())).toBe(true);
    expect(canManageStaffControls(session({ role: "admin" }))).toBe(false);
    expect(
      canManageStaffControls(
        session({ role: "super_admin", tenantId: "64b000000000000000000001" }),
      ),
    ).toBe(false);
    expect(canManageStaffControls(session({ role: "user" }))).toBe(false);
    expect(canManageStaffControls(null)).toBe(false);
    expect(canManageStaffControls(undefined)).toBe(false);
  });
});

describe("admin staff control config", () => {
  it("maps each action to its server path and exact confirmation phrase", () => {
    const userId = "64b000000000000000000001";
    expect(adminStaffMutationPath("promote", userId)).toBe(
      `/admin/staff/${userId}/promote`,
    );
    expect(adminStaffMutationPath("demote", userId)).toBe(
      `/admin/staff/${userId}/demote`,
    );
    expect(adminStaffMutationPath("suspend", userId)).toBe(
      `/admin/staff/${userId}/suspend`,
    );
    expect(adminStaffMutationPath("restore", userId)).toBe(
      `/admin/staff/${userId}/restore`,
    );
    expect(adminStaffMutationPath("revoke-sessions", userId)).toBe(
      `/admin/staff/${userId}/revoke-sessions`,
    );
    expect(adminStaffMutationPath("reset-2fa", userId)).toBe(
      `/admin/staff/${userId}/reset-2fa`,
    );

    expect(ADMIN_STAFF_CONTROLS.promote.confirmation).toBe("PROMOTE");
    expect(ADMIN_STAFF_CONTROLS.demote.confirmation).toBe("DEMOTE");
    expect(ADMIN_STAFF_CONTROLS.suspend.confirmation).toBe("SUSPEND");
    expect(ADMIN_STAFF_CONTROLS.restore.confirmation).toBe("RESTORE");
    expect(ADMIN_STAFF_CONTROLS["revoke-sessions"].confirmation).toBe("REVOKE");
    expect(ADMIN_STAFF_CONTROLS["reset-2fa"].confirmation).toBe("RESET");

    expect(ADMIN_STAFF_CONTROLS.promote.reasonRequired).toBe(false);
    expect(ADMIN_STAFF_CONTROLS.demote.reasonRequired).toBe(false);
    expect(ADMIN_STAFF_CONTROLS.suspend.reasonRequired).toBe(true);
    expect(ADMIN_STAFF_CONTROLS.restore.reasonRequired).toBe(false);
    expect(ADMIN_STAFF_CONTROLS["revoke-sessions"].reasonRequired).toBe(false);
    expect(ADMIN_STAFF_CONTROLS["reset-2fa"].reasonRequired).toBe(true);
  });

  it("marks destructive actions for warning and button styling", () => {
    expect(ADMIN_STAFF_CONTROLS.promote.destructive).toBe(false);
    expect(ADMIN_STAFF_CONTROLS.restore.destructive).toBe(false);
    expect(ADMIN_STAFF_CONTROLS.demote.destructive).toBe(true);
    expect(ADMIN_STAFF_CONTROLS.suspend.destructive).toBe(true);
    expect(ADMIN_STAFF_CONTROLS["revoke-sessions"].destructive).toBe(true);
    expect(ADMIN_STAFF_CONTROLS["reset-2fa"].destructive).toBe(true);
  });

  it("encodes the user id in the path", () => {
    expect(adminStaffMutationPath("suspend", "a/b")).toBe(
      "/admin/staff/a%2Fb/suspend",
    );
  });
});

describe("staffActionAvailability", () => {
  it("shows only role-appropriate actions for an active admin", () => {
    const actorId = "64b000000000000000000099";
    expect(staffActionAvailability("promote", target(), actorId)).toEqual({
      visible: true,
      disabled: false,
    });
    expect(staffActionAvailability("demote", target(), actorId).visible).toBe(
      false,
    );
    expect(staffActionAvailability("suspend", target(), actorId)).toEqual({
      visible: true,
      disabled: false,
    });
    expect(staffActionAvailability("restore", target(), actorId).visible).toBe(
      false,
    );
    expect(
      staffActionAvailability("revoke-sessions", target(), actorId),
    ).toEqual({ visible: true, disabled: false });
    expect(staffActionAvailability("reset-2fa", target(), actorId)).toEqual({
      visible: true,
      disabled: false,
    });
  });

  it("offers restore and demote for a suspended super admin without 2FA", () => {
    const actorId = "64b000000000000000000099";
    const suspended = target({
      role: "super_admin",
      isSuspended: true,
      twoFactorEnabled: false,
    });
    expect(staffActionAvailability("promote", suspended, actorId).visible).toBe(
      false,
    );
    expect(staffActionAvailability("demote", suspended, actorId)).toEqual({
      visible: true,
      disabled: false,
    });
    expect(staffActionAvailability("suspend", suspended, actorId).visible).toBe(
      false,
    );
    expect(staffActionAvailability("restore", suspended, actorId)).toEqual({
      visible: true,
      disabled: false,
    });
    expect(
      staffActionAvailability("revoke-sessions", suspended, actorId),
    ).toEqual({ visible: true, disabled: false });

    const reset = staffActionAvailability("reset-2fa", suspended, actorId);
    expect(reset.visible).toBe(true);
    expect(reset.disabled).toBe(true);
    expect(reset.reason).toBe(
      "Two-factor authentication is not enabled for this account.",
    );
  });

  it("blocks self actions with server-matched messages", () => {
    const adminSelf = target({ id: "self", role: "admin" });
    const promote = staffActionAvailability("promote", adminSelf, "self");
    expect(promote.disabled).toBe(true);
    expect(promote.reason).toBe("You cannot change your own role.");

    const superSelf = target({ id: "self", role: "super_admin" });
    const demote = staffActionAvailability("demote", superSelf, "self");
    expect(demote.disabled).toBe(true);
    expect(demote.reason).toBe("You cannot demote your own account.");

    const suspend = staffActionAvailability("suspend", superSelf, "self");
    expect(suspend.disabled).toBe(true);
    expect(suspend.reason).toBe("You cannot suspend your own account.");

    const revoke = staffActionAvailability(
      "revoke-sessions",
      superSelf,
      "self",
    );
    expect(revoke.disabled).toBe(true);
    expect(revoke.reason).toBe(
      "You cannot revoke your own sessions from staff management.",
    );

    const reset = staffActionAvailability("reset-2fa", superSelf, "self");
    expect(reset.disabled).toBe(true);
    expect(reset.reason).toBe(
      "You cannot reset your own two-factor authentication.",
    );
  });

  it("keeps actions enabled when the actor id is missing", () => {
    for (const action of ALL_ACTIONS) {
      const availability = staffActionAvailability(action, target(), null);
      if (availability.visible) expect(availability.disabled).toBe(false);
    }
  });
});

describe("buildAdminStaffMutationRequest", () => {
  it("trims supplied reasons and keeps the exact confirmation", () => {
    expect(
      buildAdminStaffMutationRequest("suspend", {
        reason: "  Device lost  ",
        confirmation: "SUSPEND",
      }),
    ).toEqual({ reason: "Device lost", confirmation: "SUSPEND" });

    expect(
      buildAdminStaffMutationRequest("reset-2fa", {
        reason: " Authenticator replaced ",
        confirmation: "RESET",
      }),
    ).toEqual({ reason: "Authenticator replaced", confirmation: "RESET" });
  });

  it("omits a blank optional reason so the server never receives an empty string", () => {
    for (const action of [
      "promote",
      "demote",
      "restore",
      "revoke-sessions",
    ] as const) {
      const phrase = ADMIN_STAFF_CONTROLS[action].confirmation;
      expect(
        buildAdminStaffMutationRequest(action, {
          reason: "",
          confirmation: phrase,
        }),
      ).toEqual({ confirmation: phrase });
      expect(
        buildAdminStaffMutationRequest(action, {
          reason: "   ",
          confirmation: phrase,
        }),
      ).toEqual({ confirmation: phrase });
    }
  });

  it("keeps a trimmed supplied optional reason", () => {
    expect(
      buildAdminStaffMutationRequest("promote", {
        reason: "  Taking on platform controls  ",
        confirmation: "PROMOTE",
      }),
    ).toEqual({
      reason: "Taking on platform controls",
      confirmation: "PROMOTE",
    });

    expect(
      buildAdminStaffMutationRequest("revoke-sessions", {
        reason: " Laptop lost ",
        confirmation: "REVOKE",
      }),
    ).toEqual({ reason: "Laptop lost", confirmation: "REVOKE" });
  });
});

describe("client admin staff schemas", () => {
  it("trims and accepts a valid create form for both staff roles", () => {
    for (const role of ["admin", "super_admin"] as const) {
      const result = adminCreateStaffSchema.safeParse({
        name: "  Ada Obi  ",
        email: "ada@ownashop.example",
        role,
      });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.name).toBe("Ada Obi");
    }
  });

  it("rejects invalid create fields with the server messages", () => {
    const shortName = adminCreateStaffSchema.safeParse({
      name: " A ",
      email: "ada@ownashop.example",
      role: "admin",
    });
    expect(firstIssue(shortName)?.message).toBe(
      "Name must be at least 2 characters.",
    );
    expect(firstIssue(shortName)?.path.map(String)).toEqual(["name"]);

    const badEmail = adminCreateStaffSchema.safeParse({
      name: "Ada Obi",
      email: "not-an-email",
      role: "admin",
    });
    expect(firstIssue(badEmail)?.message).toBe("Enter a valid email address");
    expect(firstIssue(badEmail)?.path.map(String)).toEqual(["email"]);

    const badRole = adminCreateStaffSchema.safeParse({
      name: "Ada Obi",
      email: "ada@ownashop.example",
      role: "owner",
    });
    expect(firstIssue(badRole)?.message).toBe("Choose admin or super_admin.");
    expect(firstIssue(badRole)?.path.map(String)).toEqual(["role"]);

    const extra = adminCreateStaffSchema.safeParse({
      name: "Ada Obi",
      email: "ada@ownashop.example",
      role: "admin",
      password: "hunter2",
    });
    expect(extra.success).toBe(false);
    expect(firstIssue(extra)?.message).toContain('Unrecognized key: "password"');
  });

  it("reject missing, blank, whitespace, and over-long required reasons", () => {
    for (const [schema, phrase] of [
      [adminSuspendStaffSchema, "SUSPEND"],
      [adminResetStaffTwoFactorSchema, "RESET"],
    ] as const) {
      for (const input of [
        { confirmation: phrase },
        { reason: "", confirmation: phrase },
        { reason: "   ", confirmation: phrase },
        { reason: "r".repeat(301), confirmation: phrase },
      ]) {
        const result = schema.safeParse(input);
        expect(result.success).toBe(false);
        const issue = firstIssue(result);
        expect(issue?.message).toBe(REASON_MESSAGE);
        expect(issue?.path.map(String)).toEqual(["reason"]);
      }
    }
  });

  it("require the exact uppercase confirmation phrase for every action", () => {
    const schemas = [
      [adminPromoteStaffSchema, "PROMOTE"],
      [adminDemoteStaffSchema, "DEMOTE"],
      [adminSuspendStaffSchema, "SUSPEND"],
      [adminRestoreStaffSchema, "RESTORE"],
      [adminRevokeStaffSessionsSchema, "REVOKE"],
      [adminResetStaffTwoFactorSchema, "RESET"],
    ] as const;

    for (const [schema, phrase] of schemas) {
      const result = schema.safeParse({
        reason: "Valid reason",
        confirmation: phrase.toLowerCase(),
      });
      expect(result.success).toBe(false);
      const issue = firstIssue(result);
      expect(issue?.message).toBe(`Type ${phrase} to confirm.`);
      expect(issue?.path.map(String)).toEqual(["confirmation"]);
    }
  });

  it("accept omitted, blank, trimmed, and over-300 optional reasons correctly", () => {
    for (const [schema, phrase] of [
      [adminPromoteStaffSchema, "PROMOTE"],
      [adminDemoteStaffSchema, "DEMOTE"],
      [adminRestoreStaffSchema, "RESTORE"],
      [adminRevokeStaffSessionsSchema, "REVOKE"],
    ] as const) {
      expect(schema.safeParse({ confirmation: phrase }).success).toBe(true);
      expect(
        schema.safeParse({ reason: "", confirmation: phrase }).success,
      ).toBe(true);
      expect(
        schema.safeParse({ reason: "   ", confirmation: phrase }).success,
      ).toBe(true);

      const trimmed = schema.safeParse({
        reason: "  Access review  ",
        confirmation: phrase,
      });
      expect(trimmed.success).toBe(true);
      if (trimmed.success) expect(trimmed.data.reason).toBe("Access review");

      const tooLong = schema.safeParse({
        reason: "r".repeat(301),
        confirmation: phrase,
      });
      expect(tooLong.success).toBe(false);
      expect(firstIssue(tooLong)?.message).toBe(REASON_MESSAGE);
      expect(firstIssue(tooLong)?.path.map(String)).toEqual(["reason"]);
    }
  });

  it("reject unknown keys on control forms", () => {
    const result = adminSuspendStaffSchema.safeParse({
      reason: "Valid reason",
      confirmation: "SUSPEND",
      extra: true,
    });
    expect(result.success).toBe(false);
    expect(firstIssue(result)?.message).toContain('Unrecognized key: "extra"');
  });
});
