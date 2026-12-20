# Customer flow system plan

Status: Phase 1 built (2026-12-09): customer records, invoices with negotiated
prices, carried balance, credit limits, public bill page, Paystack checkout,
webhook reconciliation, stock at issue, cash/manual payments, and void with
stock restore. Phase 2 statement built (2026-12-20): shareable no-login
customer statement of bills and balances. Still to do: automated WhatsApp/SMS
receipts and a per-bill virtual account (needs provider support).

## 1. Requirements

### Trader side (authenticated, inside the dashboard)

- Keep simple customer records: name + phone number are enough to start;
  optional email, notes, and a credit limit.
- See what each customer owes (running balance), their invoices, and payments.
- Create an invoice from products/stock, apply the customer's price profile
  (retail / semi-wholesale / bulk importer) and quantity price breaks.
- Send the invoice on WhatsApp with one tap.
- Record cash or manual payments with an audit trail.
- Get notified when a customer pays or when a transfer does not match.
- Work on a bad connection: the PRD asks for offline sale capture.

### Customer side (public link, no account, no app)

- Open the link in any browser and see the business name, items, prices,
  total, and any balance owed from before.
- Pay by bank transfer to an account number made for that bill, or by card.
- Get a clear receipt once paid; see what is still outstanding after a partial
  payment.
- Never need to sign up, log in, or install anything.

### Non-functional requirements

- Tenant isolation: a trader only ever sees their own customers, invoices, and
  payments. The public page is scoped by an unguessable token, not a session.
- Payments are reconciled only from the provider webhook (signed), never from a
  screenshot or an alert message.
- Idempotency: a repeated webhook or a retried request must not double-credit
  an invoice or double-decrement stock.
- Low bandwidth: the public page is server-rendered or a small static shell,
  usable on 2G, with no heavy JS.
- NGN amounts stored as integer kobo, like the rest of the app.
- Availability for the public page matters more than for the dashboard; the
  payment provider handles the actual money movement.

## 2. Back-of-the-envelope estimate

Year-one planning numbers (to confirm):

- 1,000 traders, ~100 customers each = 100,000 customer records.
- 10 invoices per trader per day = 10,000 invoices/day, ~3 items each.
- Each invoice is viewed ~3 times = 30,000 public views/day.
- ~0.35 average QPS, ~2 QPS peak. Webhooks are a few thousand per day.
- Storage: 10k invoices/day x ~2 KB x 365 = ~7 GB/year plus payments and
  webhook payloads. Trivial.

Conclusion: the current single Express + MongoDB deployment is orders of
magnitude beyond what this needs. Do not add microservices, sharding, or a
separate payment service. Invest in correctness (ledger math, idempotency),
security, and the customer page's UX. Re-estimate only if a trader count in
the tens of thousands materializes.

## 3. Domain model (MongoDB / Mongoose)

```
Customer
  _id, tenantId, name, phone (normalized E.164-ish),
  email (collected on the customer form; used for receipts and statements),
  notes?, creditLimitKobo?, isActive, createdBy, createdAt, updatedAt
  index { tenantId, phone } unique-ish per tenant, { tenantId, name }

Invoice
  _id, tenantId, customerId?, customerSnapshot { name, phone },
  number (tenant-scoped sequence), token (random 128-bit, hashed at rest),
  items [ { productId, variantKey?, name, sku?, quantity,
            catalogueUnitPriceKobo, unitPriceKobo, lineTotalKobo } ],
  subtotalKobo, carriedBalanceKobo, discountKobo, totalKobo, amountPaidKobo,
  balanceKobo,
  status: draft | sent | partial | paid | void | overdue,
  stockAppliedAt?, dueDate?, note?,
  priceOverriddenBy?, createdBy, sentAt?, paidAt?, createdAt, updatedAt
  index { tenantId, customerId, createdAt: -1 }, { tokenHash } unique

Payment
  _id, tenantId, invoiceId, customerId?,
  provider: paystack | cash | manual,
  reference (unique), amountKobo, status: pending | succeeded | failed,
  channel: transfer | card | cash, paidAt?, webhookEventId?,
  recordedBy?, createdAt
  index { reference } unique, { invoiceId, createdAt: -1 }

VirtualAccount
  _id, tenantId, invoiceId, providerAccountNumber, bankName,
  accountName, status: active | expired, expiresAt?
  index { invoiceId } unique, { providerAccountNumber }

CustomerLedgerEntry (optional in Phase 1; derive from invoices first)
  tenantId, customerId, invoiceId?, type: charge | payment | adjustment,
  amountKobo (signed), balanceAfterKobo, note, createdBy, createdAt

WebhookEvent
  provider, eventId, reference, payload, receivedAt, processedAt
  index { provider, eventId } unique   // idempotency gate
```

