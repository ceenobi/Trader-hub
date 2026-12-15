# Legal review brief: Ownashop's role in trader sales

Prepared 2026-12-15 for owner review and external (Nigerian) counsel.
**This is not legal advice.** It is a factual brief: what the product does, how
it is framed, and the questions only a lawyer or the owner can answer.

Every `[OWNER]` marker is a business decision. Every `[LEGAL]` marker is a
question for counsel. Do not publish `/terms` or the refund policy until both are
cleared. `/cookies` and `/privacy` are already live; the marketplace framing
below does not change them.

---

## 1. The one question this brief exists to answer

> When a trader uses Ownashop to bill their customer and take payment, is
> Ownashop a **party to that sale** (a marketplace/agent), or only a **software
> tool** the trader uses?

Nothing else in the legal documents can be finalised until this is settled,
because it decides:

- who owes the customer a refund, a replacement, or a warranty claim;
- who is responsible if the goods are never delivered;
- what Ownashop's Terms must say about liability for trader behaviour;
- whether consumers can complain to Ownashop as the seller under Nigerian
  consumer law;
- how the sales receipt and bill page must name the seller.

**Recommendation (product position): software only.** The facts in §2 support it
strongly. The open risk is presentation: the bill page, the receipt and the
emails are read by a customer who may not distinguish "Ownashop" from "the shop".

---

## 2. What the product actually does (facts, verifiable in the code)

These are facts about the implementation, not intentions.

### 2.1 Money never touches Ownashop in a trader sale

- Invoice checkout initialises a Paystack transaction with the **trader's own
  subaccount** and `bearer: "subaccount"`
  (`server/src/services/paystack.provider.ts:251`).
- The platform's share when creating a subaccount is **0%**
  (`server/src/services/tenant.service.ts:213`). Ownashop takes **no cut of any
  trader sale**. Its only revenue is its own subscription fees.
- Card and bank-transfer payments settle to the trader's settlement balance in
  Paystack. Ownashop stores a payment record for bookkeeping; it never holds,
  pools, or forwards customer funds, and cannot move money out of a trader's
  subaccount.
- The trader supplies the bank account customers can pay into by direct
  transfer (`PUT /v1/tenant/payout-account`), and confirms those transfers
  themselves.

### 2.2 Ownashop bills traders directly, for its own service

- Ownashop subscriptions are charged by Ownashop through Paystack, on its own
  Paystack account, on monthly / six-month / annual intervals
  (`server/src/types/subscription.ts:1`), after a 7-day trial
  (`server/src/libs/trial.ts:4`).
- This is the **only** place Ownashop is merchant of record.

### 2.3 Ownashop does not control the goods

- Products, prices, stock, discounts, and customer records belong to the trader
  and are isolated per business. Ownashop sets no price, takes no order on its
  own account, does not ship, and does not inspect goods.

### 2.4 The customer is the trader's customer

- The trader creates the customer record (name, phone, optional email, free-text
  notes, credit balance: `server/src/models/customer.model.ts:10`). Ownashop
  does not market to them, and there is no Ownashop consumer account.
- The public bill page at `/pay/:token` is unguessable-token access with no
  login, and shows the trader's business name as the seller.

### 2.5 Refunds and chargebacks are the trader's money and the trader's risk

