import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * THE ALLOWANCE WRITE IS REFUSED THROUGH THE ROUTE (the owner, 18 November 2026, 14:00, item 2).
 *
 *   "Check whether the company edit form writes that number directly. If it does: take the write
 *    away. ... Two doors to a price means the one that asks for a reason gets skipped."
 *
 * It wrote it on both paths. These cases drive the two route handlers themselves - `createCompany`
 * and `makeUpdateCompany(...)` - because of his rule of 10:00 the same day: a refusal is not proved
 * until a test goes through the route. The service-level proof of what the allowance IS lives in
 * `src/utils/allowance-has-one-source.b23.test.ts`; this file proves the person is told.
 *
 * And his rule of 03:10: a refusal may only name an action that exists. So the last case asserts the
 * sentence names the override route, and that the route it names is really mounted - a refusal that
 * sends staff to a door that is not there is worse than no refusal, because they will look for it.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { createCompany, makeUpdateCompany } from "./CompanyController";
import { getCompanyPlanLimits } from "@/utils/plan-limits";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const COMPANY = hex(0xc1);

const PORTS = { countJournalEntries: async () => 0 };

type Caught = { status: number; body: Record<string, unknown> };

function reply(): { res: Response; caught: Caught } {
  const caught: Caught = { status: 0, body: {} };
  const res = {
    status(code: number) {
      caught.status = code;
      return this;
    },
    json(body: Record<string, unknown>) {
      caught.body = body;
      return this;
    },
  } as unknown as Response;
  return { res, caught };
}

const request = (body: Record<string, unknown>, params: Record<string, string> = {}) =>
  ({ body, params, query: {}, files: undefined, user: { id: hex(0xad), role: "GLOBAL_ADMIN" } }) as unknown as Request;

async function seededCompany() {
  const db = new FakePrisma();
  h.db = db;
  await db.asGlobalClient.company.create({
    data: { id: COMPANY, name: "Hamar Homes", code: "HH", currency: "USD", timezone: "Africa/Mogadishu", maxBuildings: 5, isActive: true },
  });
  return db;
}

describe("the company form cannot write a building allowance", () => {
  it("PLANTED: PUT /company/update/:id refuses maxBuildings with 400", async () => {
    const db = await seededCompany();
    const { res, caught } = reply();

    await makeUpdateCompany(PORTS as never)(request({ name: "Hamar Homes", maxBuildings: 50 }, { id: COMPANY }), res);

    expect(caught.status, "the refusal reaches the person, not a 500 and not a silent drop").toBe(400);
    expect(String(caught.body.error)).toContain("not a company field");
    const after = await db.asGlobalClient.company.findUnique({ where: { id: COMPANY } });
    expect(after?.maxBuildings, "and nothing was written").toBe(5);
  });

  it("PLANTED: it refuses the old name too, because the form still sends maxBranches", async () => {
    /*
     * `maxBranches` was the name before buildings were called buildings, and the handler accepted
     * either - `req.body.maxBuildings ?? req.body.maxBranches`. A refusal that covers only the new
     * name leaves the old one writing, which is the same two doors with one of them hidden.
     */
    const db = await seededCompany();
    const { res, caught } = reply();

    await makeUpdateCompany(PORTS as never)(request({ name: "Hamar Homes", maxBranches: 40 }, { id: COMPANY }), res);

    expect(caught.status).toBe(400);
    const after = await db.asGlobalClient.company.findUnique({ where: { id: COMPANY } });
    expect(after?.maxBuildings).toBe(5);
  });

  it("PLANTED: an edit that does not mention the allowance still goes through", async () => {
    /*
     * The refusal must fire on the field being SENT, never on its absence. `isActive` taught this
     * house the lesson on 17 November: a default applied to an absent field deactivated companies
     * whose name was being edited. So a rename must still work.
     */
    const db = await seededCompany();
    const { res, caught } = reply();

    await makeUpdateCompany(PORTS as never)(request({ name: "Hamar Homes Ltd" }, { id: COMPANY }), res);

    expect(caught.status, "not 400").not.toBe(400);
    const after = await db.asGlobalClient.company.findUnique({ where: { id: COMPANY } });
    expect(after?.name).toBe("Hamar Homes Ltd");
    expect(after?.maxBuildings, "and the allowance is untouched").toBe(5);
  });

  it("PLANTED: creating a company with an allowance is refused as well", async () => {
    h.db = new FakePrisma();
    const { res, caught } = reply();

    await createCompany(request({ name: "New Co", code: "NC", email: "a@b.c", phone: "+252616666886", maxBuildings: 99 }), res);

    expect(caught.status).toBe(400);
    expect(String(caught.body.error)).toContain("not a company field");
    expect(await h.db.asGlobalClient.company.count(), "and no Company was created").toBe(0);
  });

  it("PLANTED: the refusal names the override route, and that route is mounted", async () => {
    h.db = await seededCompany();
    const { res, caught } = reply();
    await makeUpdateCompany(PORTS as never)(request({ maxBuildings: 8 }, { id: COMPANY }), res);
    const sentence = String(caught.body.error);

    expect(sentence, "it names the grant, not an upgrade nobody can perform").toContain("extra_buildings");
    expect(sentence).toContain("/global/selling/");
    expect(sentence).toContain("overrides");
    expect(sentence, "and it says what the grant records, which is the whole reason for the door").toContain("reason");

    /*
     * A refusal may only name an action that exists (his rule of 03:10). So read the router this
     * sentence points at and prove the path is really there, rather than trusting that it was when
     * the sentence was written.
     */
    // #153: the route is served by NestJS (src/platform/billing/overrides); read the path its controller registers the
    // grant on, and its method, from the controller itself.
    const { CompanyOverrideController } = await import("@/platform/billing/overrides/presentation/company-override.controller");
    const { RequestMethod } = await import("@nestjs/common");
    const grant = CompanyOverrideController.prototype.grant;
    expect(Reflect.getMetadata("path", grant), "POST /:companyId/overrides under /global/selling").toBe("api/v1/global/selling/:companyId/overrides");
    expect(Reflect.getMetadata("method", grant)).toBe(RequestMethod.POST);
  });
});