Invariants:

- `amountPaidKobo + balanceKobo = totalKobo` for every non-void invoice.
- A customer's balance is the sum of open invoice balances (Phase 1), then a
  ledger once adjustments and credit limits exist.
- An invoice is immutable once sent. Corrections void it and issue a new one,
  so the customer's link never changes under them.
- Stock is applied exactly once, guarded by `stockAppliedAt`.

## 4. Core flows

### A. Trader adds a customer

Dashboard -> Customers -> Add. Name and phone are required; email is collected
on the same form and is used for receipts and statements (customers without one
still get the WhatsApp link). Phone is normalized and duplicates within the
tenant are rejected with a link to the existing customer. This is reused from
the "Add Customer" entry already in
`client/src/routes/dashboard/customers/index.tsx`.

### B. Trader creates an invoice

1. Pick a customer (or create one inline).
2. Add line items from the catalogue; the server prices from the product's
   price profiles and quantity breaks, and checks stock.
3. Review totals; optionally a discount and due date.
4. Send: the invoice becomes `sent`, gets a public token, and the WhatsApp
   message opens with the customer's name, items, total, and short link.

The server owns pricing and totals; the client never posts a total it computed.

### C. Customer opens the public page

`GET /invoices/:token` (public, no session):

- Business name/logo, invoice number, items, total, amount paid, balance.
- Previous balance owed for this customer (by phone), labelled clearly so it
  is not confused with this bill.
- Pay controls: the one-time account number with copy-to-clipboard, or card.
- Anti-scam note: "Pay only to the account shown here. Ownashop confirms it
  automatically."
- The trader's business phone and a WhatsApp contact link for disputes. The
  customer's own phone is masked.
- After payment: a receipt view with the remaining balance.
- If a token leaks, the trader can rotate it; old links stop working.

### Public page rendering (recommendation)

Serve this page as small server-rendered HTML from Express, not as part of the
React dashboard bundle. It must open fast on 2G, work without JS, and be
cacheable with a short TTL. The dashboard stays the SPA.

### D. Payment and reconciliation

1. Customer transfers to the invoice's virtual account (or pays by card).
2. Paystack sends a signed webhook to the existing `/webhooks/paystack`
   endpoint, extended with `charge.success` handling for invoice payments.
3. The handler stores the event in `WebhookEvent` (unique event id), verifies the
   amount and currency against the invoice/reference, then applies a `Payment`.
4. Invoice state machine: `sent -> partial -> paid` (or `sent -> paid`).
   `balanceKobo` is recomputed; `paidAt` is set when it reaches zero.
5. Stock is applied once when the invoice is issued (`stockAppliedAt`), not
   when it is paid: payments settle money only.
6. The trader gets an in-app notification and an email via the existing queue.
7. Unmatched or overpaid amounts go to a "needs attention" bucket for the
   trader instead of silently crediting another bill.

### E. Credit, partial payment, and "book me down"

- A customer can take goods on credit: the invoice is sent, stock leaves, and
  the balance stays open.
- Partial payments reduce the balance; the public page and the trader's
  customer page both show what is left.
- Optional credit limit per customer: block new credit invoices past the
  limit, with an override that is logged.
- Reminder action resends the WhatsApp link and shows the age of the debt.

### F. Offline capture (Phase 3)

The trader records a sale/invoice offline into IndexedDB with a client-generated
idempotency key; on reconnect it is posted and deduplicated. Stock conflicts are
resolved by the server (accept the sale, clamp stock at zero, flag the row for a
count). This is the PRD's third goal and deserves its own design pass; it is not
Part of Phase 1.

## 5. API surface (outline)

Authenticated, tenant-scoped:

```
GET/POST            /v1/customers
GET/PATCH/DELETE    /v1/customers/:customerId
GET                 /v1/customers/:customerId/statement
POST                /v1/customers/:customerId/remind

GET/POST            /v1/invoices
GET/PATCH           /v1/invoices/:invoiceId          (draft only)
POST                /v1/invoices/:invoiceId/send
POST                /v1/invoices/:invoiceId/void
POST                /v1/invoices/:invoiceId/payments   (cash/manual)
GET                 /v1/invoices/:invoiceId/rotate-token
```

