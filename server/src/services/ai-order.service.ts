import { Types } from "mongoose";
import { createHash } from "node:crypto";
import logger from "../config/logger.js";
import { buildCacheKey, getCache, setCache } from "../libs/cache.js";
import customerModel from "../models/customer.model.js";
import productAliasModel from "../models/product-alias.model.js";
import productModel from "../models/product.model.js";
import purchaseOrderModel, {
  type PurchaseOrderItem,
} from "../models/purchase-order.model.js";
import tenantModel from "../models/tenant.model.js";
import {
  AiProviderError,
  getAiProvider,
  type AiProvider,
} from "../libs/ai/provider.js";
import {
  adjustScoreForUnit,
  AUTO_MATCH_SCORE,
  CANDIDATE_SCORE,
  normalizeName,
  parseOrderExtraction,
  phoneTail,
  scoreNameMatch,
  type OrderExtraction,
} from "../libs/ai/order-parser.js";
import {
  getVectorIndex,
  tenantVectorNamespace,
  type VectorIndex,
} from "../libs/ai/vector.js";
import { isStoreInScope, type StoreScope } from "../libs/store-scope.js";
import { recordAudit } from "./audit.service.js";

/**
 * Name resolution for order capture.
 *
 * The chain is exact-ish first, then "did you mean?" candidates: MongoDB always
 * answers (name anchors + in-memory scoring), and Upstash Vector widens the
 * candidate pool when it is configured. A single match is only offered above
 * AUTO_MATCH_SCORE with no near-tie; everything else becomes a candidate and a
 * line with no plausible product is reported unmatched instead of guessed.
 */

const CUSTOMER_SCAN_LIMIT = 500;
const PRODUCT_CANDIDATE_LIMIT = 30;
const VECTOR_TOP_K = 8;
/** Drafts a business can parse per calendar month before the cap answers 429. */
export const AI_ORDER_DRAFT_MONTHLY_LIMIT = 500;

export type CustomerCandidate = {
  id: string;
  name: string;
  phone: string;
  score: number;
};

export type CustomerResolution = {
  match: CustomerCandidate | null;
  candidates: CustomerCandidate[];
};

export type ProductCandidate = {
  id: string;
  name: string;
  category: string;
  sellingUnit: string;
  score: number;
};

export type ProductResolution = {
  match: ProductCandidate | null;
  candidates: ProductCandidate[];
};

const byScore = <T extends { score: number }>(rows: T[]): T[] =>
  rows.sort((left, right) => right.score - left.score);

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Ids the vector index ranks for this text. Failures (unset, down, slow) are a
 * logged no-op: MongoDB matching is the reliable path.
 */
const vectorCandidateIds = async (
  vector: VectorIndex | null,
  namespace: string,
  data: string,
): Promise<string[]> => {
  if (!vector) return [];
  try {
    const matches = await vector.query(namespace, data, VECTOR_TOP_K);
    return matches.flatMap((match) =>
      typeof match.metadata?.entityId === "string"
        ? [match.metadata.entityId]
        : [],
    );
  } catch (error) {
    logger.warn({ err: error }, "Vector matching skipped");
    return [];
  }
};

/**
 * Phase 0 read one bounded page of customers and scored it in memory, because
 * phone formats vary and a regex over them is unreliable. The vector index
 * widens the pool by name; a tenant larger than the limit still falls back to
 * the page plus vector hits.
 */
