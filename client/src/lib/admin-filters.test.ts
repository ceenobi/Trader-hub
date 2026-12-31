import { describe, expect, it } from "vitest";
import {
  DEFAULT_ADMIN_LIMIT,
  adminVerificationReviewPath,
  buildAuditApiPath,
  buildBusinessesApiPath,
  buildStaffApiPath,
  buildVerificationsApiPath,
  buildWebhookEventsApiPath,
  canReviewVerifications,
  parseAuditFilters,
  parseBusinessFilters,
  parseStaffFilters,
  parseVerificationFilters,
  parseWebhookFilters,
} from "./admin";

const tenantId = "64b7f0c2a1b2c3d4e5f60718";

describe("parseBusinessFilters", () => {
  it("returns defaults when nothing is in the URL", () => {
    expect(parseBusinessFilters(new URLSearchParams())).toEqual({
      page: 1,
      limit: DEFAULT_ADMIN_LIMIT,
    });
  });

  it("parses valid search, standing, subscription, page and limit", () => {
    const filters = parseBusinessFilters(
      new URLSearchParams(
        "search=%20Ada%20Stores%20&status=suspended&subscriptionStatus=past_due&page=3&limit=50",
      ),
    );
    expect(filters).toEqual({
      search: "Ada Stores",
      status: "suspended",
      subscriptionStatus: "past_due",
      page: 3,
      limit: 50,
    });
  });

  it("drops invalid values and falls back to safe pagination", () => {
    expect(
      parseBusinessFilters(
        new URLSearchParams(
          "search=%20%20&status=deleted&subscriptionStatus=whatever&page=0&limit=999",
        ),
      ),
    ).toEqual({ page: 1, limit: DEFAULT_ADMIN_LIMIT });
    expect(
      parseBusinessFilters(
        new URLSearchParams("page=abc&limit=20"),
      ),
    ).toEqual({ page: 1, limit: 20 });
    expect(
      parseBusinessFilters(
        new URLSearchParams("page=-2&limit=5"),
      ),
    ).toEqual({ page: 1, limit: 5 });
  });

  it("drops search terms longer than 100 characters", () => {
    const long = "a".repeat(101);
    expect(parseBusinessFilters(new URLSearchParams({ search: long }))).toEqual(
      { page: 1, limit: DEFAULT_ADMIN_LIMIT },
    );
  });

  it("builds the businesses API path with encoded params", () => {
    expect(
      buildBusinessesApiPath({
        search: "Ada & Sons",
        status: "payments_paused",
        subscriptionStatus: "active",
        page: 2,
        limit: 5,
      }),
    ).toBe(
      "/admin/businesses?search=Ada+%26+Sons&status=payments_paused&subscriptionStatus=active&page=2&limit=5",
    );
    expect(
      buildBusinessesApiPath({ page: 1, limit: DEFAULT_ADMIN_LIMIT }),
    ).toBe("/admin/businesses?page=1&limit=20");
  });
});

describe("parseStaffFilters", () => {
  it("returns defaults when nothing is in the URL", () => {
    expect(parseStaffFilters(new URLSearchParams())).toEqual({
      page: 1,
      limit: DEFAULT_ADMIN_LIMIT,
    });
  });

  it("parses valid search, role, status, page and limit", () => {
    const filters = parseStaffFilters(
      new URLSearchParams(
        "search=%20Ada%20Obi%20&role=super_admin&status=suspended&page=2&limit=50",
      ),
    );
    expect(filters).toEqual({
      search: "Ada Obi",
      role: "super_admin",
      status: "suspended",
      page: 2,
      limit: 50,
    });
  });

  it("drops invalid values and falls back to safe pagination", () => {
    expect(
      parseStaffFilters(
        new URLSearchParams(
          "search=%20%20&role=owner&status=deleted&page=0&limit=999",
        ),
      ),
    ).toEqual({ page: 1, limit: DEFAULT_ADMIN_LIMIT });
    expect(
      parseStaffFilters(new URLSearchParams("page=abc&limit=20")),
    ).toEqual({ page: 1, limit: 20 });
  });

  it("drops search terms longer than 100 characters", () => {
    const long = "a".repeat(101);
    expect(parseStaffFilters(new URLSearchParams({ search: long }))).toEqual({
      page: 1,
      limit: DEFAULT_ADMIN_LIMIT,
    });
  });

  it("builds the staff API path and omits empty search", () => {
    expect(
      buildStaffApiPath({
        search: "Ada Obi",
        role: "admin",
        status: "active",
        page: 2,
        limit: 5,
      }),
    ).toBe(
      "/admin/staff?search=Ada+Obi&role=admin&status=active&page=2&limit=5",
    );
    expect(
      buildStaffApiPath({
        search: "",
        page: 1,
        limit: DEFAULT_ADMIN_LIMIT,
      }),
    ).toBe("/admin/staff?page=1&limit=20");
  });
});

