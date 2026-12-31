import { describe, expect, it } from "vitest";
import {
  ADMIN_VERIFICATION_REVIEW_CONFIG,
  ADMIN_VERIFICATION_STATUS_FILTERS,
  ID_TYPE_OPTIONS,
  VERIFICATION_FAILURE_MESSAGES,
  buildAdminVerificationReviewRequest,
  isVerificationActiveStatus,
  verificationProgressPercent,
  verificationRejectionDetail,
  verificationReviewDetail,
} from "./kyc";
import {
  adminApproveVerificationSchema,
  adminRejectVerificationSchema,
  verificationSubmitSchema,
} from "./validations";

describe("verification helpers", () => {
  it("clamps progress toward the Tier 1 threshold", () => {
    expect(verificationProgressPercent(0, 2_500_000_000)).toBe(0);
    expect(verificationProgressPercent(1_250_000_000, 2_500_000_000)).toBe(50);
    expect(verificationProgressPercent(2_000_000_000, 2_500_000_000)).toBe(80);
    expect(verificationProgressPercent(2_500_000_000, 2_500_000_000)).toBe(
      100,
    );
    expect(verificationProgressPercent(9_000_000_000, 2_500_000_000)).toBe(
      100,
    );
    expect(verificationProgressPercent(100, 0)).toBe(0);
    expect(verificationProgressPercent(Number.NaN, 100)).toBe(0);
  });

  it("only treats pending and manual review as active", () => {
    expect(isVerificationActiveStatus("pending")).toBe(true);
    expect(isVerificationActiveStatus("manual_review")).toBe(true);
    expect(isVerificationActiveStatus("verified")).toBe(false);
    expect(isVerificationActiveStatus("rejected")).toBe(false);
    expect(isVerificationActiveStatus(null)).toBe(false);
    expect(isVerificationActiveStatus(undefined)).toBe(false);
  });

  it("prefers the admin review reason over the provider failure reason", () => {
    expect(
      verificationRejectionDetail({
        failureReason: "no_record",
        reviewReason: "The document image was unreadable.",
      }),
    ).toBe("The document image was unreadable.");
    expect(
      verificationRejectionDetail({ failureReason: "details_mismatch" }),
    ).toBe(VERIFICATION_FAILURE_MESSAGES.details_mismatch);
    expect(verificationRejectionDetail({})).toBe(
      "The verification check did not succeed.",
    );
  });

  it("explains why a submission is under manual review", () => {
    expect(verificationReviewDetail({ failureReason: "id_restricted" })).toBe(
      VERIFICATION_FAILURE_MESSAGES.id_restricted,
    );
    expect(verificationReviewDetail({})).toBe(
      "Our team will review this submission.",
    );
  });

  it("exposes ID type options for the form selector", () => {
    expect(ID_TYPE_OPTIONS).toEqual([
      { name: "BVN", id: "BVN" },
      { name: "NIN", id: "NIN" },
    ]);
  });

  it("offers every admin verification status filter including all", () => {
    expect(ADMIN_VERIFICATION_STATUS_FILTERS).toEqual([
      "manual_review",
      "pending",
      "verified",
      "rejected",
      "all",
    ]);
  });

  it("builds review requests with the exact confirmation and reason rules", () => {
    expect(ADMIN_VERIFICATION_REVIEW_CONFIG.approve.confirmation).toBe(
      "APPROVE",
    );
    expect(ADMIN_VERIFICATION_REVIEW_CONFIG.reject.confirmation).toBe(
      "REJECT",
    );
    expect(
      buildAdminVerificationReviewRequest("approve", {
        confirmation: "APPROVE",
        reason: "  Looks good  ",
      }),
    ).toEqual({ confirmation: "APPROVE", reason: "Looks good" });
    expect(
      buildAdminVerificationReviewRequest("approve", {
        confirmation: "APPROVE",
        reason: "   ",
      }),
    ).toEqual({ confirmation: "APPROVE" });
    expect(
      buildAdminVerificationReviewRequest("reject", {
        confirmation: "REJECT",
        reason: "  Name did not match  ",
      }),
    ).toEqual({ confirmation: "REJECT", reason: "Name did not match" });
  });
});

describe("verification schemas", () => {
  const validSubmit = {
    idType: "BVN",
    idNumber: "12345678901",
    fullName: "Ada Obi",
    dateOfBirth: "1990-05-11",
  };

  it("accepts a valid submission and normalises whitespace", () => {
    const parsed = verificationSubmitSchema.parse({
      ...validSubmit,
      idNumber: " 12345678901 ",
      fullName: "  Ada Obi  ",
    });
    expect(parsed).toEqual({ ...validSubmit, fullName: "Ada Obi" });
    expect(
      verificationSubmitSchema.safeParse({ ...validSubmit, idType: "NIN" })
        .success,
    ).toBe(true);
  });

  it("rejects short or non-numeric IDs, bad names and future dates", () => {
    expect(
      verificationSubmitSchema.safeParse({ ...validSubmit, idNumber: "12345" })
        .success,
    ).toBe(false);
    expect(
      verificationSubmitSchema.safeParse({
        ...validSubmit,
        idNumber: "12345abc901",
      }).success,
    ).toBe(false);
    expect(
      verificationSubmitSchema.safeParse({ ...validSubmit, idType: "PASSPORT" })
        .success,
    ).toBe(false);
    expect(
      verificationSubmitSchema.safeParse({ ...validSubmit, fullName: "Al" })
        .success,
    ).toBe(false);
    expect(
      verificationSubmitSchema.safeParse({
        ...validSubmit,
        fullName: "a".repeat(121),
      }).success,
    ).toBe(false);
    expect(
      verificationSubmitSchema.safeParse({
        ...validSubmit,
        dateOfBirth: "2999-01-01",
      }).success,
    ).toBe(false);
    expect(
      verificationSubmitSchema.safeParse({
        ...validSubmit,
        dateOfBirth: "1990-02-31",
      }).success,
    ).toBe(false);
  });

  it("requires exact approvals and rejections with a bounded reason", () => {
    expect(
      adminApproveVerificationSchema.safeParse({
        reason: "",
        confirmation: "APPROVE",
      }).success,
    ).toBe(true);
    expect(
      adminApproveVerificationSchema.safeParse({
        reason: "Verified manually",
        confirmation: "APPROVE",
      }).success,
    ).toBe(true);
    expect(
      adminApproveVerificationSchema.safeParse({ confirmation: "approve" })
        .success,
    ).toBe(false);
    expect(
      adminRejectVerificationSchema.safeParse({
        reason: "   ",
        confirmation: "REJECT",
      }).success,
    ).toBe(false);
    expect(
      adminRejectVerificationSchema.safeParse({
        reason: "Name did not match",
        confirmation: "REJECT",
      }).success,
    ).toBe(true);
    expect(
      adminRejectVerificationSchema.safeParse({
        reason: "x".repeat(301),
        confirmation: "REJECT",
      }).success,
    ).toBe(false);
    expect(
      adminRejectVerificationSchema.safeParse({
        reason: "Name did not match",
        confirmation: "APPROVE",
      }).success,
    ).toBe(false);
  });
});
