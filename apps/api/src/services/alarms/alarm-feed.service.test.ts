import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The owner's ruling B (14 November 2026): the alarm screens, and its two hard rules.
 *
 *   "A company's administrator sees only that company's alarms, never the platform's. And an
 *    alarm row must never carry another company's data, nor a secret — the redaction list you
 *    already have applies to this screen as it applies to the log."
 *
 * These tests hold the two rules at the database edge, which is where they are worth holding:
 * what the service ASKS the database for (so a missing filter fails here, not in review), and
 * what it hands back (so a secret that reached the store never reaches a screen).
 */

const h = vi.hoisted(() => ({
  postingFailures: [] as Array<Record<string, unknown>>,
  auditLogs: [] as Array<Record<string, unknown>>,
  seen: [] as Array<Record<string, unknown>>,
  wheres: [] as Array<{ model: string; where: unknown }>,
  created: [] as Array<Record<string, unknown>>,
}));

const matches = (row: Record<string, unknown>, where: Record<string, unknown>): boolean =>
  Object.entries(where).every(([key, value]) => {
    if (key === "OR") return (value as Array<Record<string, unknown>>).some((branch) => matches(row, branch));
    if (key === "AND") return (value as Array<Record<string, unknown>>).every((branch) => matches(row, branch));
    if (value !== null && typeof value === "object") {
      const test = value as Record<string, unknown>;
      if ("in" in test) return (test.in as unknown[]).includes(row[key]);
      if ("lt" in test) return (row[key] as Date) < (test.lt as Date);
      if ("isSet" in test) return test.isSet === false ? !(key in row) || row[key] === undefined : key in row;
    }
    return row[key] === value;
  });

const find = (rows: Array<Record<string, unknown>>, model: string, args: { where?: Record<string, unknown>; orderBy?: Record<string, "asc" | "desc">; take?: number }) => {
  h.wheres.push({ model, where: args.where });
  let out = rows.filter((row) => matches(row, args.where ?? {}));
  const order = args.orderBy ? Object.entries(args.orderBy)[0] : undefined;
  if (order) {
    const [field, direction] = order;
    out = [...out].sort((a, b) => {
      const left = new Date(String(a[field])).getTime();
      const right = new Date(String(b[field])).getTime();
      return direction === "desc" ? right - left : left - right;
    });
  }
  return typeof args.take === "number" ? out.slice(0, args.take) : out;
};

vi.mock("@/lib/prisma", () => ({
  default: {
    postingFailure: {
      findMany: async (args: never) => find(h.postingFailures, "postingFailure", args),
      findFirst: async (args: never) => find(h.postingFailures, "postingFailure", args)[0] ?? null,
      count: async (args: never) => find(h.postingFailures, "postingFailure", args).length,
    },
    auditLog: {
      findMany: async (args: never) => find(h.auditLogs, "auditLog", args),
      findFirst: async (args: never) => find(h.auditLogs, "auditLog", args)[0] ?? null,
      count: async (args: never) => find(h.auditLogs, "auditLog", args).length,
    },
    alarmSeen: {
      findMany: async (args: never) => find(h.seen, "alarmSeen", args),
      findFirst: async (args: never) => find(h.seen, "alarmSeen", args)[0] ?? null,
      count: async (args: never) => find(h.seen, "alarmSeen", args).length,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data, id: `as${h.seen.length + 1}`, seenAt: new Date("2026-11-15T09:00:00Z") };
        h.created.push(data);
        h.seen.push(row);
        return row;
      },
    },
  },
}));

const {
  ALARM_SOURCE,
  AlarmNotFoundError,
  listCompanyAlarms,
  listPlatformAlarms,
  markAlarmSeen,
  unseenCompanyAlarms,
} = await import("./alarm-feed.service");

const OURS = "company-a";
const THEIRS = "company-b";

