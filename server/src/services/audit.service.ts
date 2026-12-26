import { Types } from "mongoose";
import type { Request } from "express";
import logger from "../config/logger.js";
import authUserModel from "../models/auth-user.model.js";
import memberModel from "../models/member.model.js";
import tenantModel from "../models/tenant.model.js";
import AuditLog from "../models/audit-log.model.js";
import type {
  AuditAction,
  AuditActorRole,
  AuditGroup,
  AuditMetadata,
} from "../types/audit.js";
import {
  buildAuditFilter,
  isEmptyRange,
  sanitizeMetadata,
  truncate,
} from "../libs/audit.js";
import { clientIpFromRequest } from "../libs/client-ip.js";
import { scopeStoreFilter, type StoreScope } from "../libs/store-scope.js";

const MAX_SUMMARY = 200;
const MAX_TARGET_TYPE = 40;
const MAX_TARGET_ID = 64;
const MAX_USER_AGENT = 300;

export type RecordAuditInput = {
  tenantId?: string | null;
  actorId?: string | null;
  /** Location the action belongs to; omit for tenant-wide actions. */
  storeId?: string | null;
  /**
   * Optional: when omitted, the actor's current membership role is looked up.
   * Request-level callers should pass `resolveActorRole(req)` instead, because
   * only that can tell platform staff acting on a tenant apart from the
   * tenant's own owner.
   */
  actorRole?: AuditActorRole;
  action: AuditAction;
  targetType?: string;
  targetId?: string | null;
  summary: string;
  metadata?: AuditMetadata | Record<string, unknown>;
  ip?: string;
  userAgent?: string;
};

const TENANT_ROLES: readonly string[] = ["owner", "manager", "staff"];

/** The role to record when the caller did not supply one. */
const lookupActorRole = async (actorId: string): Promise<AuditActorRole> => {
  const member = await memberModel
    .findOne({ userId: actorId, status: "active" })
    .select("role")
    .lean();

  if (!member) return "system";
  return TENANT_ROLES.includes(member.role)
    ? (member.role as AuditActorRole)
    : "staff";
};

/**
 * Writes one audit row. Deliberately swallows every failure: an audit problem
 * must never fail the action it describes, exactly like the location activity
 * trail. Failures are logged so a silent gap can still be spotted.
 */
export const recordAudit = async (
  input: RecordAuditInput,
): Promise<void> => {
  try {
    const actorRole =
      input.actorRole ??
      (input.actorId ? await lookupActorRole(input.actorId) : "system");

    const storeId =
      input.storeId && Types.ObjectId.isValid(input.storeId)
        ? new Types.ObjectId(input.storeId)
        : null;
    await AuditLog.create({
      tenantId: input.tenantId ? new Types.ObjectId(input.tenantId) : null,
      actorId: input.actorId ? new Types.ObjectId(input.actorId) : null,
      ...(storeId && { storeId }),
      actorRole,
      action: input.action,
      ...(input.targetType && {
        targetType: truncate(input.targetType, MAX_TARGET_TYPE),
      }),
      ...(input.targetId && {
        targetId: truncate(input.targetId, MAX_TARGET_ID),
      }),
      summary: truncate(input.summary, MAX_SUMMARY),
      metadata: sanitizeMetadata(input.metadata),
      ...(input.ip && { ip: truncate(input.ip, 60) }),
      ...(input.userAgent && {
        userAgent: truncate(input.userAgent, MAX_USER_AGENT),
      }),
    });
  } catch (error) {
    logger.warn(
      { err: error, action: input.action },
      "Audit row could not be recorded",
    );
  }
};

/**
 * Who is acting, from the request context. Platform staff are recorded as
 * themselves (admin/super_admin) so their actions are never mistaken for the
 * trader's.
 */
export const resolveActorRole = (req: Request): AuditActorRole => {
  const platformRole = req.session?.role;
  if (platformRole === "admin" || platformRole === "super_admin") {
    return platformRole;
  }

  const tenantRole = req.tenant?.role ?? req.session?.tenantRole;
  if (tenantRole === "owner" || tenantRole === "manager" || tenantRole === "staff") {
    return tenantRole;
  }

  return "system";
};

/** Records an action from a request, filling actor, IP and user agent. */
export const recordRequestAudit = async (
  req: Request,
  input: Omit<
    RecordAuditInput,
    "actorId" | "actorRole" | "tenantId" | "ip" | "userAgent"
  > & { tenantId?: string | null },
): Promise<void> => {
  await recordAudit({
    ...input,
    tenantId: input.tenantId ?? req.tenant?.id ?? req.session?.tenantId ?? null,
    actorId: req.session?.userId ?? null,
    actorRole: resolveActorRole(req),
    ip: clientIpFromRequest(req),
    userAgent: req.get("user-agent") ?? undefined,
  });
};

type ListAuditQuery = {
  action?: AuditAction;
  group?: AuditGroup;
  actorId?: string;
  from?: Date;
  to?: Date;
  page: number;
  limit: number;
};

