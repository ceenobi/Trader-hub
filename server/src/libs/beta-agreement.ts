/**
 * Versioned beta agreement gate.
 *
 * The approved catalog is the single source of truth for the public document.
 * It ships empty: do not add draft or placeholder legal text here. Once counsel
 * approves a version, add its immutable entry, deploy with
 * `BETA_AGREEMENT_VERSION` unset, and only then enable the env var on staging
 * first. Accepted versions must never be edited; publish a new version instead.
 */
export type BetaAgreementSection = {
  heading: string;
  paragraphs: string[];
};

export type BetaAgreementDocument = {
  version: string;
  effectiveDate: string;
  title: string;
  sections: BetaAgreementSection[];
};

export type ActiveBetaAgreement =
  | { enabled: false }
  | ({ enabled: true } & BetaAgreementDocument);

export type BetaAgreementCatalog = Readonly<
  Record<string, BetaAgreementDocument>
>;

/** Approved, immutable documents. Deliberately empty until counsel signs off. */
export const BETA_AGREEMENT_DOCUMENTS: BetaAgreementCatalog = Object.freeze({});

export const BETA_AGREEMENT_REQUIRED_MESSAGE =
  "Review and accept the current Beta Agreement to continue.";

// Integration tests activate a fixture version without ever shipping fixture
// legal text in the production catalog. Non-test processes always use the
// frozen empty catalog above.
let activeCatalog: BetaAgreementCatalog = BETA_AGREEMENT_DOCUMENTS;

export const setBetaAgreementCatalogForTests = (
  documents: BetaAgreementCatalog | null,
): void => {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Beta agreement catalog overrides are test-only.");
  }
  activeCatalog = documents ?? BETA_AGREEMENT_DOCUMENTS;
};

/**
 * Resolves the configured gate. An unset/empty version disables the gate; a
 * non-empty version without an approved catalog entry is a configuration error
 * and must fail startup rather than silently disabling the gate.
 */
export const resolveBetaAgreement = (
  configuredVersion: string | undefined,
  documents: BetaAgreementCatalog = activeCatalog,
): ActiveBetaAgreement => {
  const version = (configuredVersion ?? "").trim();
  if (!version) return { enabled: false };

  const document = documents[version];
  if (!document) {
    throw new Error(
      `BETA_AGREEMENT_VERSION is set to "${version}" but no approved beta agreement document exists for that version.`,
    );
  }
  if (document.version !== version) {
    throw new Error(
      `Beta agreement catalog entry "${version}" has mismatched version "${document.version}".`,
    );
  }

  return { enabled: true, ...document };
};

export const betaAgreementEnabled = (
  configuredVersion: string | undefined,
  documents: BetaAgreementCatalog = activeCatalog,
): boolean => resolveBetaAgreement(configuredVersion, documents).enabled;

/** Exact version match when active; always accepted while the gate is off. */
export const acceptsActiveVersion = (
  active: ActiveBetaAgreement,
  submittedVersion: string | undefined,
): boolean => {
  if (!active.enabled) return true;
  return (submittedVersion ?? "").trim() === active.version;
};
