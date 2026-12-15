import PDFDocument from "pdfkit";
import { formatNairaFromKobo } from "./payment-metrics.js";
import type { PaymentReceiptData } from "../services/payment.service.js";

/** A5 receipt: business header, payment facts, and a footer. */
export const buildReceiptPdf = (
  data: PaymentReceiptData,
): PDFKit.PDFDocument => {
  const doc = new PDFDocument({
    size: "A5",
    margins: { top: 36, bottom: 36, left: 40, right: 40 },
    info: {
      Title: `Receipt ${data.reference}`,
      Author: data.businessName,
    },
  });

  doc
    .font("Helvetica-Bold")
    .fontSize(16)
    .fillColor("#124a31")
    .text(data.businessName);
  if (data.businessLocation) {
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#727e79")
      .text(data.businessLocation);
  }

  doc.moveDown(0.8);
  doc
    .fillColor("#1f2a24")
    .font("Helvetica-Bold")
    .fontSize(13)
    .text("Payment receipt");
  doc.moveDown(0.6);

  const rows: Array<[string, string]> = [
    ["Reference", data.reference],
    ["Invoice", data.invoiceNumber],
    ["Customer", data.customerName],
    ...(data.customerPhone
      ? ([["Phone", data.customerPhone]] as Array<[string, string]>)
      : []),
    ["Amount paid", formatNairaFromKobo(data.amountKobo)],
    // A receipt that still claims the full amount after money went back would
    // be wrong; the customer and the trader both rely on this line.
    ...(data.refundedKobo > 0
      ? ([
          ["Refunded", `-${formatNairaFromKobo(data.refundedKobo)}`],
          [
            "Net received",
            formatNairaFromKobo(data.amountKobo - data.refundedKobo),
          ],
        ] as Array<[string, string]>)
      : []),
    ["Method", data.provider],
    ["Status", data.status],
    ["Date", (data.paidAt ?? data.createdAt).toLocaleString("en-NG")],
    ["Invoice balance", formatNairaFromKobo(data.invoiceBalanceKobo)],
  ];

  for (const [label, value] of rows) {
    const y = doc.y;
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#727e79")
      .text(label, 40, y, { width: 110 });
    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .fillColor("#1f2a24")
      .text(value, 150, y, { width: 240 });
    doc.moveDown(0.5);
  }

  doc.moveDown(1);
  doc
    .font("Helvetica")
    .fontSize(8)
    .fillColor("#727e79")
    .text(
      `${data.businessName} · Billed via Ownashop. Keep this receipt for your records.`,
      { width: 335 },
    );

  return doc;
};
