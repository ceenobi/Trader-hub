# AI order capture (v1 spec and phased plan) — 2026-12-22

Status: proposed, not implemented. This is the first AI capability chosen from the
AI brainstorm: turning the messy way orders actually arrive (WhatsApp text, notebook
photos, voice notes) into a reviewed invoice draft. Nothing here is issued without the
trader pressing the existing "issue" action.

## Why this one first

The trader's real competitor is the notebook. Order capture touches every sale, works
for every role that can already create an invoice, and its output (a draft) is safe to
get wrong because the trader reviews it. It also creates the matching machinery
(customer/product resolution) that the later "Ask the books" and data-janitor features
reuse.

## Scope

- **v1:** paste text -> invoice draft.
- **v2:** photograph a notebook page or supplier receipt -> text -> same pipeline.
- **v3:** voice note -> transcript -> same pipeline.
- **Out of scope:** the AI issuing an invoice, editing prices, choosing a store, or
  taking any action in the app. It only fills a draft.

## User flow

1. On `/dashboard/invoices/new` (and the offline form), a "Paste order" button opens a
   sheet: "Paste the WhatsApp message or type what the customer asked for."
2. The trader pastes, e.g.
   `3 carton indomie and 2 bag rice for Mama Ngozi, she carry 45k from last month`
3. Online, the server returns a draft. Offline, the raw text is saved in the existing
   outbox and parsed when the connection returns; the trader can also ignore it and
   type the invoice by hand.
4. The sheet shows:
   - **Customer:** one match, or up to 3 candidates with name + phone ("did you mean?"),
     or "new customer" (pre-fills the create-customer dialog with the extracted name).
   - **Lines:** each raw phrase beside its matched product, quantity and the
     server-priced unit price. Unmatched lines stay in a "needs you" section.
   - **Carry note:** if the text mentions an old balance, it is shown as a hint only;
     the real balance comes from the server, never from the model.
5. "Use this draft" fills the normal invoice form. Stock, credit limit and pricing are
   validated by the existing issue endpoint, exactly as a hand-typed invoice.

## Permission model

Reuses the existing middleware and scope; no new role concept.

| Concern | Rule |
| --- | --- |
| Who can use it | Anyone who can create an invoice today: owner, manager, staff with `requireTenant` (and their `storeIds` scope). |
| What the AI can see | The pasted text, the tenant's product names/categories/units, and candidate customer names. Never balances, phone lists, payments or another tenant's data. |
| What the AI can do | Return a draft. No database writes except the usage/audit records. |
| Applying the draft | The trader's own form submission, through `createInvoiceService` with the normal `StoreScope`. |
| Subscription | `requireActiveSubscription` on the AI endpoint (it costs money per call); drafting is not a read. |
| Feature switch | Owner-level toggle on the business; default off until the provider is configured. |
| Audit | One `ai_order_capture` row per parse: actor, store scope, model, prompt version, counts (lines, matched, unmatched), no raw text. |
| Cost | Per-tenant monthly cap stored on the tenant; the endpoint returns 429 when reached. |

## Server design

New module `server/src/libs/ai/` and `server/src/services/ai-order.service.ts`:

- `provider.ts`: a small interface (`extractOrder`, `embed`) with one OpenAI-compatible
  implementation, configured by `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`,
  `AI_EMBEDDING_MODEL`. If the key is missing the route returns 503 and the client hides
  the button. No vendor is hard-coded into services.
- `order-parser.ts` (pure): Zod schema for the model's structured output. The model only
  extracts intent; it never computes money.
  ```
  {
    customer: { rawName?: string; rawPhone?: string },
    carryHintKobo?: number,          // displayed as a hint only
    items: [{ rawName: string, quantity: number, unit?: string }],
    note?: string
  }
  ```
- `resolve-customer.ts`: phone digits first (normalise `0…`/`234…`/`+234…` against the
  customer directory), then exact case-insensitive name, then Vector top-3.
- `resolve-products.ts`: exact name/SKU, then Vector top-5 per line, then an optional
  second model call that picks from those candidates only (never invents a product id).
- Pricing: after matching, call the existing `priceItems` (server pricing by customer
  profile + quantity breaks). The model never supplies a price.
- Route: `POST /v1/ai/order-draft`
  - `verifySession, requireVerifiedEmail, requireTenant, requireActiveSubscription`
  - Zod: `{ text: string (trim, 1..2000), storeId: ObjectId }` (store must be in scope)
  - a strict limiter (10 requests / minute / user) plus the monthly cap
  - response: `{ customer: { match | candidates }, items: [{ raw, product | candidates, quantity, unitPriceKobo? }], unmatched, carryHintKobo? }`
- No invoice is created by this endpoint.

### Failure behaviour

- Vector down or slow: fall back to Mongo prefix/regex matching; the sheet still works.
- Model down: 502 with "try again or type it by hand"; the offline queue keeps the text.
- Low confidence: return candidates rather than a guess. A wrong silent match is worse
  than an extra tap.
- The endpoint never blocks invoicing: the form is fully usable without it.

## Vector schema (Upstash Vector)

Used only as a derived matching index, never as a source of truth. The Postgres-equivalent
is a cache: it can always be rebuilt from Mongo.

- **Index:** `ownashop-catalogue`, hybrid (dense + sparse) so exact tokens and
  misspellings both rank well. Embedding model configured on the index; sparse text is
  the same document text.
