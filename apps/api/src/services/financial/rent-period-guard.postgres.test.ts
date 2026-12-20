/**
 * MIGRATION 0006 ON A REAL POSTGRESQL: the database refuses a second live Invoice for a lease's rent period, by the
 * application's own rule (rent-periods.ts: invoiceRentPeriods, rentPeriodsClash), and says it in a shape the
 * application answers as its 409. The rows are written through Prisma, past the application's check.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `rent_period_guard_<pid>`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { dropScratchSchema, hexId, makeScratchSchema, PG_URL, race, type Raw } from "@/test-support/pg-race";
import { findCoveringInvoice, invoiceRentPeriods, rentPeriodsClash, type RentCoverageInvoice } from "./rent-periods";

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  return { ...mod, default: observeTransactions(mod.default as object) };
});

const SCHEMA = `rent_period_guard_${process.pid}`;
const at = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00.000Z` : iso);
const line = (from: string, to: string) => ({ periodStart: at(from).toISOString(), periodEnd: at(to).toISOString(), amount: 100, kind: "CURRENT" });

describe.skipIf(!PG_URL)("one live Invoice per lease and rent period, held by PostgreSQL", { timeout: 120_000 }, () => {
  let raw: Raw;
  let prisma: PrismaClient;
  let isRentPeriodTaken: (err: unknown) => boolean;
  let n = 0;

  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    prisma = (await import("@/lib/prisma")).default;
    ({ isRentPeriodTaken } = await import("./invoice.service"));
  }, 180_000);
  afterAll(async () => {
    await prisma?.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  const newLease = () => hexId(0x1ea5e000 + ++n);
  const store = (leaseId: string | null, from: string, to: string, more: Record<string, unknown> = {}) =>
    prisma.invoice.create({
      data: { companyId: hexId(1), tenantId: hexId(2), unitId: hexId(3), leaseId, invoiceNumber: `G-${++n}`, totalAmount: 100, rentAmount: 100, balance: 100, dueDate: at(from), periodStartDate: at(from), periodEndDate: at(to), ...more } as never,
    });
  /** "stored", "taken" (the constraint, recognised), or the error's own words. */
  const tries = (...a: Parameters<typeof store>) => store(...a).then(() => "stored", (e: Error) => (isRentPeriodTaken(e) ? "taken" : e.message));

  it("refuses the same period and any overlap beyond one shared boundary day", async () => {
    const lease = newLease();
    await store(lease, "2025-03-01", "2025-03-31");
    expect(await tries(lease, "2025-03-01", "2025-03-31")).toBe("taken");
    expect(await tries(lease, "2025-03-15", "2025-04-15")).toBe("taken");
    expect(await tries(lease, "2025-03-30", "2025-04-30")).toBe("taken");
    expect(await tries(lease, "2025-03-31", "2025-04-30")).toBe("stored");
  });
  it("rounds times that are not midnight to the nearest UTC day", async () => {
    const lease = newLease();
    await store(lease, "2025-02-28T21:00:00.000Z", "2025-03-30T21:00:00.000Z"); // 1 to 31 March, stored at UTC+3's midnight
    expect(await tries(lease, "2025-03-01", "2025-03-31")).toBe("taken");
    expect(await tries(lease, "2025-03-31T11:59:59.999Z", "2025-04-30")).toBe("stored");
    const noon = newLease();
    await store(noon, "2025-03-01", "2025-03-31T12:00:00.000Z"); // noon belongs to the next day: 1 April
    expect(await tries(noon, "2025-03-31", "2025-04-30")).toBe("taken");
  });
  it("refuses the same one-day period twice, and lets one-day periods touch a boundary", async () => {
    const lease = newLease();
    await store(lease, "2025-03-05", "2025-03-05");
    expect(await tries(lease, "2025-03-05", "2025-03-05")).toBe("taken");
    expect(await tries(lease, "2025-03-05", "2025-03-31")).toBe("stored");
    expect(await tries(lease, "2025-03-10", "2025-03-10")).toBe("taken");
  });
  it("compares every line of a multi-period Invoice, not its span", async () => {
    const lease = newLease();
    await store(lease, "2025-01-01", "2025-04-30", { rentPeriods: [line("2025-01-01", "2025-01-31"), line("2025-04-01", "2025-04-30")] });
    expect(await tries(lease, "2025-02-01", "2025-02-28")).toBe("stored");
    expect(await tries(lease, "2025-04-01", "2025-04-30")).toBe("taken");
    expect(await tries(lease, "2025-01-01", "2025-05-31", { rentPeriods: [line("2025-01-01", "2025-01-31"), line("2025-05-01", "2025-05-31")] })).toBe("taken");
  });
  it("cancelling or deleting an Invoice frees its period", async () => {
    const lease = newLease();
    const first = await store(lease, "2025-03-01", "2025-03-31");
    await prisma.invoice.update({ where: { id: first.id }, data: { status: "CANCELLED" } });
    const second = await store(lease, "2025-03-01", "2025-03-31");
    await prisma.invoice.update({ where: { id: second.id }, data: { isDeleted: true } });
    expect(await tries(lease, "2025-03-01", "2025-03-31")).toBe("stored");
    // And none of them may come back while another holds it.
    const back = await prisma.invoice.update({ where: { id: first.id }, data: { status: "PENDING" } }).then(() => "stored", (e) => isRentPeriodTaken(e));
    expect(back).toBe(true);
  });
  it("leaves alone an Invoice that bills no rent, and every Invoice without a lease; an old one without a rent amount counts", async () => {
    const lease = newLease();
    await store(lease, "2025-03-01", "2025-03-31");
    expect(await tries(lease, "2025-03-01", "2025-03-31", { rentAmount: 0, includesSecurityDeposit: true })).toBe("stored");
    expect(await tries(lease, "2025-03-01", "2025-03-31", { rentAmount: 0, isUtilityOnly: true })).toBe("stored");
    expect(await tries(lease, "2025-03-01", "2025-03-31", { rentAmount: null })).toBe("taken");
    await store(null, "2025-03-01", "2025-03-31");
    expect(await tries(null, "2025-03-01", "2025-03-31")).toBe("stored");
  });
  it("a malformed or reversed stored period never fails a save: the line is left out", async () => {
    const odd = [null, 7, "x", [], {}, { periodStart: "2025-03-01T00:00:00.000Z" }, { periodStart: "soon", periodEnd: "later" }, { periodStart: "2025-13-45", periodEnd: "2025-02-30T99:00:00Z" }, { periodStart: 1, periodEnd: 2 }, { periodStart: "0000-01-01", periodEnd: "\u0662\u0660\u0662\u0665-03-31" }];
    for (const one of odd) expect(await tries(newLease(), "2025-03-01", "2025-03-31", { rentPeriods: [one] })).toBe("stored");
    expect(await tries(newLease(), "2025-03-01", "2025-03-31", { rentPeriods: { periodStart: "2025-03-01" } })).toBe("stored");
    // With no readable line the Invoice's own period counts, as parseRentPeriods falls back to it.
    const lease = newLease();
    await store(lease, "2025-03-01", "2025-03-31", { rentPeriods: odd.filter((o) => o !== null) });
    expect(await tries(lease, "2025-03-01", "2025-03-31")).toBe("taken");
    expect(await tries(newLease(), "2025-03-31", "2025-03-01")).toBe("stored");
  });

  it("agrees with the application's rule on 3,000 random pairs of Invoices", async () => {
    let seed = 20251220;
    const random = (below: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * below);
    };
    // Days 0..7 with any time of day: short enough that equal, touching, nested and one-day periods are all common.
    const moment = (d: number) => new Date(Date.UTC(2025, 1, 25 + d, random(24), random(60), random(60), random(1000)));
    const period = () => {
      const start = random(8);
      return { periodStart: moment(start), periodEnd: moment(start + random(5)) };
    };
    const forward = (p: { periodStart: Date; periodEnd: Date }) => Math.round(p.periodStart.getTime() / 86_400_000) <= Math.round(p.periodEnd.getTime() / 86_400_000);
    const bill = (): RentCoverageInvoice => {
      const own = period();
      const lines = Array.from({ length: random(4) }, () => ({ ...period(), amount: 1, kind: "CURRENT" as const }));
      return {
        id: "", invoiceNumber: "", periodStartDate: own.periodStart, periodEndDate: own.periodEnd, rentAmount: [null, 0, 100][random(3)],
        rentPeriods: random(2) ? null : lines.map((l) => ({ ...l, periodStart: l.periodStart.toISOString(), periodEnd: l.periodEnd.toISOString() })),
      };
    };
    const pairs: Array<[RentCoverageInvoice, RentCoverageInvoice]> = [];
    while (pairs.length < 3000) {
      const pair: [RentCoverageInvoice, RentCoverageInvoice] = [bill(), bill()];
      // A period that rounds to end before it starts is the one shape the database leaves to the application.
      if (pair.every((i) => invoiceRentPeriods(i).every(forward))) pairs.push(pair);
    }
    const wanted = pairs.map(([a, b]) => invoiceRentPeriods(b).some((p) => findCoveringInvoice([a], p) !== null));
    const columns = (i: RentCoverageInvoice) => [i.rentPeriods ?? null, i.rentAmount, i.periodStartDate.toISOString().slice(0, -1), i.periodEndDate.toISOString().slice(0, -1)];
    const days = (k: number) => `sukaan_invoice_rent_days(CASE WHEN jsonb_typeof(v -> ${k}) = 'null' THEN NULL ELSE v -> ${k} END, (v ->> ${k + 1})::float8, (v ->> ${k + 2})::timestamp, (v ->> ${k + 3})::timestamp)`;
    const rows = await raw.$queryRawUnsafe<Array<{ clash: boolean }>>(
      `SELECT ${days(0)} && ${days(4)} AS clash FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS t(v, n) ORDER BY n`,
      JSON.stringify(pairs.map(([a, b]) => [...columns(a), ...columns(b)])),
    );
    expect(rows.map((r) => r.clash)).toEqual(wanted);
    // Both answers are common, so agreeing is not agreeing on one side only.
    expect(wanted.filter(Boolean).length).toBeGreaterThan(500);
    expect(wanted.filter((w) => !w).length).toBeGreaterThan(500);
    expect(rentPeriodsClash({ periodStart: at("2025-08-01"), periodEnd: at("2025-09-01") }, { periodStart: at("2025-09-01"), periodEnd: at("2025-09-30") })).toBe(false);
  });

  it("two writers that both passed the check: the second is refused by the constraint; two leases at once are both stored", async () => {
    const lease = newLease();
    const write = (l: string) => () => prisma.$transaction((tx) => tx.invoice.create({ data: { companyId: hexId(1), tenantId: hexId(2), unitId: hexId(3), leaseId: l, invoiceNumber: `G-${++n}`, totalAmount: 100, rentAmount: 100, balance: 100, dueDate: at("2025-03-05"), periodStartDate: at("2025-03-01"), periodEndDate: at("2025-03-31") } as never }));
    const same = await race(raw, SCHEMA, write(lease), write(lease));
    expect(same.releasedBecause).toBe("B waits on a lock");
    expect(same.a.ok).toBe(true);
    expect(same.b.ok ? "stored" : isRentPeriodTaken(same.b.thrown)).toBe(true);
    const apart = await race(raw, SCHEMA, write(newLease()), write(newLease()));
    expect(apart.releasedBecause).toBe("B finished");
    expect([apart.a.ok, apart.b.ok]).toEqual([true, true]);
  });
});
