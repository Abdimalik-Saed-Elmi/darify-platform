import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";
import { attachAssocBuilding, endAssocBuilding, readAssocBuildingPeriods } from "./building-attachment.service";

/**
 * Brief 16 item 4 against a REAL local mongod (synthetic data only), through Prisma, as
 * association.mongo.test.ts: a refusal rolls back in a real MongoDB transaction, and the tick and the end
 * leave the rows the in-memory test expects. Runs only when ASSOC_MONGO_TEST_URL is set, only against
 * 127.0.0.1, on a database whose name ends in _test.
 */
const URL = process.env.ASSOC_MONGO_TEST_URL;
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\/[a-z0-9_]+_test\?/.test(URL);
/*
 * ITS OWN DATABASE, not the one named in the URL (23 November 2026). All three
 * ASSOC_MONGO_TEST_URL suites used to share the URL's database AND drop it in `beforeEach`, so two
 * of them landing in one shard - where vitest runs files in parallel - meant one wiped the other's
 * rows mid-test. The failures read like product bugs ("Building not found", "Unit(s) not found",
 * a transaction aborted) and were nothing of the kind: run sequentially the same code passed.
 * Proved both ways before this was changed. Pattern copied from the TIER2 suites, which have always
 * each used their own database.
 */
const DB = "b_assoc_attachment_test";
const dbUrl = () => {
  // `URL` is shadowed in this module by the env constant above, so the global is named explicitly.
  const u = new globalThis.URL(URL!);
  u.pathname = "/" + DB;
  return u.toString();
};

const C = "665f0000000000000000c001";
/** Who records the head owner every tick names (the owner's ruling of 23 November 2026, 17:00 section 2). */
const ADMIN = { userId: "665f0000000000000000a001", role: "ADMIN", companyId: C };
const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const on = { isModuleOn: async () => true };

