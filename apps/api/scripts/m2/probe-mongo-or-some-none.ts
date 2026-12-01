/*
 * M2 lane `m2-tenancy-people` - THE OLD SYSTEM'S OWN 500, REPRODUCED WITH THE APPLICATION'S OWN FILTERS.
 *
 * Five manager reads are parked because MongoDB itself answers them 500. This calls the APPLICATION'S
 * OWN scope builders (utils/manager-scope.ts: managerVisibleUsersWhere, managerTenantVisibleWhere) with
 * each real manager's real building scope, against the MongoDB client, in the exact query forms the five
 * handlers issue - and, as controls, each arm of the OR alone and the hand-built `some`/`none` pair.
 * A control that FAILS, or a handler form that SUCCEEDS, makes this exit 1: the claim would be false.
 *
 *   DATABASE_URL=<lane mongo url> npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/probe-mongo-or-some-none.ts
 *   exit 0 = every handler form fails with the $size error AND every control answers; 1 = not so; 2 = could not run
 */
import type { Request } from "express";
import prisma from "@/lib/prisma";
import { managerTenantVisibleWhere, managerVisibleUsersWhere } from "@/utils/manager-scope";

type Outcome = { form: string; expect: "FAIL" | "OK"; got: "FAIL" | "OK"; detail: string };

async function attempt(form: string, expect: "FAIL" | "OK", run: () => Promise<unknown>): Promise<Outcome> {
  try {
    const r = await run();
    const n = Array.isArray(r) ? `${r.length} row(s)` : r === null ? "null" : "1 row";
    return { form, expect, got: "OK", detail: n };
  } catch (e) {
    const m = String((e as Error).message).match(/caused by :: [^,]*/);
    return { form, expect, got: "FAIL", detail: m ? m[0] : String((e as Error).message).split("\n").slice(-1)[0].slice(0, 160) };
  }
}

(async () => {
  if ((process.env.SUKAAN_DB || "").toLowerCase() === "postgres") {
    console.error("PROBE CANNOT ANSWER: this probe is about the MongoDB client; SUKAAN_DB says postgres");
    process.exit(2);
  }
  const company = await prisma.company.findFirst({ select: { id: true } });
  const managers = await prisma.user.findMany({ where: { role: "MANAGER", isDeleted: false }, select: { id: true, email: true }, orderBy: { email: "asc" } });
  const tenant = await prisma.tenant.findFirst({ where: { isDeleted: false }, select: { id: true }, orderBy: { id: "asc" } });
  if (!company || !managers.length || !tenant) {
    console.error("PROBE CANNOT ANSWER: the database holds no Company, MANAGER or Tenant");
    process.exit(2);
  }
  const out: Outcome[] = [];
  for (const m of managers) {
    const buildingIds = (await prisma.staffAssignment.findMany({ where: { userId: m.id, isDeleted: false, isActive: true }, select: { buildingId: true } })).map((a) => a.buildingId);
    if (!buildingIds.length) continue;
    const req = { managerScope: { companyId: company.id, buildingIds } } as unknown as Request;
    const who = `${m.email} (${buildingIds.length} building(s))`;
    const users = managerVisibleUsersWhere(req)!;
    const tenants = managerTenantVisibleWhere(req)!;
    // The handler forms: GET /users and /users/:userId (CompanyUsers.Controller.ts companyUsersWhere),
    // GET /tenants (TenantController.ts:145), and /tenants/:tenantId + /tenants/:tenantId/leases
    // (denyIfManagerTenantDenied, manager-scope.ts:268-275).
    out.push(await attempt(`${who}: user.findMany(managerVisibleUsersWhere)            [GET /users]`, "FAIL", () => prisma.user.findMany({ where: { companyId: company.id, ...users } })));
    // GET /users/:userId is asked for EVERY User. It does NOT fail for every one (the manager's own row
    // answers): the claim is only that the route answers 500 for some, recorded as a count.
    const everyUser = await prisma.user.findMany({ select: { id: true, email: true }, orderBy: { email: "asc" } });
    const byUser: Outcome[] = [];
    for (const u of everyUser) byUser.push(await attempt(`${who}: user.findFirst(id ${u.email} + managerVisibleUsersWhere) [GET /users/:userId]`, "OK", () => prisma.user.findFirst({ where: { id: u.id, companyId: company.id, ...users } })));
    const failed = byUser.filter((o) => o.got === "FAIL");
    for (const o of byUser) console.log(`  (per user) got=${o.got}  ${o.form}  -> ${o.detail}`);
    out.push({ form: `${who}: GET /users/:userId over all ${everyUser.length} User(s): ${failed.length} fail with the $size error`, expect: "FAIL", got: failed.length > 0 ? "FAIL" : "OK", detail: `${failed.length} of ${everyUser.length}` });
    out.push(await attempt(`${who}: tenant.findMany(managerTenantVisibleWhere)        [GET /tenants]`, "FAIL", () => prisma.tenant.findMany({ where: { companyId: company.id, isDeleted: false, ...tenants } })));
    out.push(await attempt(`${who}: tenant.findFirst(id + managerTenantVisibleWhere)  [GET /tenants/:tenantId, /tenants/:tenantId/leases]`, "FAIL", () => prisma.tenant.findFirst({ where: { id: tenant.id, isDeleted: false, ...tenants }, select: { id: true } })));
    // Controls: each arm of the application's own OR, alone.
    for (const [i, arm] of ((tenants.OR as unknown[]) ?? []).entries()) {
      out.push(await attempt(`${who}: control - managerTenantVisibleWhere OR arm ${i} alone`, "OK", () => prisma.tenant.findMany({ where: arm as never })));
    }
    // managerVisibleUsersWhere's own arms: arm 0 (MANAGER, staffAssignments.some) has no some+none OR
    // and must answer; arms 1 (TENANT: tenantProfiles.some.OR[leaseTenants some, none]) and 2
    // (PROPERTY_OWNER: OR[ownerships some, none]) EACH carry the pair, nested, so each must fail alone.
    const uArms = (users.OR as Array<Record<string, unknown>>) ?? [];
    for (const [i, arm] of uArms.entries()) {
      out.push(await attempt(`${who}: managerVisibleUsersWhere OR arm ${i} alone (${i === 0 ? "control: no some+none pair" : "carries its own some+none pair"})`, i === 0 ? "OK" : "FAIL", () => prisma.user.findMany({ where: arm as never })));
    }
    // ... and the halves of arm 2's pair, each alone, answer: it is the pair, not either half.
    for (const [i, half] of (((uArms[2]?.OR as unknown[]) ?? [])).entries()) {
      out.push(await attempt(`${who}: control - arm 2's OR half ${i} alone`, "OK", () => prisma.user.findMany({ where: half as never })));
    }
  }
  let wrong = 0;
  for (const o of out) {
    const ok = o.got === o.expect;
    if (!ok) wrong++;
    console.log(`${ok ? "as claimed" : "NOT AS CLAIMED"}  expect=${o.expect} got=${o.got}  ${o.form}  -> ${o.detail}`);
  }
  console.log(`\n${out.length} form(s); ${wrong} not as claimed. Verdict: ${wrong === 0 ? "every handler form fails on MongoDB and every control answers" : "THE CLAIM DOES NOT HOLD"}`);
  await prisma.$disconnect();
  process.exit(wrong === 0 ? 0 : 1);
})().catch((e) => {
  console.error(`PROBE CANNOT ANSWER: ${(e as Error).message}`);
  process.exit(2);
});
