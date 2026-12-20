import {
  contactBlock,
  escapeHtml,
  formatDate,
  formatNaira,
  publicPageLayout,
} from "./public-page.js";

const statementStyles = `<style>
  .bill-right { text-align: right; white-space: nowrap; }
  .bill-right .meta { margin-top: 2px; }
</style>`;

export type PublicStatementBill = {
  number: string;
  status: string;
  totalKobo: number;
  amountPaidKobo: number;
  balanceKobo: number;
  dueDate: Date | null;
  createdAt: Date;
  /** Recomputed public bill link token for open bills; null when settled. */
  payToken: string | null;
};

export type PublicStatementData = {
  customerName: string;
  business: {
    name: string;
    location: string;
    address: string;
    phone: string | null;
    logoUrl: string | null;
  };
  creditBalanceKobo: number;
  asOf: Date;
  summary: {
    totalBills: number;
    listedBills: number;
    billedKobo: number;
    paidKobo: number;
    outstandingKobo: number;
  };
  bills: PublicStatementBill[];
};

const isOpen = (status: string): boolean =>
  status === "sent" || status === "partial";

const billChip = (
  bill: PublicStatementBill,
  asOf: Date,
): { label: string; className: string } => {
  if (bill.status === "paid") return { label: "Paid", className: "chip" };
  const overdue =
    Boolean(bill.dueDate) && new Date(bill.dueDate as Date) < asOf;
  if (overdue) return { label: "Overdue", className: "chip overdue" };
  if (bill.status === "partial") {
    return { label: "Part paid", className: "chip partial" };
  }
  return { label: "Awaiting payment", className: "chip" };
};

export const renderStatementPage = (statement: PublicStatementData): string => {
  const bills = statement.bills
    .map((bill) => {
      const chip = billChip(bill, statement.asOf);
      const settled = bill.status === "paid" || bill.balanceKobo <= 0;
      const main = settled ? bill.totalKobo : bill.balanceKobo;
      const sub = settled
        ? "paid in full"
        : bill.amountPaidKobo > 0
          ? `paid ${formatNaira(bill.amountPaidKobo)} of ${formatNaira(bill.totalKobo)}`
          : `of ${formatNaira(bill.totalKobo)}`;
      const meta = [
        formatDate(bill.createdAt),
        bill.dueDate ? `due ${formatDate(bill.dueDate)}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      const payLink =
        bill.payToken && isOpen(bill.status)
          ? `<a class="view-link" aria-label="View bill ${escapeHtml(bill.number)}" href="/pay/${encodeURIComponent(bill.payToken)}">View bill</a>`
          : "";
      return `<li class="item bill">
        <div>
          <div class="name">${escapeHtml(bill.number)}</div>
          <div class="meta">${escapeHtml(meta)}</div>
          <span class="${chip.className}" style="margin-top:6px;">${chip.label}</span>
          ${payLink}
        </div>
        <div class="bill-right">
          <div class="amount">${formatNaira(main)}</div>
          <div class="meta">${escapeHtml(sub)}</div>
        </div>
      </li>`;
    })
    .join("");

  const moreNote =
    statement.summary.totalBills > statement.summary.listedBills
      ? `<p class="muted">Showing the ${statement.summary.listedBills} most recent bills. Ask the trader for older ones.</p>`
      : "";

  return publicPageLayout(
    `Statement for ${statement.customerName}`,
    `<main class="card">
      <div class="head">
        ${
          statement.business.logoUrl
            ? `<img alt="" class="logo" height="40" src="${escapeHtml(statement.business.logoUrl)}" />`
            : ""
        }
        <h1 class="brand">${escapeHtml(statement.business.name)}</h1>
        <p class="muted">${escapeHtml(
          [statement.business.location, statement.business.address]
            .filter(Boolean)
            .join(" · "),
        )}</p>
        <span class="chip">Statement</span>
      </div>
      <div class="body">
        <h2>${escapeHtml(statement.customerName)}</h2>
        <p class="muted">As of ${formatDate(statement.asOf)}</p>

        <div class="sum">
          <div class="row"><span>Bills</span><span>${statement.summary.totalBills}</span></div>
          <div class="row"><span>Total billed</span><span>${formatNaira(statement.summary.billedKobo)}</span></div>
          <div class="row"><span>Paid</span><span>${formatNaira(statement.summary.paidKobo)}</span></div>
        </div>

        <div class="balance">
          <span>Outstanding</span>
          <strong>${formatNaira(statement.summary.outstandingKobo)}</strong>
        </div>

        ${
          statement.creditBalanceKobo > 0
            ? `<div class="paid">Credit on your account: ${formatNaira(statement.creditBalanceKobo)}</div>`
            : ""
        }

        ${
          statement.bills.length === 0
            ? `<p class="muted" style="margin-top:16px;">No bills have been issued yet.</p>`
            : `<ul class="items">${bills}</ul>`
        }

        ${moreNote}

        ${contactBlock(statement.business.phone)}
      </div>
    </main>`,
    statementStyles,
    `Billed by ${escapeHtml(statement.business.name)} · Powered by Ownashop`,
  );
};

export const renderStatementNotFound = (): string =>
  publicPageLayout(
    "Statement not found",
    `<main class="card"><div class="body">
      <h2>This statement link is not valid</h2>
      <p class="muted">It may have been replaced. Ask the trader for a new link.</p>
    </div></main>`,
  );
