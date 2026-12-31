import assert from "node:assert/strict";
import { test } from "node:test";
import { invoicePayAction, renderInvoicePage } from "./invoice-page.js";

test("the public bill offers the safest payment option it actually supports", () => {
  const base = {
    status: "sent",
    payable: true,
    onlinePaymentEnabled: true,
    hasBankAccount: true,
  };

  // Online checkout wins when the trader has a settlement subaccount.
  assert.equal(invoicePayAction(base), "online");

  // Without it, fall back to bank-transfer instructions.
  assert.equal(
    invoicePayAction({ ...base, onlinePaymentEnabled: false }),
    "transfer",
  );

  // Never offer a payment path when there is nowhere for the money to go.
  assert.equal(
    invoicePayAction({
      ...base,
      onlinePaymentEnabled: false,
      hasBankAccount: false,
    }),
    "closed",
  );
  assert.equal(invoicePayAction({ ...base, payable: false }), "closed");

  // Settled or cancelled bills show their state, not a pay option.
  assert.equal(
    invoicePayAction({ ...base, status: "paid", payable: false }),
    "paid",
  );
  assert.equal(
    invoicePayAction({ ...base, status: "void", payable: false }),
    "void",
  );
  assert.equal(
    invoicePayAction({ ...base, status: "carried", payable: false }),
    "carried",
  );
});

/**
 * The seller on a customer's bill has to be the trader, not the platform: the
 * customer is buying from them, and the bill is what a dispute or a complaint
 * gets judged against.
 */
test("the public bill names the trader as the seller", () => {
  const html = renderInvoicePage(
    {
      number: "INV-0042",
      status: "sent",
      payable: true,
      onlinePaymentEnabled: false,
      business: {
        name: "Ade Textiles & Co",
        location: "Balogun Market, Lagos",
        address: "12 Balogun Street, Lagos",
        phone: "08030000000",
        logoUrl: null,
        bankAccount: null,
      },
      customerName: "Chika Obi",
      items: [
        {
          name: "Ankara 6 yards",
          variantKey: "Blue",
          quantity: 2,
          unitPriceKobo: 250_000,
          lineTotalKobo: 500_000,
        },
      ],
      subtotalKobo: 500_000,
      carriedBalanceKobo: 0,
      carriedOutKobo: 0,
      discountKobo: 0,
      totalKobo: 500_000,
      amountPaidKobo: 0,
      balanceKobo: 500_000,
      note: null,
      dueDate: null,
      createdAt: new Date("2026-12-15T09:00:00.000Z"),
      hasPendingPayment: false,
      lastPayment: null,
    },
    "token-123",
  );

  assert.match(html, /Billed by Ade Textiles &amp; Co/);
  assert.match(html, /Powered by Ownashop/);
});

test("carried bills close the pay option and newer bills show the previous balance", () => {
  const base = {
    payable: false,
    onlinePaymentEnabled: true,
    business: {
      name: "Ade Textiles & Co",
      location: "Balogun Market, Lagos",
      address: "12 Balogun Street, Lagos",
      phone: "08030000000",
      logoUrl: null,
      bankAccount: null,
    },
    customerName: "Chika Obi",
    items: [
      {
        name: "Ankara 6 yards",
        variantKey: null,
        quantity: 1,
        unitPriceKobo: 500_000,
        lineTotalKobo: 500_000,
      },
    ],
    subtotalKobo: 500_000,
    carriedBalanceKobo: 0,
    carriedOutKobo: 0,
    discountKobo: 0,
    totalKobo: 500_000,
    amountPaidKobo: 0,
    balanceKobo: 0,
    note: null,
    dueDate: null,
    createdAt: new Date("2026-12-15T09:00:00.000Z"),
    hasPendingPayment: false,
    lastPayment: null,
  };

  const carriedHtml = renderInvoicePage(
    {
      ...base,
      number: "INV-0001",
      status: "carried",
      carriedOutKobo: 500_000,
    },
    "old-token",
  );
  assert.match(carriedHtml, /Carried forward/);
  assert.match(carriedHtml, /added to a newer bill/);
  assert.doesNotMatch(carriedHtml, /\/pay\/old-token\/pay/);

  const combinedHtml = renderInvoicePage(
    {
      ...base,
      number: "INV-0002",
      status: "sent",
      payable: true,
      subtotalKobo: 200_000,
      carriedBalanceKobo: 500_000,
      totalKobo: 700_000,
      balanceKobo: 700_000,
    },
    "new-token",
  );
  assert.match(combinedHtml, /Previous balance/);
  assert.match(combinedHtml, /Pay ₦7,000/);
});

test("a capped or paused bill falls back to bank transfer instructions", () => {
  const html = renderInvoicePage(
    {
      number: "INV-0100",
      status: "sent",
      payable: true,
      onlinePaymentEnabled: false,
      business: {
        name: "Ade Textiles & Co",
        location: "Balogun Market, Lagos",
        address: "12 Balogun Street, Lagos",
        phone: "08030000000",
        logoUrl: null,
        bankAccount: {
          bankName: "Test Bank",
          accountNumber: "0123456789",
          accountName: "Ade Textiles & Co",
        },
      },
      customerName: "Chika Obi",
      items: [
        {
          name: "Ankara 6 yards",
          variantKey: null,
          quantity: 1,
          unitPriceKobo: 500_000,
          lineTotalKobo: 500_000,
        },
      ],
      subtotalKobo: 500_000,
      carriedBalanceKobo: 0,
      carriedOutKobo: 0,
      discountKobo: 0,
      totalKobo: 500_000,
      amountPaidKobo: 0,
      balanceKobo: 500_000,
      note: null,
      dueDate: null,
      createdAt: new Date("2026-12-15T09:00:00.000Z"),
      hasPendingPayment: false,
      lastPayment: null,
    },
    "capped-token",
  );

  assert.match(
    html,
    /Transfer ₦5,000 to the account below and keep your receipt/,
  );
  assert.match(html, /Test Bank/);
  assert.match(html, /0123456789/);
  assert.doesNotMatch(html, /\/pay\/capped-token\/pay/);
});
