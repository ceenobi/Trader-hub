import { describe, expect, it } from "vitest";
import {
  LEGAL_ENTITY,
  LEGAL_LAST_UPDATED,
  isLegalEntityRegistered,
  legalEntityLabel,
} from "./legal";

describe("legal entity details", () => {
  it("keeps registration blank until the company exists", () => {
    expect(LEGAL_ENTITY.tradingName).toBe("Ownashop");
    expect(isLegalEntityRegistered()).toBe(false);
    expect(legalEntityLabel()).toBe("Ownashop");
  });

  it("publishes the trading address and governing law", () => {
    expect(LEGAL_ENTITY.address).toContain("Lagos");
    expect(LEGAL_ENTITY.governingLaw).toBe("Federal Republic of Nigeria");
    expect(LEGAL_ENTITY.courts).toBe("Lagos State");
    expect(LEGAL_LAST_UPDATED.length).toBeGreaterThan(0);
  });
});