Public:

```
GET   /v1/public/invoices/:token
POST  /v1/public/invoices/:token/initialize-payment   (card fallback)
```

Existing webhook: `POST /webhooks/paystack` (extend, do not replace).

## 6. Invoice state machine

```
draft --send--> sent --payment(partial)--> partial --payment(full)--> paid
                  |                          |
                  +------ void -------------+
sent/partial --past dueDate--> overdue (derived, not stored)
```

Only `sent`, `partial`, and `overdue` are payable. `paid` and `void` are
terminal. A late payment on a void invoice is refunded/held for review; it is
never applied.

## 7. Security and privacy

- Every private query filters by `tenantId` from the session/DB, never from the
  request body (existing convention).
- Public tokens are 128-bit random values; store only a hash. Rate-limit the
  public page and payment initialization.
- Webhook signature verification already exists; keep amount, currency, and
  reference checks before crediting.
- Do not expose the trader's customer list or other customers' data on a public
  page. The previous balance is shown only because the link is the customer's
  own bill; label it and consider masking the phone.
- Never log tokens, account numbers, or full customer phone numbers.
- Checkout/card data never touches Ownashop servers; the provider hosts it.
- Export/delete: customers and invoices must be included in the existing
  account export and tenant deletion.

## 8. Edge cases and decisions to confirm

- **When stock leaves: decided.** Deduct at invoice issue (goods out) and let
  payments settle money only. The invoice carries `stockAppliedAt` so a retry
  cannot deduct twice; a draft or voided draft never touches stock.
- **Overpayment**: keep as customer credit, not cash change.
- **Underpayment**: leave `partial` and show the shortfall on the public page.
- **Duplicate webhooks**: unique event id + unique payment reference.
- **Invoice edited after sending**: forbidden; void and reissue.
- **Deleted product**: line items keep a name/price snapshot.
- **Deleted customer**: invoices keep `customerSnapshot`; the customer is
  soft-deleted.
- **Expired virtual account**: reissue from the public page if the bill is
  still open.
- **Provider down**: the public page still shows the bill and a retry message;
  payment state is never inferred locally.
- **Cash payments**: allowed, recorded by the trader with an audit entry.

## 9. Customer-experience features (phased)

Phase 1 (must have):

1. No-login bill page with clear totals and a one-time account number.
2. Copy account number, bank name, and amount in one tap.
3. Automatic confirmation and a receipt page (emailed when the customer has an
   email, always available on the page).
4. "Powered by Ownashop" footer (word-of-mouth goal) without collecting customer
   data.
5. WhatsApp share from the trader side with a short link.
6. Card payment option alongside the transfer account.
7. Opt-in "Previous balance" line carried into a new bill.
8. Negotiable line prices with an audit trail of who changed them.
9. Credit-limit warning/block with an owner override.
10. Business phone and WhatsApp contact for disputes on the public page.

Phase 2:

11. Partial-payment view: "You paid X, Y remains".
12. Customer statement (all bills and balances) shared by the trader.
13. Payment reminders from the trader with one tap.
14. Saved receipt downloads; SMS as an explicit, cost-capped add-on.

Phase 3:

15. Offline trader capture and sync.
16. WhatsApp Business API receipts (per-conversation cost).
17. Lightweight PWA shell for repeated customers (still no signup).

## 10. Delivery phases

- **Phase 1 (MVP):** customer model + CRUD, invoice model + create/send with
  negotiable prices and optional carried balance, credit limits, public page,
  virtual account + card, webhook reconciliation, stock application at issue,
  email receipts, trader notifications, tests for ledger math and idempotency.
- **Phase 2:** statements, reminders, receipt downloads, SMS add-on.
- **Phase 3:** offline queue, WhatsApp Business API, analytics (paid rate, aging
  debt).

Each phase ends with the standard gate: typecheck, server tests, client lint
and build, plus a manual end-to-end payment in Paystack test mode.

## 11. Metrics and operations

- Business: invoices created/sent, paid rate, time-to-payment, aging debt,
  partial payments, unmatched payments.
- Technical: webhook processing lag, webhook failures, public-page error rate,
  payment reference collisions, stock-apply conflicts.
- Alerts: unmatched payments, webhook failures above a threshold, public page
  5xx.
- Keep the existing email queue as the notification path; no new queue needed
  at this scale.

