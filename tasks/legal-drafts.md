# Legal page drafts - for owner and legal review (NOT published)

Drafted 2026-12-14 from what the code and UI actually do. Every `[OWNER]` or
`[LEGAL]` marker is a decision I cannot make for the business; do not publish
these pages until they are filled in and reviewed. The only policy page that is
safe to publish as-is is `/cookies` (a factual inventory) and `/privacy`
(product policy, already live).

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
> `[OWNER: registered entity name, RC/BN number]` of 1 Awoyokun Street, Onipanu,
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
> or end your access. `[OWNER: choose warning → pause → termination, or immediate
> termination]`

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
> `[OWNER: insert the chosen policy. Recommended: the four guaranteed cases from
> tasks/legal-brief.md §6.1, then discretion.]`
>
> Draft skeleton (D with a published floor):
>
> - We will refund you in full if: you were charged twice for the same period;
>   you were charged after you cancelled or after we told you your subscription
>   had ended; or the service was unavailable to you for `[OWNER: X]` days or more
>   in a paid month.
> - If you bought a yearly plan by mistake and tell us within **14 days**, and you
>   have not used the account materially since paying, we will refund that
>   payment.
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
> - We may also pause online payments if we are required to by Paystack, a bank,
>   a regulator, or a court, or if we reasonably believe your account is being
>   used for fraud.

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
> `[LEGAL: limitation of liability, exclusions, and whether the cap should be the
> fees paid in the last 3 or 12 months. Unenforceable-as-drafted clauses are worse
> than none, so this needs a Nigerian drafter.]`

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
> applies. `[OWNER: confirm 30 days]`

> ### 16. Contact and notices
>
> Ownashop — 1 Awoyokun Street, Onipanu, Lagos, Nigeria.
> support@ownashop.com · `[OWNER: privacy@ownashop.com once created]`
>
> Notices to you go to the email address on your account. Notices to us must go
> to the addresses above.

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
- Refunds: `[OWNER: decide - A none / B pro-rated / C 14-day first purchase /
  D discretionary with the guaranteed floor]`. The product has no self-service
  refund flow today. Paystack can refund transactions, so any policy you choose is
  technically possible.
- Trader sales are separate: a refund or chargeback on a customer invoice is the
  trader's own decision and cost. Ownashop only records it and reopens the invoice
  balance; it never moves the money. **Written into Terms clause 7.**
- Failed payments: the subscription becomes past due; reading continues, writes
  are blocked. **Written into Terms clause 8.**
- Billing mistakes or disputes: contact support@ownashop.com with the Paystack
  reference shown on the receipt.

## Privacy Policy gaps (for `/privacy`)

- Controller identity and contact: **Ownashop, 1 Awoyokun Street, Onipanu, Lagos,
  Nigeria**, plus a request address `[OWNER: privacy@ownashop.com once the alias
  exists]`. Add both to `/privacy` and to Terms clause 16.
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