export const resolveCustomer = async (
  tenantId: string,
  input: { rawName?: string; rawPhone?: string },
  vectorIndex: VectorIndex | null = getVectorIndex(),
): Promise<CustomerResolution> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const rows = await customerModel
    .find({ tenantId: tenantObjectId, isActive: true })
    .sort({ updatedAt: -1 })
    .limit(CUSTOMER_SCAN_LIMIT)
    .select("name phone")
    .lean();

  const extraIds = input.rawName
    ? await vectorCandidateIds(
        vectorIndex,
        tenantVectorNamespace(tenantId),
        input.rawName,
      )
    : [];
  const known = new Set(rows.map((row) => row._id.toString()));
  const missing = extraIds.filter(
    (id) => !known.has(id) && Types.ObjectId.isValid(id),
  );
  if (missing.length > 0) {
    const extra = await customerModel
      .find({
        _id: { $in: missing.map((id) => new Types.ObjectId(id)) },
        tenantId: tenantObjectId,
        isActive: true,
      })
      .select("name phone")
      .lean();
    rows.push(...extra);
  }

  const wantedPhone = input.rawPhone ? phoneTail(input.rawPhone) : "";
  const scored: CustomerCandidate[] = rows.map((row) => {
    const phoneScore =
      wantedPhone && phoneTail(row.phone) === wantedPhone ? 1 : 0;
    const nameScore = input.rawName
      ? scoreNameMatch(input.rawName, row.name)
      : 0;
    return {
      id: row._id.toString(),
      name: row.name,
      phone: row.phone,
      score: Math.max(phoneScore, nameScore),
    };
  });

  const candidates = byScore(
    scored.filter((row) => row.score >= CANDIDATE_SCORE),
  ).slice(0, 3);
  const best = candidates[0];
  return {
    // A near-tie is ambiguous even above the threshold ("Milk" vs two milks).
    match:
      best &&
      best.score >= AUTO_MATCH_SCORE &&
      (!candidates[1] || best.score - candidates[1].score >= 0.05)
        ? best
        : null,
    candidates,
  };
};

/**
 * Finds products by anchoring each significant token at the start of a name
 * (the name index can serve those), plus a substring query for names where the
 * token is not first ("milk" in "Peak Milk"), then widens with vector hits.
 */
export const resolveProductLine = async (
  tenantId: string,
  input: { rawName: string; unit?: string },
  vectorIndex: VectorIndex | null = getVectorIndex(),
): Promise<ProductResolution> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const normalized = normalizeName(input.rawName);
  if (!normalized) return { match: null, candidates: [] };

  // The trader's own vocabulary wins over any fuzzy score: an alias was
  // confirmed by a human on an earlier draft.
  const alias = await productAliasModel
    .findOne({ tenantId: tenantObjectId, rawName: normalized })
    .select("productId")
    .lean();
  if (alias) {
    const product = await productModel
      .findOne({
        _id: alias.productId,
        tenantId: tenantObjectId,
        archivedAt: { $exists: false },
      })
      .select("name category sellingUnit")
      .lean();
    if (product) {
      return {
        match: {
          id: product._id.toString(),
          name: product.name,
          category: product.category,
          sellingUnit: product.sellingUnit,
          score: 1,
        },
        candidates: [],
      };
    }
  }

  const tokens = normalized
    .split(" ")
    .filter((token) => token.length >= 3)
    .slice(0, 6);
  const anchored = (tokens.length > 0 ? tokens : [normalized]).map((token) => ({
    name: new RegExp(`^${escapeRegex(token)}`, "i"),
  }));

  const rows = await productModel
    .find({
      tenantId: tenantObjectId,
      archivedAt: { $exists: false },
      $or: [
        ...anchored,
        { name: new RegExp(escapeRegex(normalized), "i") },
      ],
    })
    .limit(PRODUCT_CANDIDATE_LIMIT)
    .select("name category sellingUnit")
    .lean();

  const extraIds = await vectorCandidateIds(
    vectorIndex,
    tenantVectorNamespace(tenantId),
    input.rawName,
  );
  const known = new Set(rows.map((row) => row._id.toString()));
  const missing = extraIds.filter(
    (id) => !known.has(id) && Types.ObjectId.isValid(id),
  );
  if (missing.length > 0) {
    const extra = await productModel
      .find({
        _id: { $in: missing.map((id) => new Types.ObjectId(id)) },
        tenantId: tenantObjectId,
        archivedAt: { $exists: false },
      })
      .select("name category sellingUnit")
      .lean();
    rows.push(...extra);
  }

  const scored: ProductCandidate[] = rows.map((row) => ({
    id: row._id.toString(),
    name: row.name,
    category: row.category,
    sellingUnit: row.sellingUnit,
    score: adjustScoreForUnit(
      scoreNameMatch(input.rawName, row.name),
      input.unit,
      row.sellingUnit,
    ),
  }));

  const candidates = byScore(
    scored.filter((row) => row.score >= CANDIDATE_SCORE),
  ).slice(0, 5);
  const best = candidates[0];
  return {
    // Two products can share every token the trader wrote; ask instead of
    // picking one of them.
    match:
      best &&
      best.score >= AUTO_MATCH_SCORE &&
      (!candidates[1] || best.score - candidates[1].score >= 0.05)
        ? best
        : null,
    candidates,
  };
};