## 12. Testing

- Unit: pricing (profiles + breaks), balance math, state transitions, token
  hashing, idempotent webhook application.
- Integration: create -> send -> pay (simulated webhook) -> stock applied once
  -> paid; duplicate webhook; over/underpayment; void invoice.
- E2E: trader creates an invoice, opens the public link in a phone viewport,
  and sees the balance update after a simulated payment.
- Manual: Paystack test-mode transfer and card before each release.

## 13. Decisions (2026-12-09) and my recommendations

1. **Stock timing - decided:** deduct at invoice issue; payments settle money
   only.
2. **Negotiable prices - yes.** Per-line unit price override plus an
   invoice-level discount. The server recomputes every total from the line
   prices and never trusts a client total. Store both `catalogueUnitPriceKobo`
   and the agreed `unitPriceKobo`, plus `priceOverriddenBy`.
   Recommendation: keep overrides auditable and show the gap from the catalogue
   price to the owner; do not restrict who can negotiate for now, since staff
   already create products.
3. **A new bill can collect an old balance - yes, opt-in per invoice.** Render
   it as an explicit "Previous balance" line (`carriedBalanceKobo`) so the
   customer sees one total and pays one account number. The carry is a
   **consolidation**: inside the invoice transaction the customer's older open
   bills are closed as `carried` (`carriedOutKobo`, balance 0) and their sum
   moves onto the new bill (`carriedFrom` records each source), so debt lives
   on exactly one open bill and is never counted twice in balances, aging,
   summaries, or the statement. Voiding an unpaid new bill restores the source
   bills; a `carried` bill itself cannot be voided directly, and neither can a
   refund-reopened bill that still has `carriedOutKobo > 0` (cancel the newer
   bill first). Legacy invoices created before consolidation are reconciled
   with `npm run migrate:carried-balances`.
   Recommendation for allocation: settle the oldest open invoice first, then
   newer ones; if a payment exceeds every open balance, keep the remainder as
   customer credit, never cash change. Partial payments leave the remainder on
   the oldest open bill. Carried bills are closed and skipped; a refund or
   chargeback on an older bill reopens only the part actually paid there
   (`invoiceBalanceKobo` subtracts `carriedOutKobo`).
4. **Credit limits - yes, optional per customer.** `creditLimitKobo` empty means
   unlimited. Recommendation: warn and block a new credit invoice that would
   exceed the limit, with an owner-only override that requires a reason and is
   logged. Show available credit in the invoice form and the customer page.
5. **Card payments at launch - yes, as a secondary option.** Keep transfer to
   the one-time account as the primary path: cheaper, matches the anti-scam
   story, and needs no redirect. Card needs initialize + verify + webhook, and
   the redirect callback must never be trusted for confirmation. Provider fees
   are a real cost the trader bears; state them in the pricing terms.
6. **Show the business phone - yes.** Put the trader's business phone and a
   WhatsApp contact link on the public page for disputes. Mask the customer's
   own phone.
7. **Receipts.** The receipt page is the source of truth.
   - Email: automatic when the customer has one (Brevo is already integrated).
   - WhatsApp: generate a pre-filled message the trader sends from their own
     WhatsApp. The official Business API charges per conversation, so it is a
     later integration.
   - SMS: costs money per message in Nigeria. Recommendation: do not send it
     automatically at launch; make it an explicit, cost-capped action or a paid
     add-on.

### Payment allocation rule (to implement literally)

1. A payment is recorded against the invoice/account number it was paid to,
   including any carried previous balance on that invoice (the combined bill
   owns the moved debt; older `carried` bills are closed).
2. The internal allocation then settles the oldest open invoice first.
3. Any surplus becomes customer credit.
4. Every allocation writes a ledger entry so the customer statement can be
   rebuilt; refunds/chargebacks reverse only the amount an invoice actually
   received, not the portion carried out of it.

## System-design check

Quick Diagnostic: requirements (yes), estimates (yes), redundancy
(provider-managed payments; Mongo deployment), DB scaling strategy (single-node
until growth; read replicas later), caching (public page: short TTL, planned),
async paths (existing email queue; webhook processing), monitoring/alerting
(defined above), deployment strategy (existing CI).
Current design score: 9/10. Failing row: caching for the public page is not yet
specified. Fix: add a short-TTL cache (or CDN) for the read-only public invoice
page when traffic justifies it, invalidated by token/version on payment.
