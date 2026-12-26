import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import {
  ADMIN_BUSINESS_CONTROLS,
  adminBusinessControlPath,
  buildAdminBusinessControlRequest,
  canManageBusinessControls,
} from "./admin-controls";
import {
  adminPausePaymentsSchema,
  adminRestoreBusinessSchema,
  adminResumePaymentsSchema,
  adminSuspendBusinessSchema,
} from "./validations";
import {
  isAdmin2faRequiredError,
  isAdminSuperAdminRequiredError,
} from "@/features/admin/api";
import type { IUser } from "@/types";

const REASON_MESSAGE = "Enter a reason of up to 300 characters.";

const firstIssue = (result: { success: boolean; error?: { issues: Array<{ path: PropertyKey[]; message: string }> } }) =>
  result.success ? null : result.error?.issues[0] ?? null;

const session = (overrides: Partial<IUser> = {}): IUser =>
  ({
    role: "super_admin",
    tenantId: "",
    twoFactorEnabled: true,
    ...overrides,
  }) as IUser;

describe("canManageBusinessControls", () => {
  it("allows only super_admin staff sessions without a tenant membership", () => {
    expect(canManageBusinessControls(session())).toBe(true);
    expect(canManageBusinessControls(session({ role: "admin" }))).toBe(false);
    expect(
      canManageBusinessControls(
        session({ role: "super_admin", tenantId: "64b000000000000000000001" }),
      ),
    ).toBe(false);
    expect(canManageBusinessControls(session({ role: "user" }))).toBe(false);
    expect(canManageBusinessControls(null)).toBe(false);
    expect(canManageBusinessControls(undefined)).toBe(false);
  });
});

describe("admin business control config", () => {
  it("maps each action to its server path and exact confirmation phrase", () => {
    const tenantId = "64b000000000000000000001";
    expect(adminBusinessControlPath("suspend", tenantId)).toBe(
      `/admin/businesses/${tenantId}/suspend`,
    );
    expect(adminBusinessControlPath("restore", tenantId)).toBe(
      `/admin/businesses/${tenantId}/restore`,
    );
    expect(adminBusinessControlPath("pause", tenantId)).toBe(
      `/admin/businesses/${tenantId}/payments/pause`,
    );
    expect(adminBusinessControlPath("resume", tenantId)).toBe(
      `/admin/businesses/${tenantId}/payments/resume`,
    );

    expect(ADMIN_BUSINESS_CONTROLS.suspend.confirmation).toBe("SUSPEND");
    expect(ADMIN_BUSINESS_CONTROLS.restore.confirmation).toBe("RESTORE");
    expect(ADMIN_BUSINESS_CONTROLS.pause.confirmation).toBe("PAUSE");
    expect(ADMIN_BUSINESS_CONTROLS.resume.confirmation).toBe("RESUME");

    expect(ADMIN_BUSINESS_CONTROLS.suspend.reasonRequired).toBe(true);
    expect(ADMIN_BUSINESS_CONTROLS.pause.reasonRequired).toBe(true);
    expect(ADMIN_BUSINESS_CONTROLS.restore.reasonRequired).toBe(false);
    expect(ADMIN_BUSINESS_CONTROLS.resume.reasonRequired).toBe(false);
  });

  it("encodes the tenant id in the path", () => {
    expect(adminBusinessControlPath("suspend", "a/b")).toBe(
      "/admin/businesses/a%2Fb/suspend",
    );
  });
});

describe("buildAdminBusinessControlRequest", () => {
  it("trims supplied reasons and keeps the exact confirmation", () => {
    expect(
      buildAdminBusinessControlRequest("suspend", {
        reason: "  Fraud review  ",
        confirmation: "SUSPEND",
      }),
    ).toEqual({ reason: "Fraud review", confirmation: "SUSPEND" });

    expect(
      buildAdminBusinessControlRequest("pause", {
        reason: " Risk review ",
        confirmation: "PAUSE",
      }),
    ).toEqual({ reason: "Risk review", confirmation: "PAUSE" });
  });

  it("omits a blank optional reason so the server never receives an empty string", () => {
    expect(
      buildAdminBusinessControlRequest("restore", {
        reason: "",
        confirmation: "RESTORE",
      }),
    ).toEqual({ confirmation: "RESTORE" });

    expect(
      buildAdminBusinessControlRequest("resume", {
        reason: "   ",
        confirmation: "RESUME",
      }),
    ).toEqual({ confirmation: "RESUME" });

    expect(
      buildAdminBusinessControlRequest("restore", {
        reason: "  Appeal approved  ",
        confirmation: "RESTORE",
      }),
    ).toEqual({ reason: "Appeal approved", confirmation: "RESTORE" });
  });
});

