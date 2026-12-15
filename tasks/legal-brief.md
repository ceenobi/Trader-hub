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

### 3.2 Prohibited and restricted goods (researched 2026-12-15)

Owner direction: prohibited goods means drugs the Nigerian government treats as
criminal, plus anything similar discovered by research. The list below is written
against named Nigerian statutes so it is defensible, not arbitrary.

**Prohibited outright** (`[LEGAL: confirm wording`):

| Category | Basis |
| --- | --- |
| Narcotic and psychotropic drugs, including cannabis, cocaine, heroin, LSD, and similar controlled substances | NDLEA Act, Cap N30 LFN 2010, s.11 (life imprisonment for trafficking); Dangerous Drugs Act |
| Tramadol, codeine and other controlled medicines sold without authority | NDLEA Act; NAFDAC Act |
| **Tobacco and nicotine products, including vapes** | National Tobacco Control Act 2015 — s.13(4) bans selling or offering tobacco "through mail, internet or other online devices". This is a direct online-sale ban, not a policy choice. |
| Prescription-only medicines | NAFDAC Act; Pharmacists Council of Nigeria Act — dispensing requires a licensed pharmacist |
| Unregistered drugs, food, cosmetics, medical devices and packaged water | NAFDAC Act — sale requires NAFDAC registration |
| Counterfeit or pirated goods, including fake currency | Nigeria Customs prohibition list; Trademarks Act; Copyright Act 2022 |
| Firearms, ammunition, air pistols, replica weapons, explosives | Firearms Act; Customs prohibition list |
| Obscene or pornographic material | Customs prohibition list |
| Human trafficking, human parts or organs | Trafficking in Persons (Prohibition) Act 2015 |
| Endangered species and wildlife products (ivory, etc.) | Endangered Species Act; Customs prohibition list |
| Stolen goods, cloned cards, bank or wallet accounts, "loaded" accounts, money laundering | Criminal Code; Money Laundering (Prevention and Prohibition) Act 2022 |
| Forged certificates, diplomas, government IDs and documents | Criminal Code |
| Unlicensed gambling, betting, lotteries and games of skill | Paystack's Acceptable Use Policy requires their prior approval; state gaming laws require a licence |
| Cryptocurrency, Ponzi/pyramid and get-rich-quick schemes | Paystack treats crypto as high risk; FCCPA 2018 prohibits deceptive schemes |

**Allowed with conditions** (state on the bill, do not ban):

- Alcohol — 18+ statement.
- NAFDAC-registered food, cosmetics and medical devices — NAFDAC number shown.
- Refurbished or second-hand electronics — condition disclosed.

**Why this matters commercially, not just legally:** Paystack can freeze or
terminate a merchant that breaches its Acceptable Use Policy, and every trader
here collects through Paystack subaccounts. A prohibited-goods clause is
therefore also the platform's own payment-continuity protection.

`[OWNER: confirm you are comfortable refusing these categories, and decide what
happens when a trader is found selling one — warning, pause, or termination]`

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
  data.
- **Registration is likely already required.** The NDPC's registration guidance
  treats a controller as one "of major importance" — and therefore required to
  register — if it processes the personal data of **more than 200 data subjects
  in six months**, or operates in a listed sector. Ownashop stores customer
  records for every trader, so 200 people is a handful of active businesses.
  `[OWNER: budget for NDPC registration and its fees; assign the filing]`
  `[LEGAL: confirm Ownashop's tier and whether its role is controller, processor,
  or both]`
- Cross-border transfer rules apply because hosting and email processing happen
  outside Nigeria. `[LEGAL: confirm the adequacy/consent route relied on]`
- **Response timing:** the Act requires a response "without constraint or
  unreasonable delay" (s.34) rather than naming a number of days. The working
  practice in Nigeria is a 30-day target, with an extension for complex requests.
  Ownashop should adopt 30 days internally and say so publicly.

### 4.3 Handling data requests (recommendation)

The owner is unsure who should handle these. Recommended, and small enough to do
this week:

1. **Publish one address** — `privacy@ownashop.com`, forwarding to support. Do
   not publish a personal name. `[OWNER: create the alias]`
2. **Split the two request types**, because they are not the same:
   - **Trader (account holder):** already handled — self-service export
     (`GET /v1/auth/account/export`) and delete (`DELETE /v1/auth/account`), plus
     email. Respond within 30 days.
   - **A trader's customer:** they are not Ownashop's data subject in the usual
     sense; their data belongs to the trader's business. Reply by explaining that
     the trader is the business they dealt with, and forward the request to that
     trader. **Do not hand over customer records without the trader's
     instruction** — releasing one trader's customer list to a third party would
     be a much worse failure than a slow reply.
