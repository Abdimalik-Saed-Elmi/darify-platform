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

import * as C from "./TitleController";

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
