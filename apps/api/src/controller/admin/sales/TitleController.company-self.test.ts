import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";

/**
 * Brief 16 P3-A (A2): a title-chain OWNER may be the Company itself, given as `{ companySelf: true }`
 * instead of a name and a national ID, on the per-unit "add owner" call and on the building-level
 * title chain. Through the handlers, on FakePrisma (as TitleController.test.ts). Invented data only.
 * The fake returns the WHOLE row whatever `select` says, so rows are checked with toMatchObject.
 */
const h = vi.hoisted(() => ({ db: null as unknown as FakePrisma }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));

// #194 (P2-15): the title chain itself is NestJS's; the controller is built here as its module builds it, under the
// names the Express handlers had (the double-sale check and the holds are still Express's).
import * as Express from "./TitleController";
import { SalesTitle } from "@/business/sales/title-chain/application/sales-title";
import { PrismaSalesTitle } from "@/business/sales/title-chain/infrastructure/prisma-sales-title";
import { SalesTitleController } from "@/business/sales/title-chain/presentation/sales-title.controller";
const salesTitle = new SalesTitleController(new SalesTitle(new PrismaSalesTitle()));
type H = (req: never, res: never) => Promise<void> | void;
const nestTitle = {
  getRules: ((req, res) => salesTitle.rules(req, res)) as H,
  getChainForUnit: ((req, res) => salesTitle.unitChain(req, res)) as H,
  createChainForUnit: ((req, res) => salesTitle.createChain(req, res)) as H,
  getChain: ((req, res) => salesTitle.chain(req, res)) as H,
  updateChain: ((req, res) => salesTitle.updateChain(req, res)) as H,
  addLink: ((req, res) => salesTitle.addLink(req, res)) as H,
  addEvidence: ((req, res) => salesTitle.addEvidence(req, res)) as H,
  getCompleteness: ((req, res) => salesTitle.completeness(req, res)) as H,
};
import { AddBuildingTitleEvidence, CreateBuildingTitleChains, EndSalesBuilding, ReadSalesBuildingPeriods } from "@/business/sales/building-door/application/sales-building-door";
import { PrismaSalesBuildingDoor } from "@/business/sales/building-door/infrastructure/prisma-sales-building-door";
import { SalesBuildingDoorController } from "@/business/sales/building-door/presentation/sales-building-door.controller";

// #110 (P2-12): the building title chain is NestJS's; the controller is built here as its module builds it.
const salesDoor = (() => { const s = new PrismaSalesBuildingDoor(); return new SalesBuildingDoorController(new ReadSalesBuildingPeriods(s), new EndSalesBuilding(s), new CreateBuildingTitleChains(s), new AddBuildingTitleEvidence(s)); })();
const C = { ...Express, ...nestTitle, createBuildingTitleChains: (req: never, res: never) => salesDoor.titleChain(req, res) };
import { addTitleLink } from "@/business/sales/title/title-chain.service";

const COMPANY = "0000000000000000000000c0";
const USER = "000000000000000000000a5e";

function call(handler: (req: never, res: never) => Promise<unknown> | unknown, params: Record<string, string>, body: unknown = {}) {
  const out: { status: number; json?: any } = { status: 0 };
  const res = {
    status(code: number) {
      out.status = code;
      return this;
    },
    json(v: unknown) {
      out.json = v;
      return this;
    },
  } as unknown as Response;
  const req = { params, body, query: {}, user: { id: USER, email: "staff@example.invalid", role: "ADMIN", companyId: COMPANY } } as unknown as Request;
  return Promise.resolve(handler(req as never, res as never)).then(() => out);
}

const persons = () => h.db.all("person");
const companySelf = () => persons().filter((p) => p.isCompanySelf === true);

async function unitWithChain(unitNumber: string, buildingId: string | null = null) {
  const unit = await h.db.asGlobalClient.unit.create({ data: { companyId: COMPANY, unitNumber, floorNumber: 1, buildingId } });
  const created = await call(C.createChainForUnit, { unitId: unit.id }, { plotNumber: "HW-0412" });
  expect(created.status).toBe(201);
  return { unitId: unit.id, chainId: created.json.data.chain.id as string };
}

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: COMPANY, name: "Hamar Homes", currency: "USD", country: "Somalia" });
});

