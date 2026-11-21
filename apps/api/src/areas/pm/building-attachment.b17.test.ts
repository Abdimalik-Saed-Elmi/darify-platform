import { describe, expect, it, vi } from "vitest";

// Every call here passes its own client, so the global one is never used (as building-attachment.bulk.test.ts).
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { attachRentalUnit } from "./rental-unit.service";
import { attachPmBuilding, changePmBuildingUnits } from "./building-attachment.service";

/**
 * Brief 17, ledger review F5: the Property Management tick may not leave a let or reserved Unit out.
 *
 * Since Brief 17 a Unit with no role, in a Building that has a Property Management period, is outside
 * Property Management: no Owner Service Charge, not on the manager's lists, not in the occupancy
 * reports. Rent and the Service Fee are lease-driven and would go on. So a Unit with an ACTIVE or
 * PENDING Lease, or a Reservation still HELD, must be named in the tick (or hold a role of its own).
 *
 * Waberi Heights: three flats. W1 is let to a tenant at 400 a month. The world is that of
 * building-attachment.bulk.test.ts (the in-memory client with the schema). Written to FAIL on the
 * parent (the tick naming W2 and W3 is accepted) and PASS after. Every name and number is invented.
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

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function setup() {
  const fake = new FakePrisma({ schema: true });
  fake.seed("person", { id: OWNER_ID, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
  fake.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  const building = fake.seed("building", { companyId: C, name: "Waberi Heights", isDeleted: false });
  const units = ["W1", "W2", "W3"].map((n) => fake.seed("unit", { companyId: C, buildingId: building.id, unitNumber: n, floorNumber: 1, isDeleted: false }).id as string);
  const lease = (unitId: string, status: string) =>
    fake.seed("lease", { companyId: C, unitId, startDate: d("2026-02-01"), endDate: null, rentAmount: 400, status, occupantType: "TENANT", isDeleted: false });
  const reservation = (unitId: string, state: string) =>
    fake.seed("reservation", { companyId: C, unitId, personId: "d00000000000000000000001", state, holdFrom: d("2026-11-13"), holdUntil: d("2026-11-30"), depositMinor: 50_000, currency: "USD", version: 0 });
  const written = () => JSON.stringify([fake.all("pmBuildingAttachment"), fake.all("rentalUnit"), fake.all("unitEvent")]);
  return { fake, buildingId: building.id as string, units, run: fake.runner.$transaction, lease, reservation, written };
}

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; statusCode?: number; name: string; message: string; details?: { units?: unknown[] } };
    return { code: err.code ?? err.name, status: err.statusCode, message: err.message, details: err.details };
  }
  return { code: "OK", status: 200, message: "", details: undefined };
};

describe("brief 17 F5: the tick may not leave a let or reserved Unit outside Property Management", () => {
  it("refuses a tick that leaves out a Unit with an active lease, by name, and writes nothing", async () => {
    const env = setup();
    const [w1, w2, w3] = env.units;
    env.lease(w1, "ACTIVE");
    const before = env.written();

    const out = await refusal(env.run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId: env.buildingId, effectiveFrom: d("2026-11-01"), unitIds: [w2, w3] })));

    expect(out).toMatchObject({ code: "UNIT_LET_OUTSIDE_PROPERTY_MANAGEMENT", status: 409 });
    expect(out.message).toBe("Unit W1 has an active or pending lease. A unit that is let or reserved cannot be left out of Property Management: include it, or end the letting first. Nothing was changed.");
    expect(out.details).toMatchObject({ units: [{ unitId: w1, unitNumber: "W1", reasons: ["ACTIVE_OR_PENDING_LEASE"] }] });
    expect(env.written()).toBe(before);
    expect(env.fake.all("pmBuildingAttachment")).toEqual([]);
  });

  it("refuses for a pending lease and for a held reservation too, naming each Unit and its reason", async () => {
    const env = setup();
    const [w1, w2, w3] = env.units;
    env.lease(w1, "PENDING");
    env.reservation(w2, "HELD");
    const out = await refusal(env.run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId: env.buildingId, effectiveFrom: d("2026-11-01"), unitIds: [w3] })));
    expect(out.code).toBe("UNIT_LET_OUTSIDE_PROPERTY_MANAGEMENT");
    expect(out.message).toBe("Unit W1 has an active or pending lease; Unit W2 has a held reservation. A unit that is let or reserved cannot be left out of Property Management: include them, or end the letting first. Nothing was changed.");
    expect(out.details?.units).toHaveLength(2);
    expect(env.fake.all("rentalUnit")).toEqual([]);
  });

  it("accepts the tick once the let Unit is named, and when the letting is over (a terminated lease, a refunded reservation)", async () => {
    const env = setup();
    const [w1, w2] = env.units;
    env.lease(w1, "ACTIVE");
    const named = await env.run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId: env.buildingId, effectiveFrom: d("2026-11-01"), unitIds: [w1, w2] }));
    expect(named).toMatchObject({ attached: [w1, w2], unitCount: 2 });

    const other = setup();
    other.lease(other.units[0], "TERMINATED");
    other.reservation(other.units[0], "REFUNDED");
    const ok = await other.run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId: other.buildingId, effectiveFrom: d("2026-11-01"), unitIds: [other.units[1], other.units[2]] }));
    expect(ok).toMatchObject({ attached: [other.units[1], other.units[2]], unitCount: 2 });
  });

  it("a let Unit that already holds a role of its own (a sale handover's) is not left out, so the tick is accepted", async () => {
    const env = setup();
    const [w1, w2, w3] = env.units;
    await env.run((tx) => attachRentalUnit(tx, { companyId: C, unitId: w1, effectiveFrom: d("2026-01-15") }));
    env.lease(w1, "ACTIVE");
    const out = await env.run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId: env.buildingId, effectiveFrom: d("2026-11-01"), unitIds: [w2, w3] }));
    expect(out).toMatchObject({ attached: [w2, w3], unitCount: 2 });
  });

  it("the Dayax story is unchanged: four of ten flats ticked before any lease exists", async () => {
    const fake = new FakePrisma({ schema: true });
    fake.seed("person", { id: OWNER_ID, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
    fake.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
    const building = fake.seed("building", { companyId: C, name: "Dayax", isDeleted: false });
    const flats: string[] = [];
    for (let n = 1; n <= 10; n++) flats.push(fake.seed("unit", { companyId: C, buildingId: building.id, unitNumber: String(n), floorNumber: 1, isDeleted: false }).id as string);
    const out = await fake.runner.$transaction((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId: building.id as string, effectiveFrom: d("2026-08-10"), unitIds: flats.slice(6) }));
    // The service answers in unit-number order ("10" sorts before "7"), so the four are compared as a set.
    expect(out).toMatchObject({ alreadyAttached: [], unitCount: 4 });
    expect([...out.attached].sort()).toEqual(flats.slice(6).sort());
    expect(fake.all("rentalUnit")).toHaveLength(4);
  });

  it("a later edit may not take out a Unit whose reservation is still held; once it is refunded it may", async () => {
    const env = setup();
    const [w1, w2, w3] = env.units;
    await env.run((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId: env.buildingId, effectiveFrom: d("2026-11-01"), unitIds: [w1, w2, w3] }));
    const held = env.reservation(w2, "HELD");
    const before = env.written();

    const out = await refusal(env.run((tx) => changePmBuildingUnits(tx, { companyId: C, buildingId: env.buildingId, effectiveFrom: d("2026-11-13"), detach: [w2] })));
    expect(out).toMatchObject({ code: "UNIT_LET_OUTSIDE_PROPERTY_MANAGEMENT", status: 409 });
    expect(out.message).toBe("Unit W2 has a held reservation. A unit that is let or reserved cannot be taken out of Property Management: refund, forfeit or convert the reservation first. Nothing was changed.");
    expect(env.written()).toBe(before);

    Object.assign(held, { state: "REFUNDED" });
    const done = await env.run((tx) => changePmBuildingUnits(tx, { companyId: C, buildingId: env.buildingId, effectiveFrom: d("2026-11-13"), detach: [w2] }));
    expect(done).toMatchObject({ detached: [w2] });
  });
});