- **Namespace:** one per tenant, `t:<tenantId>`. A query can never cross tenants, and
  deleting a tenant is one namespace delete.
- **Metadata (small, no PII beyond what matching needs):**
  ```json
  { "kind": "product", "entityId": "<objectId>" }
  { "kind": "customer", "entityId": "<objectId>" }
  ```
  Names, phones and prices live in Mongo and are loaded after retrieval; keeping them
  out of the index means an edit does not need a re-embed for display, and account
  deletion does not depend on vector metadata cleanup alone.
- **Document text:**
  - product: `<name> <category> <sellingUnit> <variant option values>`
  - customer: `<name>` (phone matching is a Mongo query, not an embedding)
- **Upsert id:** `product:<id>` / `customer:<id>`.
- **Write path:** after product/customer create/update/archive/restore, publish a
  re-index job (QStash or the existing Workflow client) with the entity id; the worker
  embeds and upserts. Bulk backfill: `npm run reindex:vectors` (idempotent, `--dry-run`).
- **Delete path:** entity archive/delete removes its vector;
  `deleteTenantData` must delete the tenant namespace (otherwise customer names stay in
  Upstash after an account deletion, the same class of bug the audit just found).
- **Learning loop (v2):** a tenant-scoped `productAliases` collection
  `{ tenantId, rawName, productId, hits }`. A confirmed match is checked first, before
  Vector, so the system gets better at each trader's vocabulary ("milk" -> Peak Milk).

## Privacy and compliance

- The AI provider becomes a sub-processor: update `PRIVACY.md`, `/privacy` and the
  sub-processor list before shipping, and confirm no training on submitted data.
- Only the minimum text is sent: the pasted order plus candidate names. No phone
  numbers, balances or payment data.
- Do not log prompts or raw order text. Audit rows carry counts and ids only.
- Image/voice inputs (v2/v3) are sent for processing and not stored by the API; the
  device outbox copy is deleted after a successful parse.

## Phases

### Phase 0 - spike, no Vector (prove the quality)
- [x] Provider interface + one implementation behind env keys.
- [x] Pure parser with 20 real-style fixtures (English, Pidgin, mixed units).
- [x] Mongo prefix matching only; measure how often lines match.
- [x] Decide the confidence thresholds from the results.

**Phase 0 results (2026-12-22):** against a seeded 8-product / 4-customer
catalogue and 19 expected lines, Mongo-only matching auto-matched 12/19 (63%),
found the right product in the match or candidates 19/19 (100%), and produced
0 false positives. Decision: keep `AUTO_MATCH_SCORE` at 0.85 and add a near-tie
guard (a second candidate within 0.05 blocks the auto-match), because a silent
wrong match is worse than one extra tap. Recall is already perfect on clean
names, so Vector's Phase 1 value is scale and messy spelling, not basic recall.

### Phase 1 - text capture with Vector
- [x] Upstash Vector index, tenant namespaces, re-index worker + backfill script.
- [x] Customer and product resolution (exact → alias → Vector → candidate).
- [x] `POST /v1/ai/order-draft` with scope, limiter, cap, audit.
- [x] Client sheet on the invoice form; fills the form.
- [x] Owner toggle + "AI is off" degradation; docs.

**Phase 1 status (2026-12-22):** the server side and the client sheet are built
and tested (service tests cover matching, cap, disabled tenant, provider
failure, scope; the client builds and lints). The offline-parse part of the
outbox entry is deliberately deferred: the sheet keeps its text while it is
open and the invoice form still works offline, but a durable "parse this when
the connection returns" queue needs a place to surface the finished draft.
Alias learning remains Phase 4.

### Phase 2 - photo capture
- [x] Camera/photo picker; downscale before upload; size cap.
- [x] Multimodal extraction to the same `extractOrder` shape.
- [x] Privacy copy: the image is not stored server-side.

### Phase 3 - voice capture
- [x] Record audio; transcription provider; same pipeline.
- [x] Language note: Pidgin/English first; local-language terms wait for the Phase 4 alias table.

### Phase 4 - learning and reuse
- [x] `productAliases` from confirmed drafts.
- [x] Reuse the matcher for supplier-receipt pre-fill.
- [ ] Data janitor (duplicate customer/product suggestions) - a separate slice.

## Acceptance criteria (v1)

- A pasted order produces a draft where every line is either matched (with a
  server-computed price) or listed as unmatched; nothing is created until the trader
  issues the invoice.
- A scoped staff member can only draft against their own store; a foreign `storeId`
  is a 403.
- The endpoint is rate-limited and capped; reaching the cap shows a clear message.
- Offline: the text is kept and parsed on reconnect; discarding removes it.
- No prompt or raw order text appears in logs; one audit row per parse.
- With the AI provider or Vector unavailable, the invoice form still works.

## Risks and open questions

- **Units are the hard part:** "bag", "carton", "piece" may map to one product's
  selling unit or a price break. The sheet should ask rather than guess.
- **Model cost vs a ₦5,000/month plan:** short prompts, top-k retrieval and a small
  model for extraction; measure cost per 1,000 drafts in Phase 0.
- **Local vocabulary:** a per-tenant alias table is the answer, but v1 should ship a
  small seed glossary for common market terms.
- **Which AI provider:** owner decision; the interface keeps it swappable.
- **Upstash Box:** not used. It only earns a place if a later phase executes
  agent-written code or drives a browser in isolation; the existing Render server and
  QStash/Workflow cover these phases.