describe("the per-unit add-owner call takes the Company itself (brief 16 P3-A)", () => {
  it("records the Company's own Person on first need and puts it on the chain; the read marks it isCompanySelf", async () => {
    const { unitId, chainId } = await unitWithChain("UNIT 1");
    const prior = await call(C.addLink, { chainId }, { owner: { identity: { name: "Maxamed Cabdi Jaamac", nationalId: "SO11112222" } }, acquiredOn: "2015-05-04", relinquishedOn: "2026-01-10" });
    expect(prior.status).toBe(201);
    expect(companySelf()).toHaveLength(0);

    const own = await call(C.addLink, { chainId }, { owner: { companySelf: true }, acquiredOn: "2026-01-10", acquiredBy: "PURCHASE" });
    expect(own.status).toBe(201);
    expect(own.json.data).toMatchObject({ sequence: 2, titleChainId: chainId });
    expect(companySelf()).toHaveLength(1);
    expect(companySelf()[0]).toMatchObject({ companyId: COMPANY, kind: "ORGANISATION", name: "Hamar Homes", isCompanySelf: true, isDeleted: false });
    expect(own.json.data.ownerPersonId).toBe(companySelf()[0].id);

    const read = await call(C.getChainForUnit, { unitId });
    expect(read.status).toBe(200);
    const links = read.json.data.links as Array<{ sequence: number; owner: Record<string, unknown> }>;
    expect(links).toHaveLength(2);
    expect(links[0].owner).toMatchObject({ name: "Maxamed Cabdi Jaamac", isCompanySelf: false });
    expect(links[1].owner).toMatchObject({ id: companySelf()[0].id, name: "Hamar Homes", isCompanySelf: true });
    // The same through the chain's own read.
    const byId = await call(C.getChain, { chainId });
    expect(byId.json.data.links[1].owner).toMatchObject({ isCompanySelf: true });
  });

  it("ledger review F4: the Unit's history says, as a stored fact, that the owner is the Company itself; a typed owner's event carries no such flag", async () => {
    const { chainId } = await unitWithChain("UNIT 1");
    const typed = await call(C.addLink, { chainId }, { owner: { identity: { name: "Maxamed Cabdi Jaamac" } }, acquiredOn: "2015-05-04", relinquishedOn: "2026-01-10" });
    const own = await call(C.addLink, { chainId }, { owner: { companySelf: true }, acquiredOn: "2026-01-10" });
    const factsOf = (linkId: string) => (h.db.all("unitEvent").find((e) => e.sourceKind === "TITLE_LINK" && e.sourceRef === linkId)!.summary as { facts: Record<string, unknown> }).facts;
    expect(factsOf(own.json.data.id)).toMatchObject({ kind: "LINK_RECORDED", sequence: 2, ownerIsCompanySelf: true });
    expect(factsOf(typed.json.data.id)).toMatchObject({ kind: "LINK_RECORDED", sequence: 1 });
    expect("ownerIsCompanySelf" in factsOf(typed.json.data.id)).toBe(false);
    // Named by its Person id instead of the flag, it is flagged the same way.
    const b = await unitWithChain("UNIT 2");
    const byId = await call(C.addLink, { chainId: b.chainId }, { owner: { personId: own.json.data.ownerPersonId }, acquiredOn: "2026-01-10" });
    expect(byId.status).toBe(201);
    expect(factsOf(byId.json.data.id)).toMatchObject({ ownerIsCompanySelf: true });
  });

  it("ledger review F4: in the service, only a caller scoped to the whole Company (its administrator) may name the Company itself; a Building-scoped caller is refused and nothing is written", async () => {
    const b = h.db.seed("building", { companyId: COMPANY, name: "Dayax Apartments", isDeleted: false }).id as string;
    const { chainId } = await unitWithChain("UNIT 1", b);
    const scoped = { companyId: COMPANY, buildingIds: [b] };
    const tryIt = (owner: Parameters<typeof addTitleLink>[1]["owner"], scope: typeof scoped | { companyId: string; buildingIds: null }) =>
      h.db.runner.$transaction((tx) => addTitleLink(tx, { companyId: COMPANY, titleChainId: chainId, owner, acquiredOn: new Date("2026-01-10T00:00:00.000Z"), byUserId: USER, scope }));
    const err = await tryIt({ companySelf: true }, scoped).catch((e) => e);
    expect(err).toMatchObject({ code: "NOT_COMPANY_ADMIN", statusCode: 403, message: "Only the company's administrator can record the company itself as an owner." });
    expect(h.db.all("titleLink")).toHaveLength(0);
    // The same caller may still record an ordinary owner on a chain in their scope.
    expect(await tryIt({ identity: { name: "Cali Nuur" } }, scoped)).toMatchObject({ sequence: 1 });
    // And the administrator's scope may name the Company.
    expect(await tryIt({ companySelf: true }, { companyId: COMPANY, buildingIds: null })).toMatchObject({ sequence: 2 });
  });

  it("ledger review F8: a deleted company Person answers 409 COMPANY_PERSON_DELETED over HTTP, not a 500", async () => {
    const { chainId } = await unitWithChain("UNIT 1");
    await call(C.addLink, { chainId }, { owner: { companySelf: true }, acquiredOn: "2026-01-10" });
    companySelf()[0].isDeleted = true;
    const out = await call(C.addLink, { chainId }, { owner: { companySelf: true }, acquiredOn: "2026-02-10" });
    expect(out.status).toBe(409);
    expect(out.json).toMatchObject({ success: false, code: "COMPANY_PERSON_DELETED" });
    expect(h.db.all("titleLink")).toHaveLength(1);
  });

  it("is the SAME Person on every chain: a second unit records no second one", async () => {
    const a = await unitWithChain("UNIT 1");
    const b = await unitWithChain("UNIT 2");
    const la = await call(C.addLink, { chainId: a.chainId }, { owner: { companySelf: true }, acquiredOn: "2026-01-10" });
    const lb = await call(C.addLink, { chainId: b.chainId }, { owner: { companySelf: true }, acquiredOn: "2026-01-10" });
    expect([la.status, lb.status]).toEqual([201, 201]);
    expect(companySelf()).toHaveLength(1);
    expect(lb.json.data.ownerPersonId).toBe(la.json.data.ownerPersonId);
  });

  it("an ordinary typed owner is unchanged: a new Person, not the Company's, with or without companySelf: false", async () => {
    const { chainId } = await unitWithChain("UNIT 1");
    const typed = await call(C.addLink, { chainId }, { owner: { identity: { name: "Hamar Homes", nationalId: "SO99990000" } }, acquiredOn: "2026-01-10" });
    expect(typed.status).toBe(201);
    const explicit = await call(C.addLink, { chainId }, { owner: { companySelf: false, identity: { name: "Cali Nuur" } }, acquiredOn: "2026-02-10" });
    expect(explicit.status).toBe(201);
    expect(companySelf()).toHaveLength(0);
    expect(persons().map((p) => p.name).sort()).toEqual(["Cali Nuur", "Hamar Homes"]);
    for (const p of persons()) expect(p).toMatchObject({ isCompanySelf: false, origin: "RECORDED" });
  });

  it("refuses the Company itself given TOGETHER with a name or a Person id (400), and writes nothing", async () => {
    const { chainId } = await unitWithChain("UNIT 1");
    const both = await call(C.addLink, { chainId }, { owner: { companySelf: true, identity: { name: "Hamar Homes" } } });
    expect(both.status).toBe(400);
    const withId = await call(C.addLink, { chainId }, { owner: { companySelf: true, personId: "0000000000000000000000aa" } });
    expect(withId.status).toBe(400);
    expect(persons()).toHaveLength(0);
    expect(h.db.all("titleLink")).toHaveLength(0);
  });

  it("a witness is never the Company itself: companySelf on an evidence row's person is refused (400)", async () => {
    const { chainId } = await unitWithChain("UNIT 1");
    const link = await call(C.addLink, { chainId }, { owner: { companySelf: true }, acquiredOn: "2026-01-10" });
    const witness = await call(C.addEvidence, { chainId }, { kind: "WITNESS", titleLinkId: link.json.data.id, person: { companySelf: true } });
    expect(witness.status).toBe(400);
    expect(h.db.all("titleEvidence")).toHaveLength(0);
  });
});

