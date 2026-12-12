import { describe, expect, it } from "vitest";
import { canAccessPlatformAdmin } from "./access";

describe("platform administration access", () => {
  it("requires the platform role and dashboard permission", () => {
    expect(canAccessPlatformAdmin({ isPlatformAdmin: true, canViewDashboard: true })).toBe(true);
    expect(canAccessPlatformAdmin({ isPlatformAdmin: false, canViewDashboard: true })).toBe(false);
    expect(canAccessPlatformAdmin({ isPlatformAdmin: true, canViewDashboard: false })).toBe(false);
  });

  it("also requires the module permission when one is requested", () => {
    expect(
      canAccessPlatformAdmin({
        isPlatformAdmin: true,
        canViewDashboard: true,
        canViewModule: false,
      }),
    ).toBe(false);
  });
});
