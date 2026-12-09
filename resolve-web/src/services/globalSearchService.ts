const API_BASE_URL = (
  import.meta.env["VITE_API_COMPOSITION_URL"] || "http://localhost:3008"
).replace(/\/$/, "");

export type SearchResultType = "case" | "workflow" | "task" | "user" | "team" | "role";

export interface GlobalSearchItem {
  type: SearchResultType;
  id: string;
  title: string;
  subtitle: string;
  href: string;
  updatedAt: string | null;
  rank: number;
}

export interface GlobalSearchResponse {
  content: GlobalSearchItem[];
  page: number;
  size: number;
  totalElements: number | null;
  totalPages: number | null;
  hasMore: boolean | null;
  resultWindowLimited: boolean;
  completeness: "complete";
  sources: Array<{ type: SearchResultType; status: "available" | "restricted" | "unavailable" }>;
}

interface ApiErrorBody {
  message?: string;
}

export async function searchResolve(
  query: string,
  accessToken: string,
  page: number,
  signal?: AbortSignal,
): Promise<GlobalSearchResponse> {
  const params = new URLSearchParams({ q: query, page: String(page), size: "10" });
  const response = await fetch(`${API_BASE_URL}/api/v1/search?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    ...(signal ? { signal } : {}),
  });
  const body = (await response.json()) as GlobalSearchResponse & ApiErrorBody;
  if (!response.ok) {
    throw new Error(body.message || "Search is temporarily unavailable.");
  }
  return body;
}
