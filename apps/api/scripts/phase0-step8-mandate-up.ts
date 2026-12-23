/**
 * Phase 0 step 8, UP: the Management Mandate (plan step 8; ADR-007, ADR-023, ADR-025, ADR-030, ADR-040 H6,
 * ADR-046). NOT run automatically. Additive: it writes pm_management_mandates, sets UnitFeeSettings.mandateId
 * and copies fee rows onto closed Mandates. It never writes a Unit Event (the Unit History screen is unchanged).
 *
 * For every Unit (soft-deleted ones included, ADR-030) it makes the same call the application makes after
 * every Ownership write (pm syncMandatesForUnit), with origin BACKFILL:
 *   - one Mandate per Ownership row (BACKFILL), open while the Ownership is active, closed otherwise;
 *   - one Mandate for each span the Company held the Unit with no Owner recorded (BACKFILL_ASSUMED), from
 *     the earliest Ownership or Lease date, else the Unit's creation date (ADR-023); the last span, when no
 *     Ownership is active, is the Unit's open Mandate;
 *   - every closed Mandate it writes carries feesAreAssumed = true (ADR-025); the open one false;
 *   - the Unit's fee rows (live and soft-deleted) attach to the open Mandate, keeping their id and
 *     updatedAt; each closed Owner Mandate carries today's live terms frozen on itself (closedFeeTerms,
 *     ADR-025); a soft-deleted row stays history and charges nothing (ADR-040 H6);
 *   - periodApportionment is the schema default, WHOLE_PERIOD (ADR-046).
 * It creates the partial unique index (one active Mandate per Unit) first, and runs each Unit's sync in
 * its own transaction, so a data fault that would plan two open Mandates (two active Ownerships) fails
 * that Unit and leaves it exactly as it was: no Mandate, its fee rows unattached, the problem reported
 * (ledger review D6). A cutover does not proceed with any step 8 problem.
 *
 * Then it checks: every non-deleted Unit has exactly one open Mandate; every fee row has a Mandate; every
 * live fee row is on its Unit's open Mandate; the Unit
 * Event count is unchanged and the step 7 Unit History check gives the same answer before and after (the
 * Unit History screen's output cannot move); and it reports the counts of origin and feesAreAssumed, live
 * and deleted apart.
 *
 * Safe to re-run: a Unit already in line gets nothing. Run `npx prisma db push` first. Usage:
 *   npx ts-node -r tsconfig-paths/register scripts/phase0-step8-mandate-up.ts [--dry-run]   (or DRY_RUN=1)
 * Golden-master hook (steps 3-8): GM_BEFORE_EXERCISE=scripts/phase0-through-step8.ts
 */
import "dotenv/config";
import fs from "fs";
import path from "path";
import type { Prisma, PrismaClient } from "@prisma/client";
import { ensureOneActiveMandateIndex, listIndexNames, ONE_ACTIVE_MANDATE_INDEX } from "@/business/pm/mandate/mandate-index";
import { syncMandatesForUnit, type MandateSyncResult } from "@/business/pm/mandate/mandate.service";
import { checkUnitHistory } from "./phase0-step7-unit-history-up";

type Db = Prisma.TransactionClient & Pick<PrismaClient, "$runCommandRaw" | "$transaction">;

type LiveDeleted = { live: number; deleted: number };
export type Step8Report = {
  dryRun: boolean;
  units: LiveDeleted;
  planned: { created: number; changed: number; closedNow: number };
  mandates: LiveDeleted;
  open: LiveDeleted;
  closed: LiveDeleted;
  origin: Record<"RECORDED" | "BACKFILL" | "BACKFILL_ASSUMED", LiveDeleted>;
  feesAreAssumed: Record<"true" | "false", LiveDeleted>;
  periodApportionment: Record<string, number>;
  feeRows: { total: LiveDeleted; withMandate: LiveDeleted; onOpenMandate: LiveDeleted; attached: number; moved: number };
  closedMandatesWithTerms: number;
  unitEvents: { before: number; after: number };
  /** Step 7's rows-vs-events check, before and after: identical lists, so the Unit History screen cannot have moved. */
  unitHistoryMismatches: { before: string[]; after: string[] };
  index: "CREATED" | "EXISTS" | "not created (dry run)";
  notes: string[];
  problems: string[];
};

const ld = (): LiveDeleted => ({ live: 0, deleted: 0 });
const bump = (c: LiveDeleted, deleted: boolean) => (deleted ? (c.deleted += 1) : (c.live += 1));

