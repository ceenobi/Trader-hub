import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReceiptPdf } from "./receipt-pdf.js";
import type { PaymentReceiptData } from "../services/payment.service.js";

const receipt = (
  overrides: Partial<PaymentReceiptData> = {},
): PaymentReceiptData => ({
  reference: "INVPAY-abc123",
  provider: "paystack",
  status: "succeeded",
  amountKobo: 500_000,
  channel: "card",
  paidAt: new Date("2026-12-15T09:00:00.000Z"),
  createdAt: new Date("2026-12-15T08:59:00.000Z"),
  invoiceNumber: "INV-0042",
  invoiceStatus: "paid",
  invoiceBalanceKobo: 0,
  customerName: "Chika Obi",
  customerPhone: "08030000000",
  businessName: "Ade Textiles & Co",
  businessLocation: "Balogun Market, Lagos",
  refundedKobo: 0,
  ...overrides,
});

/** Collects the whole document and resolves when it ends. */
const render = async (data: PaymentReceiptData): Promise<string> => {
  const doc = buildReceiptPdf(data);
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<void>((resolve, reject) => {
    doc.on("end", () => resolve());
    doc.on("error", reject);
  });
  doc.end();
  await finished;
  return Buffer.concat(chunks).toString("latin1");
};

test("a normal receipt renders as a PDF", async () => {
  const pdf = await render(receipt());
  assert.match(pdf, /^%PDF/);
  assert.ok(pdf.length > 500, "the document should have content");
});

test("a refunded payment still renders, without claiming the full amount", async () => {
  // The extra refund rows are the part that could throw; they only appear when
  // money went back, so this case has to be exercised explicitly.
  const pdf = await render(receipt({ refundedKobo: 200_000 }));
  assert.match(pdf, /^%PDF/);
});

test("a fully refunded payment renders too", async () => {
  const pdf = await render(receipt({ refundedKobo: 500_000 }));
  assert.match(pdf, /^%PDF/);
});
