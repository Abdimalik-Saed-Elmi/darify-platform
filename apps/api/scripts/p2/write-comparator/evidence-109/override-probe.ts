/*
 * #109 / #155 F-D - THE EXTRA-BUILDING GRANT ON A REAL DATABASE. Evidence, not a tool: run by
 * docs/docs/findings/P2-11-buildings-post/as-run.sh against the lane's freshly loaded database, once per arm.
 *
 *   SUKAAN_DB=postgres DATABASE_URL_POSTGRES=... npx ts-node -r tsconfig-paths/register --transpile-only \
 *     scripts/p2/write-comparator/evidence-109/override-probe.ts <out.json>
 *   SUKAAN_DB=mongo DATABASE_URL=...            (the same, on the MongoDB arm)
 *
 * On PostgreSQL CompanyOverride.kind is the enum CompanyOverrideKind; before b8c4f820 getCompanyPlanLimits filtered
 * `where: { kind: "extra_buildings" }`, which that client refused, so POST /buildings answered 500 there. This drives
 * billing's own checkPlanLimit - the function the NestJS route's composition root adapts, and every legacy caller
 * still calls - through the REAL client of the arm, on the fixture's Company (Hamar Homes, the Enterprise plan):
 *   1. as loaded: the limit and the live count read without a 500;
 *   2. THE CONTROL: the plan's maxBuildings set to the live count -> the next Building is refused (403's error);
 *   3. a grant of 1 extra building written through the client in ITS spelling (EXTRA_BUILDINGS on PostgreSQL,
 *      "extra_buildings" on MongoDB) -> the limit is the count + 1, and the next Building is allowed;
 *   4. the grant revoked -> refused again.
 * Then everything it changed is put back (the grant deleted, the plan's maxBuildings restored) and read back.
 * THE VERDICT IS THE EXIT CODE: 0 = every step answered as stated; 1 = one did not; 2 = it could not run.
 */
import fs from "fs";
import prisma from "@/lib/prisma";
import { checkPlanLimit, getCompanyPlanLimits, PlanLimitError } from "@/utils/plan-limits";

const OUT = process.argv[2];
const arm = process.env.SUKAAN_DB === "postgres" ? "postgres" : "mongo";
const db = prisma as unknown as Record<string, any>;

async function attempt(companyId: string): Promise<{ allowed: boolean; refusal?: Record<string, unknown>; error?: string }> {
  try {
    await checkPlanLimit(companyId, "buildings", 1);
    return { allowed: true };
  } catch (e) {
    if (e instanceof PlanLimitError) return { allowed: false, refusal: { code: e.code, limit: e.limit, current: e.current, requested: e.requested, planName: e.planName } };
    return { allowed: false, error: String((e as Error)?.message ?? e).slice(0, 400) };
  }
}

async function main() {
  const steps: Array<Record<string, unknown>> = [];
  let ok = true;
  const expect = (name: string, cond: boolean, detail: Record<string, unknown>) => {
    steps.push({ step: name, asStated: cond, ...detail });
    if (!cond) ok = false;
  };

  const company = await db.company.findFirst({ where: { name: "Hamar Homes" }, select: { id: true, currentPlanId: true } });
  if (!company?.currentPlanId) throw new Error("the fixture's Hamar Homes (with a plan) is not in this database");
  const plan = await db.subscriptionPlan.findUnique({ where: { id: company.currentPlanId }, select: { name: true, maxBuildings: true } });
  const live = await db.building.count({ where: { companyId: company.id, isDeleted: false } });

  const loaded = await getCompanyPlanLimits(company.id);
  const first = await attempt(company.id);
  expect("1 as loaded: read without a 500", !first.error && loaded.maxBuildings === plan.maxBuildings, { plan, liveBuildings: live, limits: loaded, attempt: first });

  let grantId: string | null = null;
  try {
    await db.subscriptionPlan.update({ where: { id: company.currentPlanId }, data: { maxBuildings: live } });
    const full = await attempt(company.id);
    expect("2 control: plan full, no grant -> refused", !full.allowed && !full.error && (full.refusal as { limit: number }).limit === live, { planMaxBuildings: live, attempt: full });

    const kind = arm === "postgres" ? "EXTRA_BUILDINGS" : "extra_buildings";
    const grant = await db.companyOverride.create({
      data: { companyId: company.id, kind, buildings: 1, startsOn: new Date(Date.now() - 86_400_000), reason: "P2-11 #155 F-D probe" },
      select: { id: true, kind: true },
    });
    grantId = grant.id;
    const stored =
      arm === "postgres"
        ? ((await db.$queryRawUnsafe(`SELECT kind::text AS kind FROM company_override WHERE id = $1`, grant.id)) as Array<{ kind: string }>)[0]?.kind ?? null
        : grant.kind;
    const granted = await getCompanyPlanLimits(company.id);
    const withGrant = await attempt(company.id);
    expect("3 a live grant of 1 in the client's spelling -> limit + 1, allowed", withGrant.allowed && granted.maxBuildings === live + 1, {
      grantWritten: { kind, buildings: 1 }, clientReturnedKind: grant.kind, storedKind: stored, limits: granted, attempt: withGrant,
    });

    await db.companyOverride.update({ where: { id: grant.id }, data: { revokedAt: new Date() } });
    const revoked = await attempt(company.id);
    expect("4 the grant revoked -> refused again", !revoked.allowed && !revoked.error, { attempt: revoked });
  } finally {
    if (grantId) await db.companyOverride.delete({ where: { id: grantId } });
    await db.subscriptionPlan.update({ where: { id: company.currentPlanId }, data: { maxBuildings: plan.maxBuildings } });
  }
  const after = await db.subscriptionPlan.findUnique({ where: { id: company.currentPlanId }, select: { maxBuildings: true } });
  const left = await db.companyOverride.count({ where: { companyId: company.id } });
  expect("5 put back: the plan's maxBuildings restored, no override left", after.maxBuildings === plan.maxBuildings && left === 0, { planMaxBuildings: after.maxBuildings, overridesLeft: left });

  const report = { probe: "p2-11-override-probe", arm, verdict: ok ? "PASS" : "FAIL", exitCode: ok ? 0 : 1, steps };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n", "utf8");
  await db.$disconnect();
  process.exit(ok ? 0 : 1);
}

if (!OUT) {
  console.error("usage: override-probe.ts <out.json>");
  process.exit(2);
}
main().catch(async (e) => {
  fs.writeFileSync(OUT, JSON.stringify({ probe: "p2-11-override-probe", arm, verdict: "COULD NOT RUN", exitCode: 2, error: String(e?.stack ?? e) }, null, 2) + "\n", "utf8");
  await db.$disconnect().catch(() => undefined);
  process.exit(2);
});