beforeEach(() => {
  h.wheres.length = 0;
  h.created.length = 0;
  h.seen.length = 0;
  h.postingFailures.length = 0;
  h.auditLogs.length = 0;
  h.postingFailures.push(
    { id: "pf1", companyId: OURS, operation: "INVOICE_SYNC", sourceType: "INVOICE", sourceId: "inv1", errorName: "PostingError", errorMessage: "the journal did not balance", createdAt: new Date("2026-11-14T10:00:00Z") },
    { id: "pf2", companyId: OURS, operation: "WAAFI_RECONCILE_FINALIZE", sourceType: "WAAFI_PAY_TRANSACTION", sourceId: "wp1", errorName: "AxiosError", errorMessage: 'request failed apiKey=A1B2C3 merchantUid: "M-9" amount=400', createdAt: new Date("2026-11-15T08:00:00Z") },
    { id: "pf3", companyId: THEIRS, operation: "CATCH_UP", sourceType: "PAYMENT", sourceId: "pay9", errorName: "PostingError", errorMessage: "Bakaaro Plaza, unit 4B, tenant Hodan", createdAt: new Date("2026-11-15T08:30:00Z") },
  );
  h.auditLogs.push(
    { id: "al1", action: "PROCESS_FAULT", entityId: "UNHANDLED_REJECTION", description: "a promise rejected: token=SECRET-1", timestamp: new Date("2026-11-15T07:00:00Z"), isDeleted: false, companyId: null },
    { id: "al2", action: "AUDIT_SOMETHING_ELSE", entityId: "X", description: "not a fault", timestamp: new Date("2026-11-15T07:30:00Z"), isDeleted: false, companyId: null },
    { id: "al3", action: "PROCESS_FAULT", entityId: "UNCAUGHT_EXCEPTION", description: "a Company's fault row that should not be on the platform list", timestamp: new Date("2026-11-15T07:45:00Z"), isDeleted: false, companyId: OURS },
  );
});

describe("ruling B, rule 1: a Company's administrator sees only that Company's alarms", () => {
  it("lists this Company's alarms, newest first, and no other Company's", async () => {
    const page = await listCompanyAlarms({ companyId: OURS });
    expect(page.rows.map((r) => r.id)).toEqual(["pf2", "pf1"]);
    expect(page.rows.some((r) => r.detail.includes("Bakaaro"))).toBe(false);
  });

  it("asks the database for the Company, so the filter cannot be lost in a refactor", async () => {
    await listCompanyAlarms({ companyId: OURS });
    const asked = h.wheres.filter((w) => w.model === "postingFailure");
    expect(asked.length).toBeGreaterThan(0);
    for (const ask of asked) expect((ask.where as { companyId?: string }).companyId).toBe(OURS);
  });

  it("never reaches the platform's store from a Company's list", async () => {
    await listCompanyAlarms({ companyId: OURS });
    expect(h.wheres.some((w) => w.model === "auditLog")).toBe(false);
  });

  it("refuses to mark another Company's alarm, and writes nothing", async () => {
    await expect(markAlarmSeen({ source: ALARM_SOURCE.POSTING_FAILURE, alarmId: "pf3", companyId: OURS, userId: "u1" })).rejects.toBeInstanceOf(AlarmNotFoundError);
    expect(h.created).toEqual([]);
  });

  it("refuses a Company caller marking a platform fault", async () => {
    await expect(markAlarmSeen({ source: ALARM_SOURCE.PROCESS_FAULT, alarmId: "al1", companyId: OURS, userId: "u1" })).rejects.toBeInstanceOf(AlarmNotFoundError);
    expect(h.created).toEqual([]);
  });

  it("refuses platform staff marking a Company's alarm", async () => {
    await expect(markAlarmSeen({ source: ALARM_SOURCE.POSTING_FAILURE, alarmId: "pf1", companyId: null, userId: "u1" })).rejects.toBeInstanceOf(AlarmNotFoundError);
    expect(h.created).toEqual([]);
  });
});

