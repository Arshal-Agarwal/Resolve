export type TrendRange = "30d" | "90d" | "12m";

export interface TrendPoint {
  label: string;
  value: number;
}

interface CreatedRecord {
  createdAt: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dayStart(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function buildCreatedAtTrend(
  records: readonly CreatedRecord[],
  range: TrendRange,
  now = new Date(),
): TrendPoint[] {
  const today = dayStart(now);
  const entries = records
    .map((record) => Date.parse(record.createdAt))
    .filter((timestamp) => Number.isFinite(timestamp));

  if (range === "12m") {
    const firstMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
    const points = Array.from({ length: 12 }, (_, index) => {
      const start = Date.UTC(firstMonth.getUTCFullYear(), firstMonth.getUTCMonth() + index, 1);
      const end = Date.UTC(firstMonth.getUTCFullYear(), firstMonth.getUTCMonth() + index + 1, 1);
      return {
        start,
        end,
        label: new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(start),
        value: 0,
      };
    });

    for (const timestamp of entries) {
      const point = points.find((item) => timestamp >= item.start && timestamp < item.end);
      if (point) point.value += 1;
    }

    return points.map(({ label, value }) => ({ label, value }));
  }

  const bucketCount = range === "30d" ? 30 : 13;
  const bucketDays = range === "30d" ? 1 : 7;
  const firstDay = today - (range === "30d" ? 29 : 89) * DAY_MS;
  const formatter = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const points = Array.from({ length: bucketCount }, (_, index) => {
    const start = firstDay + index * bucketDays * DAY_MS;
    return {
      start,
      end: start + bucketDays * DAY_MS,
      label: formatter.format(start),
      value: 0,
    };
  });

  for (const timestamp of entries) {
    const point = points.find((item) => timestamp >= item.start && timestamp < item.end);
    if (point) point.value += 1;
  }

  return points.map(({ label, value }) => ({ label, value }));
}
