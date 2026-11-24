import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE FIFTH RULING: A SERVICE CHARGE IS RAISED ONLY INSIDE PROPERTY MANAGEMENT (the owner,
 * 16 November 2026, 15:40).
 *
 *   "`recordUtilityCharge` refuses outside Property Management, judged on the days of the charge's
 *    own period, never on today - the same shape and the same sentence as ruling C.
 *
 *    The consumption is real, so the instinct is to allow it like rent. But the question is not
 *    whether the water was used; it is whether we are the party entitled to bill for it. Outside the
 *    role we are not. That closes the last unguarded money writer on the pinned list."
 *
 * Three things these cases hold him to, and the second is the one that matters:
 *   1. outside the role, nothing is written - not the charge, not an invoice, not a journal line;
 *   2. the judgement is on the PERIOD, so a unit whose role ended in October is refused for an
 *      October charge entered today, and allowed for a September one;
 *   3. there is NO running-lease exception. Ruling J gave one to invoices; he did not give one here,
 *      and the reason is in his own words above - entitlement to bill is not the same question as a
 *      fee agreed when a lease began. A test that let a running lease through would be inventing a
 *      ruling he did not make.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { recordUtilityCharge } from "./utility-charge.service";
// An allowed charge goes on to bill, and billing reads the books' utility subledger: the same
// registration the app makes at its composition root (src/routes/books-module-ports.ts).
import { registerBooksModulePorts } from "@/routes/books-module-ports";

const C = "000000000000000000000c01";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const CODE = "UNIT_NOT_IN_PROPERTY_MANAGEMENT";

beforeEach(() => {
  registerBooksModulePorts();
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M", timezone: "Africa/Mogadishu" });
  h.db.seed("building", { id: "b1", companyId: C, name: "Dayax", isDeleted: false });
  for (const [id, unitNumber] of [["in7", "7"], ["out1", "1"], ["ended3", "3"]] as const) {
    h.db.seed("unit", { id, companyId: C, buildingId: "b1", unitNumber, isDeleted: false, waterMeterSerial: `W-${unitNumber}` });
  }
  // A running lease on every unit: the ruling is judged on the role's days, not on whether a lease runs.
  for (const [lease, unit] of [["lin", "in7"], ["lout", "out1"], ["lended", "ended3"]] as const) {
    h.db.seed("lease", {
      id: lease, companyId: C, unitId: unit, isDeleted: false, isArchived: false, status: "ACTIVE",
      startDate: day("2026-01-01"), endDate: null, rentAmount: 300, securityDeposit: 0,
    });
    h.db.seed("leaseTenant", { id: `lt-${lease}`, companyId: C, leaseId: lease, tenantId: `t-${unit}`, isPrimary: true, isDeleted: false });
    h.db.seed("tenant", { id: `t-${unit}`, companyId: C, displayName: `Tenant ${unit}`, isActive: true, isDeleted: false });
  }
  h.db.seed("pmBuildingAttachment", { id: "att", companyId: C, buildingId: "b1", effectiveFrom: day("2026-01-01"), effectiveTo: null, openSlot: "OPEN" });
  // in7 is in Property Management throughout; ended3's role stopped at the end of September; out1 never had one.
  h.db.seed("rentalUnit", { id: "role7", companyId: C, unitId: "in7", effectiveFrom: day("2026-01-01"), effectiveTo: null });
  h.db.seed("rentalUnit", { id: "role3", companyId: C, unitId: "ended3", effectiveFrom: day("2026-01-01"), effectiveTo: day("2026-10-01") });
  // An in-house provider with a rate, so that nothing but the role can stop an allowed charge.
  h.db.seed("utilityCompany", {
    id: "uc1", parentCompanyId: C, name: "Water Co", type: "WATER", isOwnCompanyUtility: true,
    ratePerUnit: 2, fixedAmount: null, unitLabel: "m3", assignedBuildingIds: [], isActive: true, isDeleted: false,
  });
});

