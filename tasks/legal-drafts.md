# Legal page drafts - for owner and legal review (NOT published)

Drafted 2026-12-14 from what the code and UI actually do. Every `[OWNER]` or
`[LEGAL]` marker is a decision I cannot make for the business; do not publish
these pages until they are filled in and reviewed.

**State on 2026-12-15:** `/privacy` and `/cookies` are live. The Terms now exist
as a page at `/terms`, but it renders a "Draft — not yet in force" banner and is
marked `noindex` until the company is incorporated; the entity facts live in
`client/src/lib/legal.ts`. The refund policy, the prohibited-goods list, the
paused-payments rule, governing law and the data-request address are all decided
and written. What remains is incorporation, counsel's review, and the NDPC filing.

The review brief behind these drafts — the marketplace framing, merchant-of-record
split, and the numbered list of questions for counsel — is
[`tasks/legal-brief.md`](./legal-brief.md). Start there; this file is the page copy.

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

## Terms of Use (full draft, 2026-12-15)

Written from the owner answers recorded in `tasks/legal-brief.md` §8. Two markers
remain: the registered entity, and the refund choice (§6.1 of the brief).
**Do not publish until both are resolved.** Publish at `/terms` and link it from
the register form, `/privacy`, `/cookies` and the footer.

> ### 1. Who we are
>
> Ownashop is a software service for traders, operated by
> `[OWNER: registered company name and RC number - incorporation in progress;
> until it completes the page renders a "not yet in force" banner and is marked
> noindex]` of 1 Awoyokun Street, Onipanu,
> Lagos, Nigeria ("Ownashop", "we", "us"). You can reach us at
> support@ownashop.com.
>
> These Terms are the agreement between you and Ownashop. By creating an
> account, or by using Ownashop after a change to these Terms, you accept them.

> ### 2. What Ownashop is — and what it is not
>
> Ownashop gives you tools to run your business: stock across locations,
> products, customers, invoices, payment collection, and reports. It is software.
>
> **We are not a shop, a marketplace, or your agent.** When you sell goods or
> services to your customer:
>
> - **You** are the seller. Your customer's contract is with you, not with
>   Ownashop.
> - **You** set the price, describe the goods, deliver them, and honour any
>   warranty, return or refund.
> - **We** provide the tools you use to keep records, issue the bill, and offer
>   your customer a way to pay.
>
> We do not take a share of your sales. We earn from your subscription.

> ### 3. Your account
>
> - Give accurate details and keep them current, and verify your email address.
>   Some features stay locked until you do.
> - Keep your password safe. You are responsible for activity under your account
>   and by your team. Team roles (owner, manager, staff) are enforced by the
>   service.
> - One business per account. You may not create accounts to evade a suspension
>   or a restriction.
> - You must be at least 18 to use Ownashop.

> ### 4. Your records and your customers
>
> - **Your business records are yours.** Products, prices, stock, customers,
>   invoices and payments stay yours. We do not sell them, and we do not contact
>   your customers or market to them.
> - **You control your customers' data.** When you enter a customer's name,
>   phone number, email, notes or credit, you decide what to collect and you are
>   responsible for having a lawful basis to collect it and for telling your
>   customers that you keep it.
> - **We store it for you and follow your instructions**, as described in the
>   Privacy Policy. We do not use your customer records for our own purposes.
> - You can export your data at any time (Account → Download my data).
> - Do not enter card numbers, passwords, or other people's financial secrets
>   into free-text fields. We never need them.

