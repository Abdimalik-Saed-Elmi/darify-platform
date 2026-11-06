/**
 * Phase 0 step 7, DOWN: undoes scripts/phase0-step7-unit-history-up.ts by deleting the Unit Events
 * the backfill wrote, and ONLY those: core_unit_events rows with origin BACKFILL.
 *
 * Unit Events are never deleted (ADR-012). Events written by application code after the backfill
 * (origin RECORDED, or no origin at all) can't be recreated by any backfill: a LEASE_RENEWED, a
 * CORRECTION, and every OWNERSHIP_ENDED, LEASE_TERMINATED, OWNERSHIP_BEGAN or LEASED recorded after the
 * cutover. So while any such event exists this script REFUSES and deletes nothing, because deleting
 * the backfilled events alone would leave a history that starts in the middle.
 *
 * To delete them anyway, losing that history for good: --include-live-events, which prints how many
 * live-written events would be lost and refuses again unless --confirm is given as well.
 *
 * Run it BEFORE reverting the step 7 schema commit, together with the code that writes the events.
 *
 * Usage: npx ts-node -r tsconfig-paths/register scripts/phase0-step7-unit-history-down.ts
 *          [--dry-run] [--include-live-events --confirm]      (--dry-run also as DRY_RUN=1)
 */
import "dotenv/config";
import type { PrismaClient } from "@prisma/client";

type Db = Pick<PrismaClient, "$runCommandRaw" | "unitEvent">;

export type DownFlags = { dryRun: boolean; includeLiveEvents: boolean; confirm: boolean };

export function parseDownFlags(argv: string[], env: Record<string, string | undefined>): DownFlags {
  return {
    dryRun: argv.includes("--dry-run") || env.DRY_RUN === "1" || env.DRY_RUN === "true",
    includeLiveEvents: argv.includes("--include-live-events"),
    confirm: argv.includes("--confirm"),
  };
}

export async function unitHistoryDown(
  db: Db,
  opts: { dryRun: boolean; includeLiveEvents?: boolean; confirm?: boolean; log: (m: string) => void },
) {
  const total = await db.unitEvent.count();
  const backfill = await db.unitEvent.count({ where: { origin: "BACKFILL" } });
  // Everything not marked BACKFILL is live-written, including an event with no origin field.
  const live = total - backfill;
  const dry = opts.dryRun ? "[dry run] " : "";
  const liveText = (n: number) => `${n} live-written Unit Event${n === 1 ? "" : "s"}`;
  opts.log(`${dry}step 7 down: ${backfill} backfilled Unit Events (origin BACKFILL); ${liveText(live)} (not BACKFILL)`);

  let refusal: string | null = null;
  if (live > 0 && !opts.includeLiveEvents) {
    refusal =
      `refused: ${liveText(live)} exist, which no backfill can recreate (ADR-012). Nothing was deleted. ` +
      `To delete them too, run with --include-live-events --confirm`;
  } else if (live > 0 && !opts.confirm) {
    refusal = `refused: --include-live-events would delete ${liveText(live)} for good. Nothing was deleted. Add --confirm to proceed`;
  }
  if (refusal) {
    opts.log(`${dry}${refusal}`);
    if (opts.dryRun) return { backfill, live, deleted: 0, refused: true };
    throw new Error(`step 7 down ${refusal}`);
  }

  const deleting = backfill + live;
  if (live > 0) opts.log(`${dry}--include-live-events --confirm: deleting ${liveText(live)} as well as the ${backfill} backfilled`);
  opts.log(`${dry}step 7 down: ${deleting} Unit Events to delete`);
  if (opts.dryRun) return { backfill, live, deleted: 0, refused: false };
  await db.$runCommandRaw({ delete: "core_unit_events", deletes: [{ q: live > 0 ? {} : { origin: "BACKFILL" }, limit: 0 }] });
  return { backfill, live, deleted: deleting, refused: false };
}

/** Round-trip hook: no flags, so it refuses if anything but the backfill wrote events. */
export default async function hook(client: unknown) {
  await unitHistoryDown(client as Db, { dryRun: false, log: (m) => console.log(`    ${m}`) });
}

if (require.main === module) {
  const flags = parseDownFlags(process.argv, process.env);
  (async () => {
    const prisma = (await import("@/lib/prisma")).default;
    try {
      await unitHistoryDown(prisma, { ...flags, log: console.log });
    } catch (e) {
      console.error(e instanceof Error ? e.message : e);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  })();
}
