const API_BASE_URL = (
  import.meta.env["VITE_API_COMPOSITION_URL"] || "http://localhost:3008"
).replace(/\/$/, "");

export type DashboardCaseStatus = "open" | "in_review" | "blocked" | "resolved";
export type ServiceState = "operational" | "degraded" | "unavailable";
export type DashboardFailureReason =
  "permission_denied" | "upstream_error" | "unavailable" | "invalid_response";

interface DashboardDiagnostic {
  failureReason?: DashboardFailureReason;
  upstreamStatus?: number;
}

export interface DashboardCase {
  id: string;
  ref: string;
  title: string;
  status: DashboardCaseStatus;
  priority: "low" | "medium" | "high";
  workflowId: string | null;
  ownerUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardActivity {
  id: string;
  actorId: string | null;
  action: string;
  details: string;
  timestamp: string;
  caseId: string | null;
}

export interface DashboardSummary {
  generatedAt: string;
  complete: boolean;
  sources: Array<
    DashboardDiagnostic & { name: string; status: "available" | "restricted" | "unavailable" }
  >;
  cases: {
    total: number;
    byStatus: Record<DashboardCaseStatus, number>;
    byPriority: Record<"low" | "medium" | "high", number>;
    recent: DashboardCase[];
  } | null;
  activeWorkflows: number | null;
  activeUsers: number | null;
  teams: number | null;
  pendingApprovals: number | null;
  documents: {
    total: number | null;
    byScanStatus: Record<"pending" | "scanning" | "clean" | "infected" | "failed", number | null>;
  };
  unreadNotifications: number | null;
  auditEventCount: number | null;
  recentActivity: DashboardActivity[] | null;
  services: {
    checkedAt: string;
    complete: boolean;
    services: Array<DashboardDiagnostic & { name: string; status: ServiceState }>;
  };
}

interface ApiErrorBody {
  message?: string;
}

export async function getDashboardSummary(
  accessToken: string,
  signal?: AbortSignal,
): Promise<DashboardSummary> {
  const response = await fetch(`${API_BASE_URL}/api/v1/dashboard/summary`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    ...(signal ? { signal } : {}),
  });
  const body = (await response.json()) as DashboardSummary & ApiErrorBody;
  if (!response.ok) {
    throw new Error(body.message || "Dashboard information could not be loaded.");
  }
  return body;
}