// ---------------------------------------------------------------------------
// Draft
// ---------------------------------------------------------------------------

export type OrderDraftLine = {
  rawName: string;
  quantity: number;
  unit?: string;
  match: ProductCandidate | null;
  candidates: ProductCandidate[];
};

export type OrderDraft = {
  customer: CustomerResolution & {
    rawName?: string;
    rawPhone?: string;
  };
  items: OrderDraftLine[];
  /** Lines no candidate could explain: the trader picks them by hand. */
  unmatched: string[];
  carryHintKobo?: number;
  note?: string;
  /** What was heard, for a voice order; shown so the trader can check it. */
  transcript?: string;
};

export type OrderDraftResult =
  | { success: true; draft: OrderDraft }
  | { success: false; status: number; message: string };

const monthKey = (date: Date): string => date.toISOString().slice(0, 7);

const EXTRACTION_CACHE_TTL_SECONDS = 24 * 60 * 60;

/**
 * Cache key for one text extraction. Scoped by tenant on purpose: the value
 * holds the trader's own words, and the shared Redis must never be a way to
 * read another business's message fragments. The text is normalized, so a
 * difference in case or punctuation still hits the same entry.
 */
export const orderExtractionCacheKey = (
  tenantId: string,
  text: string,
): string =>
  buildCacheKey(
    "ai:order-extract",
    `${tenantId}:${createHash("sha256").update(normalizeName(text)).digest("hex")}`,
  );

const readCachedExtraction = async (
  key: string,
): Promise<OrderExtraction | null> => {
  const cached = await getCache(key);
  if (!cached) return null;
  try {
    return parseOrderExtraction(JSON.parse(cached));
  } catch {
    return null;
  }
};

/**
 * Claims one draft from this month's allowance. Atomic so two requests cannot
 * both slip past the cap; the month rollover retries the guarded update once.
 */
const reserveDraftSlot = async (
  tenantId: Types.ObjectId,
  month: string,
): Promise<boolean> => {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const within = await tenantModel.findOneAndUpdate(
      {
        _id: tenantId,
        aiEnabled: true,
        "aiUsage.month": month,
        "aiUsage.count": { $lt: AI_ORDER_DRAFT_MONTHLY_LIMIT },
      },
      { $inc: { "aiUsage.count": 1 } },
      { returnDocument: "after" },
    );
    if (within) return true;

    const rolled = await tenantModel.findOneAndUpdate(
      { _id: tenantId, aiEnabled: true, "aiUsage.month": { $ne: month } },
      { $set: { aiUsage: { month, count: 1 } } },
      { returnDocument: "after" },
    );
    if (rolled) return true;
    // The rollover lost a race: retry the guarded increment against the new month.
  }
  return false;
};

const releaseDraftSlot = async (
  tenantId: Types.ObjectId,
  month: string,
): Promise<void> => {
  await tenantModel.updateOne(
    { _id: tenantId, "aiUsage.month": month, "aiUsage.count": { $gt: 0 } },
    { $inc: { "aiUsage.count": -1 } },
  );
};

