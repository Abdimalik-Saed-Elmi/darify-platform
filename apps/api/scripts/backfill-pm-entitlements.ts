/*
 * THE PROPERTY MANAGEMENT ENTITLEMENT BACKFILL (the owner, 16 November 2026, 18:45).
 *
 * He refused six days of work to make Property Management switchable, and bought this one piece out
 * of that report on its own, because it is not a cost question:
 *
 *   "Every paying company holds PM today with no entitlement row, and a missing row reads as 'none'.
 *    On the day anybody gates a PM route, every company and every manager loses Property Management -
 *    and the fix would arrive after the phone calls. It is a deploy landmine with a known fuse."
 *
 * A missing optional row in Mongo is MISSING, not null, and `currentUse(null)` is "none". So the fuse
 * is lit by the first PM route that asks the entitlement question, not by this script.
 *
 *   npx tsx scripts/backfill-pm-entitlements.ts                  # dry: says what it WOULD write
 *   npx tsx scripts/backfill-pm-entitlements.ts --write          # writes
 *   npx tsx scripts/backfill-pm-entitlements.ts --write --company=<id>
 *
 * Dry by default, like scripts/backfill-plan-versions.ts: a script that rewrites rows the moment it
 * is run is a script nobody dares run.
 *
 * It only ever CREATES a missing row (see backfillPmEntitlementForCompany for the narrow rule). A
 * company whose PM was deliberately ended is never quietly reinstated.
 */
import { PrismaClient } from "@prisma/client";
import { backfillPmEntitlementForCompany, EntitlementRuleError } from "../src/areas/platform/entitlements/entitlement.service";

const prisma = new PrismaClient();

/** The actor recorded on every change this script writes, so the log says what did it. */
const ACTOR_ROLE = "GLOBAL_ADMIN";
const REASON =
  "ADR-027 backfill: this Company has held Property Management since it was created, with no " +
  "Entitlement row to say so. A missing row reads as 'none', so the first PM route to ask the " +
  "entitlement question would have taken Property Management away from every company at once. " +
  "Bought by the owner on 16 November 2026 as a deploy landmine, separately from making PM switchable.";

async function main() {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const onlyCompany = args.find((a) => a.startsWith("--company="))?.slice("--company=".length);

  const actorUserId = await findPlatformActor();
  if (!actorUserId) {
    console.log("REFUSED: no GLOBAL_ADMIN user found to record as the actor. Every Entitlement change names who made it (ADR-043).");
    process.exitCode = 2;
    return;
  }

  const companies = await prisma.company.findMany({
    where: onlyCompany ? { id: onlyCompany } : {},
    select: { id: true, name: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });

  // Read the pm rows that DO exist, in one query, so the dry run describes the same world the write
  // would meet. `capability: "pm"` only - no status filter, because a row of any status stops it.
  const existing = await prisma.entitlement.findMany({
    where: { capability: "pm", companyId: { in: companies.map((c) => c.id) } },
    select: { companyId: true, status: true, startsOn: true },
  });
  const have = new Map(existing.map((e) => [e.companyId, e]));

  const missing = companies.filter((c) => !have.has(c.id));

  console.log(`${write ? "WRITING" : "DRY RUN (nothing is written; add --write)"}`);
  console.log(`companies: ${companies.length}`);
  console.log(`already hold a pm Entitlement row: ${have.size}`);
  console.log(`have NO pm row, and would lose Property Management the day a PM route is gated: ${missing.length}\n`);

  if (have.size) {
    console.log("already have one (left exactly as they are):");
    for (const c of companies.filter((c) => have.has(c.id))) {
      const e = have.get(c.id)!;
      console.log(`  ${c.id}  ${String(c.name).slice(0, 34).padEnd(34)}  ${e.status}  from ${e.startsOn.toISOString().slice(0, 10)}`);
    }
    console.log();
  }

  if (!missing.length) {
    console.log("Nothing to backfill: every company has a pm Entitlement row.");
    return;
  }

  console.log(`${write ? "writing" : "would write"} active/plan, open-ended, starting at each company's own createdAt:`);
  let created = 0;
  let alreadyHad = 0;
  for (const c of missing) {
    const from = (c.createdAt ?? new Date()).toISOString().slice(0, 10);
    if (!write) {
      console.log(`  ${c.id}  ${String(c.name).slice(0, 34).padEnd(34)}  would start ${from}`);
      continue;
    }
    try {
      const r = await backfillPmEntitlementForCompany({ companyId: c.id, reason: REASON, actor: { userId: actorUserId, role: ACTOR_ROLE } }, prisma as never);
      if (r.outcome === "created") {
        created += 1;
        console.log(`  created  ${c.id}  ${String(c.name).slice(0, 34).padEnd(34)}  from ${r.startsOn?.toISOString().slice(0, 10)}`);
      } else {
        alreadyHad += 1;
        console.log(`  had one  ${c.id}  ${String(c.name).slice(0, 34).padEnd(34)}  ${r.existingStatus} (a row appeared between the read and the write; left alone)`);
      }
    } catch (e) {
      const msg = e instanceof EntitlementRuleError ? `${e.code}: ${e.message}` : (e as Error).message;
      console.log(`  REFUSED  ${c.id}  ${String(c.name).slice(0, 34).padEnd(34)}  ${msg}`);
      process.exitCode = 1;
    }
  }

  if (write) {
    console.log(`\ncreated ${created}; already had one ${alreadyHad}; of ${missing.length} without a row at the start.`);
    console.log("Run it again: a second run must create nothing, which is the proof it is idempotent.");
  } else {
    console.log(`\n${missing.length} row(s) would be written. Nothing was. Add --write.`);
  }
}

/** The platform user recorded as the actor. A change with no actor is not a change we can explain. */
async function findPlatformActor(): Promise<string | null> {
  const u = await prisma.user.findFirst({ where: { role: "GLOBAL_ADMIN" }, select: { id: true }, orderBy: { createdAt: "asc" } });
  return u?.id ?? null;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
