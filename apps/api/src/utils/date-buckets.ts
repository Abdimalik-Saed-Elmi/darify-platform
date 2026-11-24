/** UTC-safe month key YYYY-MM */
export function monthKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

export function startOfUtcMonth(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0));
}

export function endOfUtcMonth(d: Date): Date {
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 23, 59, 59, 999),
  );
}

export function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function enumerateMonths(
  from: Date,
  to: Date,
): Array<{ key: string; start: Date; end: Date }> {
  const out: Array<{ key: string; start: Date; end: Date }> = [];
  let cur = startOfUtcMonth(from);
  const end = endOfUtcMonth(to);
  while (cur.getTime() <= end.getTime()) {
    const start = startOfUtcMonth(cur);
    const e = endOfUtcMonth(cur);
    out.push({ key: monthKey(cur), start, end });
    cur = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() + 1, 1));
  }
  return out;
}

function quarterOf(m: number): 1 | 2 | 3 | 4 {
  if (m < 3) return 1;
  if (m < 6) return 2;
  if (m < 9) return 3;
  return 4;
}

export function quarterKey(d: Date): string {
  const y = d.getUTCFullYear();
  const q = quarterOf(d.getUTCMonth());
  return `${y}-Q${q}`;
}

export function enumerateQuarters(
  from: Date,
  to: Date,
): Array<{ key: string; start: Date; end: Date }> {
  const months = enumerateMonths(from, to);
  const map = new Map<string, { start: Date; end: Date }>();
  for (const m of months) {
    const k = quarterKey(m.start);
    const ex = map.get(k);
    if (!ex) {
      const q = quarterOf(m.start.getUTCMonth());
      const startMonth = (q - 1) * 3;
      const start = new Date(
        Date.UTC(m.start.getUTCFullYear(), startMonth, 1, 0, 0, 0, 0),
      );
      const end = endOfUtcMonth(
        new Date(Date.UTC(m.start.getUTCFullYear(), startMonth + 2, 1)),
      );
      map.set(k, { start, end });
    }
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, { start, end }]) => ({ key, start, end }));
}

export function yearKey(d: Date): string {
  return String(d.getUTCFullYear());
}

export function enumerateYears(
  from: Date,
  to: Date,
): Array<{ key: string; start: Date; end: Date }> {
  const y0 = from.getUTCFullYear();
  const y1 = to.getUTCFullYear();
  const out: Array<{ key: string; start: Date; end: Date }> = [];
  for (let y = y0; y <= y1; y++) {
    out.push({
      key: String(y),
      start: new Date(Date.UTC(y, 0, 1, 0, 0, 0, 0)),
      end: new Date(Date.UTC(y, 11, 31, 23, 59, 59, 999)),
    });
  }
  return out;
}

export type Granularity = "monthly" | "quarterly" | "yearly";

export function enumeratePeriods(
  from: Date,
  to: Date,
  granularity: Granularity,
): Array<{ key: string; start: Date; end: Date }> {
  if (granularity === "quarterly") return enumerateQuarters(from, to);
  if (granularity === "yearly") return enumerateYears(from, to);
  return enumerateMonths(from, to);
}

/** Cap range to at most maxMonths (inclusive span). */
export function capDateRange(
  from: Date,
  to: Date,
  maxMonths: number,
): { from: Date; to: Date } {
  const msPerDay = 86400000;
  const approxMonths =
    (to.getTime() - from.getTime()) / (msPerDay * 30.44);
  if (approxMonths <= maxMonths) return { from, to };
  const cappedFrom = new Date(to.getTime());
  cappedFrom.setUTCMonth(cappedFrom.getUTCMonth() - maxMonths);
  return { from: startOfUtcMonth(cappedFrom), to };
}
