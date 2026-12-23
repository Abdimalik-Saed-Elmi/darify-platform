import { describe, expect, it } from "vitest";
import { CODE_AREA_MAP, makeAreaResolver } from "./code-area-map";
import { readSchema, readSourceFiles } from "./load-repo";
import { occupancyBoundaryFailures, occupancyRelationKeys } from "./occupancy-boundary";
import { parsePrismaSchema } from "./prisma-schema";

const resolve = makeAreaResolver(CODE_AREA_MAP);
const relationKeys = occupancyRelationKeys(parsePrismaSchema(readSchema()));
const check = (path: string, text: string) => occupancyBoundaryFailures([{ path, text }], resolve, { relationKeys });

describe("ADR-005: no Module other than pm reads occupancy through core (brief 8 F)", { timeout: 120_000 }, () => {
  it("passes on today's repository", () => {
    const failures = occupancyBoundaryFailures(readSourceFiles(), resolve, { relationKeys });
    expect(failures, failures.join("\n")).toEqual([]);
  });

  it("fails when sales selects Unit.status through the unit delegate", () => {
    expect(check("src/business/sales/x.ts", "export const q = (db: any) => db.unit.findFirst({ where: { id: '1' }, select: { status: true } });")).toEqual([
      expect.stringMatching(/^src\/business\/sales\/x\.ts:1 \(sales\) reads the Occupancy cache through the unit delegate/),
    ]);
  });

  it("fails when sales filters on it, reads Ownership.occupancyType, or names the cache enums", () => {
    expect(check("src/business/sales/x.ts", "export const q = (tx: any) => tx.unit.count({ where: { status: 'OCCUPIED' } });")).toHaveLength(1);
    expect(check("src/business/sales/x.ts", "export const q = (tx: any) => tx.ownership.findMany({ select: { occupancyType: true } });")).toHaveLength(1);
    expect(check("src/business/assoc/x.ts", 'import { UnitStatus } from "@prisma/client";\nexport const s = UnitStatus.OCCUPIED;')).toHaveLength(2);
  });

  it("fails when sales reaches it through a nested unit include of its own model", () => {
    expect(check("src/business/sales/x.ts", "export const q = (db: any) => db.listing.findMany({ include: { unit: { select: { status: true } } } });")).toEqual([
      expect.stringMatching(/reads the Occupancy cache through a nested unit/),
    ]);
  });

  it("leaves pm, core, and sales's own `state` field alone", () => {
    const text = "export const q = (db: any) => db.unit.findMany({ where: { status: 'OCCUPIED' } });";
    expect(check("src/business/pm/x.ts", text)).toEqual([]);
    expect(check("src/services/unit-occupancy.service.ts", text)).toEqual([]);
    expect(check("src/business/sales/x.ts", "export const q = (db: any) => db.listing.findMany({ where: { state: 'LISTED' } });")).toEqual([]);
  });
});