describe("the building-level title chain takes the Company itself (brief 16 P3-A)", () => {
  async function building(units: string[]) {
    const b = h.db.seed("building", { companyId: COMPANY, name: "Dayax Apartments", isDeleted: false });
    const ids: string[] = [];
    for (const n of units) ids.push((await h.db.asGlobalClient.unit.create({ data: { companyId: COMPANY, unitNumber: n, floorNumber: 1, buildingId: b.id as string } })).id);
    return { buildingId: b.id as string, unitIds: ids };
  }

  it("prior owner, then the Company: every unit's chain ends in the ONE Person that is the Company itself", async () => {
    const { buildingId, unitIds } = await building(["UNIT 1", "UNIT 2", "UNIT 3"]);
    const out = await call(C.createBuildingTitleChains, { buildingId }, {
      plotNumber: "HW-0412",
      parcelNumber: "PCL-7741",
      links: [
        { owner: { identity: { name: "Maxamed Cabdi Jaamac", nationalId: "SO11112222" } }, acquiredOn: "2015-05-04", relinquishedOn: "2026-01-10" },
        { owner: { companySelf: true }, acquiredOn: "2026-01-10", acquiredBy: "PURCHASE" },
      ],
    });
    expect(out.status).toBe(201);
    expect(out.json.data.created).toHaveLength(3);
    expect(out.json.data.skipped).toEqual([]);

    // Two Persons in all: the prior owner once, the Company once. Not one of each per flat.
    expect(persons()).toHaveLength(2);
    expect(companySelf()).toHaveLength(1);
    const self = companySelf()[0].id;
    for (const unitId of unitIds) {
      const read = await call(C.getChainForUnit, { unitId });
      const links = read.json.data.links as Array<{ sequence: number; ownerPersonId: string; relinquishedOn: unknown; owner: Record<string, unknown> }>;
      expect(links.map((l) => l.sequence)).toEqual([1, 2]);
      expect(links[0].owner).toMatchObject({ name: "Maxamed Cabdi Jaamac", isCompanySelf: false });
      expect(links[1]).toMatchObject({ ownerPersonId: self, relinquishedOn: null });
      expect(links[1].owner).toMatchObject({ name: "Hamar Homes", isCompanySelf: true });
    }
  });

  it("a second building of the same Company uses the same Person", async () => {
    const one = await building(["A1"]);
    const two = await building(["B1"]);
    for (const b of [one, two]) {
      const out = await call(C.createBuildingTitleChains, { buildingId: b.buildingId }, { plotNumber: `P-${b.buildingId}`, links: [{ owner: { companySelf: true }, acquiredOn: "2026-01-10" }] });
      expect(out.status).toBe(201);
    }
    expect(companySelf()).toHaveLength(1);
    expect(new Set(h.db.all("titleLink").map((l) => l.ownerPersonId))).toEqual(new Set([companySelf()[0].id]));
  });

  it("refuses the Company itself given together with a name (400), and writes nothing", async () => {
    const { buildingId } = await building(["UNIT 1"]);
    const out = await call(C.createBuildingTitleChains, { buildingId }, { plotNumber: "HW-0412", links: [{ owner: { companySelf: true, identity: { name: "Hamar Homes" } } }] });
    expect(out.status).toBe(400);
    expect(h.db.all("titleChain")).toHaveLength(0);
    expect(persons()).toHaveLength(0);
  });
});