Implemented 2026-12-15 (PRs #21, #22):

- A **refund** is something the trader already did (bank app, cash, or Paystack
  dashboard). Ownashop **records** it, reopens the invoice balance, and reduces
  reported revenue. Ownashop never moves the money and never calls Paystack to
  issue a refund.
- A **chargeback** debits the trader's subaccount, and Paystack's dispute fee is
  applied to the trader's settlement. Ownashop records the dispute, emails the
  trader the bank's deadline, and on a loss reopens the invoice.
- Ownashop absorbs no part of a chargeback and passes none of it to the customer.

### 2.6 Consequence for repeated chargebacks

- After **2 lost chargebacks in a rolling 90 days**, Ownashop pauses **online
  payments** for that trader (owner decision, 2026-12-15).
- Bank transfer stays available and their records are untouched, so a trader's
  customers are never left unable to pay.
- The pause is a flag on the business (`paymentsSuspendedAt`), reversible by
  support without deleting anything. It is not account termination.

---

## 3. If the position is "software only", the documents must say so consistently

`[LEGAL: confirm this list is sufficient for Nigerian law]`

1. **Seller identity.** The bill page and receipt name the trader as the seller
   and Ownashop as the platform. Done: bill footer reads "Billed by <business> ·
   Powered by Ownashop"; receipt footer reads "<business> · Billed via
   Ownashop".
2. **No agency.** Terms should state Ownashop is not the seller, not an agent of
   the trader for the sale, and not a party to the contract between trader and
   customer.
3. **Payment handling.** Terms should state Ownashop does not receive, hold, or
   control sale proceeds; Paystack settles them to the trader.
4. **Refunds.** Terms should state refunds, returns, warranties and delivery are
   the trader's responsibility, and that Ownashop only keeps records.
5. **Disputes.** Terms should state a customer with a complaint about goods goes
   to the trader first, and that Ownashop may share contact details so they can.
6. **Right to pause.** Terms should reserve the right to pause online payments,
   and should say what does **not** happen (records are not deleted, bank
   transfer stays available). This is in the product; it needs a contract clause.
7. **Trader obligations.** Terms should require the trader to sell lawfully,
   describe goods accurately, honour refunds, and not use the bill page for
   prohibited goods. `[OWNER: list prohibited categories]`

### 3.1 The risk to argue through with counsel

`[LEGAL]` The phrase "Powered by Ownashop" and Ownashop's brand appearing on the
customer's bill and receipt can be argued to create an impression that Ownashop
is involved in the sale. Three defences are available: (a) the seller is named
clearly and repeatedly; (b) no money or fee flows to Ownashop from the sale; (c)
Ownashop exercises no control over price, delivery, or the goods. Counsel should
say whether that is enough, or whether disclaimer wording is required on the
bill page itself (visible to the customer, not just in Terms).

---

## 4. Data protection

### 4.1 What is stored about the trader's customers

`[LEGAL: this is the biggest gap in the current privacy documents]`

Ownashop stores the trader's customer records: **name, phone number, optional
email, free-text notes, and a credit balance** — personal data about people who
have no relationship with Ownashop. `PRIVACY.md` currently describes account and
business data but does **not** describe these third-party customer records.

The code treats each business's records as tenant-isolated, which points to the
usual conclusion: **the trader is the data controller and Ownashop is a
processor** for customer records, while Ownashop is controller for trader
accounts. `[LEGAL: confirm, and confirm whether Ownashop is controller for the
customer's name/phone when it sends a bill on the trader's behalf]`

If that is right, three things follow:

1. A **data processing agreement (DPA)** is needed in the Terms, covering
   instructions, confidentiality, security, sub-processors, breach notification,
   and deletion on exit.
2. **Sub-processors must be listed**: Paystack (payments), Render (hosting),
   MongoDB Atlas (database), Brevo (email), Cloudinary (images), Upstash
   (cache/queues), Sentry and PostHog (only if configured).
   `[OWNER: confirm the final production list and regions]`
3. **Retention for customer records must be stated.** Today they live as long as
   the account exists. `[OWNER: decide whether to keep them after account
   deletion — deleting is simpler and safer]`

### 4.2 Nigerian law

- The **Nigeria Data Protection Act 2023 (NDPA)** applies to trader and customer
  data. `[LEGAL: confirm controller/processor registrations, and whether Ownashop
  must register as a data controller of major importance]`
- Cross-border transfer rules apply because hosting and email processing happen
  outside Nigeria. `[LEGAL: confirm the adequacy/consent route relied on]`
- Data-subject rights in the product today: export and delete exist for **trader
  accounts** (`GET /v1/auth/account/export`, `DELETE /v1/auth/account`). There is
  **no** self-service way for a trader's customer to reach Ownashop, and no
  documented internal process for a request arriving by email.
  `[OWNER: name the person/address that handles these requests]`

### 4.3 EU/UK readers

- Analytics is consent-gated (PostHog is off until consent) and `/cookies`
  inventories it, because EU/UK ePrivacy rules require consent for non-essential
  cookies. GDPR also applies to EU/UK traders' data.
- `[LEGAL: confirm whether a representative in the EU/UK is required, and whether
  the current consent banner meets GDPR standard (reject as easy as accept)]`

---

## 5. Consumer protection considerations

`[LEGAL]` Ownashop's positioning may be tested against Nigerian consumer
protection law (the FCCPA 2018 framework) if a customer believes they paid
Ownashop. Two questions for counsel:

1. Does naming the trader clearly on the bill and receipt keep Ownashop outside
   the consumer sale, given Ownashop's brand also appears?
2. If a customer complains to Ownashop anyway, what is the minimum response
   Ownashop must give, and does responding create any obligation?

`[OWNER: decide the support policy for "a customer of a trader contacted me"
emails. Recommended: acknowledge, explain we are the software the trader uses,
and forward to the trader — do not adjudicate the complaint]`

---

## 6. Ownashop's own subscription terms

Facts: 7-day trial, then monthly / six-month / annual, charged through Paystack
on Ownashop's account.

Still to decide:

- **Renewal:** whether plans auto-renew and how that is disclosed.
  `[OWNER]`
- **Cancellation:** how a trader stops renewing and when access ends.
  `[OWNER]`
- **Refunds on Ownashop subscriptions:** none / pro-rated / discretionary.
  `[OWNER: decide the actual policy]` The product has no self-service refund flow
  today; Paystack can refund, so any policy is technically possible.
- **Failed payment / dunning:** the subscription goes past due and access to
  writes is limited; reading continues. `[OWNER: confirm the exact wording of what
  stops]`
- **Price changes:** `[OWNER: notice period and method]`

---

## 7. Documents to produce

| Document | Status | Blocked on |
| --- | --- | --- |
| `/privacy` | Live | — |
| `/cookies` | Live | — |
| `/terms` | Draft outline only (`tasks/legal-drafts.md`) | §1, §3, §6 + `[OWNER]` details |
| Refund & cancellation policy (Ownashop subscriptions) | Draft outline only | §6 `[OWNER]` decisions |
| Trader sales policy (refunds, chargebacks, pauses) | Drafted in `tasks/legal-drafts.md` | §3 + counsel |
| Data processing agreement | Not written | §4.1 |
| Sub-processor list | Not written | §4.1 |
| Customer-record retention policy | Not written | §4.1 `[OWNER]` |

---

## 8. What I need from the owner

Answer these and the Terms can be written, not guessed:

1. Legal entity name, registration number, registered address, and whether
   Ownashop is a registered business name or a limited company.
2. Jurisdiction and courts for disputes; governing law.
3. Refund policy for Ownashop's own subscriptions (none / pro-rated /
   discretionary).