> ### 5. Acceptable use
>
> You agree not to use Ownashop to:
>
> - break any Nigerian law, or the law that applies where you operate;
> - issue an invoice for goods or services you do not intend to supply;
> - impersonate another business, or misrepresent what you sell;
> - attempt to access another business's records, bypass access controls, scrape
>   the service, or interfere with it;
> - send unsolicited bulk messages through bill links or contact features;
> - store or transmit malicious code.
>
> **You may not list, invoice or sell any of the following:**
>
> - narcotic or psychotropic drugs, including cannabis, cocaine, heroin, LSD,
>   tramadol and similar controlled substances (NDLEA Act; Dangerous Drugs Act);
> - prescription-only medicines, or drugs, food, cosmetics, medical devices or
>   packaged water that are not registered with NAFDAC;
> - **tobacco or nicotine products, including vapes** — Nigerian law bans selling
>   these online (National Tobacco Control Act 2015, s.13(4));
> - firearms, ammunition, air pistols, replica weapons, or explosives;
> - counterfeit or pirated goods, or counterfeit currency;
> - obscene or pornographic material;
> - human parts or organs, or anything connected to human trafficking;
> - endangered species or wildlife products;
> - stolen goods, cloned cards, bank or wallet accounts, or anything that
>   facilitates money laundering;
> - forged certificates, diplomas, or government documents;
> - unlicensed gambling, betting or lotteries;
> - cryptocurrency, or any Ponzi, pyramid or get-rich-quick scheme.
>
> **Allowed with conditions:** alcohol (you must state 18+); NAFDAC-registered
> products (show the NAFDAC number); refurbished or second-hand goods (state the
> condition).
>
> If you sell something on the prohibited list, we may pause your online payments
> while we look into it, and we may end your access for a serious or repeated
> breach. See clause 10. **Decided 2026-12-15: pause first.**

> ### 6. Getting paid by your customers
>
> - Card and Paystack transfer payments settle **directly into your own Paystack
>   settlement account**. Ownashop does not receive, hold, or control your
>   customers' money, and cannot move it out of your account.
> - To collect online you must connect a settlement account through Paystack. If
>   you do not, you can still show your bank details on the bill and confirm
>   transfers yourself.
> - **Bank transfers you confirm yourself are your responsibility.** Record them
>   only after the money is in your account.
> - You are responsible for the accuracy of the bank details you publish.
> - Paystack's own terms also apply to the payment part of the service.

> ### 7. Refunds and chargebacks on your sales
>
> - **A refund is your decision and your money.** If you refund a customer, record
>   it on the payment so your books stay right. We do not move the money for you
>   and we do not refund your customer on your behalf.
> - **A chargeback is your bank dispute.** Your customer's bank reverses the
>   payment from your settlement account, and Paystack applies its dispute fee
>   there. Ownashop does not absorb that fee and does not pass it to your
>   customer.
> - When a chargeback is raised, we tell you and give you the deadline. When one
>   is lost, we mark the payment as reversed and reopen the invoice balance, so
>   your records match your bank.
> - Repeated lost chargebacks can lead to your online payments being paused
>   (see clause 10).

> ### 8. Plans, billing and renewal
>
> - A new business gets **one 7-day free trial**. No card is required to start,
>   and nothing is charged until you choose and pay for a plan.
> - Plans are **₦5,000 every month**, **₦27,000 every 6 months**, or **₦48,000
>   every year**, as shown at checkout. Prices are in naira and include no VAT
>   `[OWNER: confirm VAT treatment]`.
> - **Paid plans renew automatically** at the end of each period until you cancel.
> - Cancel any time from **Settings → Billing**. Cancelling stops the next
>   renewal; you keep access until the end of the period you already paid for.
> - If a renewal payment fails, we will try it again and tell you. While a payment
>   is outstanding, you can still see your records but you may not be able to add
>   or change anything until it is settled.
> - We may change plan prices. We will give you at least **30 days'** notice by
>   email and in the dashboard before a change applies to you, and the change
>   never applies to a period you have already paid for.
>   `[OWNER: confirm the 30-day notice figure]`
> - Payments are processed by Paystack. We do not store card details.

