import { apiRequest, type Page } from "@/services/backendApi";

export interface PlatformOrganization {
  id: string;
  name: string;
  slug: string;
  status: "ACTIVE" | "SUSPENDED";
  createdAt: string;
  updatedAt?: string;
  provisioningStatus?: "PENDING" | "COMPLETE" | "FAILED";
}

export interface OrganizationDirectoryQuery {
  page: number;
  size: number;
  name?: string;
  slug?: string;
  status?: PlatformOrganization["status"];
  sort: string;
}

export async function listPlatformOrganizations(
  accessToken: string,
  query: OrganizationDirectoryQuery,
  signal?: AbortSignal,
): Promise<Page<PlatformOrganization>> {
  const params = new URLSearchParams({
    page: String(query.page),
    size: String(query.size),
    sort: query.sort,
  });
  if (query.name) params.set("name", query.name);
  if (query.slug) params.set("slug", query.slug);
  if (query.status) params.set("status", query.status);

  return apiRequest<Page<PlatformOrganization>>(
    "organization",
    `/api/v1/organizations?${params.toString()}`,
    accessToken,
    signal ? { signal } : {},
  );
}

export function getPlatformOrganization(
  id: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<PlatformOrganization> {
  return apiRequest<PlatformOrganization>(
    "organization",
    `/api/v1/organizations/${encodeURIComponent(id)}`,
    accessToken,
    signal ? { signal } : {},
  );
}

export async function getPlatformOrganizationCounts(
  accessToken: string,
  signal?: AbortSignal,
): Promise<{ total: number; active: number }> {
  const [allOrganizations, activeOrganizations] = await Promise.all([
    listPlatformOrganizations(accessToken, { page: 0, size: 1, sort: "createdAt,desc" }, signal),
    listPlatformOrganizations(
      accessToken,
      { page: 0, size: 1, status: "ACTIVE", sort: "createdAt,desc" },
      signal,
    ),
  ]);
  return {
    total: allOrganizations.totalElements,
    active: activeOrganizations.totalElements,
  };
}
