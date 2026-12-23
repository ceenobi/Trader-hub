import { Types } from "mongoose";
import customerModel from "../models/customer.model.js";
import productModel from "../models/product.model.js";
import {
  AUTO_MATCH_SCORE,
  normalizeName,
  phoneTail,
  scoreNameMatch,
} from "../libs/ai/order-parser.js";

/**
 * Read-only "data check": finds records that look like the same person or the
 * same product entered twice. It never merges anything - merging customers
 * moves credit and invoices, so a human decides and does it in the normal UI.
 *
 * Bounded on purpose: a market business has hundreds of rows, not millions,
 * and these scans run on request only.
 */
const CUSTOMER_SCAN_LIMIT = 2_000;
const PRODUCT_SCAN_LIMIT = 2_000;

export type DuplicateRecord = {
  id: string;
  name: string;
  detail: string;
};

export type DuplicateGroup = {
  /** Why they were grouped: same phone, same name, or a close name. */
  reason: "phone" | "name" | "similar-name";
  score: number;
  records: DuplicateRecord[];
};

export type DataQualityReport = {
  customers: DuplicateGroup[];
  products: DuplicateGroup[];
};

type Row = { _id: Types.ObjectId; name: string };

/** Drops a row from every later group once it has been reported. */
const groupRows = <T extends Row>(
  rows: T[],
  keyOf: (row: T) => string | null,
  reason: DuplicateGroup["reason"],
  score: number,
  toRecord: (row: T) => DuplicateRecord,
  taken: Set<string>,
): DuplicateGroup[] => {
  const buckets = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }

  const groups: DuplicateGroup[] = [];
  for (const bucket of buckets.values()) {
    const fresh = bucket.filter((row) => !taken.has(row._id.toString()));
    if (fresh.length < 2) continue;
    for (const row of fresh) taken.add(row._id.toString());
    groups.push({ reason, score, records: fresh.map(toRecord) });
  }
  return groups;
};

const customerRecord = (row: {
  _id: Types.ObjectId;
  name: string;
  phone: string;
}): DuplicateRecord => ({
  id: row._id.toString(),
  name: row.name,
  detail: row.phone,
});

const productRecord = (row: {
  _id: Types.ObjectId;
  name: string;
  category: string;
  sellingUnit: string;
}): DuplicateRecord => ({
  id: row._id.toString(),
  name: row.name,
  detail: `${row.category} · per ${row.sellingUnit}`,
});

export const findCustomerDuplicates = async (
  tenantId: string,
): Promise<DuplicateGroup[]> => {
  const rows = await customerModel
    .find({ tenantId: new Types.ObjectId(tenantId), isActive: true })
    .sort({ createdAt: 1 })
    .limit(CUSTOMER_SCAN_LIMIT)
    .select("name phone")
    .lean();
  const taken = new Set<string>();

  // A shared phone number is the strongest signal.
  const byPhone = groupRows(
    rows,
    (row) => (phoneTail(row.phone).length >= 7 ? phoneTail(row.phone) : null),
    "phone",
    1,
    customerRecord,
    taken,
  );
  // Then identical names after punctuation/case/accents.
  const byName = groupRows(
    rows,
    (row) => normalizeName(row.name) || null,
    "name",
    1,
    customerRecord,
    taken,
  );

  // Finally a bounded fuzzy pass: same first word, close full name.
  const remaining = rows.filter((row) => !taken.has(row._id.toString()));
  const buckets = new Map<string, typeof remaining>();
  for (const row of remaining) {
    const first = normalizeName(row.name).split(" ")[0];
    if (!first) continue;
    const bucket = buckets.get(first);
    if (bucket) bucket.push(row);
    else buckets.set(first, [row]);
  }
  const similar: DuplicateGroup[] = [];
  const seen = new Set<string>();
  for (const bucket of buckets.values()) {
    // Bounded pairwise pass: a very common first name cannot explode the work.
    const rowsInBucket = bucket.slice(0, 200);
    for (let left = 0; left < rowsInBucket.length; left += 1) {
      for (let right = left + 1; right < rowsInBucket.length; right += 1) {
        const score = scoreNameMatch(
          rowsInBucket[left].name,
          rowsInBucket[right].name,
        );
        if (score < AUTO_MATCH_SCORE) continue;
        const key = [rowsInBucket[left]._id, rowsInBucket[right]._id]
          .map(String)
          .sort()
          .join(":");
        if (seen.has(key)) continue;
        seen.add(key);
        similar.push({
          reason: "similar-name",
          score,
          records: [rowsInBucket[left], rowsInBucket[right]].map(
            customerRecord,
          ),
        });
      }
    }
  }

  return [...byPhone, ...byName, ...similar].slice(0, 25);
};

export const findProductDuplicates = async (
  tenantId: string,
): Promise<DuplicateGroup[]> => {
  const rows = await productModel
    .find({
      tenantId: new Types.ObjectId(tenantId),
      archivedAt: { $exists: false },
    })
    .sort({ createdAt: 1 })
    .limit(PRODUCT_SCAN_LIMIT)
    .select("name category sellingUnit")
    .lean();

  return groupRows(
    rows,
    (row) => normalizeName(row.name) || null,
    "name",
    1,
    productRecord,
    new Set<string>(),
  ).slice(0, 25);
};

export const getDataQualityReportService = async (
  tenantId: string,
): Promise<DataQualityReport> => {
  const [customers, products] = await Promise.all([
    findCustomerDuplicates(tenantId),
    findProductDuplicates(tenantId),
  ]);
  return { customers, products };
};