> ### 9. Refunds on your subscription
>
> **Decided 2026-12-15: discretionary with a published floor.** Live page:
> `client/src/routes/terms.tsx`.
>
> - We will refund you in full if: you were charged twice for the same period;
>   you were charged after you cancelled or after we told you your subscription
>   had ended; the service was unavailable to you for **7 days or more** in a
>   paid month and you tell us within 30 days of the outage; or you bought a
>   yearly plan by mistake and tell us within **14 days** without using the
>   account materially since paying.
> - Every other request is considered case by case. Email support@ownashop.com
>   with your business name and the Paystack reference.
> - Approved refunds go back to the card or account that paid, through Paystack,
>   usually within 5–10 business days.

> ### 10. When we pause online payments
>
> - We may pause **online payments** on your account if **two chargebacks on your
>   sales are lost within a rolling 90 days**.
> - A pause does **not** delete anything, does not close your account, and does
>   not stop you selling. **Bank transfer keeps working**, so your customers can
>   still pay you, and your records stay available.
> - We tell you when a pause happens and why. To have it reviewed, email
>   support@ownashop.com.
> - We may also pause online payments **while we look into a report that you are
>   selling a prohibited item** (clause 5a), or if we are required to by Paystack,
>   a bank, a regulator, or a court, or if we reasonably believe your account is
>   being used for fraud. **Decided 2026-12-15: a reported prohibited item pauses
>   online payments; serious or repeated breaches can end access.**

> ### 11. Ending the agreement
>
> - **You** can delete your account at any time from **Settings → Account** using
>   your password and the word DELETE. An owner must remove other team members
>   first. Deletion removes your business records, and cannot be undone.
> - **We** may suspend or end your access for a serious breach of these Terms, for
>   non-payment, for fraud, or where the law requires it. Where it is reasonable
>   and lawful to do so, we will tell you first and give you a chance to fix the
>   problem `[OWNER: notice period]`.
> - If we end your access without cause, we will refund the unused part of any
>   period you have already paid for.

> ### 12. Availability and changes to the service
>
> - We work to keep Ownashop running, but we do not promise it will never be
>   interrupted. Maintenance, provider outages and events outside our control can
>   interrupt it.
> - We may add, change or remove features. We will not materially reduce what you
>   paid for during a paid period without telling you.
> - **Keep your own records too.** Export what you need for your own bookkeeping
>   and tax obligations. Ownashop is a record-keeping tool, not your statutory
>   books.

> ### 13. Our responsibility
>
> As written on the live page (`client/src/routes/terms.tsx`):
>
> - We provide Ownashop with reasonable skill and care. We do not promise that it
>   will be error-free or uninterrupted.
> - We are not responsible for the goods or services you sell, for your customers'
>   claims about them, or for decisions Paystack, a bank, or a customer's bank
>   makes about a payment.
> - We are not liable for indirect or consequential loss, or for lost profit,
>   revenue, goodwill or data.
> - Our total liability to you in any 12-month period is limited to the
>   subscription fees you paid us in that period.
> - Nothing in these Terms limits liability that cannot be limited by Nigerian law.
>
> `[LEGAL: is a 12-month fee cap enforceable here, or should it be 3 months?
> Nigerian courts can strike an unreasonably low cap, and an unfair terms argument
> is the more likely attack on a consumer-facing SaaS contract.]`

> ### 14. Governing law and disputes
>
> - These Terms are governed by the laws of the **Federal Republic of Nigeria**.
> - If you have a problem, email support@ownashop.com first. We will try in good
>   faith to resolve it within **30 days**.
> - If it is not resolved, the courts of **Lagos State** have exclusive
>   jurisdiction, and you and we both submit to them.
>   `[LEGAL: confirm enforceability for traders outside Lagos]`

> ### 15. Changes to these Terms
>
> We may update these Terms. For a material change we will notify you by email or
> in the dashboard at least **30 days** before it takes effect, and the current
> version will always be at `/terms` with the date it changed. If you do not
> agree, you may stop using Ownashop and delete your account before the change
> applies. **Decided 2026-12-15: 30 days.**

