import { queryOptions, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { AuditGroupId, AuditLogResponse } from "@/types";

export type AuditListParams = {
  group?: AuditGroupId;
  actorId?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
};

const buildAuditPath = (params: AuditListParams = {}): string => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const search = query.toString();
  return search ? `/audit?${search}` : "/audit";
};

export const getAuditQuery = (params: AuditListParams = {}) =>
  queryOptions({
    queryKey: ["audit", params],
    queryFn: () => api.get<AuditLogResponse["body"]>(buildAuditPath(params)),
  });

export const useAudit = (params: AuditListParams = {}, enabled = true) =>
  useQuery({ ...getAuditQuery(params), enabled });