describe("parseAuditFilters", () => {
  it("returns defaults for an empty query", () => {
    expect(parseAuditFilters(new URLSearchParams())).toEqual({
      page: 1,
      limit: DEFAULT_ADMIN_LIMIT,
    });
  });

  it("parses tenant, group, date range and pagination", () => {
    expect(
      parseAuditFilters(
        new URLSearchParams(
          `tenantId=${tenantId}&group=platform&from=2026-01-01&to=2026-01-31&page=4&limit=10`,
        ),
      ),
    ).toEqual({
      tenantId,
      group: "platform",
      from: "2026-01-01",
      to: "2026-01-31",
      page: 4,
      limit: 10,
    });
  });

  it("rejects unsafe tenant ids, unknown groups and malformed dates", () => {
    expect(
      parseAuditFilters(
        new URLSearchParams(
          "tenantId=not-an-id&group=unknown&from=2026/01/01&to=jan-1",
        ),
      ),
    ).toEqual({ page: 1, limit: DEFAULT_ADMIN_LIMIT });
  });

  it("builds tenant-scoped and global audit paths", () => {
    expect(
      buildAuditApiPath({
        tenantId,
        group: "money",
        from: "2026-02-01",
        to: "2026-02-28",
        page: 1,
        limit: 20,
      }),
    ).toBe(
      `/admin/audit?tenantId=${tenantId}&group=money&from=2026-02-01&to=2026-02-28T23%3A59%3A59&page=1&limit=20`,
    );
    expect(buildAuditApiPath({ page: 2, limit: 5 })).toBe(
      "/admin/audit?page=2&limit=5",
    );
  });
});

describe("parseWebhookFilters", () => {
  it("returns defaults for an empty query", () => {
    expect(parseWebhookFilters(new URLSearchParams())).toEqual({
      page: 1,
      limit: DEFAULT_ADMIN_LIMIT,
    });
  });

  it("parses outcome, event type, tenant, reference, dates and pagination", () => {
    expect(
      parseWebhookFilters(
        new URLSearchParams(
          `outcome=mismatch&eventType=charge.success&tenantId=${tenantId}&reference=REF_123&from=2026-03-01&to=2026-03-07&page=2&limit=50`,
        ),
      ),
    ).toEqual({
      outcome: "mismatch",
      eventType: "charge.success",
      tenantId,
      reference: "REF_123",
      from: "2026-03-01",
      to: "2026-03-07",
      page: 2,
      limit: 50,
    });
  });

  it("trims text filters and drops invalid values", () => {
    expect(
      parseWebhookFilters(
        new URLSearchParams(
          "outcome=lost&eventType=%20charge.failed%20&tenantId=bad&reference=%20%20&from=bad&to=2026-03-07&limit=30&page=-1",
        ),
      ),
    ).toEqual({
      eventType: "charge.failed",
      to: "2026-03-07",
      page: 1,
      limit: DEFAULT_ADMIN_LIMIT,
    });
  });

  it("drops event type and reference above their limits", () => {
    expect(
      parseWebhookFilters(
        new URLSearchParams({
          eventType: "a".repeat(81),
          reference: "b".repeat(101),
        }),
      ),
    ).toEqual({ page: 1, limit: DEFAULT_ADMIN_LIMIT });
  });

  it("builds the webhook events API path with an end-of-day to timestamp", () => {
    expect(
      buildWebhookEventsApiPath({
        outcome: "error",
        eventType: "charge.success",
        tenantId,
        reference: "REF 1",
        from: "2026-03-01",
        to: "2026-03-07",
        page: 3,
        limit: 10,
      }),
    ).toBe(
      `/admin/webhook-events?outcome=error&eventType=charge.success&tenantId=${tenantId}&reference=REF+1&from=2026-03-01&to=2026-03-07T23%3A59%3A59&page=3&limit=10`,
    );
    expect(
      buildWebhookEventsApiPath({ page: 1, limit: DEFAULT_ADMIN_LIMIT }),
    ).toBe("/admin/webhook-events?page=1&limit=20");
  });
});

describe("parseVerificationFilters", () => {
  it("defaults to the manual-review queue when nothing is in the URL", () => {
    expect(parseVerificationFilters(new URLSearchParams())).toEqual({
      status: "manual_review",
      page: 1,
      limit: DEFAULT_ADMIN_LIMIT,
    });
  });

  it("parses each status filter with pagination", () => {
    for (const status of [
      "manual_review",
      "pending",
      "verified",
      "rejected",
      "all",
    ]) {
      expect(
        parseVerificationFilters(
          new URLSearchParams(`status=${status}&page=3&limit=50`),
        ),
      ).toEqual({ status, page: 3, limit: 50 });
    }
  });

  it("falls back to manual review and safe pagination for invalid values", () => {
    expect(
      parseVerificationFilters(
        new URLSearchParams("status=deleted&page=0&limit=999"),
      ),
    ).toEqual({
      status: "manual_review",
      page: 1,
      limit: DEFAULT_ADMIN_LIMIT,
    });
  });

  it("builds the list API path and review path", () => {
    expect(
      buildVerificationsApiPath({
        status: "manual_review",
        page: 2,
        limit: 10,
      }),
    ).toBe("/admin/verifications?status=manual_review&page=2&limit=10");
    expect(adminVerificationReviewPath("abc123", "approve")).toBe(
      "/admin/verifications/abc123/approve",
    );
    expect(adminVerificationReviewPath("abc123", "reject")).toBe(
      "/admin/verifications/abc123/reject",
    );
  });

  it("lets both platform staff roles review, but not traders", () => {
    expect(canReviewVerifications({ role: "admin", tenantId: "" })).toBe(true);
    expect(
      canReviewVerifications({ role: "super_admin", tenantId: "" }),
    ).toBe(true);
    expect(canReviewVerifications({ role: "user", tenantId })).toBe(false);
    expect(
      canReviewVerifications({ role: "admin", tenantId: tenantId }),
    ).toBe(false);
    expect(canReviewVerifications(null)).toBe(false);
  });
});
