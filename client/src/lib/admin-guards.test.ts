import { describe, expect, it } from "vitest";
import type { IUser } from "@/types";
import {
  adminGateRedirect,
  formatDurationMs,
  getErrorMessage,
  isAdmin2faCode,
  isStaffRole,
  isStaffSession,
  safeAdminRedirect,
  staffEntryPath,
  totpSecretFromUri,
} from "./admin";

const session = (overrides: Partial<IUser> = {}): IUser =>
  ({
    role: "admin",
    twoFactorEnabled: true,
    ...overrides,
  }) as IUser;

describe("isStaffRole", () => {
  it("recognises only admin and super_admin", () => {
    expect(isStaffRole("admin")).toBe(true);
    expect(isStaffRole("super_admin")).toBe(true);
    expect(isStaffRole("owner")).toBe(false);
    expect(isStaffRole("manager")).toBe(false);
    expect(isStaffRole("staff")).toBe(false);
    expect(isStaffRole(null)).toBe(false);
    expect(isStaffRole(undefined)).toBe(false);
  });
});

describe("safeAdminRedirect", () => {
  it("keeps valid same-origin admin paths with query and hash", () => {
    expect(safeAdminRedirect("/admin")).toBe("/admin");
    expect(safeAdminRedirect("/admin/businesses?status=suspended&page=2")).toBe(
      "/admin/businesses?status=suspended&page=2",
    );
    expect(safeAdminRedirect("  /admin/audit?tenantId=abc#top  ")).toBe(
      "/admin/audit?tenantId=abc#top",
    );
  });

  it("falls back to /admin for missing or foreign paths", () => {
    expect(safeAdminRedirect(null)).toBe("/admin");
    expect(safeAdminRedirect("")).toBe("/admin");
    expect(safeAdminRedirect("/dashboard")).toBe("/admin");
    expect(safeAdminRedirect("/administrator")).toBe("/admin");
    expect(safeAdminRedirect("https://evil.example/admin")).toBe("/admin");
    expect(safeAdminRedirect("//evil.example/admin")).toBe("/admin");
    expect(safeAdminRedirect("/admin\\evil")).toBe("/admin");
    expect(safeAdminRedirect("/admin\n/evil")).toBe("/admin");
  });

  it("prevents login and setup redirect loops", () => {
    expect(safeAdminRedirect("/admin/login")).toBe("/admin");
    expect(safeAdminRedirect("/admin/login?redirectTo=/admin/audit")).toBe(
      "/admin",
    );
    expect(safeAdminRedirect("/admin/setup-2fa")).toBe("/admin");
    expect(safeAdminRedirect("/admin/setup-2fa?redirectTo=/admin/audit")).toBe(
      "/admin",
    );
  });
});

describe("isStaffSession", () => {
  it("requires both a staff role and no tenant membership", () => {
    expect(isStaffSession(session({ role: "admin", tenantId: "" }))).toBe(true);
    expect(isStaffSession(session({ role: "super_admin", tenantId: "" }))).toBe(
      true,
    );
    expect(
      isStaffSession(
        session({ role: "admin", tenantId: "64b000000000000000000001" }),
      ),
    ).toBe(false);
    expect(
      isStaffSession(
        session({ role: "super_admin", tenantId: "64b000000000000000000001" }),
      ),
    ).toBe(false);
    expect(isStaffSession(session({ role: "user", tenantId: "" }))).toBe(false);
    expect(isStaffSession(null)).toBe(false);
    expect(isStaffSession(undefined)).toBe(false);
  });
});

describe("staffEntryPath", () => {
  it("returns null for anonymous and trader accounts", () => {
    expect(staffEntryPath(null)).toBeNull();
    expect(staffEntryPath(undefined)).toBeNull();
    expect(staffEntryPath(session({ role: "user" }))).toBeNull();
  });

  it("keeps staff-role tenant members in the trader app", () => {
    expect(
      staffEntryPath(
        session({
          role: "admin",
          tenantId: "64b000000000000000000001",
          twoFactorEnabled: true,
        }),
      ),
    ).toBeNull();
    expect(
      staffEntryPath(
        session({
          role: "super_admin",
          tenantId: "64b000000000000000000001",
          twoFactorEnabled: false,
        }),
      ),
    ).toBeNull();
  });

  it("sends staff without 2FA to setup and staff with 2FA to /admin", () => {
    expect(staffEntryPath(session({ twoFactorEnabled: false }))).toBe(
      "/admin/setup-2fa",
    );
    expect(staffEntryPath(session({ twoFactorEnabled: true }))).toBe("/admin");
    expect(
      staffEntryPath(session({ role: "super_admin", twoFactorEnabled: true })),
    ).toBe("/admin");
  });
});

