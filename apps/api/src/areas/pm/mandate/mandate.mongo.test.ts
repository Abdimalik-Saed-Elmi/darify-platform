import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoClient } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { openOwnership } from "@/areas/core/ownership.service";
import { registeredOwnershipObservers } from "@/areas/core/ownership-observers";
import { mandateStepDown } from "../../../../scripts/phase0-step8-mandate-down";
import { mandateStepUp } from "../../../../scripts/phase0-step8-mandate-up";
import { ensureOneActiveMandateIndex, listIndexNames, ONE_ACTIVE_MANDATE_INDEX } from "./mandate-index";
import {
  createFeeSettingsUnderMandate,
  feeSettingsForUnit,
  MANDATE_OBSERVER,
  rentPeriodOwners,
  unitsWithProRataMandate,
} from "./mandate.service";

/**
 * Phase 0 step 8 against a REAL local mongod (synthetic data only): the partial unique index, a change of
 * Owner through the core Ownership service, the fee terms following the open Mandate, a soft-deleted fee row
 * charging nothing (ADR-040 H6), the period-apportionment path (ADR-046), and the up/down pair.
 * Runs only when TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL="mongodb://127.0.0.1:27188/?replicaSet=rs0&directConnection=true" npx vitest run src/areas/pm/mandate/mandate.mongo.test.ts
 * It uses its own database (b11_s8_mandate_test), dropped before and after.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b11_s8_mandate_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe.skipIf(!local)("Management Mandate on a real mongod (Phase 0 step 8)", () => {
  let mongo: MongoClient;
  let prisma: PrismaClient;
  let companyId: string;
  let ownerA: string;
  let ownerB: string;
  let unitId: string;
  let feeRowId: string;
  let feeRowUpdatedAt: Date;
  const log: string[] = [];
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), "s8-mandate-"));

  beforeAll(async () => {
    mongo = new MongoClient(URL!);
    await mongo.connect();
    await mongo.db(DB).dropDatabase();
    const url = URL!.replace(/\/(\?|$)/, `/${DB}$1`);
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const company = await prisma.company.create({
      data: { name: "S8 Test Co", businessType: "PROPERTY_MANAGEMENT", phone: "0", email: "s8@test.local", country: "SO", city: "Mogadishu", currency: "USD", timezone: "Africa/Mogadishu" },
    });
    companyId = company.id;
    const owner = (email: string, name: string) => prisma.user.create({ data: { email, password: "x", name, role: "PROPERTY_OWNER", companyId } });
    ownerA = (await owner("a@test.local", "Owner A")).id;
    ownerB = (await owner("b@test.local", "Owner B")).id;
    unitId = (await prisma.unit.create({ data: { companyId, unitNumber: "101", floorNumber: 1 } })).id;
  });
  afterAll(async () => {
    await prisma?.$disconnect();
    await mongo?.db(DB).dropDatabase();
    await mongo?.close();
    fs.rmSync(logDir, { recursive: true, force: true });
  });

  it("is wired to core's Ownership writes by importing the service", () => {
    expect(registeredOwnershipObservers()).toContain(MANDATE_OBSERVER);
  });

  it("creates the partial unique index (one active Mandate per Unit)", async () => {
    expect(await ensureOneActiveMandateIndex(prisma)).toBe("CREATED");
    expect(await ensureOneActiveMandateIndex(prisma)).toBe("EXISTS");
    expect(await listIndexNames(prisma)).toContain(ONE_ACTIVE_MANDATE_INDEX.name);
  });

  it("opens a RECORDED Mandate for the first Owner, and the fee terms hang under it", async () => {
    await prisma.$transaction((tx) => openOwnership(tx, { unitId, companyId, ownerId: ownerA, startDate: d("2023-12-01") }));
    const mandates = await prisma.managementMandate.findMany({ where: { unitId } });
    expect(mandates.map((m) => [m.representativeOwnerUserId, m.isActive, m.origin, m.feesAreAssumed, m.periodApportionment])).toEqual([[ownerA, true, "RECORDED", false, "WHOLE_PERIOD"]]);
    const row = await createFeeSettingsUnderMandate(prisma, { companyId, unitId, serviceFeeType: "PERCENTAGE", serviceFeeValue: 10, additionalFees: [] });
    expect(row.mandateId).toBe(mandates[0].id);
    feeRowId = row.id;
    feeRowUpdatedAt = row.updatedAt;
    expect((await feeSettingsForUnit(prisma, unitId, companyId))?.id).toBe(feeRowId);
  });

  it("closes the Mandate and opens the next on a change of Owner; the live fee row follows, the closed Mandate keeps the terms frozen (ADR-025)", async () => {
    await prisma.$transaction((tx) => openOwnership(tx, { unitId, companyId, ownerId: ownerB, startDate: d("2025-02-01") }));
    const mandates = await prisma.managementMandate.findMany({ where: { unitId }, orderBy: { startDate: "asc" } });
    expect(mandates.map((m) => [m.representativeOwnerUserId, m.isActive, m.endDate?.toISOString() ?? null, m.feesAreAssumed])).toEqual([
      [ownerA, false, d("2025-02-01").toISOString(), false],
      [ownerB, true, null, false],
    ]);
    const live = await feeSettingsForUnit(prisma, unitId, companyId);
    expect(live?.id).toBe(feeRowId);
    expect(live?.mandateId).toBe(mandates[1].id);
    expect(live?.updatedAt.toISOString()).toBe(feeRowUpdatedAt.toISOString());
    expect(await prisma.unitFeeSettings.count({ where: { unitId } })).toBe(1);
    expect(mandates[0].closedFeeTerms).toEqual({ serviceFeeType: "PERCENTAGE", serviceFeeValue: 10, additionalFees: [] });
    expect(mandates[1].closedFeeTerms).toBeNull();
  });

  it("rejects a second active Mandate on the Unit, and accepts a closed one", async () => {
    const data = { companyId, unitId, startDate: d("2025-03-01"), origin: "RECORDED" as const };
    await expect(prisma.managementMandate.create({ data: { ...data, isActive: true } })).rejects.toThrow(/Unique constraint|E11000|duplicate key/i);
    const closed = await prisma.managementMandate.create({ data: { ...data, isActive: false, endDate: d("2025-03-02") } });
    await prisma.managementMandate.delete({ where: { id: closed.id } });
    expect(await prisma.managementMandate.count({ where: { unitId, isActive: true, isDeleted: false } })).toBe(1);
  });

  it("applies the Mandate's period apportionment through core's ownersForPeriod; PRO_RATA exists, nothing sets it", async () => {
    const february = { start: d("2025-02-01"), end: d("2025-02-28") };
    const whole = await rentPeriodOwners(prisma, { unitId, companyId, period: february });
    const personB = (await prisma.person.findFirstOrThrow({ where: { userId: ownerB } })).id;
    expect(whole.mode).toBe("WHOLE_PERIOD");
    expect(whole.owners.map((o) => [o.personId, o.weight / whole.denominator])).toEqual([[personB, 1]]);
    expect(await unitsWithProRataMandate(prisma, companyId)).toEqual([]);
    // Flip the setting by hand (no screen or seed does): the other path is taken, by the same function.
    await prisma.managementMandate.updateMany({ where: { unitId, isActive: true }, data: { periodApportionment: "PRO_RATA" } });
    const january = { start: d("2025-01-01"), end: d("2025-01-31") };
    const personA = (await prisma.person.findFirstOrThrow({ where: { userId: ownerA } })).id;
    const proRata = await rentPeriodOwners(prisma, { unitId, companyId, period: january });
    expect(proRata.mode).toBe("PRO_RATA");
    expect(proRata.owners.map((o) => [o.personId, o.days])).toEqual([[personA, 31]]);
    expect(await unitsWithProRataMandate(prisma, companyId)).toEqual([unitId]);
    await prisma.managementMandate.updateMany({ where: { unitId, isActive: true }, data: { periodApportionment: "WHOLE_PERIOD" } });
  });

  it("charges nothing on a soft-deleted fee row, which stays as history under its Mandate (ADR-040 H6)", async () => {
    await prisma.unitFeeSettings.update({ where: { id: feeRowId }, data: { isDeleted: true } });
    expect(await feeSettingsForUnit(prisma, unitId, companyId)).toBeNull();
    const row = await prisma.unitFeeSettings.findUniqueOrThrow({ where: { id: feeRowId } });
    expect(row.mandateId).not.toBeNull();
    await prisma.unitFeeSettings.update({ where: { id: feeRowId }, data: { isDeleted: false } });
  });

  it("backfills a Unit that has no Mandates yet (BACKFILL per past period, BACKFILL_ASSUMED for the Company), then the down removes it all", async () => {
    // A second Unit written as the pre-step-8 data stood: two Ownership rows and one fee row, no Mandate.
    const unit2 = (await prisma.unit.create({ data: { companyId, unitNumber: "102", floorNumber: 1 } })).id;
    await prisma.lease.create({ data: { companyId, unitId: unit2, startDate: d("2024-06-01"), rentAmount: 100 } });
    await prisma.ownership.create({ data: { companyId, unitId: unit2, ownerId: ownerA, startDate: d("2024-09-01"), endDate: d("2025-01-01"), isActive: false, ownerShare: 10_000 } });
    await prisma.ownership.create({ data: { companyId, unitId: unit2, ownerId: ownerB, startDate: d("2025-01-01"), isActive: true, ownerShare: 10_000 } });
    const fee2 = await prisma.unitFeeSettings.create({ data: { companyId, unitId: unit2, serviceFeeType: "FIXED", serviceFeeValue: 25, additionalFees: [] } });
    const eventsBefore = await prisma.unitEvent.count();

    const report = await mandateStepUp(prisma, { dryRun: false, log: (m) => log.push(m), logDir });
    expect(report.problems).toEqual([]);
    const m2 = await prisma.managementMandate.findMany({ where: { unitId: unit2 }, orderBy: { startDate: "asc" } });
    expect(m2.map((m) => [m.ownershipId === null ? "company" : m.representativeOwnerUserId, m.isActive, m.origin, m.feesAreAssumed])).toEqual([
      ["company", false, "BACKFILL_ASSUMED", true],
      [ownerA, false, "BACKFILL", true],
      [ownerB, true, "BACKFILL", false],
    ]);
    const live2 = await feeSettingsForUnit(prisma, unit2, companyId);
    expect(live2?.id).toBe(fee2.id);
    expect(live2?.updatedAt.toISOString()).toBe(fee2.updatedAt.toISOString());
    expect(await prisma.unitFeeSettings.count({ where: { unitId: unit2 } })).toBe(1);
    expect(m2.map((m) => m.closedFeeTerms)).toEqual([null, { serviceFeeType: "FIXED", serviceFeeValue: 25, additionalFees: [] }, null]);
    expect(report.unitEvents.after).toBe(eventsBefore);
    // Unit 1 was already in line: the backfill touched only unit 2.
    expect(report.origin.RECORDED.live).toBe(2);
    expect(report.feesAreAssumed.true.live).toBe(2);

    const again = await mandateStepUp(prisma, { dryRun: false, log: (m) => log.push(m), logDir });
    expect(again.planned).toEqual({ created: 0, changed: 0, closedNow: 0 });

    const down = await mandateStepDown(prisma, { dryRun: false, log: (m) => log.push(m) });
    expect(down.mandates).toBe(5);
    expect(await prisma.managementMandate.count()).toBe(0);
    expect(await prisma.unitFeeSettings.count({ where: { mandateId: { not: null } } })).toBe(0);
    expect(await prisma.unitFeeSettings.count()).toBe(2);
    expect(await listIndexNames(prisma)).not.toContain(ONE_ACTIVE_MANDATE_INDEX.name);
  });
});