describe("client admin control schemas", () => {
  it("trim and accept a valid suspend form", () => {
    const result = adminSuspendBusinessSchema.safeParse({
      reason: "  Fraud review  ",
      confirmation: "SUSPEND",
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.reason).toBe("Fraud review");
  });

  it("reject missing, blank, whitespace, and over-long required reasons", () => {
    for (const input of [
      { confirmation: "SUSPEND" },
      { reason: "", confirmation: "SUSPEND" },
      { reason: "   ", confirmation: "SUSPEND" },
      { reason: "r".repeat(301), confirmation: "SUSPEND" },
    ]) {
      const result = adminSuspendBusinessSchema.safeParse(input);
      expect(result.success).toBe(false);
      const issue = firstIssue(result);
      expect(issue?.message).toBe(REASON_MESSAGE);
      expect(issue?.path.map(String)).toEqual(["reason"]);
    }

    for (const input of [
      { confirmation: "PAUSE" },
      { reason: "   ", confirmation: "PAUSE" },
    ]) {
      const result = adminPausePaymentsSchema.safeParse(input);
      expect(result.success).toBe(false);
      expect(firstIssue(result)?.message).toBe(REASON_MESSAGE);
    }
  });

  it("require the exact uppercase confirmation phrase", () => {
    for (const schema of [
      adminSuspendBusinessSchema,
      adminRestoreBusinessSchema,
      adminPausePaymentsSchema,
      adminResumePaymentsSchema,
    ]) {
      const phrase = schema === adminSuspendBusinessSchema
        ? "SUSPEND"
        : schema === adminRestoreBusinessSchema
          ? "RESTORE"
          : schema === adminPausePaymentsSchema
            ? "PAUSE"
            : "RESUME";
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

  it("reject unknown keys", () => {
    const result = adminSuspendBusinessSchema.safeParse({
      reason: "Valid reason",
      confirmation: "SUSPEND",
      extra: true,
    });
    expect(result.success).toBe(false);
    expect(firstIssue(result)?.message).toContain('Unrecognized key: "extra"');
  });

  it("accept omitted, blank, trimmed, and over-300 optional reasons correctly", () => {
    expect(
      adminRestoreBusinessSchema.safeParse({ confirmation: "RESTORE" }).success,
    ).toBe(true);
    expect(
      adminRestoreBusinessSchema.safeParse({ reason: "", confirmation: "RESTORE" })
        .success,
    ).toBe(true);
    expect(
      adminRestoreBusinessSchema.safeParse({
        reason: "   ",
        confirmation: "RESTORE",
      }).success,
    ).toBe(true);
    const trimmed = adminRestoreBusinessSchema.safeParse({
      reason: "  Appeal approved  ",
      confirmation: "RESTORE",
    });
    expect(trimmed.success).toBe(true);
    if (trimmed.success) expect(trimmed.data.reason).toBe("Appeal approved");

    const tooLong = adminResumePaymentsSchema.safeParse({
      reason: "r".repeat(301),
      confirmation: "RESUME",
    });
    expect(tooLong.success).toBe(false);
    expect(firstIssue(tooLong)?.message).toBe(REASON_MESSAGE);
    expect(firstIssue(tooLong)?.path.map(String)).toEqual(["reason"]);
  });
});

describe("admin control error helpers", () => {
  it("detects ADMIN_SUPER_ADMIN_REQUIRED only on 403 with the code", () => {
    expect(
      isAdminSuperAdminRequiredError(
        new ApiError("Only a super admin", 403, undefined, {
          code: "ADMIN_SUPER_ADMIN_REQUIRED",
        }),
      ),
    ).toBe(true);
    expect(
      isAdminSuperAdminRequiredError(
        new ApiError("Only a super admin", 401, undefined, {
          code: "ADMIN_SUPER_ADMIN_REQUIRED",
        }),
      ),
    ).toBe(false);
    expect(
      isAdminSuperAdminRequiredError(
        new ApiError("Other", 403, undefined, { code: "OTHER" }),
      ),
    ).toBe(false);
    expect(
      isAdminSuperAdminRequiredError(new ApiError("Other", 403, undefined, null)),
    ).toBe(false);
    expect(isAdminSuperAdminRequiredError(new Error("no"))).toBe(false);
  });

  it("detects ADMIN_2FA_REQUIRED only on 403 with the code", () => {
    expect(
      isAdmin2faRequiredError(
        new ApiError("2FA", 403, undefined, { code: "ADMIN_2FA_REQUIRED" }),
      ),
    ).toBe(true);
    expect(
      isAdmin2faRequiredError(
        new ApiError("2FA", 401, undefined, { code: "ADMIN_2FA_REQUIRED" }),
      ),
    ).toBe(false);
    expect(
      isAdmin2faRequiredError(
        new ApiError("Other", 403, undefined, {
          code: "ADMIN_SUPER_ADMIN_REQUIRED",
        }),
      ),
    ).toBe(false);
  });
});
