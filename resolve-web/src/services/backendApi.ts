import type { AuthenticatedUser } from "@/lib/auth-context";

type ServiceName =
  | "authentication"
  | "organization"
  | "rbac"
  | "userTeam"
  | "cases"
  | "workflows"
  | "documents"
  | "audit"
  | "notifications"
  | "composition";

const serviceUrls: Record<ServiceName, string> = {
  authentication: import.meta.env["VITE_AUTH_API_URL"] || "http://localhost:4001",
  organization: import.meta.env["VITE_ORGANIZATION_API_URL"] || "http://localhost:3000",
  rbac: import.meta.env["VITE_RBAC_API_URL"] || "http://localhost:4300",
  userTeam: import.meta.env["VITE_USER_TEAM_API_URL"] || "http://localhost:8080",
  cases: import.meta.env["VITE_CASE_API_URL"] || "http://localhost:3003",
  workflows: import.meta.env["VITE_WORKFLOW_API_URL"] || "http://localhost:3004",
  documents: import.meta.env["VITE_DOCUMENT_API_URL"] || "http://localhost:3001",
  audit: import.meta.env["VITE_AUDIT_API_URL"] || "http://localhost:3002",
  notifications: import.meta.env["VITE_NOTIFICATION_API_URL"] || "http://localhost:3007",
  composition: import.meta.env["VITE_API_COMPOSITION_URL"] || "http://localhost:3008",
};

interface ApiError {
  message?: string;
  error?: { message?: string };
  code?: string;
}

export class BackendApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "BackendApiError";
  }
}

export async function apiRequest<T>(
  service: ServiceName,
  path: string,
  accessToken: string,
  options: {
    method?: string;
    body?: unknown;
    headers?: HeadersInit;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  if (!accessToken) throw new BackendApiError("Your session has expired. Sign in again.", 401);
  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);
  headers.set("X-Resolve-Client", "web");
  if (options.body !== undefined && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(`${serviceUrls[service].replace(/\/$/, "")}${path}`, {
    method: options.method ?? "GET",
    headers,
    credentials: "include",
    ...(options.body === undefined
      ? {}
      : { body: options.body instanceof FormData ? options.body : JSON.stringify(options.body) }),
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if (response.status === 204) return undefined as T;
  const body = (await response.json().catch(() => null)) as (T & ApiError) | null;
  if (!response.ok) {
    throw new BackendApiError(
      body?.message || body?.error?.message || `Request failed (${response.status}).`,
      response.status,
      body?.code,
    );
  }
  if (body === null) throw new BackendApiError("The service returned an empty response.", 502);
  return body;
}

export interface Page<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export async function getPage<T>(
  service: ServiceName,
  path: string,
  accessToken: string,
  query: Record<string, string | number | undefined> = {},
): Promise<Page<T>> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ page: 0, size: 100, ...query })) {
    if (value !== undefined) params.set(key, String(value));
  }
  return apiRequest<Page<T>>(service, `${path}?${params}`, accessToken);
}

export async function getAllPages<T>(
  service: ServiceName,
  path: string,
  accessToken: string,
  query: Record<string, string | number | undefined> = {},
): Promise<Page<T>> {
  const firstPage = await getPage<T>(service, path, accessToken, { ...query, page: 0 });
  const maxPages = 10;
  if (firstPage.totalPages > maxPages) {
    throw new BackendApiError(
      `The result set contains ${firstPage.totalElements} records. Narrow the search to load up to ${maxPages * firstPage.size} records.`,
      413,
      "RESULT_SET_TOO_LARGE",
    );
  }

  const pages = [firstPage];
  for (let page = 1; page < firstPage.totalPages; page += 1) {
    pages.push(await getPage<T>(service, path, accessToken, { ...query, page }));
  }

  return {
    ...firstPage,
    content: pages.flatMap((result) => result.content),
  };
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

export function displayUser(user: {
  id: string;
  organizationId: string;
  email: string;
  fullName?: string;
  name?: string;
  status: string;
  teamId?: string | null;
}): AuthenticatedUser {
  return {
    id: user.id,
    organizationId: user.organizationId,
    email: user.email,
    fullName: user.fullName || user.name || user.email,
    permissions: [],
  };
}
