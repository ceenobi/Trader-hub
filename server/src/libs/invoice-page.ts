import {
  contactBlock,
  escapeHtml,
  formatDate,
  formatNaira,
  publicPageLayout,
} from "./public-page.js";

type PublicInvoiceData = {
  number: string;
  status: string;
  payable: boolean;
  onlinePaymentEnabled: boolean;
  business: {
    name: string;
    location: string;
    address: string;
    phone: string | null;
    logoUrl: string | null;
    bankAccount: {
      bankName: string;
      accountNumber: string;
      accountName: string;
    } | null;
  };
  customerName: string;
  items: Array<{
    name: string;
    variantKey: string | null;
    quantity: number;
    unitPriceKobo: number;
    lineTotalKobo: number;
  }>;
  subtotalKobo: number;
  carriedBalanceKobo: number;
  carriedOutKobo: number;
  discountKobo: number;
  totalKobo: number;
  amountPaidKobo: number;
  balanceKobo: number;
  note: string | null;
  dueDate: Date | null;
  createdAt: Date;
  hasPendingPayment: boolean;
  lastPayment: {
    amountKobo: number;
    paidAt: Date | null;
    reference: string;
    provider: string;
  } | null;
};

const statusChip = (status: string): string => {
  const label =
    status === "paid"
      ? "Paid"
      : status === "partial"
        ? "Part paid"
        : status === "carried"
          ? "Carried forward"
          : status === "void"
            ? "Cancelled"
            : "Awaiting payment";
  const className =
    status === "partial"
      ? "chip partial"
      : status === "carried"
        ? "chip carried"
        : status === "void"
          ? "chip void"
          : "chip";
  return `<span class="${className}">${label}</span>`;
};

export type InvoicePayAction =
  | "paid"
  | "void"
  | "carried"
  | "online"
  | "transfer"
  | "closed";

/**
 * Which payment option the public bill offers. Online checkout needs the
 * trader's settlement subaccount; a saved bank account is enough for a
 * transfer, but nothing is offered when neither exists.
 */
export const invoicePayAction = (invoice: {
  status: string;
  payable: boolean;
  onlinePaymentEnabled: boolean;
  hasBankAccount: boolean;
}): InvoicePayAction => {
  if (invoice.status === "paid") return "paid";
  if (invoice.status === "void") return "void";
  if (invoice.status === "carried") return "carried";
  if (!invoice.payable) return "closed";
  if (invoice.onlinePaymentEnabled) return "online";
  return invoice.hasBankAccount ? "transfer" : "closed";
};