const charge = (unitId: string, period: { start: string; end: string }, previous = 0, current = 10) => ({
  companyId: C,
  unitId,
  type: "WATER" as const,
  periodStart: day(period.start),
  periodEnd: day(period.end),
  previousReading: previous,
  currentReading: current,
  readingDate: day(period.end),
  createdById: "000000000000000000000a01",
});

const nothingWritten = () => {
  expect(h.db.all("utilityCharge")).toEqual([]);
  expect(h.db.all("invoice")).toEqual([]);
  expect(h.db.all("journalEntry")).toEqual([]);
};

describe("the fifth ruling: a service charge is billed only where we are entitled to bill it", () => {
  it("refuses a unit that was never in Property Management, and writes nothing", async () => {
    await expect(recordUtilityCharge(charge("out1", { start: "2026-11-01", end: "2026-11-30" }))).rejects.toMatchObject({ code: CODE });
    nothingWritten();
  });

  it("uses ruling C's own sentence, so the two refusals read the same", async () => {
    await expect(recordUtilityCharge(charge("out1", { start: "2026-11-01", end: "2026-11-30" }))).rejects.toThrow(
      /^Unit 1 is not in Property Management for the days of this service charge, so it cannot be billed on it\. Add the unit to Property Management on its building's page for those days first\. Nothing was changed\.$/,
    );
  });

  it("JUDGES THE CHARGE'S OWN PERIOD, not today: October is refused, September is allowed", async () => {
    // ended3's role ran until 1 October. A charge for October is outside it...
    await expect(recordUtilityCharge(charge("ended3", { start: "2026-10-01", end: "2026-10-31" }))).rejects.toMatchObject({ code: CODE });
    nothingWritten();
    // ...and one for September is inside it, though it is entered now, long after the role ended.
    const ok = await recordUtilityCharge(charge("ended3", { start: "2026-09-01", end: "2026-09-30" }));
    expect(ok).toMatchObject({ unitId: "ended3", type: "WATER" });
    expect(h.db.all("utilityCharge")).toHaveLength(1);
  });

  it("allows a unit inside the role for the whole period", async () => {
    const ok = await recordUtilityCharge(charge("in7", { start: "2026-11-01", end: "2026-11-30" }));
    expect(ok).toMatchObject({ unitId: "in7" });
    expect(h.db.all("utilityCharge")).toHaveLength(1);
  });

  it("refuses when the role covers only PART of the period: a charge is not half-billable", async () => {
    // The role ended on 1 October, so a period that straddles it is not wholly inside the role.
    await expect(recordUtilityCharge(charge("ended3", { start: "2026-09-15", end: "2026-10-15" }))).rejects.toMatchObject({ code: CODE });
    nothingWritten();
  });

  it("gives a running lease NO exception, because he did not grant one", async () => {
    // Every unit here has a lease that is still running, out1 included. Ruling J's exception is for
    // invoices and schedules; a service charge asks a different question, in his words, and the
    // answer outside the role is no.
    expect(h.db.all("lease").filter((l) => l.unitId === "out1" && l.status === "ACTIVE")).toHaveLength(1);
    await expect(recordUtilityCharge(charge("out1", { start: "2026-11-01", end: "2026-11-30" }))).rejects.toMatchObject({ code: CODE });
    nothingWritten();
  });

  it("refuses before the overlap check, so a refused charge cannot reserve a period", async () => {
    await expect(recordUtilityCharge(charge("out1", { start: "2026-11-01", end: "2026-11-30" }))).rejects.toMatchObject({ code: CODE });
    // The same period on the same unit refuses the same way, not with an overlap error, because the
    // first attempt wrote nothing at all.
    await expect(recordUtilityCharge(charge("out1", { start: "2026-11-01", end: "2026-11-30" }))).rejects.toMatchObject({ code: CODE });
    nothingWritten();
  });
});
