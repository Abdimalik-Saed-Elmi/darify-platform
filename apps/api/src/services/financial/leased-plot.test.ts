import { describe, expect, it, vi } from "vitest";

/**
 * Round 10 H1, ledger review F1-F3: a Company with a leased Plot (a Unit with no Building,
 * ADR-028). The golden-master seed has none, so these are the only runs over such a Unit. Each
 * path used to throw on `building!`, or lose the Plot's money from a by-Building row.
 * FakePrisma with the schema, through the real services; invented names.
 */
const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));
vi.mock("@/services/financial/rent-postings.service", () => ({ syncInvoiceBooksNow: async () => undefined }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { bulkGenerateInvoices, getBulkInvoicePreview } from "./bulk-invoice-generate.service";
import { tenantReceivableByTenant } from "@/services/books/books-subledgers.service";
import { getOccupancySnapshot } from "@/services/report/occupancy.service";
import { getRentCollection } from "@/services/report/rent-collection.service";
import { prepareUtilityCharge } from "@/services/utility/utility-charge.service";
import { listUtilityChargeUnits } from "@/business/pm/utility-charges/infrastructure/utility-charge-handlers";
import type { Request, Response } from "express";

const C = "67d9361000000000000000c1";
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const idOf = (doc: Record<string, unknown>) => doc.id as string;

function world() {
  const db = new FakePrisma({ schema: true });
  holder.db = db as unknown as typeof holder.db;
  db.seed("company", { id: C, name: "Hamar Homes (invented)", currency: "USD", timezone: "Africa/Mogadishu", country: "Somalia", maxBuildings: 5 });
  const building = db.seed("building", { companyId: C, name: "Waberi Heights", isDeleted: false, isActive: true });
  const property = db.seed("property", { companyId: C, name: "Jubba Plots", isDeleted: false });
  const flat = db.seed("unit", { companyId: C, buildingId: building.id, propertyId: null, unitNumber: "101", floorNumber: 1, isDeleted: false, status: "OCCUPIED", monthlyRent: 100 });
  const plot = db.seed("unit", { companyId: C, buildingId: null, propertyId: property.id, unitNumber: "P-7", floorNumber: 0, isDeleted: false, status: "OCCUPIED", monthlyRent: 200 });
  const t1 = db.seed("tenant", { companyId: C, displayName: "Asha Flat", isDeleted: false, isActive: true });
  const t2 = db.seed("tenant", { companyId: C, displayName: "Bashir Plot", isDeleted: false, isActive: true });
  const lease = (unitId: string, tenantId: string, rentAmount: number) => {
    const l = db.seed("lease", {
      companyId: C, unitId, status: "ACTIVE", occupantType: "TENANT", startDate: day(2025, 1, 1), endDate: null, rentAmount,
      paymentFrequency: "MONTHLY", billingPeriodMonths: 1, securityDeposit: 0, currency: "USD", isDeleted: false, isArchived: false,
    });
    db.seed("leaseTenant", { leaseId: idOf(l), tenantId, role: "PRIMARY", isActive: true, isDeleted: false });
    db.seed("rentSchedule", { companyId: C, leaseId: idOf(l), periodStartDate: day(2025, 2, 1), periodEndDate: day(2025, 2, 28), dueDate: day(2025, 2, 5), expectedAmount: rentAmount, paidAmount: 0, status: "PENDING", isDeleted: false });
    return l;
  };
  const flatLease = lease(idOf(flat), idOf(t1), 100);
  const plotLease = lease(idOf(plot), idOf(t2), 200);
  // The Plot's February rent is invoiced and unpaid: an open receivable on a Unit with no Building.
  db.seed("invoice", {
    companyId: C, tenantId: t2.id, unitId: plot.id, buildingId: null, leaseId: idOf(plotLease), invoiceNumber: "INV-25-00001",
    totalAmount: 200, rentAmount: 200, paidAmount: 0, balance: 200, status: "PENDING", includesSecurityDeposit: false,
    isUtilityOnly: false, rentPeriod: "MONTHLY", dueDate: day(2025, 2, 5), invoiceDate: day(2025, 2, 1),
    periodStartDate: day(2025, 2, 1), periodEndDate: day(2025, 2, 28), isDeleted: false,
  });
  return { db, buildingId: idOf(building), flatId: idOf(flat), plotId: idOf(plot), tenantId: idOf(t2), flatLeaseId: idOf(flatLease), plotLeaseId: idOf(plotLease) };
}

/**
 * The world plus two in-house providers: Water company-wide (no assigned Buildings), and
 * Electricity assigned to the Building only. The Plot is billed Water and never Electricity.
 */
function worldWithProviders() {
  const w = world();
  const provider = (name: string, type: string, ratePerUnit: number, unitLabel: string, assignedBuildingIds: string[]) =>
    idOf(w.db.seed("utilityCompany", {
      name, type, phone: "+252610000000", unitLabel, isOwnCompanyUtility: true, ratePerUnit, fixedAmount: null,
      assignedBuildingIds, parentCompanyId: C, isActive: true, isDeleted: false, createdAt: day(2024, 1, 1),
    }));
  const waterId = provider("Jubba Water (invented)", "WATER", 1.5, "m³", []);
  const electricityId = provider("Waberi Power (invented)", "ELECTRICITY", 0.4, "kWh", [w.buildingId]);
  return { ...w, waterId, electricityId };
}

function callController(handler: (req: Request, res: Response) => unknown, query: Record<string, string> = {}) {
  let status = 200;
  let body: unknown;
  const res = {
    status(c: number) { status = c; return res; },
    json(b: unknown) { body = b; return res; },
  };
  const req = { params: {}, query, body: {}, user: { id: "a1", companyId: C, role: "ADMIN" }, headers: {}, get: () => undefined };
  return Promise.resolve(handler(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body }));
}

describe("a leased Plot (a Unit with no Building) in the rent run and the reports", () => {
  it("bulk preview: both leases are listed; the Plot has building null, named after the Building, and does not throw", async () => {
    const { plotLeaseId, flatLeaseId } = world();
    const preview = await getBulkInvoicePreview(C, day(2025, 3, 1), day(2025, 3, 31));
    expect(preview.rows.map((r) => r.leaseId)).toEqual([flatLeaseId, plotLeaseId]);
    expect(preview.rows[1].unit).toMatchObject({ unitNumber: "P-7", building: null });
    expect(preview.rows[1].utilities).toEqual({});
  });

  it("bulk generate: the Plot's March rent is invoiced with buildingId null", async () => {
    const { db, plotLeaseId, plotId } = world();
    const result = await bulkGenerateInvoices(C, day(2025, 3, 1), day(2025, 3, 31), [
      { leaseId: plotLeaseId, includeRent: true, includeBackRent: false, includeSecurityDeposit: false },
    ]);
    expect(result.errors).toEqual([]);
    expect(result.createdCount).toBe(1);
    const created = db.all("invoice").filter((i) => i.unitId === plotId && i.invoiceNumber !== "INV-25-00001");
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ buildingId: null, totalAmount: 200, rentAmount: 200 });
  });

  it("tenant receivables: the Plot's open invoice is a row whose unit has no building", async () => {
    const { db, tenantId } = world();
    registerBooksModulePorts();
    const rows = await tenantReceivableByTenant(db.asGlobalClient as unknown as Parameters<typeof tenantReceivableByTenant>[0], C, day(2025, 3, 15));
    const row = rows.find((r) => r.tenantId === tenantId);
    expect(row).toBeDefined();
    expect(row!.owed.total).toBe(200);
    expect(row!.units).toEqual([expect.objectContaining({ label: "Unit P-7", buildingId: null, building: null })]);
  });

  it("occupancy snapshot: the Plot is a row of its own, named by its Property, and the rows sum to the totals", async () => {
    const { buildingId } = world();
    const snap = await getOccupancySnapshot({ companyId: C });
    expect(snap.totals).toEqual({ total: 2, occupied: 2, vacant: 0, occupancyRate: 1 });
    expect(snap.buildings).toEqual([
      expect.objectContaining({ buildingId, buildingName: "Waberi Heights", total: 1, occupied: 1 }),
      expect.objectContaining({ buildingId: null, buildingName: "Jubba Plots", total: 1, occupied: 1, vacant: 0 }),
    ]);
  });

  it("rent collection: the by-Building rows include the Plot's Property and sum to the total (F3)", async () => {
    const { buildingId } = world();
    const r = await getRentCollection({ companyId: C }, { from: day(2025, 2, 1), to: day(2025, 2, 28) }, "monthly");
    expect(r.totals.expected).toBe(300);
    const sum = r.byBuilding.reduce((s, b) => s + b.expected, 0);
    expect(sum).toBe(300);
    expect(r.byBuilding).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ buildingId, buildingName: "Waberi Heights", expected: 100 }),
        expect.objectContaining({ buildingId: null, buildingName: "Jubba Plots", expected: 200 }),
      ]),
    );
  });
});

