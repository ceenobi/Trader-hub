import { formatKobo, toWhatsAppNumber } from "@/lib/utils";

/**
 * Pre-filled message the trader sends from their own WhatsApp. The customer
 * opens the statement link without an account or app.
 */
export const buildStatementShareMessage = (
  customer: {
    name: string;
    balanceKobo?: number;
    creditBalanceKobo?: number;
  },
  statementUrl: string,
): string => {
  const parts = [
    `Hello ${customer.name}, here is your statement of bills and balances.`,
  ];
  const owed = customer.balanceKobo ?? 0;
  parts.push(
    owed > 0
      ? `Outstanding: ${formatKobo(owed)}.`
      : "You have nothing outstanding right now.",
  );
  if ((customer.creditBalanceKobo ?? 0) > 0) {
    parts.push(`Credit on account: ${formatKobo(customer.creditBalanceKobo ?? 0)}.`);
  }
  parts.push(`View it here: ${statementUrl}`);
  return parts.join("\n");
};

export const buildStatementWhatsAppUrl = (
  phone: string,
  message: string,
): string =>
  `https://wa.me/${toWhatsAppNumber(phone)}?text=${encodeURIComponent(message)}`;
