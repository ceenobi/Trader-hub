# Legal page drafts - for owner and legal review (NOT published)

Drafted 2026-12-14 from what the code and UI actually do. Every `[OWNER]` or
`[LEGAL]` marker is a decision I cannot make for the business; do not publish
these pages until they are filled in and reviewed. The only policy page that is
safe to publish as-is is `/cookies` (a factual inventory) and `/privacy`
(product policy, already live).

## Applicable jurisdictions (facts, not legal advice)

- The business operates in Nigeria: NGN pricing, Paystack, Lagos support phone,
  Nigerian market context. Nigeria's Data Protection Act 2023 (NDPA) applies to
  account and customer data.
- Visitors and customers can be anywhere, so the EU/UK GDPR and ePrivacy rules
  matter for EU/UK readers of analytics and marketing cookies. Consent gating of
  analytics is implemented for exactly that reason.
- Whether Ownashop is a data controller, processor, or both for trader customer
  records is a legal question. The code treats each business's records as
  tenant-isolated, which usually implies the trader is the controller and
  Ownashop the processor for customer data.

## Terms of Use (draft outline)

- Who we are: Ownashop, operated by `[OWNER: legal entity name, registration
  number, address]`. Contact: support@ownashop.com.
- The service: business tools for traders - stock across locations, invoices,
  customers, payments, and subscriptions.
- Accounts: provide accurate details, verify your email, keep your password
  safe, and you are responsible for activity under your account. One business
  per account; team roles (owner, manager, staff) are enforced by the server.
- Your data: you own the business records you enter. You are responsible for
  having a lawful basis to store your customers' details. We handle data as
  described in the Privacy Policy.
- Acceptable use: no unlawful content or invoices, no abuse, scraping, or
  attempts to bypass access controls `[OWNER: add specifics]`.
- Subscriptions: plans are monthly (NGN 5,000), every 6 months (NGN 27,000), or
  yearly (NGN 48,000), as shown at checkout. A business gets one 7-day free
  trial; no card is taken and nothing is charged when it ends. Paid plans renew
  automatically until cancelled; cancel from Settings -> Billing. Payments are
  processed by Paystack. `[OWNER: price-change notice]`
- Refunds and cancellation: see the Refund and Cancellation Policy below
  `[OWNER: finalize]`.
- Ending the agreement: you can delete your account in Settings -> Account with
  your password and the word DELETE (owners must remove team members first).
  We may suspend accounts for abuse or non-payment `[OWNER: notice rules]`.
- Availability and disclaimers: `[LEGAL]` (the service is provided as-is; no
  warranty of uninterrupted availability).
- Liability: `[LEGAL]` (limitation of liability, exclusions).
- Governing law and disputes: `[OWNER/LEGAL: jurisdiction, courts, dispute process]`.
- Changes to these terms: `[OWNER: how changes are notified]`.

## Refund and Cancellation Policy (draft outline)

- Free trial: no payment, no card; it simply ends after 7 days.
- Cancelling a paid plan: Settings -> Billing -> Cancel subscription. The plan
  stops renewing; access continues until the end of the paid period `[OWNER:
  confirm whether access ends immediately or at period end]`.
- Refunds: `[OWNER: decide the actual policy - none, pro-rated, or discretionary]`.
  The product has no self-service refund flow today. Paystack can refund
  transactions, so any policy you choose is technically possible.
- Failed payments: the subscription becomes past due `[OWNER: what access
  applies while past due]`.
- Billing mistakes or disputes: contact support@ownashop.com with the Paystack
  reference shown on the receipt.

## Privacy Policy gaps (for `/privacy`)

- Identity of the controller and a contact address: `[OWNER]`.
- Lawful basis per purpose (contract, consent, legitimate interest): `[LEGAL]`.
- International transfers (Render, MongoDB Atlas, Upstash, PostHog, Sentry can
  process outside Nigeria): `[LEGAL]`.
- How rights requests (access, correction, deletion, objection) are handled
  beyond export/delete: `[OWNER]`.
- Retention is summarized in the product policy; `PRIVACY.md` is the
  authoritative server-side statement.
