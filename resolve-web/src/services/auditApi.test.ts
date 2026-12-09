import { afterEach, describe, expect, it, vi } from "vitest";
import { searchAudit } from "./auditApi";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("searchAudit", () => {
  it("sends actor and date filters to the Audit Service", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          content: [],
          page: 0,
          size: 20,
          totalElements: 0,
          totalPages: 0,
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await searchAudit(
      {
        page: 0,
        size: 20,
        sort: "timestamp,desc",
        actorId: "00000000-0000-4000-8000-000000000001",
        from: "2026-03-01T00:00:00.000Z",
        to: "2026-03-31T23:59:59.999Z",
      },
      "access-token",
    );

    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    const parsedUrl = new URL(url);
    expect(parsedUrl.searchParams.get("actorId")).toBe(
      "00000000-0000-4000-8000-000000000001",
    );
    expect(parsedUrl.searchParams.get("from")).toBe("2026-03-01T00:00:00.000Z");
    expect(parsedUrl.searchParams.get("to")).toBe("2026-03-31T23:59:59.999Z");
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer access-token");
  });
});
