import { describe, expect, it, vi } from "vitest";

/**
 * M14 (Brief 14 H ledger review 2, G4): a bulk rent run's Invoice and its Utility Charges are one
 * transaction. FakePrisma with the schema, through the real service; invented names. The real
 * mongod cases (two concurrent runs, the partial unique index) are bulk-invoice-m14.mongo.test.ts.
 */
type Tx = Record<string | symbol, unknown>;
const holder = vi.hoisted(() => ({
  db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> },
  /** Wraps the transaction client of the next $transaction(fn) calls, to inject a failure. */
  wrapTx: null as null | ((tx: Tx) => Tx),
}));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, prop) => {
        const value = holder.db.asGlobalClient[prop];
        if (prop !== "$transaction" || !holder.wrapTx) return value;
        const wrap = holder.wrapTx;
        return (work: unknown) =>
          typeof work === "function"
            ? (value as (fn: (tx: Tx) => unknown) => unknown)((tx) => (work as (tx: Tx) => unknown)(wrap(tx)))
            : (value as (w: unknown) => unknown)(work);
      },
    },
  ),
}));
vi.mock("@/services/financial/rent-postings.service", () => ({
  syncInvoiceBooksNow: async () => undefined,
  syncInvoiceBooks: async () => undefined,
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { bulkGenerateInvoices } from "./bulk-invoice-generate.service";

const C = "67d9361000000000000000c1";
const INDEX = "UtilityCharge_companyId_unitId_type_periodStart_key";
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const idOf = (doc: Record<string, unknown>) => doc.id as string;

/** One flat in a Building, leased at 100 a month, with a company-wide in-house Water provider at 1.5 per m³. */
function world() {
  const db = new FakePrisma({ schema: true });
  holder.db = db as unknown as typeof holder.db;
  holder.wrapTx = null;
  db.seed("company", { id: C, name: "Hamar Homes (invented)", currency: "USD", timezone: "Africa/Mogadishu", country: "Somalia", maxBuildings: 5 });
  const building = db.seed("building", { companyId: C, name: "Waberi Heights", isDeleted: false, isActive: true });
  const unit = db.seed("unit", { companyId: C, buildingId: building.id, propertyId: null, unitNumber: "101", floorNumber: 1, isDeleted: false, status: "OCCUPIED", monthlyRent: 100 });
  const tenant = db.seed("tenant", { companyId: C, displayName: "Asha Flat", isDeleted: false, isActive: true });
  const lease = db.seed("lease", {
    companyId: C, unitId: idOf(unit), status: "ACTIVE", occupantType: "TENANT", startDate: day(2025, 1, 1), endDate: null, rentAmount: 100,
    paymentFrequency: "MONTHLY", billingPeriodMonths: 1, securityDeposit: 0, currency: "USD", isDeleted: false, isArchived: false,
  });
  db.seed("leaseTenant", { leaseId: idOf(lease), tenantId: idOf(tenant), role: "PRIMARY", isActive: true, isDeleted: false });
  db.seed("utilityCompany", {
    name: "Jubba Water (invented)", type: "WATER", phone: "+252610000000", unitLabel: "m³", isOwnCompanyUtility: true, ratePerUnit: 1.5,
    fixedAmount: null, assignedBuildingIds: [], parentCompanyId: C, isActive: true, isDeleted: false, createdAt: day(2024, 1, 1),
  });
  return { db, unitId: idOf(unit), leaseId: idOf(lease) };
}

const march = (leaseId: string) =>
  bulkGenerateInvoices(C, day(2025, 3, 1), day(2025, 3, 31), [
    { leaseId, includeRent: true, includeBackRent: false, includeSecurityDeposit: false, utilities: [{ type: "WATER", currentReading: 10 }] },
  ], undefined, undefined, { utilitiesMonth: "2025-03" });

describe("M14: a bulk rent run writes its Invoice and Utility Charges in one transaction", () => {
  it("a throw between the Invoice and its charges writes nothing: no Invoice, no charge, no number taken; the re-run bills once", async () => {
    const { db, leaseId } = world();
    db.failOn.add("utilityCharge");
    await expect(march(leaseId)).rejects.toThrow(/utilityCharge\.create failed/);
    expect(db.all("invoice")).toEqual([]);
    expect(db.all("utilityCharge")).toEqual([]);
    // The counter may exist (it is created outside the transaction, at its floor), but no number was taken.
    expect(db.all("documentNumberCounter").map((c) => c.lastNumber)).toEqual(db.all("documentNumberCounter").map(() => 0));

    db.failOn.delete("utilityCharge");
    const again = await march(leaseId);
    expect(again.errors).toEqual([]);
    expect(again.createdCount).toBe(1);
    const invoices = db.all("invoice");
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({ totalAmount: 115, rentAmount: 100, waterAmount: 15, invoiceNumber: again.invoiceNumbers[0] });
    expect(again.invoiceNumbers[0]).toMatch(/0*1$/);
    const charges = db.all("utilityCharge");
    expect(charges).toHaveLength(1);
    expect(charges[0]).toMatchObject({ type: "WATER", amount: 15, invoiceId: invoices[0].id });
  });

  it("a re-run of the same period bills nothing twice: the rent is skipped and the utility is the overlap refusal", async () => {
    const { db, leaseId } = world();
    expect((await march(leaseId)).createdCount).toBe(1);
    const again = await march(leaseId);
    expect(again.createdCount).toBe(0);
    expect(again.errors).toEqual([{ leaseId, message: "This unit already has a water charge for that period" }]);
    expect(db.all("invoice")).toHaveLength(1);
    expect(db.all("utilityCharge")).toHaveLength(1);
  });

  it("a concurrent run's charge refused by the partial unique index (P2002) is answered as the overlap refusal, and its Invoice is rolled back", async () => {
    const { db, unitId, leaseId } = world();
    // The other run commits its charge for the same Unit, type and period after this run's overlap
    // check passed; this run's charge insert then meets the index.
    holder.wrapTx = (tx) =>
      new Proxy(tx, {
        get: (t, prop) =>
          prop !== "utilityCharge"
            ? t[prop]
            : new Proxy(t.utilityCharge as Record<string | symbol, unknown>, {
                get: (d, p) =>
                  p !== "create"
                    ? d[p]
                    : async (args: { data: Record<string, unknown> }) => {
                        db.seed("utilityCharge", { ...args.data, invoiceId: null, isDeleted: false });
                        throw Object.assign(new Error(`Unique constraint failed on the constraint: \`${INDEX}\``), { code: "P2002", meta: { target: INDEX } });
                      },
              }),
      });
    const result = await march(leaseId);
    expect(result.createdCount).toBe(0);
    expect(result.errors).toEqual([{ leaseId, message: "This unit already has a water charge for that period" }]);
    expect(db.all("invoice")).toEqual([]);
    expect(db.all("utilityCharge")).toEqual([expect.objectContaining({ unitId, type: "WATER", invoiceId: null })]);
  });
});
