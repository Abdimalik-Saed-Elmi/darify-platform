import { describe, expect, it, vi } from "vitest";

// The service's reads of PM's own records import services that import the global client; every call
// here passes its own client, so the global one is never used (as person-links.b16.test.ts).
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { attachRentalUnit } from "./rental-unit.service";
import { attachPmBuilding, changePmBuildingUnits, closePmBuildingAttachment, endPmBuilding, openPmBuildingAttachment, readPmBuildingPeriods } from "./building-attachment.service";
import { pmBuildingAttachSchema, pmBuildingEndSchema, pmBuildingUnitsSchema } from "./building-attachment.validation";

/**
 * Property Management's building attachment, the bulk actions (Brief 16 item 4; contract 3.3), on
 * the in-memory client with the schema, in the style of sales.service.test.ts. Every name, number
 * and amount is invented.
 *
 * NOTE: the fake returns the whole row whatever `select` says, so no row's key list is asserted;
 * rows are compared with `toMatchObject`. The period shape `readPmBuildingPeriods` answers is built
 * by the service (not a row), so its keys ARE asserted: it is the contract's shape.
 */

const C = "c0000000000000000000000a";
/**
 * The building's owner, required with the tick since the owner's ruling of 18 November 2026,
 * 21:10 (BUILDINGS-AND-OWNERS section 10): a core Person, and the administrator who recorded it.
 * Seeded in the fixtures below, because the write checks the Person is this company's and live.
 */
const OWNER_ID = "d0000000000000000000000a";
const PM_OWNER_ACTOR = { userId: "u1", role: "ADMIN", companyId: C };
const PM_OWNER = { ownerPersonId: OWNER_ID, actor: PM_OWNER_ACTOR };

const OTHER = "c000000000000000000000bb";
const OWNER = "a0000000000000000000000a";
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (s: string) => `${s}T00:00:00.000Z`;

/** PM's own records, which nothing here may write. */
const PM_RECORDS = ["managementMandate", "lease", "unitFeeSettings", "staffAssignment", "rentalProfile", "invoice", "ownerLedgerTransaction", "building", "unit"];

function setup() {
  const fake = new FakePrisma({ schema: true });
  fake.seed("person", { id: OWNER_ID, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
  fake.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  const building = fake.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false });
  const units: string[] = [];
  for (let n = 101; n <= 110; n++) units.push(fake.seed("unit", { companyId: C, buildingId: building.id, unitNumber: String(n), floorNumber: 1, isDeleted: false }).id as string);
  const elsewhere = fake.seed("building", { companyId: C, name: "Waberi Heights", isDeleted: false });
  const unitElsewhere = fake.seed("unit", { companyId: C, buildingId: elsewhere.id, unitNumber: "201", floorNumber: 2, isDeleted: false });
  const theirs = fake.seed("unit", { companyId: OTHER, buildingId: "b000000000000000000000ff", unitNumber: "909", floorNumber: 9, isDeleted: false });
  return {
    fake,
    get db() {
      return fake.direct;
    },
    buildingId: building.id as string,
    units,
    unitElsewhere: unitElsewhere.id as string,
    theirs: theirs.id as string,
    run: fake.runner.$transaction,
    pmRecords: () => JSON.stringify(PM_RECORDS.map((m) => fake.all(m))),
  };
}

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; name: string; message: string; details?: Record<string, unknown> };
    return { code: err.code ?? err.name, message: err.message, details: err.details };
  }
  return { code: "OK", message: "", details: undefined };
};

const openRows = (fake: FakePrisma, model: string) => fake.all(model).filter((r) => r.effectiveTo == null);

