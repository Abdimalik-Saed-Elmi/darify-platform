import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { changeMembership, createAssociation } from "./association.service";
import {
  attachAssocBuilding,
  changeCommittee,
  changeSharedParts,
  endAssocBuilding,
  readAssocBuildingPeriods,
  readAssocBuildingPeriodsOfAssociation,
  updateAssocBuildingAttachment,
  type AttachAssocBuilding,
} from "./building-attachment.service";

/**
 * Brief 16 item 4 (AA): the association's building-level attachment on the in-memory client. The
 * fake returns the whole row whatever `select` says, so rows are matched with toMatchObject, never by
 * their key list. The Module gate is injected (`isModuleOn`), as the levy reminder's is.
 */

const C = "aaaaaaaaaaaaaaaaaaaaaaaa";
/**
 * The head owner every tick names (the owner's ruling of 23 November 2026, 17:00 section 2: "a
 * building registered through the association door must capture its owner like every other door"),
 * and the Company's administrator who records it.
 */
const HEAD_OWNER = "d0000000000000000000000a";
const ADMIN = { userId: "u1", role: "ADMIN", companyId: C };
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const on = { isModuleOn: async () => true };

let db: FakePrisma;
let property: string;
let building: string;
let units: string[]; // 101, 102, 103 of the Building
let otherBuilding: string;
let foreignUnit: string; // 201 of ANOTHER Building of the Company
let person: string;
const tx = <T>(work: (t: FakePrisma["direct"]) => Promise<T>) => db.runner.$transaction(work);

const third = [
  { basisPoints: 3334 },
  { basisPoints: 3333 },
  { basisPoints: 3333 },
];
const quotasOf = (ids: string[]) => ids.map((unitId, i) => ({ unitId, basisPoints: third[i].basisPoints }));

function tick(over: Partial<AttachAssocBuilding> = {}) {
  return tx((t) =>
    attachAssocBuilding(
      t,
      {
        ownerPersonId: HEAD_OWNER,
        actor: ADMIN,
        companyId: C,
        buildingId: building,
        effectiveFrom: d("2026-01-01"),
        foundedOn: d("2019-06-15"),
        votingRule: "BY_QUOTA",
        quorumBasisPoints: 5000,
        sharedParts: [{ kind: "LIFT", name: "Lift A", note: "Serviced yearly" }, { kind: "ROOF", name: "Roof terrace" }],
        committee: [{ personId: person, office: "CHAIR" }],
        quotas: quotasOf(units),
        byUserId: "u1",
        ...over,
      },
      on,
    ),
  );
}

const rejects = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; message: string; details?: unknown; statusCode?: number };
    return { code: err.code ?? (e as Error).name, message: err.message, details: err.details, status: err.statusCode };
  }
  return { code: "OK" } as { code: string; message?: string; details?: unknown; status?: number };
};

const WRITTEN = ["association", "assocUnit", "participationQuota", "assocBuildingAttachment", "assocSharedPart", "assocCommitteeMember", "unitEvent"];
const snapshot = () => JSON.stringify(WRITTEN.map((m) => db.all(m)));

