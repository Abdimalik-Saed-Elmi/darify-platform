/**
 * Phase 0 step 5, DOWN: undoes scripts/phase0-step5-person-up.ts.
 *
 *   - unsets Tenant.personId (raw, so Tenant.updatedAt is not touched);
 *   - drops the two partial unique indexes on core_persons;
 *   - deletes every core_persons row.
 * Nothing else was written by the up script, so after this the data is as it was before it ran.
 * Run it BEFORE reverting the schema commit, then `npx prisma db push` with the old schema.
 * Persons created by application code after the backfill (origin RECORDED) are deleted too:
 * the code that wrote them is being reverted with the schema.
 *
 * Usage: npx ts-node -r tsconfig-paths/register scripts/phase0-step5-person-down.ts [--dry-run]  (or DRY_RUN=1)
 */
import "dotenv/config";
import type { PrismaClient } from "@prisma/client";

type Db = Pick<PrismaClient, "$runCommandRaw" | "person" | "tenant">;

export async function personBackfillDown(db: Db, opts: { dryRun: boolean; log: (m: string) => void }) {
  const persons = await db.person.count();
  const linkedTenants = await db.tenant.count({ where: { personId: { not: null } } });
  opts.log(`${opts.dryRun ? "[dry run] " : ""}step 5 down: ${persons} Persons to delete, ${linkedTenants} Tenant.personId to unset`);
  if (opts.dryRun) return { persons, linkedTenants };

  await db.$runCommandRaw({
    update: "Tenant",
    updates: [{ q: { personId: { $exists: true } }, u: { $unset: { personId: "" } }, multi: true }],
  });
  for (const name of ["core_persons_userId_unique", "core_persons_companySelf_unique"]) {
    try {
      await db.$runCommandRaw({ dropIndexes: "core_persons", index: name });
    } catch {
      // absent already: nothing to undo
    }
  }
  await db.$runCommandRaw({ delete: "core_persons", deletes: [{ q: {}, limit: 0 }] });
  return { persons, linkedTenants };
}

export default async function hook(client: unknown) {
  await personBackfillDown(client as Db, { dryRun: false, log: (m) => console.log(`    ${m}`) });
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  (async () => {
    const prisma = (await import("@/lib/prisma")).default;
    try {
      await personBackfillDown(prisma, { dryRun, log: console.log });
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  })();
}
