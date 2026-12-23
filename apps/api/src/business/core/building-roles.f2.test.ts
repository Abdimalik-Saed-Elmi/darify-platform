import { describe, expect, it } from "vitest";
import { isOpenSlotConflict } from "./building-roles";

/**
 * F2: a second concurrent tick on a Building is refused by the open-slot unique index. MongoDB's P2002 names the field
 * (its index name carries `openSlot`); PostgreSQL's names the COLUMNS - measured on a real PostgreSQL:
 * docs/docs/findings/P3-F2-pg-money-concurrency/measure-0-first-run/measure/pm-attach-forced.json.
 */
const p2002 = (target: unknown, message = "Unique constraint failed") => Object.assign(new Error(message), { code: "P2002", meta: { target } });

describe("isOpenSlotConflict (F2)", () => {
  it("PostgreSQL's P2002 on (company_id, building_id, open_slot) is the open-slot conflict", () => {
    expect(isOpenSlotConflict(p2002(["company_id", "building_id", "open_slot"]))).toBe(true);
  });

  it("MongoDB's P2002 naming the index is still the open-slot conflict, as before", () => {
    expect(isOpenSlotConflict(p2002("PmBuildingAttachment_companyId_buildingId_openSlot_key"))).toBe(true);
  });

  it("a unique violation on any other columns is not", () => {
    expect(isOpenSlotConflict(p2002(["company_id", "building_id"]))).toBe(false);
    expect(isOpenSlotConflict(p2002("PmBuildingAttachment_companyId_buildingId_key"))).toBe(false);
  });
});
