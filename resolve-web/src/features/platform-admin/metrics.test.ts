import { describe, expect, it } from "vitest";
import { buildCreatedAtTrend } from "./metrics";

describe("buildCreatedAtTrend", () => {
  it("groups recent records into daily buckets and ignores invalid timestamps", () => {
    const trend = buildCreatedAtTrend(
      [
        { createdAt: "2026-06-01T10:00:00Z" },
        { createdAt: "2026-06-01T15:00:00Z" },
        { createdAt: "not-a-date" },
      ],
      "30d",
      new Date("2026-06-30T12:00:00Z"),
    );

    expect(trend).toHaveLength(30);
    expect(trend[0]?.value).toBe(2);
    expect(trend[29]?.value).toBe(0);
  });

  it("returns twelve month buckets for annual views", () => {
    const trend = buildCreatedAtTrend(
      [{ createdAt: "2026-01-03T00:00:00Z" }, { createdAt: "2026-06-30T00:00:00Z" }],
      "12m",
      new Date("2026-06-30T12:00:00Z"),
    );

    expect(trend).toHaveLength(12);
    expect(trend.map((point) => point.value).reduce((sum, value) => sum + value, 0)).toBe(2);
  });
});