describe.skipIf(!local)("Association building attachment on a real mongod", { timeout: 120_000 }, () => {
  let prisma: PrismaClient;
  let building: string;
  let units: string[];
  let foreignUnit: string;
  let headOwner: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ ...sharedPrismaClientOptions, transactionOptions: { maxWait: 60_000, timeout: 120_000 }, datasourceUrl: dbUrl() });
    await prisma.$connect();
  }, 60_000);
  afterAll(async () => {
    await prisma?.$runCommandRaw({ dropDatabase: 1 });
    await prisma?.$disconnect();
  }, 60_000);
  beforeEach(async () => {
    await prisma.$runCommandRaw({ dropDatabase: 1 });
    const property = await prisma.property.create({ data: { companyId: C, name: "Hodan Plot" }, select: { id: true } });
    building = (await prisma.building.create({ data: { companyId: C, name: "Hodan Tower", propertyId: property.id }, select: { id: true } })).id;
    const other = (await prisma.building.create({ data: { companyId: C, name: "Bakaaro Court", propertyId: property.id }, select: { id: true } })).id;
    units = [];
    for (let i = 1; i <= 2; i++) {
      units.push((await prisma.unit.create({ data: { companyId: C, propertyId: property.id, buildingId: building, unitNumber: `10${i}`, floorNumber: 1 }, select: { id: true } })).id);
    }
    foreignUnit = (await prisma.unit.create({ data: { companyId: C, propertyId: property.id, buildingId: other, unitNumber: "201", floorNumber: 2 }, select: { id: true } })).id;
    // Through Prisma, never the raw driver: `Person.companyId` is `String @db.ObjectId`, and a hex
    // STRING written by the driver is a row `livePerson` cannot find.
    headOwner = (await prisma.person.create({ data: { companyId: C, origin: "RECORDED", name: "Hodan Yusuf" }, select: { id: true } })).id;
  }, 60_000);

  const counts = async () => [
    await prisma.association.count(),
    await prisma.assocUnit.count(),
    await prisma.participationQuota.count(),
    await prisma.assocBuildingAttachment.count(),
    await prisma.assocSharedPart.count(),
  ];

  it("a Unit of another Building is refused and the transaction leaves nothing behind", async () => {
    await expect(
      prisma.$transaction((tx) =>
        attachAssocBuilding(tx, { ownerPersonId: headOwner, actor: ADMIN, companyId: C, buildingId: building, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA", sharedParts: [{ kind: "LIFT", name: "Lift" }], quotas: [{ unitId: units[0], basisPoints: 5000 }, { unitId: foreignUnit, basisPoints: 5000 }] }, on),
      ),
    ).rejects.toMatchObject({ code: "UNIT_NOT_IN_BUILDING" });
    expect(await counts()).toEqual([0, 0, 0, 0, 0]);
  });

  it("the tick and the end: rows are written, closed by date, and read back in the contract's shape", async () => {
    const done = await prisma.$transaction((tx) =>
      attachAssocBuilding(tx, { ownerPersonId: headOwner, actor: ADMIN, companyId: C, buildingId: building, effectiveFrom: d("2026-01-01"), votingRule: "ONE_PER_UNIT", sharedParts: [{ kind: "ROOF", name: "Roof" }], quotas: [{ unitId: units[0], basisPoints: 6000 }, { unitId: units[1], basisPoints: 4000 }] }, on),
    );
    expect(await counts()).toEqual([1, 2, 2, 1, 1]);
    const [period] = await readAssocBuildingPeriods(prisma, C, building);
    expect(period).toMatchObject({ id: done.attachmentId, associationName: "Hodan Tower", unitCount: 2, votingRule: "ONE_PER_UNIT", effectiveTo: null });
    // The head owner is on the row, by name on the read, and the row says somebody was asked.
    expect(period).toMatchObject({ ownerPersonId: headOwner, ownerName: "Hodan Yusuf", ownerIsCompanySelf: false, ownerOrigin: "RECORDED" });

    await prisma.$transaction((tx) => endAssocBuilding(tx, { companyId: C, buildingId: building, effectiveTo: d("2026-07-01") }, on));
    const [ended] = await readAssocBuildingPeriods(prisma, C, building);
    expect(ended).toMatchObject({ id: done.attachmentId, effectiveTo: "2026-07-01T00:00:00.000Z", unitCount: 2 });
    expect(ended.sharedParts[0].effectiveTo).toBe("2026-07-01T00:00:00.000Z");
    expect(await prisma.assocUnit.count({ where: { effectiveTo: null } })).toBe(0);
    expect(await prisma.participationQuota.count({ where: { effectiveTo: null } })).toBe(0);
    expect(await counts()).toEqual([1, 2, 2, 1, 1]); // nothing deleted, nothing new
  });

  it("a tick naming a Person who is not this Company's live Person is refused by name, and one naming nobody is refused: nothing is left behind", async () => {
    const theirs = (await prisma.person.create({ data: { companyId: "665f0000000000000000c0ff", origin: "RECORDED", name: "Theirs" }, select: { id: true } })).id;
    const quotas = [{ unitId: units[0], basisPoints: 6000 }, { unitId: units[1], basisPoints: 4000 }];
    await expect(
      prisma.$transaction((tx) => attachAssocBuilding(tx, { ownerPersonId: theirs, actor: ADMIN, companyId: C, buildingId: building, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA", quotas }, on)),
    ).rejects.toMatchObject({ code: "OWNER_NOT_FOUND", message: "That head owner is not on this company's records. Search for them by name, phone or ID, or add them here." });
    await expect(
      prisma.$transaction((tx) => attachAssocBuilding(tx, { ownerPersonId: "" as never, actor: ADMIN, companyId: C, buildingId: building, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA", quotas }, on)),
    ).rejects.toMatchObject({ code: "OWNER_REQUIRED" });
    expect(await counts()).toEqual([0, 0, 0, 0, 0]);
  });
});
