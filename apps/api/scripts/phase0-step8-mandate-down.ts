/**
 * Phase 0 step 8, DOWN: undoes scripts/phase0-step8-mandate-up.ts. Run it BEFORE reverting the step 8 schema
 * commit. In order:
 *   1. unsets UnitFeeSettings.mandateId on every row, raw, so updatedAt is not touched (step 8 copies no row,
 *      so every row is one the pre-step-8 code wrote or would have written);
 *   2. drops the one-active-Mandate index and every Mandate (BACKFILL, BACKFILL_ASSUMED and RECORDED alike:
 *      the code that wrote the RECORDED ones is being reverted too, as the step 6 down does). The closed
 *      Mandates' frozen terms go with them; the pre-step-8 schema had nowhere to hold them.
 * A Unit that gained a second row since step 8 (fee terms re-entered after a soft delete) cannot satisfy the
 * pre-step-8 unique on unitId once the schema is reverted; such Units are listed, not resolved.
 *
 * Usage: npx ts-node -r tsconfig-paths/register scripts/phase0-step8-mandate-down.ts [--dry-run]  (or DRY_RUN=1)
 */
import "dotenv/config";
import type { PrismaClient } from "@prisma/client";
import { dropOneActiveMandateIndex, MANDATE_COLLECTION } from "@/business/pm/mandate/mandate-index";

type Db = Pick<PrismaClient, "$runCommandRaw" | "managementMandate" | "unitFeeSettings">;

export async function mandateStepDown(db: Db, opts: { dryRun: boolean; log: (m: string) => void }) {
  const mandates = await db.managementMandate.findMany({ select: { id: true } });
  const rows = await db.unitFeeSettings.findMany({ select: { id: true, unitId: true, mandateId: true, isDeleted: true } });
  const perUnit = new Map<string, number>();
  for (const r of rows) perUnit.set(r.unitId, (perUnit.get(r.unitId) ?? 0) + 1);
  const unitsOverUnique = [...perUnit].filter(([, n]) => n > 1).map(([u]) => u);
  opts.log(
    `${opts.dryRun ? "[dry run] " : ""}step 8 down: unset mandateId on ${rows.filter((r) => r.mandateId).length} fee rows, remove ${mandates.length} Mandates and the index` +
      (unitsOverUnique.length ? `; ${unitsOverUnique.length} Units keep more than one row and will not satisfy the pre-step-8 unique: ${unitsOverUnique.slice(0, 10).join(", ")}` : ""),
  );
  if (opts.dryRun) return { mandates: mandates.length, unitsOverUnique };
  await db.$runCommandRaw({
    update: "UnitFeeSettings",
    updates: [{ q: { mandateId: { $exists: true } }, u: { $unset: { mandateId: "" } }, multi: true }],
  });
  await dropOneActiveMandateIndex(db);
  await db.managementMandate.deleteMany({});
  try {
    await db.$runCommandRaw({ drop: MANDATE_COLLECTION });
  } catch (e) {
    if (!/NamespaceNotFound|ns not found|26/.test(String((e as Error).message))) throw e;
  }
  return { mandates: mandates.length, unitsOverUnique };
}

export default async function hook(client: unknown) {
  await mandateStepDown(client as Db, { dryRun: false, log: (m) => console.log(`    ${m}`) });
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  (async () => {
    const prisma = (await import("@/lib/prisma")).default;
    try {
      await mandateStepDown(prisma, { dryRun, log: console.log });
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  })();
}