/**
 * Turns a trader's message into a reviewed draft. It never creates an invoice:
 * the client fills the normal form and the existing issue endpoint revalidates
 * stock, credit and pricing.
 */
export const buildOrderDraftService = async ({
  tenantId,
  actorId,
  actorRole,
  text,
  photo,
  audio,
  storeId,
  scope,
  provider = getAiProvider(),
  vectorIndex = getVectorIndex(),
  now = new Date(),
}: {
  tenantId: string;
  actorId: string;
  actorRole: "owner" | "manager" | "staff";
  /** Exactly one of text / photo / audio is required. */
  text?: string;
  photo?: string;
  audio?: string;
  storeId: string;
  scope: StoreScope;
  provider?: AiProvider | null;
  vectorIndex?: VectorIndex | null;
  now?: Date;
}): Promise<OrderDraftResult> => {
  const provided = [text, photo, audio].filter(Boolean).length;
  if (provided === 0) {
    return { success: false, status: 400, message: "Add an order to read." };
  }
  if (provided > 1) {
    return {
      success: false,
      status: 400,
      message: "Send one of a message, a photo or a recording.",
    };
  }
  if (!isStoreInScope(scope, storeId)) {
    return {
      success: false,
      status: 403,
      message: "You do not have access to this location.",
    };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const tenant = await tenantModel
    .findById(tenantObjectId)
    .select("aiEnabled")
    .lean();
  if (!tenant?.aiEnabled) {
    return {
      success: false,
      status: 403,
      message: "Order capture is turned off for this business.",
    };
  }
  if (!provider) {
    return {
      success: false,
      status: 503,
      message: "Order capture is not configured on this server.",
    };
  }

  const month = monthKey(now);
  if (!(await reserveDraftSlot(tenantObjectId, month))) {
    return {
      success: false,
      status: 429,
      message:
        "This business has reached its monthly order-capture limit. Try again next month or type the invoice by hand.",
    };
  }

  let draft: OrderDraft;
  try {
    let extraction: OrderExtraction;
    let transcript: string | undefined;
    if (audio) {
      transcript = await provider.transcribe(audio);
      extraction = await provider.extractOrder(transcript);
    } else if (photo) {
      extraction = await provider.extractOrderFromImage(photo);
    } else {
      const message = text as string;
      const cacheKey = orderExtractionCacheKey(tenantId, message);
      const cachedExtraction = await readCachedExtraction(cacheKey);
      if (cachedExtraction) {
        extraction = cachedExtraction;
      } else {
        extraction = await provider.extractOrder(message);
        // Extraction depends only on the text, so a repeat (a retry, or the
        // same message for another draft) costs nothing for a day.
        await setCache(
          cacheKey,
          JSON.stringify(extraction),
          EXTRACTION_CACHE_TTL_SECONDS,
        );
      }
    }
    const customer = await resolveCustomer(
      tenantId,
      extraction.customer,
      vectorIndex,
    );
    const items: OrderDraftLine[] = [];
    for (const item of extraction.items) {
      const resolved = await resolveProductLine(
        tenantId,
        { rawName: item.rawName, unit: item.unit },
        vectorIndex,
      );
      items.push({
        rawName: item.rawName,
        quantity: item.quantity,
        ...(item.unit && { unit: item.unit }),
        match: resolved.match,
        candidates: resolved.candidates,
      });
    }
    draft = {
      customer: { ...customer, ...extraction.customer },
      items,
      unmatched: items
        .filter((item) => !item.match && item.candidates.length === 0)
        .map((item) => item.rawName),
      ...(extraction.carryHintKobo !== undefined && {
        carryHintKobo: extraction.carryHintKobo,
      }),
      ...(extraction.note && { note: extraction.note }),
      ...(transcript && { transcript }),
    };
  } catch (error) {
    await releaseDraftSlot(tenantObjectId, month);
    logger.warn(
      {
        err:
          error instanceof AiProviderError
            ? { name: error.name, message: error.message, status: error.status }
            : error,
      },
      "Order capture failed",
    );
    return {
      success: false,
      status: 502,
      message:
        "The order could not be read. Try again, or type the invoice by hand.",
    };
  }

  await recordAudit({
    tenantId,
    actorId,
    actorRole,
    storeId,
    action: "ai_order_capture",
    targetType: "tenant",
    targetId: tenantId,
    summary: "Parsed an order into an invoice draft",
    metadata: {
      lines: draft.items.length,
      matched: draft.items.filter((item) => item.match).length,
      unmatched: draft.unmatched.length,
      customerMatched: draft.customer.match ? 1 : 0,
      provider: provider.name,
      input: audio ? "voice" : photo ? "photo" : "text",
    },
  });

  return { success: true, draft };
};

/**
 * Learns the trader's vocabulary from a reviewed draft they chose to apply.
 * Only called after a human confirmed the lines, and only for products the
 * business actually owns. Repeats increase `hits` instead of duplicating.
 */
export const learnOrderAliasesService = async ({
  tenantId,
  matches,
}: {
  tenantId: string;
  matches: Array<{ rawName: string; productId: string }>;
}): Promise<
  { success: true; learned: number } | { success: false; status: number; message: string }
> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const entries = matches
    .map((match) => ({
      rawName: normalizeName(match.rawName),
      productId: match.productId,
    }))
    .filter(
      (entry) => entry.rawName && Types.ObjectId.isValid(entry.productId),
    )
    .slice(0, 10);
  if (entries.length === 0) return { success: true, learned: 0 };

  const productIds = [...new Set(entries.map((entry) => entry.productId))];
  const owned = await productModel.countDocuments({
    _id: { $in: productIds.map((id) => new Types.ObjectId(id)) },
    tenantId: tenantObjectId,
    archivedAt: { $exists: false },
  });
  if (owned !== productIds.length) {
    return { success: false, status: 400, message: "One of the products was not found." };
  }

  await productAliasModel.bulkWrite(
    entries.map((entry) => ({
      updateOne: {
        filter: { tenantId: tenantObjectId, rawName: entry.rawName },
        update: {
          $set: { productId: new Types.ObjectId(entry.productId) },
          $inc: { hits: 1 },
        },
        upsert: true,
      },
    })),
  );

  return { success: true, learned: entries.length };
};

