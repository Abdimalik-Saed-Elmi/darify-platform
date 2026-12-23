import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import {
  RentalProfileMissingError,
  createRentalProfile,
  readRentalProfile,
  readRentalProfiles,
  rentalValuesFor,
  writeRentalFields,
  type RentalDb,
} from "./rental-profile.service";
import { withServiceChargeOverride } from "@/services/service-charge-rate.service";
import { backfillRentalProfiles, checkRentalProfiles, rentalProfileProblems, type BackfillDb } from "./rental-profile-backfill";

const C = "67d936100000000000000001";
const T0 = new Date("2025-01-01T00:00:00Z");

function world() {
  const db = new FakePrisma({ schema: true });
  const building = db.seed("building", { companyId: C, name: "Hodan Towers", updatedAt: T0 });
  const withProfile = db.seed("unit", {
    companyId: C, buildingId: building.id, unitNumber: "101", floorNumber: 1, monthlyRent: 500, annualRent: 6000, status: "OCCUPIED", serviceChargeOverride: 55, updatedAt: T0,
  });
  db.seed("rentalProfile", { companyId: C, unitId: withProfile.id, monthlyRent: 500, annualRent: 6000, status: "OCCUPIED", serviceChargeOverride: 55, updatedAt: T0 });
  // A Unit whose creator did not give it a profile (another branch, or code run before the backfill):
  // its mirror columns hold the only copy of its values.
  const orphan = db.seed("unit", {
    companyId: C, buildingId: building.id, unitNumber: "102", floorNumber: 1, monthlyRent: 900, dailyRent: 40, status: "OCCUPIED", serviceChargeOverride: 77, updatedAt: T0,
  });
  return { db, withProfile, orphan, client: db.asGlobalClient as unknown as RentalDb };
}

describe("RentalProfile: a Unit without a profile is never read as defaults (ledger review S7, D1)", () => {
  it("rentalValuesFor, readRentalProfile and readRentalProfiles name the Unit instead of inventing values", async () => {
    const { client, withProfile, orphan } = world();
    const map = await readRentalProfiles(client, [withProfile.id, orphan.id]);
    expect(rentalValuesFor(map, withProfile.id).monthlyRent).toBe(500);
    expect(() => rentalValuesFor(map, orphan.id)).toThrow(RentalProfileMissingError);
    try {
      rentalValuesFor(map, orphan.id);
    } catch (e) {
      expect((e as RentalProfileMissingError).unitIds).toEqual([orphan.id]);
    }
    await expect(readRentalProfile(client, orphan.id)).rejects.toBeInstanceOf(RentalProfileMissingError);
  });

  it("withServiceChargeOverride fails closed: the Management Charge is never resolved from a missing profile", async () => {
    const { client, withProfile, orphan } = world();
    const ok = await withServiceChargeOverride(client, [{ id: withProfile.id }]);
    expect(ok[0].serviceChargeOverride).toBe(55);
    await expect(withServiceChargeOverride(client, [{ id: withProfile.id }, { id: orphan.id }])).rejects.toBeInstanceOf(RentalProfileMissingError);
  });
});

describe("RentalProfile: the writer never invents a profile from defaults (ledger review S7, D2)", () => {
  it("writeRentalFields on a Unit without a profile copies the Unit's own columns, then applies the patch, then mirrors", async () => {
    const { db, client, orphan } = world();
    const after = await writeRentalFields(client, { id: orphan.id, companyId: C }, { serviceChargeOverride: 10 });
    expect(after).toEqual({ monthlyRent: 900, dailyRent: 40, weeklyRent: null, biAnnualRent: null, annualRent: null, status: "OCCUPIED", serviceChargeOverride: 10 });
    const profile = db.all("rentalProfile").find((p) => p.unitId === orphan.id);
    expect(profile).toMatchObject({ monthlyRent: 900, dailyRent: 40, status: "OCCUPIED", serviceChargeOverride: 10, companyId: C });
    const unit = db.all("unit").find((u) => u.id === orphan.id);
    expect(unit).toMatchObject({ monthlyRent: 900, serviceChargeOverride: 10 });
    expect(rentalProfileProblems(await checkRentalProfiles(client as unknown as BackfillDb))).toEqual([]);
  });

  it("writeRentalFields on a Unit with a profile updates only the patch", async () => {
    const { client, withProfile } = world();
    const after = await writeRentalFields(client, { id: withProfile.id, companyId: C }, { serviceChargeOverride: null });
    expect(after).toMatchObject({ monthlyRent: 500, annualRent: 6000, status: "OCCUPIED", serviceChargeOverride: null });
  });

  it("createRentalProfile is for a Unit that has none; a second one is refused by the unique unitId", async () => {
    const { client, withProfile } = world();
    await expect(createRentalProfile(client, { id: withProfile.id, companyId: C }, {})).rejects.toThrow();
  });
});

describe("RentalProfile: exactly one profile per Unit is a checked invariant (ledger review S7, D1 gate)", () => {
  it("the check names a Unit without a profile, and the backfill (the copy rule) clears it", async () => {
    const { db, client, orphan } = world();
    const before = await checkRentalProfiles(client as unknown as BackfillDb);
    expect(before.unitsWithoutProfile).toEqual({ live: 1, deleted: 0 });
    expect(rentalProfileProblems(before)).toEqual(["1 Units without a RentalProfile"]);
    await backfillRentalProfiles(client as unknown as BackfillDb, { dryRun: false, log: () => undefined });
    const after = await checkRentalProfiles(client as unknown as BackfillDb);
    expect(rentalProfileProblems(after)).toEqual([]);
    expect(db.all("rentalProfile").find((p) => p.unitId === orphan.id)).toMatchObject({ monthlyRent: 900, dailyRent: 40, status: "OCCUPIED", serviceChargeOverride: 77 });
  });
});
