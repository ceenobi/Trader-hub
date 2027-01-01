import { describe, expect, it } from "vitest";
import {
  betaAgreementPayloadVersion,
  canSubmitWithBetaAgreement,
  isBetaAgreementAccepted,
} from "./beta-agreement";
import type { BetaAgreementStatus } from "@/types";

const active: BetaAgreementStatus = {
  enabled: true,
  version: "fixture-v1",
  effectiveDate: "2027-01-01",
  title: "Fixture Beta Agreement",
  sections: [{ heading: "Test", paragraphs: ["Fixture text only."] }],
};
const disabled: BetaAgreementStatus = { enabled: false };

describe("beta agreement consent helpers", () => {
  it("blocks submission while status is loading or failed", () => {
    expect(canSubmitWithBetaAgreement(undefined, false)).toBe(false);
    expect(canSubmitWithBetaAgreement(undefined, true)).toBe(false);
  });

  it("does not block when the gate is disabled", () => {
    expect(canSubmitWithBetaAgreement(disabled, false)).toBe(true);
    expect(canSubmitWithBetaAgreement(disabled, true)).toBe(true);
  });

  it("requires acceptance while the gate is active", () => {
    expect(canSubmitWithBetaAgreement(active, false)).toBe(false);
    expect(canSubmitWithBetaAgreement(active, true)).toBe(true);
  });

  it("sends the version only when an approved document is active", () => {
    expect(betaAgreementPayloadVersion(undefined)).toBeUndefined();
    expect(betaAgreementPayloadVersion(disabled)).toBeUndefined();
    expect(betaAgreementPayloadVersion(active)).toBe("fixture-v1");
  });

  it("invalidates acceptance when the active version changes", () => {
    const refreshed: BetaAgreementStatus = {
      ...active,
      version: "fixture-v2",
    };
    expect(isBetaAgreementAccepted(active, "fixture-v1")).toBe(true);
    expect(isBetaAgreementAccepted(refreshed, "fixture-v1")).toBe(false);
    expect(isBetaAgreementAccepted(active, null)).toBe(false);
    expect(isBetaAgreementAccepted(disabled, "fixture-v1")).toBe(false);
    expect(isBetaAgreementAccepted(undefined, "fixture-v1")).toBe(false);
  });
});
