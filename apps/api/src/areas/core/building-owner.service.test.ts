import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { companySelfPersonId } from "./person.service";
import { searchPersons } from "./person-directory.service";
import type { OwnerPeriod } from "./building-owner";
import { changeBuildingOwner, endBuildingOwner, openBuildingOwner, readBuildingOwners, resolveBuildingOwner } from "./building-owner.service";

/**
 * The core half of the building's owner (the owner's ruling of 18 November 2026, 21:10 section 5).
 * On the FakePrisma, as the neighbouring core suites are, with the Module's owner rows held in memory
 * and handed in as callbacks: core names no module table (building-role.service.test.ts's shape).
 */

const C = "c0000000000000000000000a";
const OTHER = "c0000000000000000000000b";
const admin = { userId: "u1", role: "ADMIN", companyId: C, name: "Amina" };
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const PM = "PM_BUILDING_ATTACHMENT" as const;
const ASSOC = "ASSOC_BUILDING_ATTACHMENT" as const;

/** A Module's owner rows, in memory. The open-slot unique index is the real table's; here one open row is kept by the rules. */
function memoryTable() {
  const rows: Array<OwnerPeriod & { recordedByUserId?: string | null; endedByUserId?: string | null }> = [];
  return {
    rows,
    periods: async (): Promise<OwnerPeriod[]> => rows.map((r) => ({ ...r })),
    create: async (ownerPersonId: string, effectiveFrom: Date, byUserId: string | null): Promise<OwnerPeriod> => {
      const row: OwnerPeriod & { recordedByUserId: string | null; endedByUserId: string | null } = {
        id: `row${rows.length + 1}`,
        ownerPersonId,
        effectiveFrom,
        effectiveTo: null,
        recordedByUserId: byUserId,
        endedByUserId: null,
      };
      rows.push(row);
      return row;
    },
    close: async (id: string, effectiveTo: Date, byUserId: string | null): Promise<OwnerPeriod> => {
      const row = rows.find((r) => r.id === id)! as OwnerPeriod & { endedByUserId: string | null };
      row.effectiveTo = effectiveTo;
      row.endedByUserId = byUserId;
      return { ...row };
    },
  };
}

function setup() {
  const fake = new FakePrisma({ schema: true });
  const building = fake.seed("building", { companyId: C, name: "Hodan Tower", propertyId: "p00000000000000000000001", isDeleted: false });
  const hodan = fake.seed("person", { companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", phone: "+252610000001", isDeleted: false });
  const cali = fake.seed("person", { companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Cali Nuur", phone: "+252610000002", isDeleted: false });
  const gone = fake.seed("person", { companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Deleted Person", isDeleted: true });
  const theirs = fake.seed("person", { companyId: OTHER, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Another Company's Person", isDeleted: false });
  return {
    fake,
    db: fake.direct,
    run: fake.runner.$transaction,
    buildingId: building.id as string,
    hodan: hodan.id as string,
    cali: cali.id as string,
    gone: gone.id as string,
    theirs: theirs.id as string,
  };
}

const rejects = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code ?? (e as Error).name;
  }
  return "OK";
};

describe("resolveBuildingOwner: search first, create inline, or one click for the company itself", () => {
  it("takes a Person of this Company and returns their name, for whichever business asked", async () => {
    const { db, buildingId, hodan } = setup();
    const out = await resolveBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, choice: { ownerPersonId: hodan } });
    expect(out.owner).toEqual({ ownerPersonId: hodan, name: "Hodan Yusuf", isCompanySelf: false });
    expect(out.building).toMatchObject({ id: buildingId, name: "Hodan Tower" });
    const seller = await resolveBuildingOwner(db, { companyId: C, buildingId, kind: "SALES_BUILDING_ATTACHMENT", actor: admin, choice: { ownerPersonId: hodan } });
    expect(seller.owner.ownerPersonId).toBe(hodan);
  });

  it("\"This company owns it\" attaches the Company's OWN Person: one row, no new concept", async () => {
    const { fake, db, buildingId } = setup();
    const out = await resolveBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, choice: { companyOwnsIt: true }, companyName: "Hamar Homes" });
    expect(out.owner).toEqual({ ownerPersonId: companySelfPersonId(C), name: "Hamar Homes", isCompanySelf: true });
    const self = fake.all("person").filter((p) => p.isCompanySelf === true);
    expect(self).toHaveLength(1);
    expect(self[0]).toMatchObject({ companyId: C, kind: "ORGANISATION", isCompanySelf: true, name: "Hamar Homes" });
    // Asked twice, it is the same single row: the Company's own Person already existed the second time.
    const again = await resolveBuildingOwner(db, { companyId: C, buildingId, kind: ASSOC, actor: admin, choice: { companyOwnsIt: true }, companyName: "Hamar Homes" });
    expect(again.owner.ownerPersonId).toBe(out.owner.ownerPersonId);
    expect(fake.all("person").filter((p) => p.isCompanySelf === true)).toHaveLength(1);
  });

  it("the Company's own Person is never offered in the picker, and is still what the one click chooses", async () => {
    const { db, buildingId } = setup();
    const out = await resolveBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, choice: { companyOwnsIt: true }, companyName: "Hamar Homes" });
    const found = await searchPersons(db, { companyId: C, actor: { userId: "u1", role: "ADMIN", companyId: C } });
    expect(found.map((p) => p.id)).not.toContain(out.owner.ownerPersonId);
    expect(found.map((p) => p.name)).toEqual(["Cali Nuur", "Hodan Yusuf"]);
  });

  it("refuses: nothing chosen, both chosen, another Company's Person, a deleted Person, and a Building that is not this Company's", async () => {
    const { db, buildingId, hodan, gone, theirs } = setup();
    const call = (choice: Record<string, unknown>, over: Record<string, unknown> = {}) =>
      resolveBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, choice, ...over });
    expect(await rejects(call({}))).toBe("OWNER_REQUIRED");
    expect(await rejects(call({ ownerPersonId: hodan, companyOwnsIt: true }))).toBe("OWNER_AMBIGUOUS");
    expect(await rejects(call({ ownerPersonId: theirs }))).toBe("OWNER_NOT_FOUND");
    expect(await rejects(call({ ownerPersonId: gone }))).toBe("OWNER_NOT_FOUND");
    expect(await rejects(call({ ownerPersonId: "p00000000000000000000099" }))).toBe("OWNER_NOT_FOUND");
    expect(await rejects(resolveBuildingOwner(db, { companyId: OTHER, buildingId, kind: PM, actor: { ...admin, companyId: OTHER }, choice: { ownerPersonId: hodan } }))).toBe("BuildingNotFoundError");
  });

  it("is the company administrator's: a manager is refused before anything is read", async () => {
    const { fake, db, buildingId, hodan } = setup();
    const before = JSON.stringify(fake.all("person"));
    expect(await rejects(resolveBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: { userId: "u2", role: "MANAGER", companyId: C }, choice: { ownerPersonId: hodan } }))).toBe("NOT_COMPANY_ADMIN");
    // Nor may a manager make the Company its own owner (the same rule as a title chain's, brief 16 F4).
    expect(await rejects(resolveBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: { userId: "u2", role: "MANAGER", companyId: C }, choice: { companyOwnsIt: true }, companyName: "Hamar Homes" }))).toBe("NOT_COMPANY_ADMIN");
    expect(JSON.stringify(fake.all("person"))).toBe(before);
  });
});

