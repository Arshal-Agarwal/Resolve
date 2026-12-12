import { describe, expect, it } from "vitest";
import { isLocalDashboardPreview } from "./localDemo";

describe("isLocalDashboardPreview", () => {
  it("allows the demo route only on loopback hosts in development", () => {
    for (const route of ["/admin-demo", "/soc", "/health"]) {
      expect(isLocalDashboardPreview(route, "localhost", true)).toBe(true);
      expect(isLocalDashboardPreview(route, "127.0.0.1", true)).toBe(true);
      expect(isLocalDashboardPreview(route, "::1", true)).toBe(true);
    }
  });

  it("rejects production, non-loopback, and other routes", () => {
    expect(isLocalDashboardPreview("/soc", "localhost", false)).toBe(false);
    expect(isLocalDashboardPreview("/health", "192.168.1.5", true)).toBe(false);
    expect(isLocalDashboardPreview("/admin", "localhost", true)).toBe(false);
  });
});