> ### 16. Contact and notices
>
> Ownashop — 1 Awoyokun Street, Onipanu, Lagos, Nigeria.
> support@ownashop.com · privacy@ownashop.com
>
> Notices to you go to the email address on your account. Notices to us must go
> to the addresses above. `[OWNER: the privacy@ mailbox must exist before this is
> published - the live page already prints it]`

## Data processing agreement (draft, 2026-12-15)

**Who needs this and why.** A trader is the controller of their own customer
records; Ownashop stores them as a processor. Nigerian law (NDPA 2023) requires a
written contract between controller and processor, so the DPA belongs in the
Terms or as a document the trader can accept in-product. It is short because the
processing is genuinely narrow — this is a draft for counsel, not a signed
template.

**Parties.** `[OWNER: registered company name, RC number]` ("Ownashop", the
processor) and the business that accepts the Terms (the "Controller").

**1. What is processed.** The Controller's own records entered into the service:
customer name, phone number, optional email address, free-text note, credit
balance; invoices and payments raised against those customers; and the
Controller's business records. Ownashop does not decide what is entered.

**2. Purpose and duration.** Processing lasts while the account is open, and for
the purposes in the Privacy Policy: storing records, generating bills and
receipts, collecting payment through Paystack, and support. No other purpose.

**3. Ownashop's obligations.**

- Process only on the Controller's instructions — which are the Terms, the
  features the Controller uses, and support requests.
- Keep records confidential and give access only to team members who need it to
  run the service.
- Apply the security measures in the Privacy Policy: bcrypt password hashing,
  HTTP-only sessions scoped to a business, and tenant-scoped queries.
- Assist the Controller in answering their customers' rights requests. Ownashop
  will **not** answer a customer directly without the Controller's instruction.
- Notify the Controller **without undue delay** — and in any event within 24 hours
  of confirming one — if it becomes aware of a breach affecting the Controller's
  records, so the Controller can meet the **72-hour** notification duty under
  NDPA 2023 s.40(2).
- Not engage a new sub-processor for the Controller's records without updating
  the published list and giving notice. `[OWNER: pick the notice period — 30 days
  is normal; silence means the trader can object before it takes effect]`

**4. Sub-processors.** Paystack (payments), Render (hosting), MongoDB Atlas
(database), Brevo (email delivery), Cloudinary (images), Upstash (cache, queues,
rate limits), and — only when configured, and only with consent — PostHog
(analytics) and Sentry (errors). Published in `/privacy`.

**5. International transfers.** Some sub-processors store data outside Nigeria.
`[LEGAL: name the transfer mechanism relied on — adequacy, contractual clauses,
or consent]`

**6. Deletion and return.** The Controller can export every record at any time
(Settings → Account → Download my data) and delete the account there. **Deletion
is immediate and irreversible**: customer records, invoices, payments, stock
adjustments and activity records go with the tenant, and product images are
removed by the cleanup job within about 24 hours. `[LEGAL: confirm whether a
short grace window is expected before irreversible deletion, and whether any
record must be retained for accounting or tax purposes]`

**7. What this agreement does promise, and what it does not.**
There is a per-tenant activity log: sign-ins and failed sign-ins, team and role
changes, price and cost edits, invoices, payments, refunds, settings changes,
and any Ownashop support read of the tenant's records. Each entry holds the
acting account, the time, and the IP address and browser of the request. The
Controller can read it in the app (Settings → Activity log, owner and manager),
export it with the account export, and it is deleted with the tenant. Entries
are kept for **12 months** and then removed automatically; the retention period
is fixed, not configurable per tenant. Support access through the product is
recorded in the same log; direct database access by personnel is an operational
matter governed by Ownashop's internal access policy, not something the
processor can evidence inside the product. There is no breach-detection tooling
beyond application monitoring. Saying so is better than a clause a lawyer can
disprove in one request. `[LEGAL: confirm that a fixed 12-month retention for
IP-bearing activity records is acceptable, and whether the log should be part
of the data-return obligation]`

