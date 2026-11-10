import { describe, expect, it } from "vitest";
import { CODE_AREA_MAP, makeAreaResolver } from "./code-area-map";
import { readSourceFiles } from "./load-repo";
import { occupancyBoundaryFailures } from "./occupancy-boundary";

const resolve = makeAreaResolver(CODE_AREA_MAP);
const check = (path: string, text: string) => occupancyBoundaryFailures([{ path, text }], resolve);

describe("ADR-005: no Module other than pm reads occupancy through core (brief 8 F)", { timeout: 120_000 }, () => {
  it("passes on today's repository", () => {
    const failures = occupancyBoundaryFailures(readSourceFiles(), resolve);
    expect(failures, failures.join("\n")).toEqual([]);
  });

  it("fails when sales selects Unit.status through the unit delegate", () => {
    expect(check("src/areas/sales/x.ts", "export const q = (db: any) => db.unit.findFirst({ where: { id: '1' }, select: { status: true } });")).toEqual([
      expect.stringMatching(/^src\/areas\/sales\/x\.ts:1 \(sales\) reads the Occupancy cache through the unit delegate/),
    ]);
  });

  it("fails when sales filters on it, reads Ownership.occupancyType, or names the cache enums", () => {
    expect(check("src/areas/sales/x.ts", "export const q = (tx: any) => tx.unit.count({ where: { status: 'OCCUPIED' } });")).toHaveLength(1);
    expect(check("src/areas/sales/x.ts", "export const q = (tx: any) => tx.ownership.findMany({ select: { occupancyType: true } });")).toHaveLength(1);
    expect(check("src/areas/assoc/x.ts", 'import { UnitStatus } from "@prisma/client";\nexport const s = UnitStatus.OCCUPIED;')).toHaveLength(2);
  });

  it("fails when sales reaches it through a nested unit include of its own model", () => {
    expect(check("src/areas/sales/x.ts", "export const q = (db: any) => db.listing.findMany({ include: { unit: { select: { status: true } } } });")).toEqual([
      expect.stringMatching(/reads the Occupancy cache through a nested unit/),
    ]);
  });

  it("leaves pm, core, and sales's own `state` field alone", () => {
    const text = "export const q = (db: any) => db.unit.findMany({ where: { status: 'OCCUPIED' } });";
    expect(check("src/areas/pm/x.ts", text)).toEqual([]);
    expect(check("src/services/unit-occupancy.service.ts", text)).toEqual([]);
    expect(check("src/areas/sales/x.ts", "export const q = (db: any) => db.listing.findMany({ where: { state: 'LISTED' } });")).toEqual([]);
  });
});
