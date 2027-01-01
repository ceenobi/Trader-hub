import type { BetaAgreementStatus } from "@/types";

export const BETA_AGREEMENT_REQUIRED_MESSAGE =
  "Review and accept the current Beta Agreement to continue.";

/**
 * The agreement endpoint is the gate's source of truth. While its status is
 * still loading or failed, callers cannot prove the gate is off, so submission
 * stays blocked; once disabled, existing behavior is unchanged.
 */
export const canSubmitWithBetaAgreement = (
  status: BetaAgreementStatus | undefined,
  accepted: boolean,
): boolean => {
  if (!status) return false;
  if (!status.enabled) return true;
  return accepted;
};

/** Only an active document contributes a version string to the request body. */
export const betaAgreementPayloadVersion = (
  status: BetaAgreementStatus | undefined,
): string | undefined => (status?.enabled ? status.version : undefined);

/**
 * Acceptance is bound to the exact version the user checked. If a refetch
 * replaces v1 with v2, a v1 acceptance is no longer valid and the checkbox
 * must be explicitly ticked again for the new text.
 */
export const isBetaAgreementAccepted = (
  status: BetaAgreementStatus | undefined,
  acceptedVersion: string | null,
): boolean =>
  status?.enabled === true &&
  acceptedVersion !== null &&
  acceptedVersion === status.version;
