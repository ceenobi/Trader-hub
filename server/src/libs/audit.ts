import {
  AUDIT_ACTIONS,
  AUDIT_GROUPS,
  type AuditAction,
  type AuditGroup,
  type AuditMetadata,
} from "../types/audit.js";

/** Metadata is capped so a careless caller cannot turn a row into a payload. */
const MAX_METADATA_KEYS = 12;
const MAX_METADATA_STRING = 200;

export const truncate = (value: string, max: number): string =>
  value.length <= max ? value : `${value.slice(0, Math.max(0, max - 1))}…`;

/**
 * Keeps primitive metadata only (string, finite number, boolean, null), caps
 * the number of keys and the length of strings. Anything else - nested
 * objects, arrays, undefined, functions - is dropped rather than serialized,
 * because that is where request bodies and personal data would sneak in.
 */
export const sanitizeMetadata = (input: unknown): AuditMetadata | undefined => {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return undefined;
  }

  const entries = Object.entries(input as Record<string, unknown>).slice(
    0,
    MAX_METADATA_KEYS,
  );

  const cleaned: AuditMetadata = {};
  for (const [key, value] of entries) {
    if (typeof value === "string") {
      cleaned[key] = truncate(value, MAX_METADATA_STRING);
    } else if (typeof value === "number" && Number.isFinite(value)) {
      cleaned[key] = value;
    } else if (typeof value === "boolean" || value === null) {
      cleaned[key] = value;
    }
  }

  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
};

export const actionsForGroup = (group: AuditGroup): readonly AuditAction[] =>
  AUDIT_GROUPS[group];

type AuditFilterInput = {
  action?: AuditAction;
  group?: AuditGroup;
  actorId?: string;
  from?: Date;
  to?: Date;
};

/**
 * Turns a validated query into a Mongo filter. Never emits `tenantId`: the
 * caller supplies scope separately, so a query string can never widen it.
 */
export const buildAuditFilter = (
  query: AuditFilterInput,
): Record<string, unknown> => {
  const filter: Record<string, unknown> = {};

  if (query.action) {
    filter.action = query.action;
  } else if (query.group) {
    filter.action = { $in: [...actionsForGroup(query.group)] };
  }

  if (query.actorId) {
    filter.actorId = query.actorId;
  }

  if (query.from || query.to) {
    const range: Record<string, Date> = {};
    if (query.from) range.$gte = query.from;
    if (query.to) range.$lte = query.to;
    filter.createdAt = range;
  }

  return filter;
};

/** True when the range is inverted, i.e. it can only describe nothing. */
export const isEmptyRange = (from?: Date, to?: Date): boolean =>
  Boolean(from && to && from > to);

/** Guards against a caller passing an unknown action at runtime. */
export const isAuditAction = (value: string): value is AuditAction =>
  (AUDIT_ACTIONS as readonly string[]).includes(value);