// ---------------------------------------------------------------------------
// Supplier receipt -> purchase-order receipt
// ---------------------------------------------------------------------------

export type PurchaseReceiptDraftLine = {
  /** Index into the purchase order's items array. */
  index: number;
  productId: string;
  variantKey?: string;
  name: string;
  suggestedQuantity: number;
  remainingQuantity: number;
  confidence: number;
};

export type PurchaseReceiptDraft = {
  lines: PurchaseReceiptDraftLine[];
  /** Extracted text that matched no open line. */
  unmatched: string[];
};

/**
 * Reads a supplier's paper invoice and pre-fills the receive form of one
 * purchase order. Advisory only: the trader still submits the receipt through
 * the normal endpoint, which revalidates every quantity.
 */
export const buildPurchaseReceiptDraftService = async ({
  tenantId,
  actorId,
  actorRole,
  purchaseOrderId,
  photo,
  scope,
  provider = getAiProvider(),
  now = new Date(),
}: {
  tenantId: string;
  actorId: string;
  actorRole: "owner" | "manager" | "staff";
  purchaseOrderId: string;
  photo: string;
  scope: StoreScope;
  provider?: AiProvider | null;
  now?: Date;
}): Promise<
  { success: true; draft: PurchaseReceiptDraft } | { success: false; status: number; message: string }