3. **Keep a simple log** (date, who, what, action, closed) — this is what a
   regulator asks for first, and what makes the 30-day claim real.
4. **Publish the address** in `/privacy` and in the Terms.

`[LEGAL: confirm whether Ownashop must appoint a Data Protection Officer, and
decide whether an EU/UK representative is needed]`

### 4.4 EU/UK readers

- Analytics is consent-gated (PostHog is off until consent) and `/cookies`
  inventories it, because EU/UK ePrivacy rules require consent for non-essential
  cookies. GDPR also applies to EU/UK traders' data.
- `[LEGAL: confirm whether an EU/UK representative is required, and whether the
  current consent banner meets GDPR standard (reject as easy as accept)]`

---

## 5. Consumer protection considerations

`[LEGAL]` Ownashop's positioning may be tested against Nigerian consumer
protection law (the FCCPA 2018 framework) if a customer believes they paid
Ownashop. Two questions for counsel:

1. Does naming the trader clearly on the bill and receipt keep Ownashop outside
   the consumer sale, given Ownashop's brand also appears?
2. If a customer complains to Ownashop anyway, what is the minimum response
   Ownashop must give, and does responding create any obligation?

**Owner decision (2026-12-15):** confirmed — acknowledge, explain that Ownashop
is the software the trader uses, and forward the message to the trader. Ownashop
does not adjudicate the complaint and does not issue refunds on the trader's
sale. `[LEGAL: confirm that responding this way creates no obligation]`

---

## 6. Ownashop's own subscription terms

Facts: 7-day trial, then monthly / six-month / annual, charged through Paystack
on Ownashop's account.

### 6.1 Refund options for Ownashop subscriptions (for the owner to choose)

Owner's current position: **discretionary**. Here is what each option actually
means in practice, so the choice is informed.

| Option | What the customer is told | Cost to you | Main risk |
| --- | --- | --- | --- |
| **A. No refunds** | "Cancelling stops the next renewal. You keep access until the period you paid for ends." | Lowest. No outflow. | A blanket "no refunds" reads as an unfair term to a consumer regulator, and it is the weakest possible defence in a chargeback — you cannot show you honoured a policy. |
| **B. Pro-rated** | "Cancel and we refund the unused whole months of your current period." | Predictable: you only lose unearned revenue. | Manual work every time (no self-service flow), and monthly-seat maths invites arguments about "unused". |
| **C. First-purchase guarantee** | "14 days, no questions asked, on your first payment only." | Low: one window per trader, at the start when the amount is smallest. | Slight abuse risk (buy, export data, refund); mitigated by excluding accounts that already exported or exceeded a usage cap. |
| **D. Discretionary** | "Refunds are considered case by case." | Unknown, and that is the problem: no ceiling, no promise, no predictability. | "Discretionary" alone promises nothing, so a refused customer's only route is a Paystack chargeback — and an undefined policy loses those. |

**Recommendation: D with a published floor.** Keep discretion (so you can be
generous with billing mistakes and outages), but bind yourself in the Terms to
four cases you will always refund, and say everything else is discretionary:

1. A **duplicate charge** — two payments for the same period.
2. A charge taken **after the trader cancelled** or after they were told the
   subscription ended.
3. A **service outage** that stopped them using Ownashop for a sustained period
   `[OWNER: pick the threshold — 7 days of a paid month is a defensible line]`.
4. An **accidental annual purchase** reported within 14 days, where the account
   has not been used materially since payment.

Why this is better than pure discretion: it is still your policy, it costs almost
nothing (those four cases are rare and mostly your own error), it makes the Terms
enforceable and fair, and it removes the "there was no refund policy" argument in
a dispute.

**Decision needed:** choose A, B, C, or D-with-floor. The probe threshold in
item 3 is also yours. Nothing can be published until this is chosen.

### 6.2 Still open on subscriptions

- **Renewal:** whether plans auto-renew and how that is disclosed. `[OWNER]`
- **Cancellation:** how a trader stops renewing, and when access ends.
  `[OWNER]`
- **Failed payment / dunning:** the subscription goes past due and writes are
  limited; reading continues. `[OWNER: confirm the exact wording of what stops]`
- **Price changes:** `[OWNER: notice period and method]`

---

## 6.3 Governing law and jurisdiction (recommendation)

Owner has not fixed this yet and asked for a recommendation to review.

**Recommend:**

- **Governing law:** the laws of the Federal Republic of Nigeria.
- **Jurisdiction:** the courts of **Lagos State**, exclusive.
- **Before proceedings:** a mandatory 30-day good-faith negotiation step (email
  to the address published in the Terms, then escalation).

