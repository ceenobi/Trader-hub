import { z } from "zod";
import type { ProductSellingUnit } from "../../types/product.js";

/**
 * The order-capture extraction contract.
 *
 * The model only extracts what the trader said. It never returns prices,
 * product ids or totals: money is computed by the server from the catalogue,
 * and the trader reviews the draft before an invoice is issued.
 */
export const orderExtractionSchema = z.object({
  customer: z
    .object({
      rawName: z.string().trim().min(1).max(120).optional(),
      rawPhone: z.string().trim().min(3).max(30).optional(),
    })
    .default({}),
  /** Only a hint for the form; the real balance comes from the server. */
  carryHintKobo: z
    .number()
    .int()
    .min(0)
    .max(1_000_000_000_000)
    .optional(),
  items: z
    .array(
      z.object({
        rawName: z.string().trim().min(1).max(160),
        quantity: z.number().int().min(1).max(1_000_000),
        unit: z.string().trim().max(30).optional(),
      }),
    )
    .min(1)
    .max(50),
  note: z.string().trim().max(300).optional(),
});

export type OrderExtraction = z.infer<typeof orderExtractionSchema>;

/** Validates untrusted model output; null means "ask the trader to type it". */
export const parseOrderExtraction = (value: unknown): OrderExtraction | null => {
  const parsed = orderExtractionSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

/**
 * The rules both prompts (text and photo) share. One copy, so the two inputs
 * cannot drift into different contracts.
 */
const ORDER_EXTRACTION_RULES = `- Return JSON only, with this shape:
  {"customer":{"rawName":"...","rawPhone":"..."},"items":[{"rawName":"...","quantity":1,"unit":"carton"}],"carryHintKobo":0,"note":"..."}
- "rawName" must be the trader's own words for the product or customer. Do not translate, rename or invent products.
- quantity is a positive integer. If a line says "2 cartons", quantity is 2 and unit is "carton".
- Omit a field when the message does not mention it. Never invent a customer, a phone number, a price, or a product.
- carryHintKobo is only for an explicitly mentioned old balance, in kobo (₦1 = 100). Omit it otherwise.
- Keep each item separate even when the message joins them with "and".`;

/**
 * Prompt for the text call. Kept next to the schema so the two cannot drift:
 * the model is told to answer with exactly this shape and nothing else.
 */
export const buildOrderExtractionPrompt = (text: string): string =>
  `You extract a wholesale order from a trader's message. The message may be in English, Nigerian Pidgin, or mix in local words. Traders often write quantities like "3 carton", "2 bags", "half dozen".

Rules:
${ORDER_EXTRACTION_RULES}

Message:
"""
${text}
"""`;

/** Prompt for the photo path: a notebook page, a chat screenshot or a receipt. */
export const buildOrderImagePrompt = (): string =>
  `You read a photo of a wholesale order: a trader's notebook page, a chat screenshot, or a supplier receipt. Handwriting may be rough and mix English with Nigerian Pidgin or local words.

Read only what is visible. If a line is unreadable, leave it out rather than guessing. Do not treat prices printed on a receipt as product names.

Rules:
${ORDER_EXTRACTION_RULES}`;

// ---------------------------------------------------------------------------
// Name matching (pure, shared with the Mongo-only resolver in Phase 0)
// ---------------------------------------------------------------------------

/** Lowercase, strip accents and punctuation, collapse whitespace. */
export const normalizeName = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");

/**
 * Match confidence between what was written and a catalogue name.
 * 1 = identical, 0.9 = one is a prefix of the other, below that = token overlap.
 * The bands are deliberate: only the top two are safe to auto-match.
 */
export const scoreNameMatch = (query: string, candidate: string): number => {
  const left = normalizeName(query);
  const right = normalizeName(candidate);
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (right.startsWith(left) || left.startsWith(right)) return 0.9;

  const leftTokens = new Set(left.split(" "));
  const rightTokens = new Set(right.split(" "));
  const shared = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  if (shared === 0) return 0;
  const union = new Set([...leftTokens, ...rightTokens]).size;
  const jaccard = shared / union;
  const containment = shared / leftTokens.size;
  return Math.min(0.85, jaccard * 0.5 + containment * 0.35);
};

/** Scores at or above this are offered as the single match. */
export const AUTO_MATCH_SCORE = 0.85;
/** Scores at or above this are offered as "did you mean?" candidates. */
export const CANDIDATE_SCORE = 0.4;

const UNIT_ALIASES: Record<string, ProductSellingUnit> = {
  carton: "carton",
  cartons: "carton",
  ctn: "carton",
  ctns: "carton",
  bag: "bag",
  bags: "bag",
  pack: "pack",
  packs: "pack",
  packet: "pack",
  packets: "pack",
  pk: "pack",
  bundle: "bundle",
  bundles: "bundle",
  bale: "bundle",
  bales: "bundle",
  yard: "yard",
  yards: "yard",
  yds: "yard",
  piece: "piece",
  pieces: "piece",
  pcs: "piece",
  pc: "piece",
  unit: "piece",
  units: "piece",
  one: "piece",
};

/** Maps a written unit to the catalogue's selling-unit enum, if it is one. */
export const normalizeSellingUnit = (
  value?: string,
): ProductSellingUnit | undefined => {
  if (!value) return undefined;
  const key = normalizeName(value);
  return UNIT_ALIASES[key];
};

/**
 * A unit that agrees with the product's selling unit is a small tie-breaker,
 * not a reason to match on its own.
 */
export const adjustScoreForUnit = (
  score: number,
  writtenUnit: string | undefined,
  sellingUnit: ProductSellingUnit | string,
): number => {
  const unit = normalizeSellingUnit(writtenUnit);
  if (!unit) return score;
  return unit === sellingUnit ? Math.min(1, score + 0.05) : score;
};

/** Digits-only phone, reduced to the last 10 so +234/0 forms compare equal. */
export const phoneTail = (value: string): string =>
  value.replace(/\D/g, "").slice(-10);
