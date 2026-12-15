const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const formatNaira = (kobo: number): string =>
  `₦${(kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

const formatDate = (value: string | Date): string =>
  new Date(value).toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

const layout = (
  title: string,
  content: string,
  headExtra = "",
  footNote = "Powered by Ownashop · Trade with ease",
): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
${headExtra}
<title>${escapeHtml(title)} | Ownashop</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 24px 16px;
    background: #f7f9f7; color: #1f2a24;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    line-height: 1.5;
  }
  .card {
    max-width: 520px; margin: 0 auto; background: #fff;
    border: 1px solid #dce4df; border-radius: 20px; overflow: hidden;
  }
  .head { padding: 20px 20px 0; }
  .logo {
    display: block; height: 40px; width: auto; max-width: 160px;
    object-fit: contain; margin-bottom: 10px; border-radius: 8px;
  }
  .brand { font-size: 18px; font-weight: 700; margin: 0; }
  .muted { color: #727e79; font-size: 13px; margin: 4px 0 0; }
  .chip {
    display: inline-block; margin-top: 12px; padding: 4px 12px;
    border-radius: 999px; font-size: 12px; font-weight: 600;
    background: #e8f4ec; color: #167344;
  }
  .chip.partial { background: #fff0e3; color: #b34b00; }
  .chip.void { background: #fde9e8; color: #a52b23; }
  .body { padding: 16px 20px 20px; }
  .items { margin: 8px 0 0; padding: 0; list-style: none; }
  .item {
    display: flex; justify-content: space-between; gap: 12px;
    padding: 10px 0; border-bottom: 1px solid #eef2ef; font-size: 14px;
  }
  .item:last-child { border-bottom: 0; }
  .item .name { font-weight: 600; }
  .item .meta { color: #727e79; font-size: 12px; }
  .item .amount { white-space: nowrap; font-weight: 600; }
  .sum { margin-top: 12px; border-top: 1px dashed #dce4df; padding-top: 12px; }
  .row {
    display: flex; justify-content: space-between; gap: 12px;
    font-size: 14px; padding: 4px 0;
  }
  .row.total { font-size: 16px; font-weight: 700; padding-top: 8px; }
  .balance {
    margin-top: 14px; padding: 14px 16px; border-radius: 14px;
    background: #124a31; color: #fff;
  }
  .balance span { display: block; font-size: 12px; opacity: 0.75; }
  .balance strong { font-size: 24px; }
  .btn {
    display: block; width: 100%; margin-top: 16px; padding: 14px 18px;
    border: 0; border-radius: 999px; background: #2e8b57; color: #fff;
    font-size: 15px; font-weight: 600; text-align: center; text-decoration: none;
    cursor: pointer;
  }
  .btn.secondary {
    margin-top: 10px; background: #fff; color: #2e8b57;
    border: 1px solid #2e8b57;
  }
  .notice {
    margin-top: 14px; padding: 12px 14px; border-radius: 12px;
    background: #f8f1e8; color: #74431d; font-size: 13px;
  }
  .paid {
    margin-top: 16px; padding: 14px 16px; border-radius: 14px;
    background: #e7f6ec; color: #167344; font-size: 14px; font-weight: 600;
  }
  .foot {
    max-width: 520px; margin: 16px auto 0; text-align: center;
    color: #727e79; font-size: 12px;
  }
  .foot a { color: #2e8b57; }
  h2 { font-size: 15px; margin: 0 0 4px; }
  .receipt {
    margin-top: 14px; padding: 12px 14px; border: 1px dashed #dce4df;
    border-radius: 14px; font-size: 13px;
  }
  .receipt .row { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; }
  .receipt .ref { overflow-wrap: anywhere; text-align: right; }
  .transfer {
    margin-top: 14px; padding: 12px 14px; border: 1px solid #dce4df;
    border-radius: 14px; font-size: 13px;
  }
  .transfer .row { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; }
  .transfer .value { font-weight: 600; overflow-wrap: anywhere; text-align: right; }
  @media (prefers-color-scheme: dark) {
    :root { color-scheme: dark; }
    body { background: #101612; color: #e9eeea; }
    .card { background: #161e19; border-color: #2b3830; }
    .muted, .item .meta, .foot { color: #9dab9f; }
    .item { border-bottom-color: #232e27; }
    .sum { border-top-color: #2b3830; }
    .chip { background: #122b1d; color: #5cc98f; }
    .chip.partial { background: #2c1f12; color: #e89a52; }
    .chip.void { background: #2c1513; color: #e8837a; }
    .btn.secondary { background: transparent; color: #7cc79d; border-color: #3d5a49; }
    .notice { background: #2a2118; color: #e3c7a8; }
    .paid { background: #122b1d; color: #5cc98f; }
    .receipt, .transfer { border-color: #2b3830; }
    .foot a { color: #7cc79d; }
  }
  @media print {
    :root { color-scheme: light; }
    body { background: #fff; color: #1f2a24; padding: 0; }
    .card { border: 0; background: #fff; }
    .chip { background: #e8f4ec; color: #167344; }
    .chip.partial { background: #fff0e3; color: #b34b00; }
    .chip.void { background: #fde9e8; color: #a52b23; }
    .notice { background: #f8f1e8; color: #74431d; }
    .paid { background: #e7f6ec; color: #167344; }
    .btn, form, .foot { display: none !important; }
  }
</style>
</head>
<body>
  ${content}
  <p class="foot">${footNote}</p>
</body>
</html>`;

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
        : status === "void"
          ? "Cancelled"
          : "Awaiting payment";
  const className =
    status === "partial" ? "chip partial" : status === "void" ? "chip void" : "chip";
  return `<span class="${className}">${label}</span>`;
};

export type InvoicePayAction =
  | "paid"
  | "void"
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
  if (!invoice.payable) return "closed";
  if (invoice.onlinePaymentEnabled) return "online";
  return invoice.hasBankAccount ? "transfer" : "closed";
};

const contactBlock = (phone: string | null): string => {
  if (!phone) return "";
  const whatsapp = phone.replace(/\D/g, "").replace(/^0/, "234");
  return `<a class="btn secondary" href="https://wa.me/${whatsapp}" rel="noreferrer" target="_blank">Message the trader on WhatsApp</a>`;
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

  return layout(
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
  layout(
    "Bill not found",
    `<main class="card"><div class="body">
      <h2>This bill link is not valid</h2>
      <p class="muted">It may have been cancelled or replaced. Ask the trader for a new link.</p>
    </div></main>`,
  );

export const renderInvoiceError = (message: string): string =>
  layout(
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
  return layout(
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
