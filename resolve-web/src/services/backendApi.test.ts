import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest, BackendApiError, getAllPages } from "./backendApi";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getAllPages", () => {
  it("retrieves every bounded page", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            content: [{ id: "first" }],
            page: 0,
            size: 100,
            totalElements: 2,
            totalPages: 2,
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            content: [{ id: "second" }],
            page: 1,
            size: 100,
            totalElements: 2,
            totalPages: 2,
          }),
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await getAllPages<{ id: string }>("cases", "/api/v1/cases", "token");

    expect(result.content).toEqual([{ id: "first" }, { id: "second" }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams.get("page")),
    ).toEqual(["0", "1"]);
  });

  describe("apiRequest", () => {
    it("identifies browser requests for downstream authentication checks", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(new Response(JSON.stringify({ status: "accepted" }), { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);

      await apiRequest("userTeam", "/api/v1/users/user-1/invitations", "token", {
        method: "POST",
      });

      const [, options] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(new Headers(options.headers).get("X-Resolve-Client")).toBe("web");
    });
  });

  it("rejects result sets larger than the client-side bound", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            content: [{ id: "first" }],
            page: 0,
            size: 100,
            totalElements: 1_001,
            totalPages: 11,
          }),
        ),
      ),
    );

    await expect(getAllPages("cases", "/api/v1/cases", "token")).rejects.toBeInstanceOf(
      BackendApiError,
    );
  });
});