beforeEach(() => {
  db = new FakePrisma({ schema: true });
  h.db = db;
  property = db.seed("property", { companyId: C, name: "Hodan Plot", isDeleted: false }).id as string;
  building = db.seed("building", { companyId: C, name: "Hodan Tower", propertyId: property, isDeleted: false }).id as string;
  otherBuilding = db.seed("building", { companyId: C, name: "Bakaaro Court", propertyId: property, isDeleted: false }).id as string;
  units = ["101", "102", "103"].map((unitNumber) => db.seed("unit", { companyId: C, propertyId: property, buildingId: building, unitNumber, isDeleted: false }).id as string);
  foreignUnit = db.seed("unit", { companyId: C, propertyId: property, buildingId: otherBuilding, unitNumber: "201", isDeleted: false }).id as string;
  person = db.seed("person", { companyId: C, name: "Amina Warsame", isDeleted: false }).id as string;
  db.seed("person", { id: HEAD_OWNER, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
});

describe("the tick (attach)", () => {
  it("creates the Association, the period, the children and the memberships in one go", async () => {
    const done = await tick();
    expect(done).toMatchObject({ createdAssociation: true });
    // The Association: the Building's name and Property.
    expect(db.all("association")).toEqual([expect.objectContaining({ id: done.associationId, name: "Hodan Tower", propertyId: property })]);
    // The memberships and the quota schedule, through the existing changeMembership.
    expect(db.all("assocUnit").map((r) => [r.unitId, r.associationId, r.effectiveTo ?? null])).toEqual(units.map((u) => [u, done.associationId, null]));
    expect(db.all("participationQuota").map((q) => q.basisPoints)).toEqual([3334, 3333, 3333]);
    expect(db.all("unitEvent").filter((e) => e.type === "ROLE_ATTACHED")).toHaveLength(3);
    // The period and its children, dated from effectiveFrom.
    expect(db.all("assocBuildingAttachment")).toEqual([
      expect.objectContaining({ id: done.attachmentId, buildingId: building, associationId: done.associationId, effectiveFrom: d("2026-01-01"), effectiveTo: null, foundedOn: d("2019-06-15"), votingRule: "BY_QUOTA", quorumBasisPoints: 5000, attachedById: "u1" }),
    ]);
    expect(db.all("assocSharedPart").map((p) => [p.kind, p.name, p.effectiveFrom, p.effectiveTo ?? null])).toEqual([
      ["LIFT", "Lift A", d("2026-01-01"), null],
      ["ROOF", "Roof terrace", d("2026-01-01"), null],
    ]);
    expect(db.all("assocCommitteeMember")).toEqual([expect.objectContaining({ attachmentId: done.attachmentId, personId: person, office: "CHAIR", effectiveFrom: d("2026-01-01") })]);

    const [period] = await readAssocBuildingPeriods(db.direct, C, building);
    expect(period).toMatchObject({
      id: done.attachmentId,
      buildingId: building,
      associationId: done.associationId,
      associationName: "Hodan Tower",
      effectiveFrom: "2026-01-01T00:00:00.000Z",
      effectiveTo: null,
      foundedOn: "2019-06-15T00:00:00.000Z",
      bylawsDatedOn: null,
      bylawsDocumentId: null,
      votingRule: "BY_QUOTA",
      quorumBasisPoints: 5000,
      unitCount: 3,
    });
    expect(period.sharedParts).toHaveLength(2);
    expect(period.sharedParts[0]).toMatchObject({ kind: "LIFT", name: "Lift A", note: "Serviced yearly", effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveTo: null });
    expect(period.committee).toEqual([expect.objectContaining({ personId: person, name: "Amina Warsame", office: "CHAIR", effectiveTo: null })]);
  });

  it("a name and an apportionment may be given for the new Association", async () => {
    const done = await tick({ association: { name: "Hodan Tower Owners", periodApportionment: "PRO_RATA" } });
    expect(db.all("association")).toEqual([expect.objectContaining({ id: done.associationId, name: "Hodan Tower Owners", periodApportionment: "PRO_RATA" })]);
  });

  it("refuses a Unit of another Building, naming it by number, and writes NOTHING", async () => {
    const before = snapshot();
    const r = await rejects(tick({ quotas: [{ unitId: units[0], basisPoints: 5000 }, { unitId: foreignUnit, basisPoints: 5000 }] }));
    expect(r).toMatchObject({ code: "UNIT_NOT_IN_BUILDING", status: 409, details: { units: [{ unitId: foreignUnit, unitNumber: "201" }] } });
    expect(r.message).toMatch(/201/);
    expect(snapshot()).toBe(before);
    for (const m of WRITTEN) expect(db.all(m), m).toEqual([]);
  });

  it("refuses a deleted Unit of the Building, and a Unit of another Company", async () => {
    const gone = db.seed("unit", { companyId: C, propertyId: property, buildingId: building, unitNumber: "104", isDeleted: true }).id as string;
    expect((await rejects(tick({ quotas: [{ unitId: gone, basisPoints: 10_000 }] }))).code).toBe("UNIT_NOT_IN_BUILDING");
    const alien = db.seed("unit", { companyId: "bbbbbbbbbbbbbbbbbbbbbbbb", buildingId: building, unitNumber: "999", isDeleted: false }).id as string;
    const r = await rejects(tick({ quotas: [{ unitId: alien, basisPoints: 10_000 }] }));
    expect(r.code).toBe("UNIT_NOT_IN_BUILDING");
    expect(r.message).not.toMatch(/999/); // another Company's Unit number is not shown
    for (const m of WRITTEN) expect(db.all(m), m).toEqual([]);
  });

  it("refuses quotas that do not add up to 100%, and writes nothing", async () => {
    const r = await rejects(tick({ quotas: units.map((unitId) => ({ unitId, basisPoints: 3333 })) }));
    expect(r.message).toMatch(/Participation Quotas refused.*99\.99%/);
    expect(r.status).toBe(400);
    for (const m of WRITTEN) expect(db.all(m), m).toEqual([]);
  });

  it("quotas must cover every Unit named: a quota missing for one is refused", async () => {
    // Two Units named, 100% on one: the second has 0%, which the quota rule refuses.
    const r = await rejects(tick({ quotas: [{ unitId: units[0], basisPoints: 10_000 }, { unitId: units[1], basisPoints: 0 }] }));
    expect(r.message).toMatch(/Participation Quotas refused/);
    for (const m of WRITTEN) expect(db.all(m), m).toEqual([]);
  });

  it("needs at least one Unit: BUILDING_HAS_NO_UNITS, for an empty quota list and for a Building with no Units", async () => {
    expect(await rejects(tick({ quotas: [] }))).toMatchObject({ code: "BUILDING_HAS_NO_UNITS", status: 409 });
    const empty = db.seed("building", { companyId: C, name: "Empty", propertyId: property, isDeleted: false }).id as string;
    const r = await rejects(tick({ buildingId: empty, quotas: [] }));
    expect(r).toMatchObject({ code: "BUILDING_HAS_NO_UNITS", details: { buildingUnitCount: 0 } });
    for (const m of WRITTEN) expect(db.all(m), m).toEqual([]);
  });

  it("a committee member must be a live Person of the Company", async () => {
    const gone = db.seed("person", { companyId: C, name: "Gone", isDeleted: true }).id as string;
    const alien = db.seed("person", { companyId: "bbbbbbbbbbbbbbbbbbbbbbbb", name: "Alien", isDeleted: false }).id as string;
    for (const personId of [gone, alien]) {
      expect(await rejects(tick({ committee: [{ personId, office: "MEMBER" }] }))).toMatchObject({ code: "COMMITTEE_PERSON_NOT_FOUND", status: 400 });
    }
    for (const m of WRITTEN) expect(db.all(m), m).toEqual([]);
  });

  it("brief 16 P3-A (ledger review F3): the Company's own Person cannot be a committee member, at the tick or added later", async () => {
    const self = db.seed("person", { companyId: C, name: "Hodan Residences Ltd", kind: "ORGANISATION", isCompanySelf: true, isDeleted: false }).id as string;
    expect(await rejects(tick({ committee: [{ personId: self, office: "TREASURER" }] }))).toMatchObject({
      code: "COMMITTEE_PERSON_IS_COMPANY",
      status: 400,
      message: "The company itself cannot be a committee member.",
      details: { personIds: [self] },
    });
    for (const m of WRITTEN) expect(db.all(m), m).toEqual([]);
    await tick();
    const before = snapshot();
    expect(await rejects(tx((t) => changeCommittee(t, { companyId: C, buildingId: building, add: [{ personId: self, office: "MEMBER" }] }, on)))).toMatchObject({ code: "COMMITTEE_PERSON_IS_COMPANY" });
    expect(snapshot()).toBe(before);
  });

  it("a Building holds one open attachment: a second tick is ALREADY_ATTACHED and nothing is written", async () => {
    await tick();
    const before = snapshot();
    expect((await rejects(tick())).code).toBe("ALREADY_ATTACHED");
    expect(snapshot()).toBe(before);
  });

  it("an unknown Building is refused with BuildingNotFoundError", async () => {
    expect((await rejects(tick({ buildingId: "cccccccccccccccccccccccc" }))).code).toBe("BuildingNotFoundError");
  });

  it("a Company whose Module is not usable for writing is refused in the service, not only at the route", async () => {
    const r = await rejects(tx((t) => attachAssocBuilding(t, { ownerPersonId: HEAD_OWNER, actor: ADMIN, companyId: C, buildingId: building, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA", quotas: quotasOf(units) }, { isModuleOn: async () => false })));
    expect(r).toMatchObject({ code: "MODULE_DISABLED", status: 403 });
    for (const m of WRITTEN) expect(db.all(m), m).toEqual([]);
  });
});

describe("the head owner at the tick (the owner's ruling of 23 November 2026, 17:00 section 2)", () => {
  const REQUIRED = `Name this building's head owner. Search for them by name, phone or ID; if they are not on record yet, add them here. If the company owns the building itself, choose "This company owns it".`;
  const NOT_FOUND = "That head owner is not on this company's records. Search for them by name, phone or ID, or add them here.";

  it("a tick WITH a head owner records the Person on the period row, says RECORDED, and the read shows them by name", async () => {
    const done = await tick();
    expect(db.all("assocBuildingAttachment")).toEqual([expect.objectContaining({ id: done.attachmentId, ownerPersonId: HEAD_OWNER, ownerOrigin: "RECORDED" })]);
    const [period] = await readAssocBuildingPeriods(db.direct, C, building);
    expect(period).toMatchObject({ ownerPersonId: HEAD_OWNER, ownerName: "Hodan Yusuf", ownerIsCompanySelf: false, ownerOrigin: "RECORDED" });
    const [byAssociation] = await readAssocBuildingPeriodsOfAssociation(db.direct, C, done.associationId);
    expect(byAssociation).toMatchObject({ ownerPersonId: HEAD_OWNER, ownerName: "Hodan Yusuf", ownerOrigin: "RECORDED" });
  });

  it("a tick naming NOBODY is refused (OWNER_REQUIRED) before anything is written: no period, no Association, no membership", async () => {
    for (const ownerPersonId of ["", "   ", undefined, null]) {
      const r = await rejects(tick({ ownerPersonId: ownerPersonId as never }));
      expect(r, JSON.stringify(ownerPersonId)).toMatchObject({ code: "OWNER_REQUIRED", status: 409 });
      expect(r.message).toBe(REQUIRED);
    }
    for (const m of WRITTEN) expect(db.all(m), m).toEqual([]);
  });

  it("a tick naming a Person who is not this Company's live Person is REFUSED by name, and writes nothing", async () => {
    const theirs = db.seed("person", { companyId: "bbbbbbbbbbbbbbbbbbbbbbbb", kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Theirs", isDeleted: false }).id as string;
    const deleted = db.seed("person", { companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Gone", isDeleted: true }).id as string;
    const nobody = "d00000000000000000000097";
    for (const ownerPersonId of [theirs, deleted, nobody]) {
      const r = await rejects(tick({ ownerPersonId }));
      expect(r, ownerPersonId).toMatchObject({ code: "OWNER_NOT_FOUND", status: 409, details: { kind: "ASSOC_BUILDING_ATTACHMENT", ownerPersonId } });
      expect(r.message).toBe(NOT_FOUND);
    }
    for (const m of WRITTEN) expect(db.all(m), m).toEqual([]);
  });

  it("the Company's own Person is accepted ('This company owns it'), and the read says so", async () => {
    const self = db.seed("person", { companyId: C, kind: "ORGANISATION", origin: "RECORDED", isCompanySelf: true, name: "Hamar Homes", isDeleted: false }).id as string;
    await tick({ ownerPersonId: self });
    const [period] = await readAssocBuildingPeriods(db.direct, C, building);
    expect(period).toMatchObject({ ownerPersonId: self, ownerName: "Hamar Homes", ownerIsCompanySelf: true, ownerOrigin: "RECORDED" });
  });

  /*
   * THE WHOLE KEY SET, as pm and sales already pin theirs (src/business/pm/building-attachment.bulk.test.ts
   * asserts the period with `toEqual` AND its sorted keys; sales asserts both periods with `toEqual`).
   * Added after the independent review of AB pointed out that every assertion on this endpoint is a
   * `toMatchObject`, so the ADR-018 guard here was WEAKER AFTER the change that added four keys than
   * before it: a later rename of `ownerName` to `headOwnerName`, or a dropped `associationName`,
   * would have left the whole assoc suite green.
   *
   * The key set rather than the values, because the values are asserted case by case above. What
   * nothing held was the SHAPE.
   */
  it("the period's key set is pinned, so a renamed or dropped field cannot pass unseen (ADR-018)", async () => {
    const owner = db.seed("person", { companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false }).id as string;
    await tick({ ownerPersonId: owner });
    const [period] = await readAssocBuildingPeriods(db.direct, C, building);
    expect(Object.keys(period).sort()).toEqual([
      "associationId",
      "associationName",
      "buildingId",
      "bylawsDatedOn",
      "bylawsDocumentId",
      "committee",
      "effectiveFrom",
      "effectiveTo",
      "foundedOn",
      "id",
      "ownerIsCompanySelf",
      "ownerName",
      "ownerOrigin",
      "ownerPersonId",
      "quorumBasisPoints",
      "sharedParts",
      "unitCount",
      "votingRule",
    ]);
  });

  it("a caller who is not the Company's administrator is refused in the service (NOT_COMPANY_ADMIN, 403), and writes nothing", async () => {
    const r = await rejects(tick({ actor: { userId: "u9", role: "OWNER", companyId: C } }));
    expect(r).toMatchObject({ code: "NOT_COMPANY_ADMIN", status: 403 });
    expect(r.message).toBe("Only the company's administrator can record a building's head owner.");
    for (const m of WRITTEN) expect(db.all(m), m).toEqual([]);
  });

  it("a period from BEFORE the ruling still reads NOT_ASKED with no head owner: a question never put is told apart from an owner gone missing", async () => {
    // The row as the door wrote it until 23 November 2026: no `ownerPersonId`, and the schema's default.
    const association = db.seed("association", { companyId: C, name: "Hodan Tower Owners", isDeleted: false }).id as string;
    db.seed("assocBuildingAttachment", { companyId: C, buildingId: building, associationId: association, effectiveFrom: d("2025-01-01"), effectiveTo: null, votingRule: "BY_QUOTA", openSlot: "OPEN", ownerOrigin: "NOT_ASKED" });
    const [period] = await readAssocBuildingPeriods(db.direct, C, building);
    expect(period).toMatchObject({ ownerPersonId: null, ownerName: null, ownerIsCompanySelf: false, ownerOrigin: "NOT_ASKED" });
  });
});

describe("an existing Association attached to a Building", () => {
  it("one that holds Units elsewhere is refused (ASSOCIATION_HAS_OTHER_UNITS): its whole quota schedule could not be written from this Building", async () => {
    const a = await tx((t) => createAssociation(t, { companyId: C, name: "Mixed", effectiveFrom: d("2025-01-01"), quotas: [{ unitId: units[0], basisPoints: 5000 }, { unitId: foreignUnit, basisPoints: 5000 }] }));
    const before = snapshot();
    const r = await rejects(tick({ associationId: a.id, quotas: [{ unitId: units[0], basisPoints: 10_000 }] }));
    expect(r).toMatchObject({ code: "ASSOCIATION_HAS_OTHER_UNITS", status: 409, details: { units: [{ unitId: foreignUnit, unitNumber: "201" }] } });
    expect(snapshot()).toBe(before);
  });

  it("one that holds only Units of this Building may be, when the quotas cover all of its Units (those already in are not attached twice)", async () => {
    const a = await tx((t) => createAssociation(t, { companyId: C, name: "Old flow", effectiveFrom: d("2025-01-01"), quotas: [{ unitId: units[0], basisPoints: 10_000 }] }));
    const done = await tick({ associationId: a.id, effectiveFrom: d("2026-01-01"), quotas: quotasOf(units) });
    expect(done).toMatchObject({ associationId: a.id, createdAssociation: false });
    expect(db.all("association")).toHaveLength(1);
    const open = db.all("assocUnit").filter((r) => r.effectiveTo == null);
    expect(open.map((r) => r.unitId).sort()).toEqual([...units].sort());
    expect(db.all("assocUnit")).toHaveLength(3); // units[0] was NOT attached a second time
    // Version 2 covers all three and sums to 10000.
    expect(db.all("participationQuota").filter((q) => q.version === 2 && q.effectiveTo == null).reduce((s, q) => s + q.basisPoints, 0)).toBe(10_000);
  });

  it("an unknown Association is refused", async () => {
    expect(await rejects(tick({ associationId: "cccccccccccccccccccccccc" }))).toMatchObject({ code: "ASSOCIATION_NOT_FOUND", status: 404 });
  });
});

describe("update, shared parts and committee", () => {
  it("amends the open period's descriptive facts only", async () => {
    const { attachmentId } = await tick();
    const doc = db.seed("document", { companyId: C, name: "Bylaws", isDeleted: false }).id as string;
    const row = await tx((t) => updateAssocBuildingAttachment(t, { companyId: C, buildingId: building, bylawsDatedOn: d("2020-02-02"), bylawsDocumentId: doc, votingRule: "ONE_PER_UNIT", quorumBasisPoints: 6000, foundedOn: null }, on));
    expect(row).toMatchObject({ id: attachmentId, bylawsDatedOn: d("2020-02-02"), bylawsDocumentId: doc, votingRule: "ONE_PER_UNIT", quorumBasisPoints: 6000, foundedOn: null, buildingId: building, effectiveFrom: d("2026-01-01") });
    expect((await rejects(tx((t) => updateAssocBuildingAttachment(t, { companyId: C, buildingId: building, bylawsDocumentId: "cccccccccccccccccccccccc" }, on)))).code).toBe("BYLAWS_DOCUMENT_NOT_FOUND");
    expect((await rejects(tx((t) => updateAssocBuildingAttachment(t, { companyId: C, buildingId: building, quorumBasisPoints: 0 }, on)))).code).toBe("INVALID_QUORUM");
  });

  it("refuses to amend a Building with no open attachment", async () => {
    expect((await rejects(tx((t) => updateAssocBuildingAttachment(t, { companyId: C, buildingId: building, votingRule: "BY_QUOTA" }, on)))).code).toBe("NOT_ATTACHED");
  });

  it("shared parts and committee terms are added and ended by date, and stay readable", async () => {
    await tick();
    const [p0] = await readAssocBuildingPeriods(db.direct, C, building);
    const lift = p0.sharedParts[0].id;
    const chair = p0.committee[0].id;
    const treasurer = db.seed("person", { companyId: C, name: "Hassan Ali", isDeleted: false }).id as string;

    await tx((t) => changeSharedParts(t, { companyId: C, buildingId: building, add: [{ kind: "GENERATOR", name: "Generator", effectiveFrom: d("2026-03-01") }], end: [{ id: lift, effectiveTo: d("2026-06-30") }], byUserId: "u2" }, on));
    await tx((t) => changeCommittee(t, { companyId: C, buildingId: building, add: [{ personId: treasurer, office: "TREASURER", effectiveFrom: d("2026-02-01"), effectiveTo: d("2027-02-01") }], end: [{ id: chair, effectiveTo: d("2026-12-31") }], byUserId: "u2" }, on));

    const [p] = await readAssocBuildingPeriods(db.direct, C, building);
    expect(p.sharedParts.map((s) => [s.name, s.effectiveFrom.slice(0, 10), s.effectiveTo?.slice(0, 10) ?? null])).toEqual([
      ["Lift A", "2026-01-01", "2026-06-30"],
      ["Roof terrace", "2026-01-01", null],
      ["Generator", "2026-03-01", null],
    ]);
    expect(p.committee.map((c) => [c.name, c.office, c.effectiveFrom.slice(0, 10), c.effectiveTo?.slice(0, 10) ?? null])).toEqual([
      ["Amina Warsame", "CHAIR", "2026-01-01", "2026-12-31"],
      ["Hassan Ali", "TREASURER", "2026-02-01", "2027-02-01"],
    ]);
    expect(db.all("assocSharedPart").find((r) => r.id === lift)).toMatchObject({ detachedById: "u2", name: "Lift A" });
    // Nothing deleted, nothing edited but the end.
    expect(db.all("assocSharedPart")).toHaveLength(3);
    expect(db.all("assocCommitteeMember")).toHaveLength(2);

    // An ended row cannot be ended again; an unknown row, or one before it began, is refused.
    expect((await rejects(tx((t) => changeSharedParts(t, { companyId: C, buildingId: building, end: [{ id: lift, effectiveTo: d("2026-07-31") }] }, on)))).code).toBe("SHARED_PART_ALREADY_ENDED");
    expect((await rejects(tx((t) => changeCommittee(t, { companyId: C, buildingId: building, end: [{ id: chair, effectiveTo: d("2027-01-31") }] }, on)))).code).toBe("COMMITTEE_MEMBER_ALREADY_ENDED");
    expect((await rejects(tx((t) => changeCommittee(t, { companyId: C, buildingId: building, end: [{ id: "cccccccccccccccccccccccc", effectiveTo: d("2027-01-31") }] }, on)))).code).toBe("COMMITTEE_MEMBER_NOT_FOUND");
    const roof = p.sharedParts[1].id;
    expect((await rejects(tx((t) => changeSharedParts(t, { companyId: C, buildingId: building, end: [{ id: roof, effectiveTo: d("2025-12-31") }] }, on)))).code).toBe("END_BEFORE_START");
  });
});

describe("the end", () => {
  const seedLevy = (unitId: string, amountMinor = 5000) => {
    const associationId = db.all("association")[0].id as string;
    const levyId = db.seed("levy", {
      companyId: C, associationId, levyRunId: "run1", unitId, personId: person, levyNumber: "LVY-2026-00001", amountMinor, residualMinor: 0, basisPoints: 3334, ownerWeight: 1,
      dueDate: d("2026-02-01"), periodStart: d("2026-01-01"), periodEnd: d("2026-01-31"),
    }).id as string;
    return { associationId, levyId };
  };

  it("is refused with BUILDING_HAS_OPEN_LEVIES while a Levy of one of its Units is unpaid, and writes nothing", async () => {
    await tick();
    const { levyId } = seedLevy(units[1]);
    const before = snapshot();
    const r = await rejects(tx((t) => endAssocBuilding(t, { companyId: C, buildingId: building, effectiveTo: d("2026-07-01") }, on)));
    expect(r).toMatchObject({ code: "BUILDING_HAS_OPEN_LEVIES", status: 409 });
    expect(r.details).toMatchObject({ unpaidLevies: [{ levyId, levyNumber: "LVY-2026-00001", unitNumber: "102", remainingMinor: 5000 }], levyRunsInProgress: [], reconciliation: null });
    expect(snapshot()).toBe(before);
  });

  it("is refused while a levy run is ISSUING, and while the latest reconciliation does not match", async () => {
    const { associationId } = await tick();
    db.seed("levyRun", { companyId: C, associationId, status: "ISSUING", periodStart: d("2026-02-01") });
    expect((await rejects(tx((t) => endAssocBuilding(t, { companyId: C, buildingId: building, effectiveTo: d("2026-07-01") }, on)))).details).toMatchObject({ levyRunsInProgress: [{ periodStart: "2026-02-01T00:00:00.000Z" }] });
    db.all("levyRun")[0].status = "ISSUED";
    db.seed("assocReconciliation", { companyId: C, associationId, status: "MATCHED", periodEnd: d("2026-01-31"), createdAt: new Date("2026-02-01T10:00:00Z") });
    const mismatch = db.seed("assocReconciliation", { companyId: C, associationId, status: "MISMATCH", periodEnd: d("2026-02-28"), createdAt: new Date("2026-03-01T10:00:00Z") });
    const r = await rejects(tx((t) => endAssocBuilding(t, { companyId: C, buildingId: building, effectiveTo: d("2026-07-01") }, on)));
    expect(r.code).toBe("BUILDING_HAS_OPEN_LEVIES");
    expect(r.details).toMatchObject({ reconciliation: { id: mismatch.id, status: "MISMATCH" } });
    // A later MATCHED reconciliation lifts the refusal.
    db.seed("assocReconciliation", { companyId: C, associationId, status: "MATCHED", periodEnd: d("2026-02-28"), createdAt: new Date("2026-03-02T10:00:00Z") });
    expect((await rejects(tx((t) => endAssocBuilding(t, { companyId: C, buildingId: building, effectiveTo: d("2026-07-01") }, on)))).code).toBe("OK");
  });

  it("a Levy that is paid does not block it", async () => {
    await tick();
    const { associationId, levyId } = seedLevy(units[0], 5000);
    const pay = db.seed("levyPayment", { companyId: C, associationId, personId: person, status: "PAID", amountMinor: 5000 }).id as string;
    db.seed("levyAllocation", { companyId: C, levyPaymentId: pay, levyId, amountMinor: 5000, sequence: 1 });
    expect((await rejects(tx((t) => endAssocBuilding(t, { companyId: C, buildingId: building, effectiveTo: d("2026-07-01") }, on)))).code).toBe("OK");
  });

  it("an unpaid Levy of ANOTHER Building's Unit does not block this Building's end", async () => {
    await tick();
    seedLevy(foreignUnit);
    expect((await rejects(tx((t) => endAssocBuilding(t, { companyId: C, buildingId: building, effectiveTo: d("2026-07-01") }, on)))).code).toBe("OK");
  });

  it("detaches the Units (the schedule is closed, none is written), closes the period and its open children, and a later period is a new row with the first untouched", async () => {
    const first = await tick();
    await tx((t) => changeCommittee(t, { companyId: C, buildingId: building, add: [{ personId: person, office: "MEMBER", effectiveFrom: d("2026-01-01"), effectiveTo: d("2026-03-01") }] }, on));
    const ended = await tx((t) => endAssocBuilding(t, { companyId: C, buildingId: building, effectiveTo: d("2026-07-01"), byUserId: "u3" }, on));
    expect(ended).toMatchObject({ attachmentId: first.attachmentId, associationId: first.associationId });
    expect([...ended.detachedUnitIds].sort()).toEqual([...units].sort());

    expect(db.all("assocUnit").every((r) => r.effectiveTo?.getTime() === d("2026-07-01").getTime() && r.detachedById === "u3")).toBe(true);
    expect(db.all("participationQuota").every((q) => q.effectiveTo?.getTime() === d("2026-07-01").getTime())).toBe(true); // closed, none new
    expect(db.all("participationQuota")).toHaveLength(3);
    expect(db.all("unitEvent").filter((e) => e.type === "ROLE_DETACHED")).toHaveLength(3);
    expect(db.all("assocBuildingAttachment")).toEqual([expect.objectContaining({ id: first.attachmentId, effectiveTo: d("2026-07-01"), detachedById: "u3" })]);
    expect(db.all("assocSharedPart").every((p) => p.effectiveTo?.getTime() === d("2026-07-01").getTime())).toBe(true);
    // The committee term that had already ended keeps its own end date.
    expect(db.all("assocCommitteeMember").map((m) => m.effectiveTo.toISOString().slice(0, 10)).sort()).toEqual(["2026-03-01", "2026-07-01"]);

    const [p1] = await readAssocBuildingPeriods(db.direct, C, building);
    expect(p1).toMatchObject({ effectiveTo: "2026-07-01T00:00:00.000Z", unitCount: 3 });
    expect(p1.sharedParts).toHaveLength(2); // still readable

    // Ended once: a second end is refused.
    expect((await rejects(tx((t) => endAssocBuilding(t, { companyId: C, buildingId: building, effectiveTo: d("2026-08-01") }, on)))).code).toBe("ALREADY_DETACHED");
    // Attaching before the end date is refused: history is not rewritten.
    expect((await rejects(tick({ effectiveFrom: d("2026-05-01") }))).code).toBe("ATTACH_INSIDE_PAST_PERIOD");

    const firstRows = () =>
      JSON.stringify([
        db.all("assocBuildingAttachment").filter((r) => r.id === first.attachmentId),
        db.all("assocSharedPart").filter((r) => r.attachmentId === first.attachmentId),
        db.all("assocCommitteeMember").filter((r) => r.attachmentId === first.attachmentId),
      ]);
    const firstBefore = firstRows();
    const second = await tick({ effectiveFrom: d("2026-07-01"), association: { name: "Hodan Tower Residents" }, committee: [], sharedParts: [{ kind: "GROUNDS", name: "Garden" }] });
    expect(second.attachmentId).not.toBe(first.attachmentId);
    const periods = await readAssocBuildingPeriods(db.direct, C, building);
    expect(periods.map((p) => [p.id, p.associationName, p.effectiveFrom.slice(0, 10), p.effectiveTo?.slice(0, 10) ?? null, p.unitCount])).toEqual([
      [first.attachmentId, "Hodan Tower", "2026-01-01", "2026-07-01", 3],
      [second.attachmentId, "Hodan Tower Residents", "2026-07-01", null, 3],
    ]);
    // The first period's rows (and its children) were not touched by the second.
    expect(firstRows()).toBe(firstBefore);
  });

  it("refuses while the Association holds Units outside the Building (its schedule could not be written)", async () => {
    const { associationId } = await tick();
    // A Unit of another Building joins the Association through the existing membership route.
    await tx((t) => changeMembership(t, { companyId: C, associationId, effectiveFrom: d("2026-02-01"), attach: [foreignUnit], quotas: [...units.map((unitId, i) => ({ unitId, basisPoints: [2500, 2500, 2500][i] })), { unitId: foreignUnit, basisPoints: 2500 }] }));
    const r = await rejects(tx((t) => endAssocBuilding(t, { companyId: C, buildingId: building, effectiveTo: d("2026-07-01") }, on)));
    expect(r).toMatchObject({ code: "ASSOCIATION_HAS_OTHER_UNITS", details: { units: [{ unitId: foreignUnit, unitNumber: "201" }] } });
    expect(db.all("assocBuildingAttachment")[0].effectiveTo ?? null).toBeNull();
  });

  it("a Building with no open attachment cannot be ended (NOT_ATTACHED)", async () => {
    expect((await rejects(tx((t) => endAssocBuilding(t, { companyId: C, buildingId: building, effectiveTo: d("2026-07-01") }, on)))).code).toBe("NOT_ATTACHED");
  });
});

describe("changeMembership: the empty schedule", () => {
  it("is still refused when the last Unit leaves, unless the building-level end says it is closing", async () => {
    const { associationId } = await tick();
    const detach = (ids: string[], closing?: boolean) => tx((t) => changeMembership(t, { companyId: C, associationId, effectiveFrom: d("2026-07-01"), detach: ids, quotas: [], closing }));
    expect((await rejects(detach(units))).message).toMatch(/at least one Unit/);
    // `closing` does not excuse a schedule that still has Units in it.
    expect((await rejects(detach(units.slice(0, 2), true))).message).toMatch(/Participation Quotas refused/);
    expect(db.all("assocUnit").every((r) => r.effectiveTo == null)).toBe(true);
    expect((await rejects(detach(units, true))).code).toBe("OK");
    expect(db.all("assocUnit").every((r) => r.effectiveTo != null)).toBe(true);
  });
});

describe("the reads", () => {
  it("by Building: every period in any Association, oldest first; an unknown Building is refused", async () => {
    expect(await readAssocBuildingPeriods(db.direct, C, building)).toEqual([]);
    await tick();
    expect(await readAssocBuildingPeriods(db.direct, C, building)).toHaveLength(1);
    expect((await rejects(readAssocBuildingPeriods(db.direct, C, "cccccccccccccccccccccccc"))).code).toBe("BuildingNotFoundError");
    expect((await rejects(readAssocBuildingPeriods(db.direct, "bbbbbbbbbbbbbbbbbbbbbbbb", building))).code).toBe("BuildingNotFoundError");
  });

  it("by Association: its periods across Buildings, with the unit count of each Building's own Units", async () => {
    const { associationId } = await tick({ quotas: [{ unitId: units[0], basisPoints: 5000 }, { unitId: units[1], basisPoints: 5000 }] });
    const periods = await readAssocBuildingPeriodsOfAssociation(db.direct, C, associationId);
    expect(periods).toHaveLength(1);
    expect(periods[0]).toMatchObject({ buildingId: building, associationId, associationName: "Hodan Tower", unitCount: 2 });
    expect(periods[0].sharedParts).toHaveLength(2);
    expect(periods[0].committee[0]).toMatchObject({ name: "Amina Warsame" });
    expect((await rejects(readAssocBuildingPeriodsOfAssociation(db.direct, C, "cccccccccccccccccccccccc"))).code).toBe("ASSOCIATION_NOT_FOUND");
    expect((await rejects(readAssocBuildingPeriodsOfAssociation(db.direct, "bbbbbbbbbbbbbbbbbbbbbbbb", associationId))).code).toBe("ASSOCIATION_NOT_FOUND");
  });
});