4. Whether subscriptions auto-renew, and the notice given before a price change.
5. Prohibited categories of goods or services on the platform.
6. Who handles data-protection requests, and the contact address to publish.
7. Confirmation that the trader's trading name is what you want customers to
   rely on as the seller (it is what the bill and receipt show).
8. Support policy for a trader's customer who complains to Ownashop.

## 9. Questions for counsel (one list, to send as-is)

1. Is the "software only" framing in §2 sufficient to keep Ownashop out of the
   trader's sale contract under Nigerian law?
2. Does Ownashop need a visible disclaimer on the bill page, or is the seller
   named in the footer enough?
3. Is Ownashop a controller or processor for the trader's customer records, and
   is a DPA sufficient?
4. Does the NDPA require registration as a controller of major importance, and
   what transfer mechanism covers non-Nigerian hosting and email?
5. Is an EU/UK representative required, and is the current consent banner
   compliant?
6. Can pausing online payments after 2 lost chargebacks be characterised as a
   breach of contract or unfair term, and what notice must be given?
7. What liability cap and exclusions are enforceable for a Nigerian SaaS
   contract?
8. Must Ownashop give a customer a copy of their data if the trader refuses?

---

## 10. What is deliberately not decided here

Volume of disputes, pricing, tax treatment of trader sales (VAT and who remits),
and the liability cap are business or tax questions, not product facts. No
number in this document is a commitment except the two the owner already made:
**2 lost chargebacks in 90 days pauses online payments**, and **the trader
absorbs the dispute fee**.
