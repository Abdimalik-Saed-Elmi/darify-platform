import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoClient } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { changeOwnership, openOwnership } from "@/areas/core/ownership.service";
import { registeredOwnershipObservers, registerOwnershipObserver, unregisterOwnershipObserver } from "@/areas/core/ownership-observers";
import { mandateStepDown } from "../../../../scripts/phase0-step8-mandate-down";
import { mandateStepUp } from "../../../../scripts/phase0-step8-mandate-up";
import { ensureOneActiveMandateIndex, listIndexNames, ONE_ACTIVE_MANDATE_INDEX } from "./mandate-index";
import {
  createFeeSettingsUnderMandate,
  feeSettingsForUnit,
  FeeTermsStrandedError,
  MANDATE_OBSERVER,
  OneActiveMandateError,
  syncMandatesForUnit,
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
    expect(await unitsWithProRataMandate(prisma, companyId, d("2025-02-01"))).toEqual([]);
    // Flip the setting by hand (no screen or seed does): the other path is taken, by the same function.
    await prisma.managementMandate.updateMany({ where: { unitId, isActive: true }, data: { periodApportionment: "PRO_RATA" } });
    const january = { start: d("2025-01-01"), end: d("2025-01-31") };
    const personA = (await prisma.person.findFirstOrThrow({ where: { userId: ownerA } })).id;
    const proRata = await rentPeriodOwners(prisma, { unitId, companyId, period: january });
    expect(proRata.mode).toBe("PRO_RATA");
    expect(proRata.owners.map((o) => [o.personId, o.days])).toEqual([[personA, 31]]);
    expect(await unitsWithProRataMandate(prisma, companyId, d("2025-03-01"))).toEqual([unitId]);
    // The guard asks the Mandate that held the period's first day: A's (closed, WHOLE_PERIOD) held January.
    expect(await unitsWithProRataMandate(prisma, companyId, d("2025-01-01"))).toEqual([]);
    await prisma.managementMandate.updateMany({ where: { unitId, isActive: true }, data: { periodApportionment: "WHOLE_PERIOD" } });
  });

  it("charges nothing on a soft-deleted fee row, which stays as history under its Mandate (ADR-040 H6)", async () => {
    await prisma.unitFeeSettings.update({ where: { id: feeRowId }, data: { isDeleted: true } });
    expect(await feeSettingsForUnit(prisma, unitId, companyId)).toBeNull();
    const row = await prisma.unitFeeSettings.findUniqueOrThrow({ where: { id: feeRowId } });
    expect(row.mandateId).not.toBeNull();
    await prisma.unitFeeSettings.update({ where: { id: feeRowId }, data: { isDeleted: false } });
  });

  it("D1: refuses the fee while a live row is stranded on a closed Mandate, and the next sync recovers the row", async () => {
    // The state an interrupted sync left behind (ledger probe P4): A's Mandate closed, the live row still on it.
    const u = (await prisma.unit.create({ data: { companyId, unitNumber: "103", floorNumber: 1 } })).id;
    const a = await prisma.$transaction((tx) => openOwnership(tx, { unitId: u, companyId, ownerId: ownerA, startDate: d("2025-01-01") }));
    const row = await createFeeSettingsUnderMandate(prisma, { companyId, unitId: u, serviceFeeType: "PERCENTAGE", serviceFeeValue: 10, additionalFees: [] });
    await prisma.managementMandate.updateMany({ where: { unitId: u, isActive: true }, data: { isActive: false, endDate: d("2025-05-01") } });
    await prisma.ownership.update({ where: { id: a.id }, data: { isActive: false, isDeleted: true, endDate: d("2025-05-01") } });
    // No open Mandate, a live row on a closed one: the fee is refused, not 0 (before D1: null, so fee 0).
    await expect(feeSettingsForUnit(prisma, u, companyId)).rejects.toBeInstanceOf(FeeTermsStrandedError);
    // The next Owner's sync recovers the row onto the open Mandate (before D1: it stayed stranded for good).
    await prisma.$transaction((tx) => openOwnership(tx, { unitId: u, companyId, ownerId: ownerB, startDate: d("2025-06-01") }));
    const live = await feeSettingsForUnit(prisma, u, companyId);
    expect(live?.id).toBe(row.id);
    expect(live?.updatedAt.toISOString()).toBe(row.updatedAt.toISOString());
    expect(await prisma.unitFeeSettings.count({ where: { unitId: u } })).toBe(1);
    // A sync alone (no new Owner) also recovers a row stranded on a closed Mandate while another is open.
    const open = (await prisma.managementMandate.findFirstOrThrow({ where: { unitId: u, isActive: true } })).id;
    const closed = (await prisma.managementMandate.findFirstOrThrow({ where: { unitId: u, isActive: false } })).id;
    await prisma.unitFeeSettings.update({ where: { id: row.id }, data: { mandateId: closed, updatedAt: row.updatedAt } });
    await expect(feeSettingsForUnit(prisma, u, companyId)).rejects.toBeInstanceOf(FeeTermsStrandedError);
    const r = await syncMandatesForUnit(prisma, { unitId: u, companyId, origin: "RECORDED" });
    expect(r.feeRowsMoved).toBe(1);
    expect((await feeSettingsForUnit(prisma, u, companyId))?.mandateId).toBe(open);
  });

  it("D1: a change of Ownership whose Mandate sync is refused is all-or-nothing inside the transaction the routes now open", async () => {
    const u = (await prisma.unit.create({ data: { companyId, unitNumber: "104", floorNumber: 1 } })).id;
    const a = await prisma.$transaction((tx) => openOwnership(tx, { unitId: u, companyId, ownerId: ownerA, startDate: d("2025-01-01") }));
    const eventsBefore = await prisma.unitEvent.count({ where: { unitId: u } });
    registerOwnershipObserver("test.refuse", async () => {
      throw new Error("refused by a later observer");
    });
    try {
      // What the four admin routes do since D1: the Ownership write, its history and the Mandate sync in one transaction.
      await expect(prisma.$transaction((tx) => changeOwnership(tx, a.id, { isActive: false, isDeleted: true, endDate: d("2025-05-01") }))).rejects.toThrow(/refused/);
    } finally {
      unregisterOwnershipObserver("test.refuse");
    }
    const after = await prisma.ownership.findUniqueOrThrow({ where: { id: a.id } });
    expect([after.isActive, after.isDeleted, after.endDate]).toEqual([true, false, null]);
    expect(await prisma.unitEvent.count({ where: { unitId: u } })).toBe(eventsBefore);
    expect(await prisma.managementMandate.count({ where: { unitId: u, isActive: true } })).toBe(1);
  });

  it("D2: making an old Ownership active again beside the active one is refused as a 409 and nothing is saved (ledger probe P5)", async () => {
    const u = (await prisma.unit.create({ data: { companyId, unitNumber: "105", floorNumber: 1 } })).id;
    const a = await prisma.$transaction((tx) => openOwnership(tx, { unitId: u, companyId, ownerId: ownerA, startDate: d("2024-01-01") }));
    await prisma.$transaction((tx) => openOwnership(tx, { unitId: u, companyId, ownerId: ownerB, startDate: d("2025-01-01") }));
    const eventsBefore = await prisma.unitEvent.count({ where: { unitId: u } });
    // PUT /ownerships/:id { isActive: true } on A, as the route now runs it.
    const refusal = await prisma.$transaction((tx) => changeOwnership(tx, a.id, { isActive: true })).catch((e) => e);
    expect(refusal).toBeInstanceOf(OneActiveMandateError);
    expect(refusal.statusCode).toBe(409);
    const after = await prisma.ownership.findUniqueOrThrow({ where: { id: a.id } });
    expect(after.isActive).toBe(false);
    expect(await prisma.unitEvent.count({ where: { unitId: u } })).toBe(eventsBefore);
    expect(await prisma.managementMandate.count({ where: { unitId: u, isActive: true } })).toBe(1);
  });

  it("D5: a change of Owner carries periodApportionment to the next Mandate (ledger probe P9)", async () => {
    const u = (await prisma.unit.create({ data: { companyId, unitNumber: "106", floorNumber: 1 } })).id;
    await prisma.$transaction((tx) => openOwnership(tx, { unitId: u, companyId, ownerId: ownerA, startDate: d("2025-01-01") }));
    await prisma.managementMandate.updateMany({ where: { unitId: u, isActive: true }, data: { periodApportionment: "PRO_RATA" } });
    await prisma.$transaction((tx) => openOwnership(tx, { unitId: u, companyId, ownerId: ownerB, startDate: d("2025-02-10") }));
    const m = await prisma.managementMandate.findMany({ where: { unitId: u }, orderBy: { startDate: "asc" } });
    expect(m.map((x) => [x.representativeOwnerUserId, x.isActive, x.periodApportionment])).toEqual([
      [ownerA, false, "PRO_RATA"],
      [ownerB, true, "PRO_RATA"],
    ]);
    // The Management Charge guard reads the Mandate that held the period's first day: A's for January and February.
    expect(await unitsWithProRataMandate(prisma, companyId, d("2025-02-01"), [u])).toEqual([u]);
    expect(await unitsWithProRataMandate(prisma, companyId, d("2024-12-01"), [u])).toEqual([]);
  });

  it("D6: a Unit the index refuses at backfill (two active Ownerships) is left exactly as it was, and reported (ledger probe BF.b2)", async () => {
    const u = (await prisma.unit.create({ data: { companyId, unitNumber: "107", floorNumber: 1 } })).id;
    await prisma.ownership.create({ data: { companyId, unitId: u, ownerId: ownerA, startDate: d("2024-01-01"), isActive: true, ownerShare: 10_000 } });
    await prisma.ownership.create({ data: { companyId, unitId: u, ownerId: ownerB, startDate: d("2024-06-01"), isActive: true, ownerShare: 10_000 } });
    const row = await prisma.unitFeeSettings.create({ data: { companyId, unitId: u, serviceFeeType: "PERCENTAGE", serviceFeeValue: 10, additionalFees: [] } });
    const report = await mandateStepUp(prisma, { dryRun: false, log: (m) => log.push(m), logDir });
    expect(report.problems.some((p) => p.includes(u))).toBe(true);
    expect(await prisma.managementMandate.count({ where: { unitId: u } })).toBe(0);
    expect((await prisma.unitFeeSettings.findUniqueOrThrow({ where: { id: row.id } })).mandateId).toBeNull();
    // The data fix: end one Ownership. The backfill test that follows runs the up script again and takes the Unit
    // (one closed BACKFILL Mandate with assumed fees, one open), so its totals include it.
    await prisma.ownership.updateMany({ where: { unitId: u, ownerId: ownerA }, data: { isActive: false, endDate: d("2024-06-01") } });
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
    // Units 1, 103 and 104 were already in line: the backfill touched only unit 2 (103's first Mandate mirrors a deleted Ownership, so it counts as deleted).
    // (103 also has a closed RECORDED Company Mandate over the span its deleted Ownership left uncovered: D3 keeps a span once recorded.)
    expect(report.origin.RECORDED.live).toBe(2 + 2 + 1 + 2 + 2);
    expect(report.origin.RECORDED.deleted).toBe(1);
    expect(report.feesAreAssumed.true.live).toBe(2 + 1); // unit 2's two, unit 107's closed A

    const again = await mandateStepUp(prisma, { dryRun: false, log: (m) => log.push(m), logDir });
    expect(again.planned).toEqual({ created: 0, changed: 0, closedNow: 0 });

    const down = await mandateStepDown(prisma, { dryRun: false, log: (m) => log.push(m) });
    expect(down.mandates).toBe(15); // unit 1: 2, unit 2: 3, unit 103: 3, unit 104: 1, unit 105: 2, unit 106: 2, unit 107: 2
    expect(await prisma.managementMandate.count()).toBe(0);
    expect(await prisma.unitFeeSettings.count({ where: { mandateId: { not: null } } })).toBe(0);
    expect(await prisma.unitFeeSettings.count()).toBe(4);
    expect(await listIndexNames(prisma)).not.toContain(ONE_ACTIVE_MANDATE_INDEX.name);
  });
});
