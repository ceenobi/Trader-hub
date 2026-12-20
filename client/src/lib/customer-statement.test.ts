import { describe, expect, it } from "vitest";
import {
  buildStatementShareMessage,
  buildStatementWhatsAppUrl,
} from "./customer-statement";

const url = "https://api.ownashop.com/statement/c1/token-123";

describe("customer statement share helpers", () => {
  it("names the customer, the amount owed and the link", () => {
    const message = buildStatementShareMessage(
      { name: "Chika Obi", balanceKobo: 700_000 },
      url,
    );
    expect(message).toContain("Hello Chika Obi");
    expect(message).toContain("Outstanding:");
    expect(message).toContain("7,000");
    expect(message).toContain(url);
  });

  it("says nothing is outstanding when the balance is zero", () => {
    const message = buildStatementShareMessage(
      { name: "Chika Obi", balanceKobo: 0 },
      url,
    );
    expect(message).toContain("nothing outstanding");
    expect(message).not.toContain("Outstanding:");
  });

  it("mentions credit held on account", () => {
    const message = buildStatementShareMessage(
      { name: "Chika Obi", balanceKobo: 0, creditBalanceKobo: 50_000 },
      url,
    );
    expect(message).toContain("Credit on account: ₦500.");
  });

  it("opens the customer's WhatsApp chat with the encoded message", () => {
    const message = buildStatementShareMessage(
      { name: "Chika Obi", balanceKobo: 0 },
      url,
    );
    const whatsapp = buildStatementWhatsAppUrl("08030000000", message);
    expect(whatsapp.startsWith("https://wa.me/2348030000000?text=")).toBe(true);
    expect(whatsapp).toContain(encodeURIComponent("Hello Chika Obi"));
    expect(whatsapp).toContain(encodeURIComponent(url));

    // Numbers already in international form are left as they are.
    expect(buildStatementWhatsAppUrl("+234 803 000 0000", "hi")).toBe(
      "https://wa.me/2348030000000?text=hi",
    );
  });
});