describe("the dated owner: Property Management only (§10.4)", () => {
  it("opens the first period on the day given, as a UTC day key, and nothing on the Building changes", async () => {
    const { fake, db, buildingId, hodan } = setup();
    const table = memoryTable();
    const before = JSON.stringify(fake.all("building"));
    const row = await openBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: hodan, effectiveFrom: new Date("2026-01-01T15:30:00.000Z") }, table);
    expect(row).toMatchObject({ ownerPersonId: hodan, effectiveTo: null });
    expect(row.effectiveFrom.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(JSON.stringify(fake.all("building"))).toBe(before);
    expect(fake.all("unitEvent")).toEqual([]);
  });

  it("a change closes the period on record and opens a new one on the same day: the old owner stays answerable", async () => {
    const { db, buildingId, hodan, cali } = setup();
    const table = memoryTable();
    await openBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: hodan, effectiveFrom: d("2026-01-01") }, table);
    const { closed, opened } = await changeBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: cali, effectiveFrom: d("2026-06-01") }, table);
    expect(closed).toMatchObject({ ownerPersonId: hodan });
    expect(closed.effectiveTo?.toISOString()).toBe("2026-06-01T00:00:00.000Z");
    expect(opened).toMatchObject({ ownerPersonId: cali, effectiveTo: null });
    expect(opened.effectiveFrom.toISOString()).toBe("2026-06-01T00:00:00.000Z");
    expect(table.rows).toHaveLength(2);
  });

  it("the whole history reads back with names, oldest first, and the one on record today is named", async () => {
    const { db, buildingId, hodan, cali } = setup();
    const table = memoryTable();
    await openBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: hodan, effectiveFrom: d("2026-01-01") }, table);
    await changeBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: cali, effectiveFrom: d("2026-06-01") }, table);
    const read = await readBuildingOwners(db, { companyId: C, buildingId }, table);
    expect(read.owner).toEqual({ ownerPersonId: cali, name: "Cali Nuur", isCompanySelf: false, effectiveFrom: "2026-06-01T00:00:00.000Z" });
    expect(read.periods.map((p) => [p.name, p.effectiveFrom.slice(0, 10), p.effectiveTo?.slice(0, 10) ?? null])).toEqual([
      ["Hodan Yusuf", "2026-01-01", "2026-06-01"],
      ["Cali Nuur", "2026-06-01", null],
    ]);
    const empty = await readBuildingOwners(db, { companyId: C, buildingId }, memoryTable());
    expect(empty).toEqual({ owner: null, periods: [] });
  });

  it("refuses a second open period, and refuses the dated writes for a business whose owner is not dated", async () => {
    const { db, buildingId, hodan, cali } = setup();
    const table = memoryTable();
    await openBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: hodan, effectiveFrom: d("2026-01-01") }, table);
    expect(await rejects(openBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: cali, effectiveFrom: d("2026-02-01") }, table))).toBe("OWNER_UNCHANGED");
    expect(await rejects(openBuildingOwner(db, { companyId: C, buildingId, kind: ASSOC, actor: admin, ownerPersonId: cali, effectiveFrom: d("2026-02-01") }, memoryTable()))).toBe("OWNER_NOT_DATED");
    expect(await rejects(changeBuildingOwner(db, { companyId: C, buildingId, kind: ASSOC, actor: admin, ownerPersonId: cali, effectiveFrom: d("2026-02-01") }, table))).toBe("OWNER_NOT_DATED");
    expect(table.rows).toHaveLength(1);
  });

  it("ending the building's period in the business ends the owner period on the same day, and twice is not an error", async () => {
    const { db, buildingId, hodan } = setup();
    const table = memoryTable();
    await openBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: hodan, effectiveFrom: d("2026-01-01") }, table);
    const closed = await endBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, effectiveTo: d("2026-09-01") }, table);
    expect(closed?.effectiveTo?.toISOString()).toBe("2026-09-01T00:00:00.000Z");
    // An ended attachment answers with no owner on record, and the history keeps the period.
    expect((await readBuildingOwners(db, { companyId: C, buildingId }, table)).owner).toBeNull();
    expect((await readBuildingOwners(db, { companyId: C, buildingId }, table)).periods).toHaveLength(1);
    expect(await endBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, effectiveTo: d("2026-10-01") }, table)).toBeNull();
    // ...and the building can be brought back into the business later, with its new owner.
    await openBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: hodan, effectiveFrom: d("2026-10-01") }, table);
    expect(table.rows).toHaveLength(2);
    expect(await rejects(endBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, effectiveTo: d("2026-09-30") }, table))).toBe("OWNER_CHANGE_BEFORE_START");
  });

  it("every dated write is the administrator's, and says who made it: a job or a second controller is held to the same rule", async () => {
    const { db, buildingId, hodan, cali } = setup();
    const table = memoryTable();
    const manager = { userId: "u2", role: "MANAGER", companyId: C };
    const open = (actor: typeof admin) => openBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor, ownerPersonId: hodan, effectiveFrom: d("2026-01-01") }, table);
    expect(await rejects(open(manager))).toBe("NOT_COMPANY_ADMIN");
    expect(table.rows).toHaveLength(0);
    await open(admin);
    expect(table.rows[0].recordedByUserId).toBe("u1");
    expect(await rejects(changeBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: manager, ownerPersonId: cali, effectiveFrom: d("2026-06-01") }, table))).toBe("NOT_COMPANY_ADMIN");
    expect(await rejects(endBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: manager, effectiveTo: d("2026-06-01") }, table))).toBe("NOT_COMPANY_ADMIN");
    expect(table.rows).toHaveLength(1);
    const { closed } = await changeBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: { ...admin, userId: "u9" }, ownerPersonId: cali, effectiveFrom: d("2026-06-01") }, table);
    expect(closed.id).toBe(table.rows[0].id);
    expect(table.rows[0].endedByUserId).toBe("u9");
    expect(table.rows[1].recordedByUserId).toBe("u9");
  });

  it("the write checks the Person itself, so an id that never went through the resolve is still refused", async () => {
    const { db, buildingId, gone, theirs, hodan, cali } = setup();
    const table = memoryTable();
    for (const bad of [gone, theirs, "p00000000000000000000099", ""]) {
      expect(await rejects(openBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: bad, effectiveFrom: d("2026-01-01") }, table))).toBe("OWNER_NOT_FOUND");
    }
    expect(table.rows).toHaveLength(0);
    await openBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: hodan, effectiveFrom: d("2026-01-01") }, table);
    expect(await rejects(changeBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: theirs, effectiveFrom: d("2026-06-01") }, table))).toBe("OWNER_NOT_FOUND");
    expect(table.rows).toHaveLength(1);
    expect(await rejects(changeBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: cali, effectiveFrom: d("2026-06-01") }, table))).toBe("OK");
  });

  it("no money row is written by any of it", async () => {
    const { fake, db, buildingId, hodan, cali } = setup();
    const table = memoryTable();
    await openBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: hodan, effectiveFrom: d("2026-01-01") }, table);
    await changeBuildingOwner(db, { companyId: C, buildingId, kind: PM, actor: admin, ownerPersonId: cali, effectiveFrom: d("2026-06-01") }, table);
    for (const model of ["journalEntry", "journalLine", "ownerLedgerTransaction", "ownerInvoice", "invoice", "managementMandate", "ownership"]) {
      expect(fake.all(model)).toEqual([]);
    }
  });
});