describe("ruling B, rule 2: no secret, and no other Company's data", () => {
  it("redacts a secret that reached the store, on the way out", async () => {
    const page = await listCompanyAlarms({ companyId: OURS });
    const waafi = page.rows.find((r) => r.id === "pf2")!;
    expect(waafi.detail).not.toContain("A1B2C3");
    expect(waafi.detail).not.toContain("M-9");
    expect(waafi.detail).toContain("<redacted>");
    // The context itself is never hidden: the amount is still there.
    expect(waafi.detail).toContain("amount=400");
  });

  it("redacts the platform list the same way", async () => {
    const page = await listPlatformAlarms();
    expect(page.rows[0]!.detail).not.toContain("SECRET-1");
    expect(page.rows[0]!.detail).toContain("<redacted>");
  });

  it("keeps a row carrying a Company off the platform list", async () => {
    const page = await listPlatformAlarms();
    expect(page.rows.map((r) => r.id)).toEqual(["al1"]);
  });
});

describe("ruling B: mark as seen, and nothing else", () => {
  it("marks one alarm, once, and is idempotent", async () => {
    const first = await markAlarmSeen({ source: ALARM_SOURCE.POSTING_FAILURE, alarmId: "pf1", companyId: OURS, userId: "u1" });
    const again = await markAlarmSeen({ source: ALARM_SOURCE.POSTING_FAILURE, alarmId: "pf1", companyId: OURS, userId: "u2" });
    expect(h.created).toHaveLength(1);
    expect(again.seenAt).toEqual(first.seenAt);
    expect(again.seenById).toBe("u1");
  });

  it("files the mark under the caller's own Company", async () => {
    await markAlarmSeen({ source: ALARM_SOURCE.POSTING_FAILURE, alarmId: "pf1", companyId: OURS, userId: "u1" });
    expect(h.created[0]).toMatchObject({ source: "POSTING_FAILURE", alarmId: "pf1", companyId: OURS, seenById: "u1" });
  });

  it("shows the mark on the list and counts what is unseen", async () => {
    expect(await unseenCompanyAlarms(OURS)).toBe(2);
    await markAlarmSeen({ source: ALARM_SOURCE.POSTING_FAILURE, alarmId: "pf1", companyId: OURS, userId: "u1" });
    const page = await listCompanyAlarms({ companyId: OURS });
    expect(page.unseen).toBe(1);
    expect(page.rows.find((r) => r.id === "pf1")!.seenAt).not.toBeNull();
    expect(page.rows.find((r) => r.id === "pf2")!.seenAt).toBeNull();
  });

  it("counts only this Company's marks", async () => {
    h.seen.push({ id: "x", source: "POSTING_FAILURE", alarmId: "pf3", companyId: THEIRS, seenById: "u9", seenAt: new Date() });
    expect(await unseenCompanyAlarms(OURS)).toBe(2);
  });
});

describe("ruling B: newest first, a page at a time", () => {
  it("pages from the cursor and reports the next one", async () => {
    const first = await listCompanyAlarms({ companyId: OURS, limit: 1 });
    expect(first.rows.map((r) => r.id)).toEqual(["pf2"]);
    expect(first.nextBefore).toBe(new Date("2026-11-15T08:00:00Z").toISOString());
    const second = await listCompanyAlarms({ companyId: OURS, limit: 1, before: first.nextBefore! });
    expect(second.rows.map((r) => r.id)).toEqual(["pf1"]);
    expect(second.nextBefore).toBeNull();
  });

  it("says what happened, when, and what raised it", async () => {
    const page = await listCompanyAlarms({ companyId: OURS, limit: 1 });
    const row = page.rows[0]!;
    expect(row.what).toBe("Waafi reconcile finalize failed: AxiosError");
    expect(row.raisedBy).toBe("WAAFI_RECONCILE_FINALIZE");
    expect(row.about).toBe("WAAFI_PAY_TRANSACTION wp1");
    expect(row.at).toEqual(new Date("2026-11-15T08:00:00Z"));
  });
});