**Why Lagos State courts rather than arbitration:** Nigeria's Arbitration and
Mediation Act 2023 governs arbitration and would work, but arbitration costs a
fixed fee and often a tribunal before you recover anything — which is
disproportionate for a subscription dispute worth a few months of fees. Lagos
State courts are where a Lagos-based business would be sued anyway, and they keep
small claims cheap.

**When to prefer arbitration instead:** if you would rather disputes stay private,
or if you expect larger B2B customers later. In that case the clause should name
the seat (Lagos), the number of arbitrators (one), and the language (English).

`[LEGAL: confirm both, and confirm whether "exclusive" jurisdiction is
enforceable against a trader based outside Lagos]`

---

## 7. Documents to produce

| Document | Status | Blocked on |
| --- | --- | --- |
| `/privacy` | Live; customer records disclosed 2026-12-15 | `[OWNER]` alias to publish |
| `/cookies` | Live | — |
| `/terms` | **Drafted** in `tasks/legal-drafts.md` (2026-12-15) | entity registration; refund choice (§6.1) |
| Refund & cancellation policy (Ownashop subscriptions) | Open — options given, choice pending | §6.1 decision |
| Trader sales policy (refunds, chargebacks, pauses) | Drafted | counsel |
| Data processing agreement | Not written | §4.1 |
| Sub-processor list | Not written | §4.1 `[OWNER]` |
| Customer-record retention policy | Not written | §4.1 `[OWNER]` |
| NDPC registration | Not started | §4.2 `[OWNER]` |

---

## 8. Owner answers recorded (2026-12-15)

| Question | Answer given | Consequence for the documents |
| --- | --- | --- |
| Legal entity | **Not yet registered.** Trading name **Ownashop** only; registration in progress. | Terms name "Ownashop" as the operator and leave a clearly marked slot for the registered entity and number. **Do not publish until that slot is filled** — a Nigerian business name is not a separate legal person, so the individual behind it carries unlimited liability. |
| Registered address | **1 Awoyokun Street, Onipanu, Lagos, Nigeria** | Use as the service-of-notices address in the Terms and in `/privacy`. |
| Governing law / courts | Owner has none yet; asked for a recommendation | Adopt the §6.3 recommendation pending review: Nigerian law, Lagos State courts, 30-day negotiation first. |
| Refund policy | **Discretionary** | Options and a recommended floor are in §6.1. Still needs a decision. |
| Prohibited goods | Drugs the Nigerian government treats as criminal; research requested for the rest | §3.2 gives a statute-backed list, including the tobacco online-sale ban. |
| Data protection requests | Owner unsure, asked for advice | §4.3 gives a 30-day, single-address process split between account holders and traders' customers. |
| Trading name on the bill | **Confirmed** — what the bill shows is correct | No change needed; already shipped and tested. |
| Trader's customer complains to Ownashop | **Confirmed** — acknowledge, explain, forward; do not adjudicate | Written into §5 and into the Terms draft. |

### Still needed from the owner

1. **Registered entity name and number** once CAC registration completes (or a
   decision to publish as a sole trader, which is possible but exposes personal
   assets — worth a conversation).
2. **Refund choice** — A, B, C, or D-with-floor (§6.1), plus the outage threshold.
3. Whether subscriptions **auto-renew**, and the notice given before a price
   change.
4. The **`privacy@` alias** (or decision to use `support@`).
5. What happens when a trader is found selling a prohibited item — warning,
   paused online payments, or termination (§3.2).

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
9. Can Ownashop contract as an unregistered business name, or must CAC
   registration complete first — and who is liable if it publishes first?
10. Is "exclusive jurisdiction of Lagos State courts" enforceable against a
    trader based outside Lagos?
11. Does the tobacco online-sale ban (NTCA 2015 s.13(4)) create any obligation on
    Ownashop as the payment-enabled software, not the seller?

---

## 10. What is deliberately not decided here

Volume of disputes, pricing, tax treatment of trader sales (VAT and who remits),
and the liability cap are business or tax questions, not product facts. No
number in this document is a commitment except the two the owner already made:
**2 lost chargebacks in 90 days pauses online payments**, and **the trader
absorbs the dispute fee**.

Sources used for the research in §3.2 and §4.2 (checked 2026-12-15): NDLEA Act
Cap N30 LFN 2010 (s.11); National Tobacco Control Act 2015 (s.13(4)); NAFDAC Act;
Nigeria Customs prohibited-imports list; Paystack Acceptable Use Policy; NDPC
updated guidance notice on registration of data controllers/processors of major
importance (the 200-data-subjects-in-six-months test); NDPA 2023 s.34 (response
without unreasonable delay); Arbitration and Mediation Act 2023. Statutes should
be read in full by counsel before any clause is relied on.
