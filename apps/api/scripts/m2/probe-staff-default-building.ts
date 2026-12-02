/*
 * Ticket 58's ACCEPTANCE PROBE: a manager's DEFAULT BUILDING, on each side, read the way the product
 * reads it.
 *
 * The web session takes `buildingIds[0]` as the manager's default building
 * (apps/web/app/api/auth/[...nextauth]/AuthOptions.ts:362-369: `userData.buildingIds.filter(Boolean)`,
 * then `[0]`), and login fills buildingIds from resolveStaffBuildingIdsForUser
 * (AuthController.ts:316/:349/:494/:785; also middlewares/auth.ts:154/:295 for every manager request).
 * This calls THAT FUNCTION - the real module, through the real lib/prisma client of the side SUKAAN_DB
 * selects - N times for every user with two or more live StaffAssignments, applies the web's rule, and
 * writes the default building of every read. On PostgreSQL each building id is resolved through
 * legacy_id, so the two sides' JSON compare by WHICH building.
 *
 *   SUKAAN_DB=postgres DATABASE_URL_POSTGRES=... npx ts-node -r tsconfig-paths/register --transpile-only \
 *     scripts/m2/probe-staff-default-building.ts --out <json> [--reads 12]
 *   DATABASE_URL=<mongo> npx ts-node ... (same) --out <json>
 *
 * EXIT CODE IS THE VERDICT: 0 = every user's default building was the same on all N reads; 1 = some
 * user's default building moved between reads (the JSON names them); 2 = could not answer.
 */
import fs from "fs";
import prisma from "@/lib/prisma";
import { usePostgres } from "@/lib/db-provider";
import { resolveStaffBuildingIdsForUser } from "@/utils/staff-assignment";

const argv = process.argv.slice(2);
const out = argv[argv.indexOf("--out") + 1];
const reads = argv.includes("--reads") ? Number(argv[argv.indexOf("--reads") + 1]) : 12;

/** AuthOptions.ts:362-369, the part that chooses the default building. */
const webDefaultBuilding = (buildingIds: unknown): string | undefined =>
  (Array.isArray(buildingIds) ? (buildingIds as string[]).filter(Boolean) : [])[0];

async function main() {
  if (!out || argv.indexOf("--out") < 0) { console.error("usage: --out <json> [--reads N]"); process.exit(2); }
  const db = prisma as unknown as {
    staffAssignment: { findMany(a: unknown): Promise<{ userId: string }[]> };
    building: { findMany(a: unknown): Promise<{ id: string; legacyId?: string | null }[]> };
    user: { findMany(a: unknown): Promise<{ id: string; legacyId?: string | null }[]> };
  };
  const live = await db.staffAssignment.findMany({ where: { isDeleted: false, isActive: true }, select: { userId: true } });
  const counts = new Map<string, number>();
  for (const r of live) counts.set(r.userId, (counts.get(r.userId) ?? 0) + 1);
  const userIds = [...counts].filter(([, n]) => n >= 2).map(([u]) => u).sort();
  // legacy_id is hidden from results by the ADR-018 shim, so it is read with an explicit select.
  const legacyOf = new Map<string, string>();
  if (usePostgres) {
    for (const b of await db.building.findMany({ select: { id: true, legacyId: true } })) legacyOf.set(b.id, b.legacyId ?? `UNRESOLVED:${b.id}`);
    for (const u of await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, legacyId: true } })) legacyOf.set(u.id, u.legacyId ?? `UNRESOLVED:${u.id}`);
  }
  const ident = (id: string) => (usePostgres ? legacyOf.get(id) ?? `UNRESOLVED:${id}` : id);
  const users = [];
  for (const userId of userIds) {
    const defaults: string[] = [];
    const orders = new Set<string>();
    for (let i = 0; i < reads; i++) {
      const ids = await resolveStaffBuildingIdsForUser(userId);
      orders.add(JSON.stringify(ids.map(ident)));
      const d = webDefaultBuilding(ids);
      defaults.push(d ? ident(d) : "(none)");
    }
    const tally: Record<string, number> = {};
    for (const d of defaults) tally[d] = (tally[d] ?? 0) + 1;
    users.push({ user: ident(userId), reads, defaultBuildingTally: tally, distinctOrders: [...orders].map((o) => JSON.parse(o)), stable: Object.keys(tally).length === 1 });
  }
  const verdict = users.length > 0 && users.every((u) => u.stable) ? "PASS" : "FAIL";
  const report = { ticket: 58, side: usePostgres ? "postgres" : "mongo", readsPerUser: reads, users, verdict };
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ side: report.side, verdict, users: users.map((u) => [u.user, u.defaultBuildingTally]) }));
  await (prisma as unknown as { $disconnect(): Promise<void> }).$disconnect();
  process.exit(verdict === "PASS" ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(2); });