export const renderInvoicePage = (
  invoice: PublicInvoiceData,
  token: string,
): string => {
  const items = invoice.items
    .map(
      (item) => `<li class="item">
        <div>
          <div class="name">${escapeHtml(item.name)}</div>
          <div class="meta">${item.variantKey ? `${escapeHtml(item.variantKey)} · ` : ""}${item.quantity} × ${formatNaira(item.unitPriceKobo)}</div>
        </div>
        <div class="amount">${formatNaira(item.lineTotalKobo)}</div>
      </li>`,
    )
    .join("");

  const summaryRows = [
    `<div class="row"><span>Subtotal</span><span>${formatNaira(invoice.subtotalKobo)}</span></div>`,
    invoice.discountKobo > 0
      ? `<div class="row"><span>Discount</span><span>-${formatNaira(invoice.discountKobo)}</span></div>`
      : "",
    invoice.carriedBalanceKobo > 0
      ? `<div class="row"><span>Previous balance</span><span>${formatNaira(invoice.carriedBalanceKobo)}</span></div>`
      : "",
    `<div class="row total"><span>Total</span><span>${formatNaira(invoice.totalKobo)}</span></div>`,
    invoice.amountPaidKobo > 0
      ? `<div class="row"><span>Paid</span><span>${formatNaira(invoice.amountPaidKobo)}</span></div>`
      : "",
    invoice.carriedOutKobo > 0
      ? `<div class="row"><span>Carried forward</span><span>${formatNaira(invoice.carriedOutKobo)}</span></div>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  const payAction = invoicePayAction({
    status: invoice.status,
    payable: invoice.payable,
    onlinePaymentEnabled: invoice.onlinePaymentEnabled,
    hasBankAccount: Boolean(invoice.business.bankAccount),
  });
  const action =
    payAction === "paid"
      ? `<div class="paid">Paid in full. Thank you!</div>`
      : payAction === "carried"
        ? `<div class="notice">This bill's balance was added to a newer bill. Ask the trader for the latest bill.</div>`
        : payAction === "void"
        ? `<div class="notice">This bill has been cancelled by the trader. Contact them if you have questions.</div>`
        : payAction === "online"
          ? `<form method="post" action="/pay/${encodeURIComponent(token)}/pay">
              <button class="btn" type="submit">Pay ${formatNaira(invoice.balanceKobo)}</button>
            </form>
            ${
              invoice.hasPendingPayment
                ? `<div class="notice">A payment for this bill is being confirmed. This page updates when it lands.</div>`
                : ""
            }
            <div class="notice">Pay only through the checkout opened by this page. Ownashop confirms transfers automatically, so no screenshot is needed.</div>`
          : payAction === "transfer"
            ? `<div class="notice">Transfer ${formatNaira(invoice.balanceKobo)} to the account below and keep your receipt. The trader confirms it in Ownashop.</div>`
            : `<div class="notice">This bill is not open for payment right now.</div>`;

  const bank = invoice.business.bankAccount;
  const transferBlock =
    invoice.payable && bank
      ? `<div class="transfer">
          <div class="row"><span>Bank</span><span class="value">${escapeHtml(bank.bankName)}</span></div>
          <div class="row"><span>Account number</span><span class="value">${escapeHtml(bank.accountNumber)}</span></div>
          <div class="row"><span>Account name</span><span class="value">${escapeHtml(bank.accountName)}</span></div>
          <div class="row"><span>Amount</span><span class="value">${formatNaira(invoice.balanceKobo)}</span></div>
          <div class="row"><span>Reference</span><span class="value">${escapeHtml(invoice.number)}</span></div>
          <p class="muted" style="margin:8px 0 0;">Or transfer to this account and use the invoice number as the reference.</p>
        </div>`
      : "";

  const receipt = invoice.lastPayment    ? `<div class="receipt">
        <div class="row"><span>Last payment</span><span>${formatNaira(invoice.lastPayment.amountKobo)}</span></div>
        ${
          invoice.lastPayment.paidAt
            ? `<div class="row"><span>Date</span><span>${formatDate(invoice.lastPayment.paidAt)}</span></div>`
            : ""
        }
        <div class="row"><span>Reference</span><span class="ref">${escapeHtml(invoice.lastPayment.reference)}</span></div>
        <p class="muted" style="margin:8px 0 0;">Keep this page as your receipt - print it to save a copy.</p>
      </div>`
    : "";

  return publicPageLayout(
    `Invoice ${invoice.number}`,
    `<main class="card">
      <div class="head">
        ${
          invoice.business.logoUrl
            ? `<img alt="" class="logo" height="40" src="${escapeHtml(invoice.business.logoUrl)}" />`
            : ""
        }
        <h1 class="brand">${escapeHtml(invoice.business.name)}</h1>
        <p class="muted">${escapeHtml(
          [invoice.business.location, invoice.business.address]
            .filter(Boolean)
            .join(" · "),
        )}</p>
        ${statusChip(invoice.status)}
      </div>
      <div class="body">
        <h2>Invoice ${escapeHtml(invoice.number)}</h2>
        <p class="muted">For ${escapeHtml(invoice.customerName)} · ${formatDate(
          invoice.createdAt,
        )}${invoice.dueDate ? ` · due ${formatDate(invoice.dueDate)}` : ""}</p>

        <ul class="items">${items}</ul>

        <div class="sum">${summaryRows}</div>

        <div class="balance">
          <span>Balance</span>
          <strong>${formatNaira(invoice.balanceKobo)}</strong>
        </div>

        ${receipt}

        ${invoice.note ? `<div class="notice">${escapeHtml(invoice.note)}</div>` : ""}

        ${transferBlock}

        ${action}
        ${contactBlock(invoice.business.phone)}
      </div>
    </main>`,
    "",
    `Billed by ${escapeHtml(invoice.business.name)} · Powered by Ownashop`,
  );
};

export const renderInvoiceNotFound = (): string =>
  publicPageLayout(
    "Bill not found",
    `<main class="card"><div class="body">
      <h2>This bill link is not valid</h2>
      <p class="muted">It may have been cancelled or replaced. Ask the trader for a new link.</p>
    </div></main>`,
  );

export const renderInvoiceError = (message: string): string =>
  publicPageLayout(
    "Something went wrong",
    `<main class="card"><div class="body">
      <h2>We could not continue</h2>
      <p class="muted">${escapeHtml(message)}</p>
    </div></main>`,
  );

/**
 * Hand off to the provider checkout with a normal navigation. A redirect from
 * the form POST would be checked against the page's `form-action` CSP and
 * blocked, so the customer follows a link (with a meta refresh for convenience).
 */
export const renderCheckoutRedirect = (
  authorizationUrl: string,
  amountKobo: number,
): string => {
  const url = escapeHtml(authorizationUrl);
  return publicPageLayout(
    "Continue to payment",
    `<main class="card"><div class="body">
      <h2>Continue to payment</h2>
      <p class="muted">You are paying ${formatNaira(amountKobo)}. The secure checkout opens next.</p>
      <a class="btn" href="${url}">Continue to payment</a>
      <p class="muted" style="margin-top:12px;">If nothing opens, use the button above. Paystack handles the card or transfer.</p>
    </div></main>`,
    `<meta http-equiv="refresh" content="0;url=${url}" />`,
  );
};