// ----- brief 17 (owner's ruling): the score does not mark the Company down for a missing identity number -----
describe("the title score and the Company itself (brief 17)", () => {
  it("through the read: the Company as the current owner is not named as having no identity number, and a human with none still is", async () => {
    const own = await unitWithChain("UNIT 1");
    await call(C.addLink, { chainId: own.chainId }, { owner: { identity: { name: "Maxamed Cabdi Jaamac", nationalId: "SO11112222" } }, acquiredOn: "2015-05-04", relinquishedOn: "2026-01-10" });
    await call(C.addLink, { chainId: own.chainId }, { owner: { companySelf: true }, acquiredOn: "2026-01-10" });
    const company = (await call(C.getChainForUnit, { unitId: own.unitId })).json.data.completeness;
    expect(company.checks.find((c: { key: string }) => c.key === "OWNERS_IDENTIFIED")).toMatchObject({ met: true, earned: 10 });
    expect(company.missing.join(" ")).not.toContain("No identity number");
    expect(company.missing.join(" ")).not.toContain("Hamar Homes: ");

    // The same chain with a human who has no number: marked down, and named.
    const human = await unitWithChain("UNIT 2");
    await call(C.addLink, { chainId: human.chainId }, { owner: { identity: { name: "Maxamed Cabdi Jaamac", nationalId: "SO11112222" } }, acquiredOn: "2015-05-04", relinquishedOn: "2026-01-10" });
    await call(C.addLink, { chainId: human.chainId }, { owner: { identity: { name: "Hodan Warsame" } }, acquiredOn: "2026-01-10" });
    const marked = (await call(C.getChainForUnit, { unitId: human.unitId })).json.data.completeness;
    expect(marked.missing).toContain("No identity number for: Hodan Warsame.");
    expect(company.score - marked.score).toBe(10);
  });
});
// ----- end brief 17 -----