export async function mandateStepUp(db: Db, opts: { dryRun: boolean; log: (m: string) => void; logDir: string }): Promise<Step8Report> {
  const units = await db.unit.findMany({ select: { id: true, companyId: true, isDeleted: true }, orderBy: { id: "asc" } });
  const eventsBefore = await db.unitEvent.count();
  const historyBefore = await checkUnitHistory(db);
  const report: Step8Report = {
    dryRun: opts.dryRun,
    units: { live: units.filter((u) => !u.isDeleted).length, deleted: units.filter((u) => u.isDeleted).length },
    planned: { created: 0, changed: 0, closedNow: 0 },
    mandates: ld(), open: ld(), closed: ld(),
    origin: { RECORDED: ld(), BACKFILL: ld(), BACKFILL_ASSUMED: ld() },
    feesAreAssumed: { true: ld(), false: ld() },
    periodApportionment: {},
    feeRows: { total: ld(), withMandate: ld(), onOpenMandate: ld(), attached: 0, moved: 0 },
    closedMandatesWithTerms: 0,
    unitEvents: { before: eventsBefore, after: eventsBefore },
    unitHistoryMismatches: { before: historyBefore.mismatchedUnits, after: historyBefore.mismatchedUnits },
    index: "not created (dry run)",
    notes: [],
    problems: [],
  };
  opts.log(`${opts.dryRun ? "[dry run] " : ""}step 8 Management Mandate: ${JSON.stringify(report.units)} Units; ${eventsBefore} Unit Events before`);

  if (!opts.dryRun) {
    report.index = await ensureOneActiveMandateIndex(db);
    opts.log(`partial unique index ${ONE_ACTIVE_MANDATE_INDEX.name}: ${report.index}`);
  }
  const results: MandateSyncResult[] = [];
  for (const u of units) {
    try {
      const r = opts.dryRun
        ? await syncMandatesForUnit(db, { unitId: u.id, companyId: u.companyId, origin: "BACKFILL", dryRun: true })
        : await db.$transaction((tx) => syncMandatesForUnit(tx, { unitId: u.id, companyId: u.companyId, origin: "BACKFILL" }));
      results.push(r);
      report.planned.created += r.created;
      report.planned.changed += r.changed;
      report.planned.closedNow += r.closedNow;
      report.feeRows.attached += r.feeRowsAttached;
      report.feeRows.moved += r.feeRowsMoved;
      report.closedMandatesWithTerms += r.feeTermsFrozen;
      for (const n of r.notes) report.notes.push(`${u.id}: ${n}`);
    } catch (e) {
      report.problems.push(`Unit ${u.id}: ${(e as Error).message}`);
    }
  }
  fs.mkdirSync(opts.logDir, { recursive: true });
  if (opts.dryRun) {
    opts.log(`would create ${report.planned.created} Mandates and change ${report.planned.changed}; notes ${report.notes.length}; problems ${report.problems.length}`);
    fs.writeFileSync(path.join(opts.logDir, "step8-mandates-dry-run.json"), JSON.stringify(report, null, 2) + "\n");
    return report;
  }

  // ---- Verification and counts.
  const mandates = await db.managementMandate.findMany({ select: { id: true, unitId: true, isActive: true, isDeleted: true, origin: true, feesAreAssumed: true, periodApportionment: true, ownershipId: true, closedFeeTerms: true } });
  for (const m of mandates) {
    bump(report.mandates, m.isDeleted);
    bump(m.isActive ? report.open : report.closed, m.isDeleted);
    bump(report.origin[m.origin], m.isDeleted);
    bump(report.feesAreAssumed[m.feesAreAssumed ? "true" : "false"], m.isDeleted);
    report.periodApportionment[m.periodApportionment] = (report.periodApportionment[m.periodApportionment] ?? 0) + 1;
  }
  const openByUnit = new Map<string, number>();
  for (const m of mandates) if (m.isActive && !m.isDeleted) openByUnit.set(m.unitId, (openByUnit.get(m.unitId) ?? 0) + 1);
  const liveUnitsWithoutOpen = units.filter((u) => !u.isDeleted && !openByUnit.has(u.id)).map((u) => u.id);
  const unitsWithTwoOpen = [...openByUnit].filter(([, n]) => n > 1).map(([id]) => id);
  if (liveUnitsWithoutOpen.length) report.problems.push(`${liveUnitsWithoutOpen.length} live Units without an open Mandate: ${liveUnitsWithoutOpen.slice(0, 10).join(", ")}`);
  if (unitsWithTwoOpen.length) report.problems.push(`${unitsWithTwoOpen.length} Units with more than one open Mandate: ${unitsWithTwoOpen.slice(0, 10).join(", ")}`);
  const openIdByUnit = new Map(mandates.filter((m) => m.isActive && !m.isDeleted).map((m) => [m.unitId, m.id]));
  const rows = await db.unitFeeSettings.findMany({ select: { id: true, unitId: true, mandateId: true, isDeleted: true } });
  for (const r of rows) {
    bump(report.feeRows.total, r.isDeleted);
    if (r.mandateId) bump(report.feeRows.withMandate, r.isDeleted);
    if (r.mandateId && r.mandateId === openIdByUnit.get(r.unitId)) bump(report.feeRows.onOpenMandate, r.isDeleted);
  }
  const liveRowsOffOpen = rows.filter((r) => !r.isDeleted && r.mandateId && openIdByUnit.has(r.unitId) && r.mandateId !== openIdByUnit.get(r.unitId));
  if (liveRowsOffOpen.length) report.problems.push(`${liveRowsOffOpen.length} live fee rows not on their Unit's open Mandate: ${liveRowsOffOpen.slice(0, 10).map((r) => r.id).join(", ")}`);
  const openWithTerms = mandates.filter((m) => m.isActive && m.closedFeeTerms !== null).length;
  if (openWithTerms) report.problems.push(`${openWithTerms} open Mandates carry closedFeeTerms (only closed ones do)`);
  const rowsWithoutMandate = rows.filter((r) => !r.mandateId);
  if (rowsWithoutMandate.length) report.problems.push(`${rowsWithoutMandate.length} fee rows without a Mandate: ${rowsWithoutMandate.slice(0, 10).map((r) => r.id).join(", ")}`);
  const unassumedClosedBackfill = mandates.filter((m) => !m.isActive && m.origin !== "RECORDED" && !m.feesAreAssumed).length;
  if (unassumedClosedBackfill) report.problems.push(`${unassumedClosedBackfill} closed backfilled Mandates without feesAreAssumed (ADR-025)`);
  const assumedOpen = mandates.filter((m) => m.isActive && m.feesAreAssumed).length;
  if (assumedOpen) report.problems.push(`${assumedOpen} open Mandates with feesAreAssumed (only closed backfilled ones carry it)`);
  // The backfill writes WHOLE_PERIOD only; a RECORDED Mandate may already carry PRO_RATA (set by hand, carried on a change of Owner: D5).
  const backfilledOffDefault = mandates.filter((m) => m.origin !== "RECORDED" && m.periodApportionment !== "WHOLE_PERIOD").length;
  if (backfilledOffDefault) report.problems.push(`${backfilledOffDefault} backfilled Mandates with periodApportionment other than WHOLE_PERIOD (all: ${JSON.stringify(report.periodApportionment)})`);
  report.unitEvents.after = await db.unitEvent.count();
  if (report.unitEvents.after !== eventsBefore) report.problems.push(`Unit Events changed ${eventsBefore} -> ${report.unitEvents.after} (step 8 writes none)`);
  const historyAfter = await checkUnitHistory(db);
  report.unitHistoryMismatches = { before: historyBefore.mismatchedUnits, after: historyAfter.mismatchedUnits };
  if (JSON.stringify(historyBefore.mismatchedUnits) !== JSON.stringify(historyAfter.mismatchedUnits)) report.problems.push(`the Unit History check changed: ${historyBefore.mismatchedUnits.length} mismatched Units before, ${historyAfter.mismatchedUnits.length} after`);
  if (!(await listIndexNames(db)).includes(ONE_ACTIVE_MANDATE_INDEX.name)) report.problems.push(`index ${ONE_ACTIVE_MANDATE_INDEX.name} is missing after the run`);

  opts.log(`created ${report.planned.created} Mandates (changed ${report.planned.changed}); Mandates ${JSON.stringify(report.mandates)}, open ${JSON.stringify(report.open)}, closed ${JSON.stringify(report.closed)}`);
  opts.log(`origin ${JSON.stringify(report.origin)}`);
  opts.log(`feesAreAssumed ${JSON.stringify(report.feesAreAssumed)}; periodApportionment ${JSON.stringify(report.periodApportionment)}`);
  opts.log(`fee rows ${JSON.stringify(report.feeRows)}; closed Mandates given frozen terms ${report.closedMandatesWithTerms}`);
  opts.log(`Unit Events ${eventsBefore} -> ${report.unitEvents.after}; Unit History mismatches before/after ${report.unitHistoryMismatches.before.length}/${report.unitHistoryMismatches.after.length}; notes ${report.notes.length}`);
  opts.log(report.problems.length ? `CHECK FAILED: ${report.problems.join("; ")}` : "every live Unit has one open Mandate, every fee row hangs under a Mandate, the Unit History is unchanged");
  fs.writeFileSync(path.join(opts.logDir, "step8-mandates.json"), JSON.stringify({ ...report, perUnit: results }, null, 2) + "\n");
  return report;
}

export default async function hook(client: unknown) {
  const r = await mandateStepUp(client as Db, {
    dryRun: false,
    log: (m) => console.log(`    ${m}`),
    logDir: process.env.PHASE0_LOG_DIR || path.join("golden-master-out", "phase0-logs"),
  });
  if (r.problems.length) throw new Error(`step 8 check failed: ${r.problems.join("; ")}`);
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  (async () => {
    const prisma = (await import("@/lib/prisma")).default;
    try {
      const r = await mandateStepUp(prisma as unknown as Db, { dryRun, log: console.log, logDir: process.env.PHASE0_LOG_DIR || "phase0-logs" });
      if (r.problems.length) process.exitCode = 1;
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  })();
}
