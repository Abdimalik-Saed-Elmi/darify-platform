import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { attachBuildingRole } from "./building-role.service";
import { BuildingRoleRuleError, isOpenSlotConflict, OPEN_SLOT, type RolePeriod } from "./building-roles";

/**
 * Brief 16 review fix F1: "one open attachment per Building per business" is held by the database
 * (a unique index on companyId, buildingId, openSlot), not only by the read-then-write rule. Two
 * ticks at once both pass the read; the index refuses the second insert, and core answers it with
 * the SAME refusal the rule gives, `ALREADY_ATTACHED`.
 */

const C = "c0000000000000000000000a";
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const args = (buildingId: string) => ({ companyId: C, buildingId, kind: "SALES_BUILDING_ATTACHMENT" as const, effectiveFrom: d("2026-01-01") });

/** A table whose read sees nothing (the other tick has not committed) and whose insert fails as given. */
const racing = (failure: unknown) => ({
  periods: async (): Promise<RolePeriod[]> => [],
  create: async (): Promise<RolePeriod> => {
    throw failure;
  },
});

const p2002 = (target: unknown) => Object.assign(new Error("Unique constraint failed on the constraint: `SalesBuildingAttachment_companyId_buildingId_openSlot_key`"), { code: "P2002", meta: { target } });

function setup() {
  const fake = new FakePrisma({ schema: true });
  const building = fake.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false });
  return { db: fake.direct, buildingId: building.id as string };
}

describe("the open-slot guard (Brief 16 review F1)", () => {
  it("the slot of an open row is the constant OPEN", () => {
    expect(OPEN_SLOT).toBe("OPEN");
  });

  it("recognises the index's refusal: Prisma's P2002 on the openSlot unique, the driver's E11000 on it, and a write conflict", () => {
    expect(isOpenSlotConflict(p2002("SalesBuildingAttachment_companyId_buildingId_openSlot_key"))).toBe(true);
    expect(isOpenSlotConflict(p2002(["companyId", "buildingId", "openSlot"]))).toBe(true);
    expect(isOpenSlotConflict(new Error("E11000 duplicate key error collection: x.pm_building_attachments index: PmBuildingAttachment_companyId_buildingId_openSlot_key dup key"))).toBe(true);
    expect(isOpenSlotConflict(Object.assign(new Error("Transaction failed due to a write conflict or a deadlock. Please retry your transaction"), { code: "P2034" }))).toBe(true);
    expect(isOpenSlotConflict(new Error("WriteConflict error: this operation conflicted with another operation"))).toBe(true);
  });

  it("does not take another failure for it: a unique on other fields, a plain error, nothing", () => {
    expect(isOpenSlotConflict(Object.assign(new Error("Unique constraint failed on the constraint: `Building_companyId_name_key`"), { code: "P2002", meta: { target: "Building_companyId_name_key" } }))).toBe(false);
    expect(isOpenSlotConflict(new Error("connection reset"))).toBe(false);
    expect(isOpenSlotConflict(null)).toBe(false);
    expect(isOpenSlotConflict(undefined)).toBe(false);
  });

  it("an insert the index refuses is the rule's own refusal: ALREADY_ATTACHED, in the business's name", async () => {
    const { db, buildingId } = setup();
    for (const failure of [p2002("SalesBuildingAttachment_companyId_buildingId_openSlot_key"), Object.assign(new Error("write conflict"), { code: "P2034" })]) {
      const e = await attachBuildingRole(db, args(buildingId), racing(failure)).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(BuildingRoleRuleError);
      expect((e as BuildingRoleRuleError).code).toBe("ALREADY_ATTACHED");
      expect((e as Error).message).toBe("This building is already in Real Estate. End that period first.");
    }
  });

  it("any other failure of the insert is passed on as it is", async () => {
    const { db, buildingId } = setup();
    const boom = new Error("connection reset");
    await expect(attachBuildingRole(db, args(buildingId), racing(boom))).rejects.toBe(boom);
  });
});
