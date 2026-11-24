import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { closeAssocBuildingAttachment, listAssocBuildingAttachmentPeriods, openAssocBuildingAttachment } from "./building-attachment.service";

/**
 * The HEAD OWNER, required with the period row since the owner's ruling of 23 November 2026, 17:00
 * section 2 ("a building registered through the association door must capture its owner like every
 * other door"). A core Person of the Company, recorded by its administrator: the same two arguments
 * sales' period row takes for its seller (sales/building-attachment.service.test.ts).
 */
const C = "c0000000000000000000000a";
const HEAD_OWNER = "d0000000000000000000000a";
const ADMIN = { userId: "u1", role: "ADMIN", companyId: C };
const HEAD = { ownerPersonId: HEAD_OWNER, actor: ADMIN };
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function setup() {
  const fake = new FakePrisma({ schema: true });
  const building = fake.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false });
  fake.seed("unit", { companyId: C, buildingId: building.id, unitNumber: "101", floorNumber: 1, isDeleted: false });
  const first = fake.seed("association", { companyId: C, name: "Hodan Tower Owners", isDeleted: false });
  const second = fake.seed("association", { companyId: C, name: "Hodan Tower Residents", isDeleted: false });
  fake.seed("person", { id: HEAD_OWNER, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
  return {
    fake,
    get db() {
      return fake.direct;
    },
    buildingId: building.id as string,
    firstId: first.id as string,
    secondId: second.id as string,
    run: fake.runner.$transaction,
  };
}

const rejects = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string; name: string }).code ?? (e as Error).name;
  }
  return "OK";
};

