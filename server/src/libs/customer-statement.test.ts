import assert from "node:assert/strict";
import { test } from "node:test";
import {
  renderStatementNotFound,
  renderStatementPage,
  type PublicStatementData,
} from "./customer-statement.js";
import {
  createStatementToken,
  customerStatementUrl,
  statementTokenMatches,
} from "./customer-statement-token.js";

const baseStatement = (): PublicStatementData => ({
  customerName: "Chika Obi",
  business: {
    name: "Ade Textiles & Co",
    location: "Balogun Market",
    address: "12 Balogun Street, Lagos",
    phone: "08030000000",
    logoUrl: null,
  },
  creditBalanceKobo: 0,
  asOf: new Date("2026-12-20T10:00:00.000Z"),
  summary: {
    totalBills: 3,
    listedBills: 3,
    billedKobo: 1_600_000,
    paidKobo: 900_000,
    outstandingKobo: 700_000,
  },
  bills: [
    {
      number: "INV-0003",
      status: "sent",
      totalKobo: 200_000,
      carriedBalanceKobo: 0,
      carriedOutKobo: 0,
      amountPaidKobo: 0,
      balanceKobo: 200_000,
      dueDate: null,
      createdAt: new Date("2026-12-10T09:00:00.000Z"),
      payToken: "open-token",
    },
    {
      number: "INV-0002",
      status: "partial",
      totalKobo: 900_000,
      carriedBalanceKobo: 0,
      carriedOutKobo: 0,
      amountPaidKobo: 400_000,
      balanceKobo: 500_000,
      dueDate: new Date("2026-12-15T09:00:00.000Z"),
      createdAt: new Date("2026-12-05T09:00:00.000Z"),
      payToken: "partial-token",
    },
    {
      number: "INV-0001",
      status: "paid",
      totalKobo: 500_000,
      carriedBalanceKobo: 0,
      carriedOutKobo: 0,
      amountPaidKobo: 500_000,
      balanceKobo: 0,
      dueDate: null,
      createdAt: new Date("2026-12-01T09:00:00.000Z"),
      payToken: null,
    },
  ],
});

test("statement tokens only validate for the current customer and version", () => {
  const customerId = "64b7f0c2a1b2c3d4e5f60718";
  const token = createStatementToken(customerId, 0);

  assert.equal(statementTokenMatches(customerId, 0, token), true);
  // A bumped version revokes old links.
  assert.equal(statementTokenMatches(customerId, 1, token), false);
  // Another customer's id does not accept this token.
  assert.equal(
    statementTokenMatches("64b7f0c2a1b2c3d4e5f60719", 0, token),
    false,
  );
  assert.equal(statementTokenMatches(customerId, 0, `${token}x`), false);
  assert.equal(statementTokenMatches(customerId, 0, ""), false);

  assert.match(
    customerStatementUrl(customerId, 0),
    new RegExp(`/statement/${customerId}/${token}$`),
  );
});

test("the statement page shows totals, status chips and open-bill links", () => {
  const html = renderStatementPage(baseStatement());

  assert.match(html, /Ade Textiles &amp; Co/);
  assert.match(html, /Chika Obi/);
  assert.match(html, /₦16,000/);
  assert.match(html, /₦9,000/);
  assert.match(html, /₦7,000/);
  assert.match(html, /Bills<\/span><span>3/);

  // Open bills get a status and a link to their pay page; paid ones do not.
  assert.match(html, /href="\/pay\/open-token"/);
  assert.match(html, /href="\/pay\/partial-token"/);
  // INV-0002 is part paid and past its due date, so it reads as overdue.
  assert.match(html, /Overdue/);
  assert.match(html, /Paid/);
  assert.match(html, /paid in full/);
  assert.doesNotMatch(html, /href="\/pay\/null"/);

  // No credit block when there is no credit.
  assert.doesNotMatch(html, /Credit on your account/);
  assert.match(html, /Billed by Ade Textiles &amp; Co/);
  assert.match(html, /Message the trader on WhatsApp/);

  // A part-paid bill with a future due date keeps its Part paid chip.
  const current = baseStatement();
  current.bills[1].dueDate = new Date("2026-12-25T09:00:00.000Z");
  const currentHtml = renderStatementPage(current);
  assert.match(currentHtml, /Part paid/);
  assert.doesNotMatch(currentHtml, /Overdue/);
});

test("statement output escapes user text and handles credit and truncation", () => {
  const statement = baseStatement();
  statement.customerName = `<script>alert(1)</script>`;
  statement.business.name = "Ola & Sons <b>";
  statement.creditBalanceKobo = 50_000;
  statement.summary.totalBills = 150;
  statement.summary.listedBills = 100;

  const html = renderStatementPage(statement);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /Ola &amp; Sons &lt;b&gt;/);
  assert.match(html, /Credit on your account: ₦500/);
  assert.match(html, /Showing the 100 most recent bills/);
});

test("a carried-forward bill shows the moved balance once, not as money owed", () => {
  const statement = baseStatement();
  statement.bills = [
    {
      number: "INV-0006",
      status: "sent",
      totalKobo: 1_500_000,
      carriedBalanceKobo: 500_000,
      carriedOutKobo: 0,
      amountPaidKobo: 0,
      balanceKobo: 1_500_000,
      dueDate: null,
      createdAt: new Date("2026-12-18T09:00:00.000Z"),
      payToken: "newer-token",
    },
    {
      number: "INV-0004",
      status: "carried",
      totalKobo: 500_000,
      carriedBalanceKobo: 0,
      carriedOutKobo: 500_000,
      amountPaidKobo: 0,
      balanceKobo: 0,
      dueDate: null,
      createdAt: new Date("2026-12-02T09:00:00.000Z"),
      payToken: null,
    },
  ];
  statement.summary = {
    totalBills: 2,
    listedBills: 2,
    billedKobo: 1_500_000,
    paidKobo: 0,
    outstandingKobo: 1_500_000,
  };

  const html = renderStatementPage(statement);
  assert.match(html, /Carried forward/);
  assert.match(html, /balance moved to a newer bill/);
  assert.match(html, /incl\. ₦5,000 previous/);
  // A carried bill is closed: it has no "View bill" link.
  assert.equal((html.match(/href="\/pay\//g) ?? []).length, 1);

  // A refund-reopened bill still shows why its open balance is below its total.
  const reopened = baseStatement();
  reopened.bills = [
    {
      number: "INV-0005",
      status: "sent",
      totalKobo: 100_000,
      carriedBalanceKobo: 0,
      carriedOutKobo: 60_000,
      amountPaidKobo: 0,
      balanceKobo: 40_000,
      dueDate: null,
      createdAt: new Date("2026-12-02T09:00:00.000Z"),
      payToken: "reopened-token",
    },
  ];
  const reopenedHtml = renderStatementPage(reopened);
  assert.match(reopenedHtml, /₦600 carried forward/);
  assert.match(reopenedHtml, /₦400/);
});

test("a customer without bills gets a clear empty statement", () => {
  const statement = baseStatement();
  statement.bills = [];
  statement.summary = {
    totalBills: 0,
    listedBills: 0,
    billedKobo: 0,
    paidKobo: 0,
    outstandingKobo: 0,
  };

  const html = renderStatementPage(statement);
  assert.match(html, /No bills have been issued yet\./);
  assert.doesNotMatch(html, /View bill/);

  assert.match(renderStatementNotFound(), /This statement link is not valid/);
});
