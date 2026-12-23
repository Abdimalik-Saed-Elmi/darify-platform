import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { UnitTypeRows, type UnitTypeDb } from "./prisma-unit-type.repository";

/**
 * #146: the two reads the rulings add to the repository, on the Prisma calls they make.
 *   - item 3 (backlog 15): the batch's names are the Company's LIVE names - a deleted type's name is reusable;
 *   - item 1 (backlog 14): a type's live Units are counted in the Company, deleted Units not counted - the same
 *     "live" as production count 5 (isDeleted not true).
 */
const C = "665f0000000000000000c146";
const C2 = "665f0000000000000000c147";
const T = "665f00000000000000007146";
const T_OTHER = "665f00000000000000007147";

function rows() {
  const db = new FakePrisma({ schema: true });
  const at = new Date("2026-12-01T00:00:00.000Z");
  const type = (id: string, companyId: string, name: string, isDeleted: boolean) =>
    db.seed("unitType", { id, companyId, name, serviceChargeRate: 10, isActive: !isDeleted, isDeleted, createdAt: at, updatedAt: at });
  type(T, C, "2+1", false);
  type("665f00000000000000007148", C, "Old Type", true);
  type(T_OTHER, C2, "Elsewhere", false);
  const unit = (id: string, companyId: string, unitTypeId: string, isDeleted: boolean) =>
    db.seed("unit", { id, companyId, buildingId: "665f0000000000000000b146", unitNumber: id.slice(-3), floorNumber: 1, unitTypeId, isDeleted });
  unit("665f00000000000000009001", C, T, false);
  unit("665f00000000000000009002", C, T, false);
  unit("665f00000000000000009003", C, T, true);
  unit("665f00000000000000009004", C2, T, false);
  return new UnitTypeRows(db.asGlobalClient as unknown as UnitTypeDb);
}

describe("#146 the unit-type repository's reads for the rulings", () => {
  it("item 3: the batch reads the Company's LIVE names only - the deleted 'Old Type' is not among them", async () => {
    expect((await rows().namesOfCompany(C)).sort()).toEqual(["2+1"]);
  });

  it("item 1: live Units of the type in the Company - a deleted Unit and another Company's Unit are not counted", async () => {
    const r = rows();
    expect(await r.countLiveUnits(C, T)).toBe(2);
    expect(await r.countLiveUnits(C, T_OTHER)).toBe(0);
    expect(await r.countLiveUnits(C2, T)).toBe(1);
  });
});
