import { Types } from "mongoose";
import customerModel from "../models/customer.model.js";
import productModel from "../models/product.model.js";
import {
  adjustScoreForUnit,
  AUTO_MATCH_SCORE,
  CANDIDATE_SCORE,
  normalizeName,
  phoneTail,
  scoreNameMatch,
} from "../libs/ai/order-parser.js";

/**
 * Name resolution for order capture (Phase 0, Mongo only).
 *
 * Deliberately conservative: a single match is only offered above
 * AUTO_MATCH_SCORE, everything else becomes a "did you mean?" candidate, and a
 * line with no plausible product is reported as unmatched instead of guessed.
 * The vector index (Phase 1) replaces the bounded scans below; the scoring and
 * thresholds stay the same.
 */

const CUSTOMER_SCAN_LIMIT = 500;
const PRODUCT_CANDIDATE_LIMIT = 30;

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
 * Phase 0 reads one bounded page of the tenant's customers and scores it in
 * memory, because phone formats vary and a regex over them is unreliable. A
 * tenant with more than the limit falls back to the vector index in Phase 1.
 */
export const resolveCustomer = async (
  tenantId: string,
  input: { rawName?: string; rawPhone?: string },
): Promise<CustomerResolution> => {
  const rows = await customerModel
    .find({ tenantId: new Types.ObjectId(tenantId), isActive: true })
    .sort({ updatedAt: -1 })
    .limit(CUSTOMER_SCAN_LIMIT)
    .select("name phone")
    .lean();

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
 * token is not first ("milk" in "Peak Milk"). Candidates are then scored with
 * the same pure matcher the vector search will use.
 */
export const resolveProductLine = async (
  tenantId: string,
  input: { rawName: string; unit?: string },
): Promise<ProductResolution> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const normalized = normalizeName(input.rawName);
  if (!normalized) return { match: null, candidates: [] };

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
