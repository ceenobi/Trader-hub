import assert from "node:assert/strict";
import { test } from "node:test";
import { invoicePayAction } from "./invoice-page.js";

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
});