describe("assoc building attachment: the period row (Brief 16 item 4)", () => {
  it("opens, closes and opens again under another Association: every period is kept with its facts, and nothing else is written", async () => {
    const env = setup();
    const { fake, buildingId, firstId, secondId, run } = env;
    const before = JSON.stringify([fake.all("building"), fake.all("unit"), fake.all("association")]);
    const a = await run((tx) =>
      openAssocBuildingAttachment(tx, { ...HEAD, companyId: C, buildingId, associationId: firstId, effectiveFrom: d("2026-01-01"), foundedOn: d("2019-06-15"), votingRule: "BY_QUOTA", quorumBasisPoints: 5000, byUserId: "u1" }),
    );
    expect(a).toMatchObject({ companyId: C, buildingId, associationId: firstId, foundedOn: d("2019-06-15"), bylawsDatedOn: null, bylawsDocumentId: null, votingRule: "BY_QUOTA", quorumBasisPoints: 5000, attachedById: "u1", detachedById: null, effectiveTo: null, ownerPersonId: HEAD_OWNER, ownerOrigin: "RECORDED" });
    const closed = await run((tx) => closeAssocBuildingAttachment(tx, { companyId: C, buildingId, effectiveTo: d("2026-04-01"), byUserId: "u2" }));
    expect(closed).toMatchObject({ id: a.id, detachedById: "u2", votingRule: "BY_QUOTA" });
    const b = await run((tx) => openAssocBuildingAttachment(tx, { ...HEAD, companyId: C, buildingId, associationId: secondId, effectiveFrom: d("2026-04-01"), votingRule: "ONE_PER_UNIT" }));
    const periods = await listAssocBuildingAttachmentPeriods(env.db, C, buildingId);
    expect(periods.map((p) => [p.id, p.associationId, p.effectiveFrom.toISOString().slice(0, 10), p.effectiveTo?.toISOString().slice(0, 10) ?? null])).toEqual([
      [a.id, firstId, "2026-01-01", "2026-04-01"],
      [b.id, secondId, "2026-04-01", null],
    ]);
    // The period row only: no membership, no quota, no child row, no Unit Event.
    for (const model of ["assocUnit", "participationQuota", "assocSharedPart", "assocCommitteeMember", "unitEvent"]) expect(fake.all(model), model).toEqual([]);
    expect(JSON.stringify([fake.all("building"), fake.all("unit"), fake.all("association")])).toBe(before);
  });

  it("one Association at a time per Building: a second Association is refused while the first is attached", async () => {
    const { fake, buildingId, firstId, secondId, run } = setup();
    expect(await rejects(run((tx) => closeAssocBuildingAttachment(tx, { companyId: C, buildingId, effectiveTo: d("2026-01-01") })))).toBe("NOT_ATTACHED");
    await run((tx) => openAssocBuildingAttachment(tx, { ...HEAD, companyId: C, buildingId, associationId: firstId, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA" }));
    expect(await rejects(run((tx) => openAssocBuildingAttachment(tx, { ...HEAD, companyId: C, buildingId, associationId: secondId, effectiveFrom: d("2026-02-01"), votingRule: "BY_QUOTA" })))).toBe("ALREADY_ATTACHED");
    expect(await rejects(run((tx) => openAssocBuildingAttachment(tx, { ...HEAD, companyId: "c000000000000000000000bb", buildingId, associationId: firstId, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA" })))).toBe("BuildingNotFoundError");
    expect(fake.all("assocBuildingAttachment")).toHaveLength(1);
  });
});

describe("assoc building attachment: the head owner (the owner's ruling of 23 November 2026, 17:00 section 2)", () => {
  const REQUIRED = `Name this building's head owner. Search for them by name, phone or ID; if they are not on record yet, add them here. If the company owns the building itself, choose "This company owns it".`;
  const NOT_FOUND = "That head owner is not on this company's records. Search for them by name, phone or ID, or add them here.";
  const refusal = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      const x = e as { code?: string; name: string; message: string; statusCode?: number; details?: unknown };
      return { code: x.code ?? x.name, message: x.message, status: x.statusCode, details: x.details };
    }
    return { code: "OK", message: "", status: 0, details: undefined };
  };

  it("a period opened WITH a head owner records the Person on the row and says RECORDED", async () => {
    const { fake, buildingId, firstId, run } = setup();
    const row = await run((tx) => openAssocBuildingAttachment(tx, { ...HEAD, companyId: C, buildingId, associationId: firstId, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA" }));
    expect(row).toMatchObject({ ownerPersonId: HEAD_OWNER, ownerOrigin: "RECORDED" });
    expect(fake.all("assocBuildingAttachment")).toEqual([expect.objectContaining({ id: row.id, ownerPersonId: HEAD_OWNER, ownerOrigin: "RECORDED" })]);
  });

  it("a period naming NOBODY is refused in the service (OWNER_REQUIRED), in this door's own word, and no row is written", async () => {
    const { fake, buildingId, firstId, run } = setup();
    const base = { actor: ADMIN, companyId: C, buildingId, associationId: firstId, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA" as const };
    for (const ownerPersonId of ["", "   ", undefined, null]) {
      const r = await refusal(run((tx) => openAssocBuildingAttachment(tx, { ...base, ownerPersonId: ownerPersonId as never })));
      expect(r, JSON.stringify(ownerPersonId)).toMatchObject({ code: "OWNER_REQUIRED", status: 409, details: { kind: "ASSOC_BUILDING_ATTACHMENT" } });
      expect(r.message).toBe(REQUIRED);
    }
    expect(fake.all("assocBuildingAttachment")).toEqual([]);
  });

  it("a Person who is not this Company's live Person is REFUSED by name: another Company's, a deleted one, and an id nobody holds", async () => {
    const { fake, buildingId, firstId, run } = setup();
    const theirs = "d00000000000000000000099";
    const deleted = "d00000000000000000000098";
    const nobody = "d00000000000000000000097";
    fake.seed("person", { id: theirs, companyId: "c000000000000000000000bb", kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Theirs", isDeleted: false });
    fake.seed("person", { id: deleted, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Gone", isDeleted: true });
    for (const ownerPersonId of [theirs, deleted, nobody]) {
      const r = await refusal(run((tx) => openAssocBuildingAttachment(tx, { ownerPersonId, actor: ADMIN, companyId: C, buildingId, associationId: firstId, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA" })));
      expect(r, ownerPersonId).toMatchObject({ code: "OWNER_NOT_FOUND", status: 409, details: { kind: "ASSOC_BUILDING_ATTACHMENT", ownerPersonId } });
      expect(r.message).toBe(NOT_FOUND);
    }
    expect(fake.all("assocBuildingAttachment")).toEqual([]);
  });

  it("the Company's own Person IS accepted: 'This company owns it' is one row and no new concept", async () => {
    const { fake, buildingId, firstId, run } = setup();
    const self = "d00000000000000000000001";
    fake.seed("person", { id: self, companyId: C, kind: "ORGANISATION", origin: "RECORDED", isCompanySelf: true, name: "Hamar Homes", isDeleted: false });
    const row = await run((tx) => openAssocBuildingAttachment(tx, { ownerPersonId: self, actor: ADMIN, companyId: C, buildingId, associationId: firstId, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA" }));
    expect(row).toMatchObject({ ownerPersonId: self, ownerOrigin: "RECORDED" });
  });

  it("only the Company's administrator records it: anyone else is refused in the service (NOT_COMPANY_ADMIN, 403), whatever the route let through", async () => {
    const { fake, buildingId, firstId, run } = setup();
    for (const actor of [{ userId: "u9", role: "OWNER", companyId: C }, { userId: "u9", role: "ADMIN", companyId: "c000000000000000000000bb" }, undefined]) {
      const r = await refusal(run((tx) => openAssocBuildingAttachment(tx, { ownerPersonId: HEAD_OWNER, actor: actor as never, companyId: C, buildingId, associationId: firstId, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA" })));
      expect(r).toMatchObject({ code: "NOT_COMPANY_ADMIN", status: 403 });
      expect(r.message).toBe("Only the company's administrator can record a building's head owner.");
    }
    expect(fake.all("assocBuildingAttachment")).toEqual([]);
  });
});