**8. Liability and law.** Follows the Terms: Nigerian law, Lagos State courts.

`[LEGAL: review, especially §3 (assistance), §6 (deletion) and whether the
trader or Ownashop is the controller for invoice records once a payment is
collected]`

## Ownashop's role in trader sales (draft - decisions recorded)

The code settles customer invoice payments straight into the trader's own
Paystack subaccount (`bearer: "subaccount"`, platform `percentage_charge` 0).
Ownashop never holds customer money.

- Merchant of record: the trader, for the goods and services they sell.
  Ownashop is merchant of record only for its own subscription charges.
- Refunds on a sale: the trader decides and funds them. `[LEGAL: confirm no
  refund obligation attaches to Ownashop purely from presenting the bill page]`
- Chargebacks on a sale: this is the trader's bank dispute. Paystack debits the
  trader's subaccount and applies its dispute fee there, not to Ownashop.
- What Ownashop does when a chargeback is lost (implemented): records the
  dispute on the payment, emails the trader with the bank's deadline, reopens
  the invoice balance, and pauses the trader's online payments after 2 lost
  chargebacks in a rolling 90 days. Bank transfer on their invoices keeps
  working, so customers are never stranded mid-sale.
- **Confirmed 2026-12-15:** the trading name shown on the public bill and receipt
  is the name customers should rely on. Shipped in PR #23.

## Refund and Cancellation Policy (now folded into Terms clauses 8-9)

The four options and the recommendation are in `tasks/legal-brief.md` §6.1. This
section keeps the facts so the clause is not written from memory.

- Free trial: no payment, no card; it simply ends after 7 days.
- Cancelling a paid plan: **Settings → Billing → Cancel subscription**. The plan
  stops renewing; access continues until the end of the paid period. This matches
  the server exactly (`cancelTenantSubscriptionService` sets `willRenew: false` and
  returns "You keep access until the end of the paid period").
- Refunds: **D with a published floor, 7-day outage threshold (decided
  2026-12-15)**. The four guaranteed cases are in Terms clause 9; everything else
  is case by case. The product has no self-service refund flow today. Paystack can
  refund transactions, so the policy is technically possible — but the four cases
  that trigger it are handled by you manually through Paystack.
- Trader sales are separate: a refund or chargeback on a customer invoice is the
  trader's own decision and cost. Ownashop only records it and reopens the invoice
  balance; it never moves the money. **Written into Terms clause 7.**
- Failed payments: the subscription becomes past due; reading continues, writes
  are blocked. **Written into Terms clause 8.**
- Billing mistakes or disputes: contact support@ownashop.com with the Paystack
  reference shown on the receipt.

## Privacy Policy gaps (for `/privacy`)

- Controller identity and contact: **Ownashop, 1 Awoyokun Street, Onipanu, Lagos,
  Nigeria**, plus **privacy@ownashop.com** (decided 2026-12-15; published on the
  page, in `PRIVACY.md` and in Terms clause 16). `[OWNER: prove the mailbox
  receives before launch]`
- Lawful basis per purpose (contract, consent, legitimate interest): `[LEGAL]`.
- International transfers (Render, MongoDB Atlas, Upstash, PostHog, Sentry can
  process outside Nigeria): `[LEGAL]`.
- Rights requests: process agreed in `tasks/legal-brief.md` §4.3 - one published
  address, 30-day internal target, log kept, and the two request types separated
  (account holder vs a trader's customer). **Needs building:** nothing enforces
  the 30-day target today.
- **NDPC registration** is likely required once more than 200 data subjects are
  processed in six months (`tasks/legal-brief.md` §4.2). Not started.
- Retention is summarized in the product policy; `PRIVACY.md` is the
  authoritative server-side statement.