describe("adminGateRedirect shell mode", () => {
  it("sends anonymous visitors to admin login with the full requested path", () => {
    expect(
      adminGateRedirect({
        mode: "shell",
        session: null,
        pathname: "/admin/businesses",
        search: "?status=active",
      }),
    ).toBe(
      "/admin/login?redirectTo=%2Fadmin%2Fbusinesses%3Fstatus%3Dactive",
    );
  });

  it("sends signed-in non-staff accounts back to the trader dashboard", () => {
    expect(
      adminGateRedirect({
        mode: "shell",
        session: session({ role: "user" }),
        pathname: "/admin/overview",
      }),
    ).toBe("/dashboard");
  });

  it("treats a staff-role tenant member as a trader, not staff", () => {
    const member = session({
      role: "admin",
      tenantId: "64b000000000000000000001",
      twoFactorEnabled: true,
    });
    expect(
      adminGateRedirect({
        mode: "shell",
        session: member,
        pathname: "/admin/overview",
      }),
    ).toBe("/dashboard");
    expect(
      adminGateRedirect({
        mode: "login",
        session: member,
        pathname: "/admin/login",
      }),
    ).toBeNull();
    expect(
      adminGateRedirect({
        mode: "setup",
        session: member,
        pathname: "/admin/setup-2fa",
      }),
    ).toBe("/dashboard");
  });

  it("sends staff without 2FA to setup", () => {
    expect(
      adminGateRedirect({
        mode: "shell",
        session: session({ twoFactorEnabled: false }),
        pathname: "/admin/overview",
      }),
    ).toBe("/admin/setup-2fa");
  });

  it("allows staff with 2FA through", () => {
    expect(
      adminGateRedirect({
        mode: "shell",
        session: session({ role: "super_admin", twoFactorEnabled: true }),
        pathname: "/admin/overview",
      }),
    ).toBeNull();
  });
});

describe("adminGateRedirect login mode", () => {
  it("lets anonymous visitors and non-staff render the login page", () => {
    expect(
      adminGateRedirect({
        mode: "login",
        session: null,
        pathname: "/admin/login",
      }),
    ).toBeNull();
    expect(
      adminGateRedirect({
        mode: "login",
        session: session({ role: "user", twoFactorEnabled: true }),
        pathname: "/admin/login",
      }),
    ).toBeNull();
  });

  it("sends enrolled staff to the validated redirect target", () => {
    expect(
      adminGateRedirect({
        mode: "login",
        session: session(),
        pathname: "/admin/login",
        search: "?redirectTo=%2Fadmin%2Faudit%3Fgroup%3Dplatform",
      }),
    ).toBe("/admin/audit?group=platform");
    expect(
      adminGateRedirect({
        mode: "login",
        session: session(),
        pathname: "/admin/login",
        search: "?redirectTo=https%3A%2F%2Fevil.example",
      }),
    ).toBe("/admin");
  });

  it("sends staff without 2FA to setup regardless of redirectTo", () => {
    expect(
      adminGateRedirect({
        mode: "login",
        session: session({ twoFactorEnabled: false }),
        pathname: "/admin/login",
        search: "?redirectTo=%2Fadmin%2Foperations",
      }),
    ).toBe("/admin/setup-2fa");
  });
});

describe("adminGateRedirect setup mode", () => {
  it("requires a session before setup", () => {
    expect(
      adminGateRedirect({
        mode: "setup",
        session: null,
        pathname: "/admin/setup-2fa",
      }),
    ).toBe("/admin/login?redirectTo=%2Fadmin%2Fsetup-2fa");
  });

  it("sends non-staff to the trader app", () => {
    expect(
      adminGateRedirect({
        mode: "setup",
        session: session({ role: "user", twoFactorEnabled: false }),
        pathname: "/admin/setup-2fa",
      }),
    ).toBe("/dashboard");
  });

  it("lets staff without 2FA render setup", () => {
    expect(
      adminGateRedirect({
        mode: "setup",
        session: session({ twoFactorEnabled: false }),
        pathname: "/admin/setup-2fa",
      }),
    ).toBeNull();
  });

  it("already-enrolled staff skip setup to the validated target", () => {
    expect(
      adminGateRedirect({
        mode: "setup",
        session: session({ twoFactorEnabled: true }),
        pathname: "/admin/setup-2fa",
        search: "?redirectTo=%2Fadmin%2Fwebhook-events%3Foutcome%3Derror",
      }),
    ).toBe("/admin/webhook-events?outcome=error");
  });
});

describe("admin helper utilities", () => {
  it("extracts the TOTP secret from an otpauth URI", () => {
    expect(
      totpSecretFromUri(
        "otpauth://totp/Ownashop:staff%40ownashop.com?secret=JBSWY3DPEHPK3PXP&issuer=Ownashop",
      ),
    ).toBe("JBSWY3DPEHPK3PXP");
  });

  it("returns the input when it is not a URI", () => {
    expect(totpSecretFromUri("not a uri")).toBe("not a uri");
  });

  it("formats durations with an em dash for missing values", () => {
    expect(formatDurationMs(null)).toBe("—");
    expect(formatDurationMs(420)).toBe("420 ms");
    expect(formatDurationMs(1500)).toBe("1.5 s");
  });

  it("reads error messages with a fallback", () => {
    expect(getErrorMessage(new Error("Nope"), "Fallback")).toBe("Nope");
    expect(getErrorMessage(null, "Fallback")).toBe("Fallback");
    expect(getErrorMessage("text", "Fallback")).toBe("Fallback");
  });

  it("detects the admin 2FA gate signal only from details.code", () => {
    expect(isAdmin2faCode({ code: "ADMIN_2FA_REQUIRED" })).toBe(true);
    expect(isAdmin2faCode({ code: "OTHER" })).toBe(false);
    expect(isAdmin2faCode({ message: "ADMIN_2FA_REQUIRED" })).toBe(false);
    expect(isAdmin2faCode(null)).toBe(false);
  });
});