// ----- brief 9 GU -----
// ARCH-REVIEW-J-F F-1: the four bypasses, each a test that passed unseen on 9fad621 and fails now.
describe("brief 9 GU: the four F-1 bypasses of the occupancy guard are closed", () => {
  it("F-1 g1: a select held in a variable is read as if written inline", () => {
    const text = "const sel = { id: true, status: true } as const;\nexport const q = (db: any) => db.unit.findFirst({ where: { id: '1' }, select: sel });";
    expect(check("src/business/sales/x.ts", text)).toEqual([expect.stringMatching(/^src\/business\/sales\/x\.ts:1 \(sales\) names the Occupancy cache field status in a unit\/ownership read/)]);
  });

  it("F-1 g1: a select the guard cannot read (a parameter, an import, a spread of one) fails", () => {
    expect(check("src/business/sales/x.ts", "export const q = (db: any, select: any) => db.unit.findFirst({ where: { id: '1' }, select });")).toEqual([
      expect.stringMatching(/passes a select the guard cannot read to the unit delegate/),
    ]);
    expect(check("src/business/assoc/x.ts", 'import { SEL } from "./sel";\nexport const q = (db: any) => db.ownership.findMany({ where: {}, select: SEL });')).toEqual([
      expect.stringMatching(/:2 \(assoc\) passes a select the guard cannot read to the ownership delegate/),
    ]);
    expect(check("src/business/sales/x.ts", "export const q = (db: any, extra: any) => db.unit.findFirst({ where: { id: '1' }, select: { id: true, ...extra } });")).toEqual([
      expect.stringMatching(/spreads an object the guard cannot read into a unit\/ownership read/),
    ]);
    expect(check("src/business/sales/x.ts", "export const q = (db: any, args: any) => db.unit.findFirst(args);")).toEqual([
      expect.stringMatching(/passes the unit delegate arguments the guard cannot read/),
    ]);
  });

  it('F-1 g2: a computed ["status"] key fails, and so does a computed key the guard cannot read', () => {
    expect(check("src/business/sales/x.ts", 'export const q = (db: any) => db.unit.findFirst({ where: { id: "1" }, select: { ["status"]: true } });')).toEqual([
      expect.stringMatching(/reads the Occupancy cache through the unit delegate/),
    ]);
    expect(check("src/business/sales/x.ts", "export const q = (db: any, k: string) => db.unit.findFirst({ where: { id: '1' }, select: { id: true, [k]: true } });")).toEqual([
      expect.stringMatching(/uses a computed key the guard cannot read in a unit\/ownership read/),
    ]);
  });

  it("F-1 g3: a Unit or Ownership read with no select (the whole row comes back) fails", () => {
    expect(check("src/business/sales/x.ts", "export const q = async (db: any, id: string) => (await db.unit.findFirst({ where: { id } }))?.status;")).toEqual([
      expect.stringMatching(/reads whole unit rows \(no select\) through the unit delegate/),
    ]);
    expect(check("src/business/assoc/x.ts", "export const q = (db: any) => db.ownership.findMany({ where: { isActive: true } });")).toHaveLength(1);
    expect(check("src/business/assoc/x.ts", "export const q = (db: any) => db.unit.findUniqueOrThrow({ where: { id: '1' }, include: { building: true } });")).toHaveLength(1);
    expect(check("src/business/assoc/x.ts", "export const q = (db: any) => db.unit.update({ where: { id: '1' }, data: { name: 'x' } });")).toHaveLength(1);
  });

  it("F-1 g6: include { units: true } (and select, a variable, or no nested select) fails on any delegate", () => {
    expect(check("src/business/sales/x.ts", "export const q = (db: any) => db.building.findMany({ include: { units: true } });")).toEqual([
      expect.stringMatching(/loads whole units rows \(units: true\), Occupancy cache included/),
    ]);
    expect(check("src/business/sales/x.ts", "export const q = (db: any) => db.person.findMany({ select: { id: true, ownerships: true } });")).toHaveLength(1);
    expect(check("src/business/sales/x.ts", "export const q = (db: any) => db.building.findMany({ include: { units: { where: { isDeleted: false } } } });")).toEqual([
      expect.stringMatching(/loads units rows with no explicit select/),
    ]);
    expect(check("src/business/sales/x.ts", "export const q = (db: any, inc: any) => db.building.findMany({ include: { units: inc } });")).toEqual([
      expect.stringMatching(/loads units rows through a value the guard cannot read/),
    ]);
    // A relation to Unit under a name taken from the schema, here Document.unit.
    expect(check("src/business/sales/x.ts", "export const q = (db: any) => db.document.findMany({ include: { unit: true } });")).toHaveLength(1);
  });

  it("also fails: groupBy or distinct on the cache, the delegate handed around, a dynamic delegate, a raw read", () => {
    expect(check("src/business/sales/x.ts", "export const q = (db: any) => db.unit.groupBy({ by: ['status'], _count: true });")).toEqual([
      expect.stringMatching(/names the Occupancy cache field "status" in a unit\/ownership read/),
    ]);
    expect(check("src/business/sales/x.ts", "export const q = (db: any) => db.unit.findMany({ distinct: ['status'], select: { id: true } });")).toHaveLength(1);
    expect(check("src/business/sales/x.ts", "export const d = (db: any) => { const u = db.unit; return u; };")).toEqual([
      expect.stringMatching(/hands the core delegate around/),
    ]);
    expect(check("src/business/sales/x.ts", "export const d = (db: any) => { const { unit } = db; return unit; };")).toHaveLength(1);
    expect(check("src/business/sales/x.ts", "export const d = (db: any) => db['unit'];")).toHaveLength(1);
    expect(check("src/business/sales/x.ts", "export const d = (db: any, m: string) => db[m].findFirst({});")).toEqual([
      expect.stringMatching(/reaches a Prisma delegate by a dynamic key/),
    ]);
    expect(check("src/business/assoc/x.ts", "export const d = (db: any) => db.unit.findRaw({ filter: {} });")).toHaveLength(1);
    expect(check("src/business/assoc/x.ts", "export const d = (db: any) => db.$runCommandRaw({ find: 'Unit' });")).toHaveLength(1);
  });

  it("passes the lawful shapes: an inline or same-file const physical select, a nested select, a count", () => {
    const ok = [
      "export const q = (db: any, id: string) => db.unit.findFirst({ where: { id }, select: { id: true, unitNumber: true } });",
      "const PHYSICAL = { id: true, unitNumber: true, buildingId: true } as const;\nexport const q = (db: any) => db.unit.findMany({ where: {}, select: PHYSICAL });",
      "const SEL = { personId: true };\nconst W = { isActive: true };\nexport const q = (db: any) => db.ownership.findMany({ where: { ...W }, select: { ...SEL } });",
      "export const q = (db: any) => db.building.findMany({ include: { units: { select: { id: true } } } });",
      "export const q = (db: any) => db.building.findMany({ select: { id: true, _count: { select: { units: true } } } });",
      "export const q = (db: any, ids: string[]) => db.unit.count({ where: { id: { in: ids } } });",
      "export const q = (db: any) => db.listing.findMany({ where: { unitId: '1' } });",
    ];
    for (const text of ok) expect(check("src/business/sales/x.ts", text), text).toEqual([]);
  });

  it("known residual (documented, not closed): a where fragment below the top level that a function returns", () => {
    // The guard cannot read a value a function returns. Pinned so that closing it is visible: if
    // the guard learns to see it, this test fails and should be flipped.
    const text = "const occ = () => ({ status: 'OCCUPIED' });\nexport const q = (db: any) => db.unit.count({ where: { AND: [occ()] } });";
    expect(check("src/business/sales/x.ts", text)).toEqual([]);
  });
});
// ----- end brief 9 GU -----