/**
 * THE LIMIT READS THE SAME GRANTS THE BILL READS, AND ONLY THE LIVE ONES.
 *
 * `getCompanyPlanLimits` is the database-backed read every building check goes through. Planting the
 * `overrideIsLive` filter out of it reddened NOTHING until these cases existed, which is the more
 * serious of the two holes the plants found: a revoked grant, or one that starts next month, would
 * have widened what a company may hold today. The bill has filtered by `overrideIsLive` since it was
 * written; the limit does now, and these prove it with the same two functions.
 */
describe("the database-backed limit counts only live grants", () => {
  const grantRow = (over: Record<string, unknown>) => ({
    companyId: COMPANY,
    kind: "extra_buildings",
    amount: null,
    percent: null,
    buildings: 3,
    startsOn: new Date("2026-01-01T00:00:00.000Z"),
    endsOn: null,
    revokedAt: null,
    reason: "Agreed with the client",
    ...over,
  });

  it("PLANTED: a live grant widens the allowance", async () => {
    const db = await seededCompany();
    await db.asGlobalClient.companyOverride.create({ data: grantRow({}) as never });
    expect((await getCompanyPlanLimits(COMPANY)).maxBuildings).toBe(8);
  });

  it("PLANTED: a revoked grant does not", async () => {
    const db = await seededCompany();
    await db.asGlobalClient.companyOverride.create({ data: grantRow({ revokedAt: new Date("2026-06-01T00:00:00.000Z") }) as never });
    expect((await getCompanyPlanLimits(COMPANY)).maxBuildings, "revoked is revoked on both sides").toBe(5);
  });

  it("PLANTED: a grant that starts next month does not widen it today", async () => {
    const db = await seededCompany();
    const nextMonth = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000);
    await db.asGlobalClient.companyOverride.create({ data: grantRow({ startsOn: nextMonth }) as never });
    expect((await getCompanyPlanLimits(COMPANY)).maxBuildings).toBe(5);
  });

  it("PLANTED: a grant that has ended does not widen it either", async () => {
    const db = await seededCompany();
    await db.asGlobalClient.companyOverride.create({
      data: grantRow({ startsOn: new Date("2026-01-01T00:00:00.000Z"), endsOn: new Date("2026-02-01T00:00:00.000Z") }) as never,
    });
    expect((await getCompanyPlanLimits(COMPANY)).maxBuildings).toBe(5);
  });

  it("PLANTED: a discount is not a building grant", async () => {
    /*
     * The read asks the database for `kind: "extra_buildings"` AND sums by kind again. Either alone
     * would do; both, because a widened query is the cheaper mistake to make and this is a limit on
     * what a client may hold.
     */
    const db = await seededCompany();
    await db.asGlobalClient.companyOverride.create({
      data: grantRow({ kind: "discount_amount", buildings: null, amount: 50 }) as never,
    });
    expect((await getCompanyPlanLimits(COMPANY)).maxBuildings).toBe(5);
  });

  it("PLANTED: two live grants add up", async () => {
    const db = await seededCompany();
    await db.asGlobalClient.companyOverride.create({ data: grantRow({ buildings: 3 }) as never });
    await db.asGlobalClient.companyOverride.create({ data: grantRow({ buildings: 2 }) as never });
    expect((await getCompanyPlanLimits(COMPANY)).maxBuildings).toBe(10);
  });
});
