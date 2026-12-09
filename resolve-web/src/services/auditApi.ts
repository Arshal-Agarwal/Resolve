import { apiRequest } from "@/services/backendApi";

export interface AuditRecordDto {
  id: string;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  caseId: string | null;
  details: unknown;
  timestamp: string;
}

export interface AuditPageDto {
  content: AuditRecordDto[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface AuditQuery {
  page: number;
  size: number;
  sort: "timestamp,asc" | "timestamp,desc";
  search?: string;
  actorId?: string;
  resourceType?: string;
  from?: string;
  to?: string;
}

function queryString(query: AuditQuery) {
  const params = new URLSearchParams({
    page: String(query.page),
    size: String(query.size),
    sort: query.sort,
  });
  if (query.search) params.set("search", query.search);
  if (query.actorId) params.set("actorId", query.actorId);
  if (query.resourceType) params.set("resourceType", query.resourceType);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  return params.toString();
}

export function searchAudit(
  query: AuditQuery,
  accessToken: string,
  signal?: AbortSignal,
) {
  return apiRequest<AuditPageDto>(
    "audit",
    `/api/v1/audit?${queryString(query)}`,
    accessToken,
    signal ? { signal } : {},
  );
}

export function getCaseAuditTimeline(
  caseId: string,
  query: AuditQuery,
  accessToken: string,
  signal?: AbortSignal,
) {
  return apiRequest<AuditPageDto>(
    "audit",
    `/api/v1/audit/cases/${encodeURIComponent(caseId)}/timeline?${queryString(query)}`,
    accessToken,
    signal ? { signal } : {},
  );
}
