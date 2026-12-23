/**
 * Phase 0 step 7, UP: backfill Unit History from Ownerships and Leases (ADR-012, ADR-032, ADR-044,
 * ADR-030). NOT run automatically. Additive only: it appends core_unit_events rows.
 *
 * For every Unit that has an Ownership or a Lease (soft-deleted ones included, ADR-030), it makes the
 * same call the application makes after every write (core syncOwnershipHistory, pm
 * syncLeaseHistoryForUnit). On rows with no events yet that writes only the minimum set (ADR-032):
 *   OWNERSHIP_BEGAN, plus OWNERSHIP_ENDED when the Ownership has ended;
 *   LEASED, plus LEASE_TERMINATED when the Lease was terminated.
 * The backfill never writes a CORRECTION or a LEASE_RENEWED (checked). authorisedByPersonId is null on every backfilled
 * event (ADR-044: history does not record who authorised past events). Every event it appends has
 * origin BACKFILL; application code writes RECORDED. The down script removes BACKFILL events only.
 *
 * Then it checks, Unit by Unit, that the Unit History view rebuilt from the events equals the view
 * from the rows (src/business/core/unit-history-rules.ts says what the view is and why), and that every
 * event type it wrote is needed for that match (rebuilding without it breaks at least one Unit).
 *
 * Safe to re-run: a Unit whose events already match its rows gets nothing. Run `npx prisma db push`
 * first. Usage: npx ts-node -r tsconfig-paths/register scripts/phase0-step7-unit-history-up.ts [--dry-run]
 * Golden-master hook (steps 5, 6, 7): GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts
 */
import "dotenv/config";
import type { Prisma, PrismaClient } from "@prisma/client";
import { syncOwnershipHistory, toFoldable } from "@/business/core/unit-history.service";
import { mismatches, neededTypes, viewFromRows, type FoldableEvent, type UnitHistoryView } from "@/business/core/unit-history-rules";
import { syncLeaseHistoryForUnit } from "@/business/pm/lease-history";

type Db = Prisma.TransactionClient & Pick<PrismaClient, "$runCommandRaw">;

export type UnitHistoryCheck = {
  units: number;
  mismatchedUnits: string[];
  eventsByType: Record<string, { live: number; deleted: number }>;
  needed: Record<string, { written: number; neededBy: number }>;
  unneededTypes: string[];
  authorisedSet: number;
};

/** Rebuilds every Unit's view from its events and compares it with the view from its rows. */
export async function checkUnitHistory(db: Db): Promise<UnitHistoryCheck> {
  const [ownerships, leases, events] = await Promise.all([
    db.ownership.findMany({ select: { id: true, unitId: true, ownerId: true, startDate: true, endDate: true, isActive: true, isDeleted: true } }),
    db.lease.findMany({
      select: { id: true, unitId: true, startDate: true, endDate: true, terminatedAt: true, isDeleted: true, tenants: { where: { isDeleted: false }, select: { tenantId: true } } },
    }),
    db.unitEvent.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
  ]);
  const unitIds = new Set<string>([...ownerships.map((o) => o.unitId), ...leases.map((l) => l.unitId), ...events.map((e) => e.unitId)]);
  const units: Array<{ unitId: string; rows: UnitHistoryView; events: FoldableEvent[] }> = [];
  for (const unitId of [...unitIds].sort()) {
    units.push({
      unitId,
      rows: viewFromRows(
        ownerships.filter((o) => o.unitId === unitId),
        leases.filter((l) => l.unitId === unitId).map((l) => ({ ...l, tenantIds: l.tenants.map((t) => t.tenantId) })),
      ),
      events: toFoldable(events.filter((e) => e.unitId === unitId)),
    });
  }
  const eventsByType: UnitHistoryCheck["eventsByType"] = {};
  for (const e of events) {
    eventsByType[e.type] ??= { live: 0, deleted: 0 };
    eventsByType[e.type][e.sourceDeleted ? "deleted" : "live"] += 1;
  }
  const needed = neededTypes(units);
  return {
    units: units.length,
    mismatchedUnits: mismatches(units),
    eventsByType,
    needed,
    unneededTypes: Object.entries(needed).filter(([, v]) => v.neededBy === 0).map(([t]) => t),
    authorisedSet: events.filter((e) => e.authorisedByPersonId).length,
  };
}

export async function unitHistoryUp(db: Db, opts: { dryRun: boolean; log: (m: string) => void }) {
  const [o, l] = await Promise.all([
    db.ownership.findMany({ select: { unitId: true } }),
    db.lease.findMany({ select: { unitId: true } }),
  ]);
  const unitIds = [...new Set([...o.map((r) => r.unitId), ...l.map((r) => r.unitId)])].sort();
  const before = await db.unitEvent.count();
  opts.log(`${opts.dryRun ? "[dry run] " : ""}step 7 Unit History: ${unitIds.length} Units with an Ownership or a Lease; ${before} Unit Events already`);
  if (opts.dryRun) return null;

  let appended = 0;
  for (const unitId of unitIds) {
    appended += await syncOwnershipHistory(db, unitId, { origin: "BACKFILL" });
    appended += await syncLeaseHistoryForUnit(db, unitId, { origin: "BACKFILL" });
  }
  const check = await checkUnitHistory(db);
  const problems: string[] = [];
  if (check.mismatchedUnits.length) problems.push(`${check.mismatchedUnits.length} Units whose rebuilt history differs: ${check.mismatchedUnits.slice(0, 10).join(", ")}`);
  if (check.eventsByType.CORRECTION) problems.push("the backfill wrote a CORRECTION (ADR-032: the minimum set has none)");
  if (check.eventsByType.LEASE_RENEWED) problems.push("the backfill wrote a LEASE_RENEWED (ADR-032: the minimum set has none)");
  if (check.unneededTypes.length) problems.push(`event types written but not needed for the match: ${check.unneededTypes.join(", ")}`);
  if (check.authorisedSet) problems.push(`${check.authorisedSet} backfilled events have authorisedByPersonId (ADR-044: null in the backfill)`);
  opts.log(`appended ${appended} Unit Events; by type (live/source-deleted): ${JSON.stringify(check.eventsByType)}`);
  opts.log(`rebuilt view = rows view on ${check.units - check.mismatchedUnits.length}/${check.units} Units; type needed by (Units that break without it): ${JSON.stringify(check.needed)}`);
  opts.log(problems.length ? `CHECK FAILED: ${problems.join("; ")}` : "Unit History rebuilt from events matches the rows on every Unit; every type written is needed");
  return { appended, check, problems };
}

export default async function hook(client: unknown) {
  const r = await unitHistoryUp(client as Db, { dryRun: false, log: (m) => console.log(`    ${m}`) });
  if (r?.problems.length) throw new Error(`step 7 check failed: ${r.problems.join("; ")}`);
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  (async () => {
    const prisma = (await import("@/lib/prisma")).default;
    try {
      const r = await unitHistoryUp(prisma as unknown as Db, { dryRun, log: console.log });
      if (r?.problems.length) process.exitCode = 1;
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  })();
}
