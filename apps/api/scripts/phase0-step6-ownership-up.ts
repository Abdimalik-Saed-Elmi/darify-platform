/**
 * Phase 0 step 6, UP: Ownership becomes core (ADR-004, ADR-042). NOT run automatically. Additive only.
 *
 *   - `ownerShare` = 10000 (100% in basis points) on every Ownership that has none;
 *   - `personId` = the owner's core Person (the Person whose userId is Ownership.ownerId) on every
 *     Ownership that has none. Step 5 must have run: an Ownership whose owner has no Person is left
 *     without one and listed (log file and report), never guessed.
 *   - soft-deleted Ownerships are included and keep their flag (ADR-030); counts are reported
 *     separately for live and deleted rows.
 * Writes are raw updates, so Ownership.updatedAt is not touched. Safe to re-run: only rows missing a
 * value are written. It then checks that every Ownership has ownerShare 10000, every one whose owner
 * has a Person carries it, and that no Unit has more than one active Ownership (today's behaviour).
 *
 * Run `npx prisma db push` first. Usage (from the API root):
 *   npx ts-node -r tsconfig-paths/register scripts/phase0-step6-ownership-up.ts [--dry-run]   (or DRY_RUN=1)
 * Golden-master hook (steps 5 then 6): GM_BEFORE_EXERCISE=scripts/phase0-through-step6.ts
 */
import "dotenv/config";
import fs from "fs";
import path from "path";
import type { Prisma, PrismaClient } from "@prisma/client";
import { OWNER_SHARE_WHOLE } from "@/business/core/ownership.service";

type Db = Prisma.TransactionClient & Pick<PrismaClient, "$runCommandRaw">;

export type Step6Report = {
  dryRun: boolean;
  ownerships: { live: number; deleted: number };
  ownerShareSet: { live: number; deleted: number };
  personIdSet: { live: number; deleted: number };
  ownerWithoutPerson: string[];
  problems: string[];
};

const split = <T extends { isDeleted: boolean }>(rows: T[]) => ({
  live: rows.filter((r) => !r.isDeleted).length,
  deleted: rows.filter((r) => r.isDeleted).length,
});

export async function ownershipStepUp(db: Db, opts: { dryRun: boolean; log: (m: string) => void; logDir: string }): Promise<Step6Report> {
  const rows = await db.ownership.findMany({
    select: { id: true, ownerId: true, unitId: true, isActive: true, isDeleted: true, ownerShare: true, personId: true },
    orderBy: { id: "asc" },
  });
  const persons = await db.person.findMany({ where: { userId: { not: null } }, select: { id: true, userId: true } });
  const personByLogin = new Map(persons.map((p) => [p.userId as string, p.id]));

  const needShare = rows.filter((r) => r.ownerShare == null);
  const needPerson = rows.filter((r) => r.personId == null && personByLogin.has(r.ownerId));
  const ownerWithoutPerson = rows.filter((r) => r.personId == null && !personByLogin.has(r.ownerId)).map((r) => r.id);

  const report: Step6Report = {
    dryRun: opts.dryRun,
    ownerships: split(rows),
    ownerShareSet: split(needShare),
    personIdSet: split(needPerson),
    ownerWithoutPerson,
    problems: [],
  };
  opts.log(
    `${opts.dryRun ? "[dry run] " : ""}step 6 Ownership: ${JSON.stringify(report.ownerships)} rows; ownerShare to set ${JSON.stringify(report.ownerShareSet)}; personId to set ${JSON.stringify(report.personIdSet)}; owner without a Person ${ownerWithoutPerson.length}`,
  );
  fs.mkdirSync(opts.logDir, { recursive: true });
  fs.writeFileSync(
    path.join(opts.logDir, "step6-ownership-without-person.json"),
    JSON.stringify({ note: "Ownerships whose owner login has no Person (step 5 skips owners without a Company)", ownershipIds: ownerWithoutPerson }, null, 2) + "\n",
  );
  if (opts.dryRun) return report;

  const BATCH = 500;
  for (let i = 0; i < needShare.length; i += BATCH) {
    await db.$runCommandRaw({
      update: "Ownership",
      updates: needShare.slice(i, i + BATCH).map((r) => ({ q: { _id: { $oid: r.id } }, u: { $set: { ownerShare: OWNER_SHARE_WHOLE } } })),
    });
  }
  for (let i = 0; i < needPerson.length; i += BATCH) {
    await db.$runCommandRaw({
      update: "Ownership",
      updates: needPerson
        .slice(i, i + BATCH)
        .map((r) => ({ q: { _id: { $oid: r.id } }, u: { $set: { personId: { $oid: personByLogin.get(r.ownerId) as string } } } })),
    });
  }

  // Verification.
  const after = await db.ownership.findMany({ select: { id: true, ownerId: true, unitId: true, isActive: true, isDeleted: true, ownerShare: true, personId: true } });
  const badShare = after.filter((r) => r.ownerShare !== OWNER_SHARE_WHOLE).length;
  if (badShare) report.problems.push(`${badShare} Ownerships without ownerShare 10000`);
  const wrongPerson = after.filter((r) => personByLogin.has(r.ownerId) && r.personId !== personByLogin.get(r.ownerId)).length;
  if (wrongPerson) report.problems.push(`${wrongPerson} Ownerships whose personId is not their owner's Person`);
  const activePerUnit = new Map<string, number>();
  for (const r of after) if (r.isActive && !r.isDeleted) activePerUnit.set(r.unitId, (activePerUnit.get(r.unitId) ?? 0) + 1);
  const multi = [...activePerUnit.values()].filter((n) => n > 1).length;
  if (multi) report.problems.push(`${multi} Units with more than one active Ownership (reported, not corrected)`);
  opts.log(report.problems.length ? `CHECK FAILED: ${report.problems.join("; ")}` : "every Ownership has ownerShare 100% and its owner's Person; at most one active Ownership per Unit");
  return report;
}

export default async function hook(client: unknown) {
  const report = await ownershipStepUp(client as Db, {
    dryRun: false,
    log: (m) => console.log(`    ${m}`),
    logDir: process.env.PHASE0_LOG_DIR || path.join("golden-master-out", "phase0-logs"),
  });
  if (report.problems.length) throw new Error(`step 6 check failed: ${report.problems.join("; ")}`);
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  (async () => {
    const prisma = (await import("@/lib/prisma")).default;
    try {
      const report = await ownershipStepUp(prisma as unknown as Db, { dryRun, log: console.log, logDir: process.env.PHASE0_LOG_DIR || "phase0-logs" });
      if (report.problems.length) process.exitCode = 1;
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  })();
}