describe("pm building attachment: the tick over a Building's Units (Brief 16 item 4, contract 3.3)", () => {
  it("attaches four of ten Units and counts them; a Unit already in PM is left as it is and counted", async () => {
    const env = setup();
    const { fake, buildingId, units, run } = env;
    const four = [units[0], units[2], units[4], units[6]]; // 101, 103, 105, 107
    // 105 came into PM earlier by a sale handover: its own RentalUnit row, from its own date.
    const earlier = await run((tx) => attachRentalUnit(tx, { companyId: C, unitId: units[4], effectiveFrom: d("2025-11-15") }));
    const before = env.pmRecords();

    // Given out of order and with a repeat: the answer is by Unit number, each Unit once.
    const result = await run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-01-01"), unitIds: [four[3], four[0], four[2], four[1], four[0]], byUserId: "u1" }));

    expect(result.attachment).toMatchObject({ companyId: C, buildingId, effectiveTo: null, attachedByUserId: "u1", detachedByUserId: null });
    expect(result.attachment.effectiveFrom.toISOString()).toBe(iso("2026-01-01"));
    expect(result).toMatchObject({ attached: [units[0], units[2], units[6]], alreadyAttached: [units[4]], unitCount: 4 });

    // The truth is per Unit: four open RentalUnit rows, the earlier one untouched, six Units with none.
    const rows = fake.all("rentalUnit");
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => r.unitId).sort()).toEqual([...four].sort());
    expect(rows.find((r) => r.unitId === units[4])).toMatchObject({ id: earlier.id, effectiveTo: null });
    expect((rows.find((r) => r.unitId === units[4])!.effectiveFrom as Date).toISOString()).toBe(iso("2025-11-15"));
    for (const r of rows.filter((x) => x.unitId !== units[4])) {
      expect(r).toMatchObject({ companyId: C, effectiveTo: null, attachedByUserId: "u1" });
      expect((r.effectiveFrom as Date).toISOString()).toBe(iso("2026-01-01"));
    }
    // One period row; a Unit Event per Unit attached, written by the existing per-unit attach.
    expect(fake.all("pmBuildingAttachment")).toHaveLength(1);
    expect(fake.all("unitEvent").map((e) => [e.type, e.module, e.sourceKind])).toEqual(Array(4).fill(["ROLE_ATTACHED", "pm", "PM_RENTAL_UNIT"]));

    // The read, in exactly the contract's shape.
    const periods = await readPmBuildingPeriods(env.db, C, buildingId);
    // The owner is part of that shape since the owner's ruling of 18 November 2026, 21:10 (section
    // 10.4: record them, SHOW them). `ownerFrom` is the day the owner on record took the building,
    // which is the tick's own day on a first tick.
    expect(periods).toEqual([
      {
        id: result.attachment.id,
        effectiveFrom: iso("2026-01-01"),
        effectiveTo: null,
        unitCount: 4,
        unitIds: four,
        ownerPersonId: OWNER_ID,
        ownerName: "Hodan Yusuf",
        ownerIsCompanySelf: false,
        ownerFrom: iso("2026-01-01"),
        // Somebody was asked and answered, so the row says so: a query for "attachments nobody was
        // ever asked about" must not hand this one back.
        ownerOrigin: "RECORDED",
      },
    ]);
    expect(Object.keys(periods[0]).sort()).toEqual([
      "effectiveFrom",
      "effectiveTo",
      "id",
      "ownerFrom",
      "ownerIsCompanySelf",
      "ownerName",
      "ownerOrigin",
      "ownerPersonId",
      "unitCount",
      "unitIds",
    ]);
    // The row itself, not the read: RECORDED and an owner row, written in one transaction.
    expect(fake.all("pmBuildingAttachment")[0]).toMatchObject({ ownerOrigin: "RECORDED" });
    expect(fake.all("pmBuildingOwner")).toHaveLength(1);

    // Property Management does not move: no Mandate, Lease, fee setting, staff assignment or money row.
    expect(env.pmRecords()).toBe(before);
  });

  /**
   * THE SERVICE IS THE GATE, not only the handler. A background job, a bulk import or a second
   * controller never passes a request schema, and the column is optional only so the field could be
   * added to rows that already exist - so the refusal is proved HERE, where nothing but the service
   * runs. The first version of this work had the rule in core and the field on the form with nothing
   * in between, and a reviewer found it by probing the schemas; the route-level proof is in
   * src/routes/admin/building/pm-building-owner.test.ts.
   */
  it("refuses a tick with no owner, from the service itself, and writes nothing at all", async () => {
    const env = setup();
    const { fake, buildingId, units, run } = env;
    for (const owner of [{ ownerPersonId: "", actor: PM_OWNER_ACTOR }, { ownerPersonId: "   ", actor: PM_OWNER_ACTOR }]) {
      const r = await refusal(run((tx) => attachPmBuilding(tx, { owner, companyId: C, buildingId, effectiveFrom: d("2026-01-01"), unitIds: [units[0]] })));
      expect(r.code).toBe("OWNER_REQUIRED");
      expect(String(r.message)).toContain("This company owns it");
    }
    expect(fake.all("pmBuildingAttachment")).toEqual([]);
    expect(fake.all("pmBuildingOwner")).toEqual([]);
    expect(fake.all("rentalUnit")).toEqual([]);
    expect(fake.all("unitEvent")).toEqual([]);
  });

  /**
   * THE PAIR THE MARKER EXISTS TO MAKE IMPOSSIBLE: a row saying RECORDED with no owner behind it. The
   * period row's own writer takes `ownerRecorded` as a parameter rather than writing the constant, so
   * a caller that opens a period WITHOUT recording an owner gets NOT_ASKED - which is true of it - and
   * `attachPmBuilding`, the only caller that records one, is the only one that passes true.
   */
  it("a period opened without an owner says NOT_ASKED; only the tick that records one says RECORDED", async () => {
    const { fake, buildingId, units, run } = setup();
    await run((tx) => openPmBuildingAttachment(tx, { companyId: C, buildingId, effectiveFrom: d("2026-01-01") }));
    expect(fake.all("pmBuildingAttachment")[0]).toMatchObject({ ownerOrigin: "NOT_ASKED" });
    expect(fake.all("pmBuildingOwner")).toEqual([]);
    await run((tx) => closePmBuildingAttachment(tx, { companyId: C, buildingId, effectiveTo: d("2026-02-01") }));
    await run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-02-01"), unitIds: [units[0]] }));
    const rows = fake.all("pmBuildingAttachment");
    expect(rows.map((r) => r.ownerOrigin)).toEqual(["NOT_ASKED", "RECORDED"]);
    // ...and the RECORDED one has an owner row behind it, which is the whole claim.
    expect(fake.all("pmBuildingOwner")).toHaveLength(1);
  });

  it("refuses a Unit of another Building, naming it by number, and writes nothing", async () => {
    const env = setup();
    const { fake, buildingId, units, run } = env;
    const r = await refusal(run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-01-01"), unitIds: [units[0], env.unitElsewhere] })));
    expect(r.code).toBe("UNIT_NOT_IN_BUILDING");
    expect(r.message).toMatch(/Unit 201 is not in this building/);
    expect(r.details).toMatchObject({ units: [{ unitId: env.unitElsewhere, unitNumber: "201" }] });
    for (const model of ["pmBuildingAttachment", "rentalUnit", "unitEvent"]) expect(fake.all(model), model).toEqual([]);

    // Another Company's Unit is refused the same way and is never named.
    const other = await refusal(run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-01-01"), unitIds: [env.theirs] })));
    expect(other.code).toBe("UNIT_NOT_IN_BUILDING");
    expect(other.message).not.toMatch(/909/);
    expect(other.details).toMatchObject({ units: [{ unitId: env.theirs, unitNumber: null }] });
    // A deleted Unit of the Building is not a live Unit of it.
    const gone = fake.seed("unit", { companyId: C, buildingId, unitNumber: "111", floorNumber: 1, isDeleted: true });
    expect((await refusal(run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-01-01"), unitIds: [gone.id as string] })))).code).toBe("UNIT_NOT_IN_BUILDING");
    // And a Building of another Company is not found at all.
    expect((await refusal(run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: OTHER, buildingId, effectiveFrom: d("2026-01-01"), unitIds: [units[0]] })))).code).toBe("BuildingNotFoundError");
    for (const model of ["pmBuildingAttachment", "rentalUnit", "unitEvent"]) expect(fake.all(model), model).toEqual([]);
  });

  it("refuses a second open period with the core code, and writes no RentalUnit row for it", async () => {
    const { fake, buildingId, units, run } = setup();
    await run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-01-01"), unitIds: [units[0]] }));
    expect((await refusal(run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-02-01"), unitIds: [units[1]] })))).code).toBe("ALREADY_ATTACHED");
    expect(fake.all("pmBuildingAttachment")).toHaveLength(1);
    expect(fake.all("rentalUnit")).toHaveLength(1);
  });
});

describe("pm building attachment: ending the period (contract 3.3, round-10 default A14)", () => {
  it("refuses while an attached Unit has an active Lease, naming the Unit, and changes nothing", async () => {
    const env = setup();
    const { fake, buildingId, units, run } = env;
    await run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-01-01"), unitIds: [units[0], units[1]] }));
    fake.seed("lease", { companyId: C, unitId: units[1], startDate: d("2026-02-01"), endDate: null, rentAmount: 500, status: "ACTIVE", occupantType: "TENANT", isDeleted: false });
    // A Lease on a Unit of the Building that is NOT in PM under this path does not count.
    fake.seed("lease", { companyId: C, unitId: units[9], startDate: d("2026-02-01"), endDate: null, rentAmount: 400, status: "ACTIVE", occupantType: "TENANT", isDeleted: false });
    const before = JSON.stringify([fake.all("pmBuildingAttachment"), fake.all("rentalUnit"), fake.all("unitEvent"), fake.all("lease")]);

    const r = await refusal(run((tx) => endPmBuilding(tx, { actor: PM_OWNER_ACTOR, companyId: C, buildingId, effectiveTo: d("2026-04-01"), byUserId: "u2" })));
    expect(r.code).toBe("BUILDING_HAS_OPEN_LETTINGS");
    expect(r.message).toMatch(/Unit 102 has an active or pending lease/);
    expect(r.message).not.toMatch(/Unit 101|Unit 110/);
    expect(r.details).toMatchObject({ units: [{ unitId: units[1], unitNumber: "102", reasons: ["ACTIVE_OR_PENDING_LEASE"] }] });
    expect((r.details!.units as unknown[]).length).toBe(1);
    expect(JSON.stringify([fake.all("pmBuildingAttachment"), fake.all("rentalUnit"), fake.all("unitEvent"), fake.all("lease")])).toBe(before);
  });

  it("refuses for a PENDING Lease, an unpaid Invoice and an owner balance not paid out, each named", async () => {
    const env = setup();
    const { fake, buildingId, units, run } = env;
    await run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-01-01"), unitIds: [units[0], units[1], units[2], units[3]] }));
    // 101: a Lease not yet started.
    fake.seed("lease", { companyId: C, unitId: units[0], startDate: d("2026-06-01"), endDate: null, rentAmount: 500, status: "PENDING", occupantType: "TENANT", isDeleted: false });
    // 102: an Invoice with a balance (a paid one and a cancelled one beside it do not count).
    const invoice = { companyId: C, unitId: units[1], periodStartDate: d("2026-02-01"), periodEndDate: d("2026-02-28"), invoiceDate: d("2026-02-01"), dueDate: d("2026-02-05"), totalAmount: 500, isDeleted: false };
    fake.seed("invoice", { ...invoice, invoiceNumber: "INV-26-000001", balance: 500, status: "PENDING" });
    fake.seed("invoice", { ...invoice, invoiceNumber: "INV-26-000002", balance: 0, status: "PAID", periodStartDate: d("2026-01-01"), periodEndDate: d("2026-01-31") });
    fake.seed("invoice", { ...invoice, invoiceNumber: "INV-26-000003", balance: 500, status: "CANCELLED" });
    // 103: its Owner's ledger holds money the Company has not paid out.
    fake.seed("ownership", { companyId: C, unitId: units[2], ownerId: OWNER, startDate: d("2025-01-01"), isActive: true, isDeleted: false });
    fake.seed("ownerLedgerTransaction", { companyId: C, ownerId: OWNER, unitId: units[2], type: "RENT_INCOME", amount: 120, runningBalance: 120, isDeleted: false });
    // 104: nothing open.

    const r = await refusal(run((tx) => endPmBuilding(tx, { actor: PM_OWNER_ACTOR, companyId: C, buildingId, effectiveTo: d("2026-04-01") })));
    expect(r.code).toBe("BUILDING_HAS_OPEN_LETTINGS");
    expect(r.details).toMatchObject({
      units: [
        { unitNumber: "101", reasons: ["ACTIVE_OR_PENDING_LEASE"] },
        { unitNumber: "102", reasons: ["UNPAID_INVOICE"], invoices: ["INV-26-000001"] },
        { unitNumber: "103", reasons: ["OWNER_BALANCE_NOT_PAID_OUT"] },
      ],
    });
    expect((r.details!.units as unknown[]).length).toBe(3);
    expect(r.message).toMatch(/Unit 102 has an unpaid invoice/);
    expect(r.message).toMatch(/Unit 103 has an owner balance not paid out/);
    expect(openRows(fake, "pmBuildingAttachment")).toHaveLength(1);
    expect(openRows(fake, "rentalUnit")).toHaveLength(4);
  });

  it("closes the Units' rows and the period, deletes nothing, and a re-attach is a NEW row", async () => {
    const env = setup();
    const { fake, buildingId, units, run } = env;
    const four = [units[0], units[2], units[4], units[6]];
    const first = await run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-01-01"), unitIds: four, byUserId: "u1" }));
    const before = env.pmRecords();

    const ended = await run((tx) => endPmBuilding(tx, { actor: PM_OWNER_ACTOR, companyId: C, buildingId, effectiveTo: d("2026-04-01"), byUserId: "u2" }));
    expect(ended.attachment).toMatchObject({ id: first.attachment.id, detachedByUserId: "u2" });
    expect(ended.attachment.effectiveTo?.toISOString()).toBe(iso("2026-04-01"));
    expect(ended.detached).toEqual(four);
    // Every row is still there, each closed once on the end date.
    const rows = fake.all("rentalUnit");
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      expect(r).toMatchObject({ detachedByUserId: "u2" });
      expect((r.effectiveTo as Date).toISOString()).toBe(iso("2026-04-01"));
    }
    expect(fake.all("pmBuildingAttachment")).toHaveLength(1);
    expect(fake.all("unitEvent").map((e) => e.type)).toEqual([...Array(4).fill("ROLE_ATTACHED"), ...Array(4).fill("ROLE_DETACHED")]);
    // Ended twice is refused by the core rule.
    expect((await refusal(run((tx) => endPmBuilding(tx, { actor: PM_OWNER_ACTOR, companyId: C, buildingId, effectiveTo: d("2026-04-02") })))).code).toBe("ALREADY_DETACHED");

    // Attached again, with two Units: a new period row and new Unit rows; the old ones are untouched.
    const second = await run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-05-01"), unitIds: [units[0], units[1]] }));
    expect(second.attachment.id).not.toBe(first.attachment.id);
    expect(fake.all("pmBuildingAttachment")).toHaveLength(2);
    expect(fake.all("pmBuildingAttachment").find((p) => p.id === first.attachment.id)).toMatchObject({ detachedByUserId: "u2" });
    expect(fake.all("rentalUnit")).toHaveLength(6);
    expect(openRows(fake, "rentalUnit").map((r) => r.unitId).sort()).toEqual([units[0], units[1]].sort());

    // The ENDED period keeps the owner it had, and the new one has its own: the owner period was
    // closed with the attachment and a new one opened with the re-tick. Nothing was rewritten.
    expect(await readPmBuildingPeriods(env.db, C, buildingId)).toEqual([
      { id: first.attachment.id, effectiveFrom: iso("2026-01-01"), effectiveTo: iso("2026-04-01"), unitCount: 4, unitIds: four, ownerPersonId: OWNER_ID, ownerName: "Hodan Yusuf", ownerIsCompanySelf: false, ownerFrom: iso("2026-01-01"), ownerOrigin: "RECORDED" },
      { id: second.attachment.id, effectiveFrom: iso("2026-05-01"), effectiveTo: null, unitCount: 2, unitIds: [units[0], units[1]], ownerPersonId: OWNER_ID, ownerName: "Hodan Yusuf", ownerIsCompanySelf: false, ownerFrom: iso("2026-05-01"), ownerOrigin: "RECORDED" },
    ]);
    // A re-attach inside the ended period is refused (history is never rewritten).
    await run((tx) => endPmBuilding(tx, { actor: PM_OWNER_ACTOR, companyId: C, buildingId, effectiveTo: d("2026-06-01") }));
    expect((await refusal(run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-05-15"), unitIds: [units[0]] })))).code).toBe("ATTACH_INSIDE_PAST_PERIOD");
    expect(env.pmRecords()).toBe(before);
  });

  it("refuses to end a Building that is not in Property Management", async () => {
    const { buildingId, run } = setup();
    expect((await refusal(run((tx) => endPmBuilding(tx, { actor: PM_OWNER_ACTOR, companyId: C, buildingId, effectiveTo: d("2026-04-01") })))).code).toBe("NOT_ATTACHED");
  });
});

describe("pm building attachment: changing the Units under the open period (contract 3.3)", () => {
  it("adds and takes out Units through the per-unit functions; the period row is not written", async () => {
    const env = setup();
    const { fake, buildingId, units, run } = env;
    const first = await run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-01-01"), unitIds: [units[0], units[1]] }));
    const periodBefore = JSON.stringify(fake.all("pmBuildingAttachment"));

    const changed = await run((tx) => changePmBuildingUnits(tx, { companyId: C, buildingId, effectiveFrom: d("2026-03-01"), attach: [units[2], units[0]], detach: [units[1]], byUserId: "u3" }));
    expect(changed).toMatchObject({ attached: [units[2]], alreadyAttached: [units[0]], detached: [units[1]] });
    expect(changed.attachment.id).toBe(first.attachment.id);
    expect(JSON.stringify(fake.all("pmBuildingAttachment"))).toBe(periodBefore);
    expect(openRows(fake, "rentalUnit").map((r) => r.unitId).sort()).toEqual([units[0], units[2]].sort());
    // 102 was in PM for part of the period, so the period still counts it.
    expect(await readPmBuildingPeriods(env.db, C, buildingId)).toMatchObject([{ unitCount: 3, unitIds: [units[0], units[1], units[2]] }]);
  });

  it("refuses to take out a Unit with an active Lease (UNIT_HAS_OPEN_LETTINGS), a Unit of another Building, and a change with no open period", async () => {
    const env = setup();
    const { fake, buildingId, units, run } = env;
    expect((await refusal(run((tx) => changePmBuildingUnits(tx, { companyId: C, buildingId, effectiveFrom: d("2026-03-01"), attach: [units[0]] })))).code).toBe("NOT_ATTACHED");
    await run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId, effectiveFrom: d("2026-01-01"), unitIds: [units[0], units[1]] }));
    fake.seed("lease", { companyId: C, unitId: units[1], startDate: d("2026-02-01"), endDate: null, rentAmount: 500, status: "ACTIVE", occupantType: "TENANT", isDeleted: false });
    const before = JSON.stringify([fake.all("rentalUnit"), fake.all("unitEvent")]);

    const r = await refusal(run((tx) => changePmBuildingUnits(tx, { companyId: C, buildingId, effectiveFrom: d("2026-03-01"), attach: [units[2]], detach: [units[1]] })));
    expect(r.code).toBe("UNIT_HAS_OPEN_LETTINGS");
    expect(r.message).toMatch(/Unit 102 has an active or pending lease/);
    expect(r.details).toMatchObject({ units: [{ unitNumber: "102", reasons: ["ACTIVE_OR_PENDING_LEASE"] }] });
    expect((await refusal(run((tx) => changePmBuildingUnits(tx, { companyId: C, buildingId, effectiveFrom: d("2026-03-01"), attach: [env.unitElsewhere] })))).code).toBe("UNIT_NOT_IN_BUILDING");
    expect((await refusal(run((tx) => changePmBuildingUnits(tx, { companyId: C, buildingId, effectiveFrom: d("2025-12-01"), attach: [units[2]] })))).code).toBe("CHANGE_BEFORE_ATTACHMENT");
    // A Unit with no open row cannot be taken out: the per-unit rule's own code.
    expect((await refusal(run((tx) => changePmBuildingUnits(tx, { companyId: C, buildingId, effectiveFrom: d("2026-03-01"), detach: [units[5]] })))).code).toBe("NOT_ATTACHED");
    expect(JSON.stringify([fake.all("rentalUnit"), fake.all("unitEvent")])).toBe(before);
  });
});

describe("pm building attachment: the request bodies (contract section 3: dates are YYYY-MM-DD)", () => {
  const ID = "665f0000000000000000d001";
  it("reads a day as its UTC midnight and refuses a timestamp, a day that does not exist, no units and a bad id", () => {
    const ok = pmBuildingAttachSchema.safeParse({ effectiveFrom: "2026-01-01", unitIds: [ID] });
    expect(ok.success && ok.data.effectiveFrom.toISOString()).toBe(iso("2026-01-01"));
    expect(pmBuildingAttachSchema.safeParse({ effectiveFrom: "2026-01-01T10:00:00Z", unitIds: [ID] }).success).toBe(false);
    expect(pmBuildingAttachSchema.safeParse({ effectiveFrom: "2026-02-31", unitIds: [ID] }).success).toBe(false);
    expect(pmBuildingAttachSchema.safeParse({ effectiveFrom: "2026-01-01", unitIds: [] }).success).toBe(false);
    expect(pmBuildingAttachSchema.safeParse({ effectiveFrom: "2026-01-01" }).success).toBe(false);
    expect(pmBuildingAttachSchema.safeParse({ effectiveFrom: "2026-01-01", unitIds: ["not-an-id"] }).success).toBe(false);
    expect(pmBuildingEndSchema.safeParse({}).success).toBe(false);
    expect(pmBuildingEndSchema.safeParse({ effectiveTo: "2026-04-01" }).success).toBe(true);
  });

  it("a unit change names at least one Unit, and never the same Unit on both sides", () => {
    expect(pmBuildingUnitsSchema.safeParse({ effectiveFrom: "2026-03-01" }).success).toBe(false);
    expect(pmBuildingUnitsSchema.safeParse({ effectiveFrom: "2026-03-01", attach: [ID], detach: [ID] }).success).toBe(false);
    expect(pmBuildingUnitsSchema.safeParse({ effectiveFrom: "2026-03-01", detach: [ID] }).success).toBe(true);
  });
});