> => {
  if (!Types.ObjectId.isValid(purchaseOrderId)) {
    return { success: false, status: 400, message: "Invalid purchase order." };
  }
  if (!photo) {
    return {
      success: false,
      status: 400,
      message: "Add a photo of the supplier receipt.",
    };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const order = await purchaseOrderModel
    .findOne({
      _id: new Types.ObjectId(purchaseOrderId),
      tenantId: tenantObjectId,
    })
    .lean();
  if (!order || !isStoreInScope(scope, order.storeId.toString())) {
    return { success: false, status: 404, message: "Purchase order not found." };
  }
  if (order.status !== "ordered" && order.status !== "partially_received") {
    return {
      success: false,
      status: 409,
      message: "Only an ordered purchase order can be received.",
    };
  }

  const tenant = await tenantModel
    .findById(tenantObjectId)
    .select("aiEnabled")
    .lean();
  if (!tenant?.aiEnabled) {
    return {
      success: false,
      status: 403,
      message: "Order capture is turned off for this business.",
    };
  }
  if (!provider) {
    return {
      success: false,
      status: 503,
      message: "Order capture is not configured on this server.",
    };
  }

  const month = monthKey(now);
  if (!(await reserveDraftSlot(tenantObjectId, month))) {
    return {
      success: false,
      status: 429,
      message:
        "This business has reached its monthly order-capture limit. Try again next month or type the receipt by hand.",
    };
  }

  let draft: PurchaseReceiptDraft;
  try {
    const extraction = await provider.extractOrderFromImage(photo);

    const remaining = order.items.map((item: PurchaseOrderItem) =>
      Math.max(
        0,
        item.quantity - item.receivedQuantity - (item.cancelledQuantity ?? 0),
      ),
    );
    const suggested = new Map<number, number>();
    const bestScore = new Map<number, number>();
    const unmatched: string[] = [];
    for (const line of extraction.items) {
      let best: { index: number; score: number } | null = null;
      order.items.forEach((item: PurchaseOrderItem, index: number) => {
        if (remaining[index] <= 0) return;
        const score = scoreNameMatch(line.rawName, item.name);
        if (!best || score > best.score) best = { index, score };
      });
      const chosen = best as { index: number; score: number } | null;
      if (!chosen || chosen.score < CANDIDATE_SCORE) {
        unmatched.push(line.rawName);
        continue;
      }
      // Two extracted lines can describe the same order line; never exceed
      // what is still expected.
      suggested.set(
        chosen.index,
        Math.min(
          remaining[chosen.index],
          (suggested.get(chosen.index) ?? 0) + line.quantity,
        ),
      );
      bestScore.set(
        chosen.index,
        Math.max(bestScore.get(chosen.index) ?? 0, chosen.score),
      );
    }

    draft = {
      lines: [...suggested.entries()].map(([index, quantity]) => {
        const item = order.items[index];
        return {
          index,
          productId: item.productId.toString(),
          ...(item.variantKey && { variantKey: item.variantKey }),
          name: item.name,
          suggestedQuantity: quantity,
          remainingQuantity: remaining[index],
          confidence: bestScore.get(index) ?? 0,
        };
      }),
      unmatched,
    };
  } catch (error) {
    await releaseDraftSlot(tenantObjectId, month);
    logger.warn({ err: error }, "Supplier receipt read failed");
    return {
      success: false,
      status: 502,
      message:
        "The receipt could not be read. Try again, or enter the quantities by hand.",
    };
  }

  await recordAudit({
    tenantId,
    actorId,
    actorRole,
    storeId: order.storeId.toString(),
    action: "ai_order_capture",
    targetType: "purchase_order",
    targetId: purchaseOrderId,
    summary: "Read a supplier receipt into a receipt draft",
    metadata: {
      lines: draft.lines.length,
      unmatched: draft.unmatched.length,
      provider: provider.name,
      input: "supplier_receipt",
    },
  });

  return { success: true, draft };
};
