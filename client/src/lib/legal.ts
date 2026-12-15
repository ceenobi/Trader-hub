/**
 * The facts every legal page depends on.
 *
 * Kept in one place so a change of company name, registration number, or address
 * is not chased through three pages. Ownashop is moving from a business name to a
 * private limited liability company; until that registration completes,
 * `registeredName` and `rcNumber` stay empty and `/terms` renders as a draft that
 * says so, rather than printing a company that does not exist yet.
 */
export const LEGAL_ENTITY = {
  tradingName: "Ownashop",
  /** Filled in when the CAC incorporation completes. */
  registeredName: "",
  rcNumber: "",
  address: "1 Awoyokun Street, Onipanu, Lagos, Nigeria",
  governingLaw: "Federal Republic of Nigeria",
  courts: "Lagos State",
} as const;

/** Terms are only in force once the company behind them exists. */
export const isLegalEntityRegistered = (): boolean =>
  LEGAL_ENTITY.registeredName.length > 0 && LEGAL_ENTITY.rcNumber.length > 0;

/**
 * How the operator is described in a sentence, e.g. "Ownashop Ltd (RC 1234567)"
 * or, while registration is pending, just "Ownashop".
 */
export const legalEntityLabel = (): string =>
  isLegalEntityRegistered()
    ? `${LEGAL_ENTITY.registeredName} (RC ${LEGAL_ENTITY.rcNumber})`
    : LEGAL_ENTITY.tradingName;

export const LEGAL_LAST_UPDATED = "15 December 2026";