export type AuditLogItem = {
  id: string;
  action: AuditAction;
  actorRole: AuditActorRole;
  actor: { id: string; name: string } | null;
  targetType?: string;
  targetId?: string;
  summary: string;
  metadata?: AuditMetadata;
  ip?: string;
  userAgent?: string;
  createdAt: Date;
};

export type AdminAuditItem = AuditLogItem & {
  tenant: { id: string; name: string } | null;
};

type LeanAuditRow = {
  _id: Types.ObjectId;
  tenantId?: Types.ObjectId | null;
  actorId?: Types.ObjectId | null;
  action: AuditAction;
  actorRole: AuditActorRole;
  targetType?: string;
  targetId?: string;
  summary: string;
  metadata?: AuditMetadata;
  ip?: string;
  userAgent?: string;
  createdAt: Date;
};

/** Shapes raw audit rows and resolves actor names in one query. */
const toAuditItems = async (rows: LeanAuditRow[]): Promise<AuditLogItem[]> => {
  const actorIds = [
    ...new Set(
      rows
        .map((row) => row.actorId?.toString())
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const actors =
    actorIds.length > 0
      ? await authUserModel
          .find({ _id: { $in: actorIds } })
          .select("_id name")
          .lean()
      : [];

  const names = new Map(
    actors.map((actor) => [actor._id.toString(), actor.name as string]),
  );

  return rows.map((row) => ({
    id: row._id.toString(),
    action: row.action,
    actorRole: row.actorRole,
    actor: row.actorId
      ? {
          id: row.actorId.toString(),
          name: names.get(row.actorId.toString()) ?? "Former team member",
        }
      : null,
    targetType: row.targetType,
    targetId: row.targetId,
    summary: row.summary,
    metadata: row.metadata,
    ip: row.ip,
    userAgent: row.userAgent,
    createdAt: row.createdAt,
  }));
};

/** Attaches tenant summaries for admin responses. */
export const attachTenantSummaries = async (
  items: AuditLogItem[],
  rows: LeanAuditRow[],
): Promise<AdminAuditItem[]> => {
  const tenantIds = [
    ...new Set(
      rows
        .map((row) => row.tenantId?.toString())
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const tenants =
    tenantIds.length > 0
      ? await tenantModel
          .find({ _id: { $in: tenantIds } })
          .select("_id name")
          .lean()
      : [];
  const tenantById = new Map(
    tenants.map((tenant) => [
      tenant._id.toString(),
      { id: tenant._id.toString(), name: tenant.name as string },
    ]),
  );

  return items.map((item, index) => {
    const tenantId = rows[index]?.tenantId?.toString();
    return {
      ...item,
      tenant: tenantId ? (tenantById.get(tenantId) ?? null) : null,
    };
  });
};

/**
 * One tenant's history, newest first. Tenant scope is applied here and nowhere
 * else, so a crafted query cannot read another trader's rows.
 */
export const listTenantAudit = async (
  tenantId: string,
  query: ListAuditQuery,
  scope: StoreScope = null,
): Promise<{
  items: AuditLogItem[];
  total: number;
  page: number;
  limit: number;
}> => {
  if (isEmptyRange(query.from, query.to)) {
    return { items: [], total: 0, page: query.page, limit: query.limit };
  }

  const filter = {
    tenantId: new Types.ObjectId(tenantId),
    ...buildAuditFilter(query),
    // Scoped managers only read rows tagged with one of their locations;
    // tenant-wide rows stay with the owner and unrestricted managers.
    ...scopeStoreFilter(scope),
  };

  const [rows, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);

  return {
    items: await toAuditItems(rows as LeanAuditRow[]),
    total,
    page: query.page,
    limit: query.limit,
  };
};

/**
 * Platform-wide history (all tenants plus platform rows), newest first.
 * Used by the admin audit screen when no business is selected.
 */
export const listPlatformAudit = async (
  query: ListAuditQuery,
): Promise<{
  items: AdminAuditItem[];
  total: number;
  page: number;
  limit: number;
}> => {
  if (isEmptyRange(query.from, query.to)) {
    return { items: [], total: 0, page: query.page, limit: query.limit };
  }

  const filter = buildAuditFilter(query);
  const [rows, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);
  const leanRows = rows as LeanAuditRow[];
  const items = await toAuditItems(leanRows);
  return {
    items: await attachTenantSummaries(items, leanRows),
    total,
    page: query.page,
    limit: query.limit,
  };
};

/** Latest platform-staff audit rows, with actor and tenant summaries. */
export const listRecentAdminActivity = async (
  limit = 10,
): Promise<AdminAuditItem[]> => {
  const rows = (await AuditLog.find({
    actorRole: { $in: ["admin", "super_admin"] },
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean()) as LeanAuditRow[];
  const items = await toAuditItems(rows);
  return attachTenantSummaries(items, rows);
};