describe("a leased Plot's utility rates: the screens show what billing charges (R10-R15 (a))", () => {
  it("billing: a company-wide provider serves the Plot; a provider assigned to a Building does not", async () => {
    const { plotId, waterId } = worldWithProviders();
    const water = await prepareUtilityCharge({
      companyId: C, unitId: plotId, type: "WATER", periodStart: day(2025, 3, 1), periodEnd: day(2025, 3, 31), currentReading: 10,
    });
    expect(water).toMatchObject({ utilityCompanyId: waterId, amount: 15 });
    await expect(
      prepareUtilityCharge({ companyId: C, unitId: plotId, type: "ELECTRICITY", periodStart: day(2025, 3, 1), periodEnd: day(2025, 3, 31), currentReading: 10 }),
    ).rejects.toThrow(/No in-house electricity provider/);
  });

  it("bulk preview: the Plot shows the company-wide Water rate and no Electricity; the flat shows both", async () => {
    const { flatLeaseId, plotLeaseId } = worldWithProviders();
    const preview = await getBulkInvoicePreview(C, day(2025, 3, 1), day(2025, 3, 31));
    const flat = preview.rows.find((r) => r.leaseId === flatLeaseId)!;
    const plot = preview.rows.find((r) => r.leaseId === plotLeaseId)!;
    expect(Object.keys(flat.utilities).sort()).toEqual(["ELECTRICITY", "WATER"]);
    expect(Object.keys(plot.utilities)).toEqual(["WATER"]);
    expect(plot.utilities.WATER).toMatchObject({ ratePerUnit: 1.5, unitLabel: "m³" });
  });

  it("bulk generate: the Plot's Water, as the preview offered it, is billed on its invoice", async () => {
    const { db, plotLeaseId, plotId, waterId } = worldWithProviders();
    const result = await bulkGenerateInvoices(C, day(2025, 3, 1), day(2025, 3, 31), [
      { leaseId: plotLeaseId, includeRent: true, includeBackRent: false, includeSecurityDeposit: false, utilities: [{ type: "WATER", currentReading: 10 }] },
    ]);
    expect(result.errors).toEqual([]);
    expect(result.createdCount).toBe(1);
    const charges = db.all("utilityCharge").filter((c) => c.unitId === plotId);
    expect(charges).toEqual([expect.objectContaining({ type: "WATER", utilityCompanyId: waterId, amount: 15 })]);
    expect(charges[0].invoiceId).toBeTruthy();
  });

  it("the utility unit list: the Plot's rates are the company-wide Water rate, the same as billing", async () => {
    const { plotId, flatId, waterId, electricityId } = worldWithProviders();
    const { status, body } = await callController(listUtilityChargeUnits);
    expect(status).toBe(200);
    const data = (body as { data: Array<{ unitId: string; building: unknown; rates: Record<string, { utilityCompanyId: string }> }> }).data;
    const plot = data.find((d) => d.unitId === plotId)!;
    const flat = data.find((d) => d.unitId === flatId)!;
    expect(plot.building).toBeNull();
    expect(Object.keys(plot.rates)).toEqual(["WATER"]);
    expect(plot.rates.WATER.utilityCompanyId).toBe(waterId);
    expect(flat.rates.ELECTRICITY.utilityCompanyId).toBe(electricityId);
    expect(flat.rates.WATER.utilityCompanyId).toBe(waterId);
  });
});
