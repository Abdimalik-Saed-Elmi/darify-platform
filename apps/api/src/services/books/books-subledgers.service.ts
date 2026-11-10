import type { Prisma } from "@prisma/client";
import { isOwnerLedgerCredit } from "@/services/owner-ledger-rules";
import { allocatePaymentsChronologically, emptyCharges, invoiceChargeAmounts, sumCharges, type ChargeAmounts } from "@/services/financial/charges";
import { toCents } from "./journal-rules";
import { invoiceOpenAtStart } from "./opening-balances-rules";
import { hrSubledger, shopSubledger, stockSubledger, utilitySubledger, type StockValuationForBooks } from "./ports/subledger-port";
import { paymentSupplierCollections } from "./supplier-utility-rules";
import { invoiceSupplierSharesFor } from "./supplier-utility.service";

/**
 * The records each Ledger Account must agree with (its subledger), read with
 * any Prisma client (or the test fake): Owner Ledger, Shop Accounts, the
 * Stock valuation, unpaid Invoices, Owner Invoices and Bulk Utility Bills,
 * outstanding Salary Advances. Used by the Opening Balances pre-fill and the
 * health check.
 *
 * Stock and Shop records are read by their own areas through the subledger
 * port (P2-1); the functions here keep their names so every caller is
 * unchanged.
 */

type Db = Prisma.TransactionClient;

const sumCents = (values: number[]) => values.reduce((s, v) => s + toCents(v), 0) / 100;

/** Each Owner's Owner Ledger balance (money held for them). */
export async function ownerLedgerBalances(db: Db, companyId: string, before?: Date): Promise<Map<string, number>> {
  const rows = await db.ownerLedgerTransaction.findMany({
    where: { companyId, isDeleted: false, ...(before ? { createdAt: { lt: before } } : {}) },
    select: { ownerId: true, type: true, amount: true },
  });
  const cents = new Map<string, number>();
  for (const r of rows) {
    const delta = (isOwnerLedgerCredit(r.type) ? 1 : -1) * toCents(r.amount);
    cents.set(r.ownerId, (cents.get(r.ownerId) ?? 0) + delta);
  }
  return new Map([...cents].map(([k, v]) => [k, v / 100]));
}

/** Each Tenant's Shop Account balance (owed on non-voided sales − payments), optionally for events before a date. Read by the shop area. */
export function shopAccountBalances(db: Db, companyId: string, before?: Date): Promise<Map<string, number>> {
  return shopSubledger().accountBalances(db, companyId, before);
}

/**
 * Stock value as of a date, item by item (the same rules as the Stock
 * valuation report). Items never opened are not opened here. Read by the
 * stock area.
 */
export function stockValuationAsOf(db: Db, companyId: string, asOf: Date): Promise<StockValuationForBooks> {
  return stockSubledger().valuationAsOf(db, companyId, asOf);
}

/** Σ balance of issued, not cancelled Invoices. */
export async function unpaidInvoicesTotal(db: Db, companyId: string): Promise<number> {
  const rows = await db.invoice.findMany({
    where: { companyId, isDeleted: false, status: { not: "CANCELLED" } },
    select: { balance: true },
  });
  return sumCents(rows.map((r) => r.balance ?? 0));
}

export type TenantBalances = {
  /** What Tenants still owe, by charge (Tenant Receivable's detail). */
  owed: ChargeAmounts & { total: number };
  /** Invoices with something still owed. */
  openInvoices: number;
  /** Security Deposits invoiced, received, and still to be paid. */
  deposits: { invoiced: number; received: number; notYetReceived: number };
};

const FAR_FUTURE = new Date(8.64e15);

/** Tenant Receivable split by charge, and Security Deposits received vs not yet received. */
export async function tenantBalances(db: Db, companyId: string): Promise<TenantBalances> {
  const invoices = await db.invoice.findMany({
    where: { companyId, isDeleted: false, status: { not: "CANCELLED" } },
  });
  const payments = await db.financialPayment.findMany({
    where: { companyId, isDeleted: false, status: { not: "REFUNDED" }, invoiceId: { in: invoices.map((i) => i.id) } },
  });
  const byInvoice = new Map<string, typeof payments>();
  for (const p of payments) if (p.invoiceId) byInvoice.set(p.invoiceId, [...(byInvoice.get(p.invoiceId) ?? []), p]);
  let owed = emptyCharges();
  let openInvoices = 0;
  let depositInvoiced = 0;
  for (const invoice of invoices) {
    const charges = invoiceChargeAmounts(invoice);
    const open = invoiceOpenAtStart({ charges, payments: byInvoice.get(invoice.id) ?? [], start: FAR_FUTURE });
    owed = sumCharges(owed, open.byCharge);
    if (open.total > 0) openInvoices += 1;
    depositInvoiced += toCents(charges.SECURITY_DEPOSIT);
  }
  const total = sumCents(Object.values(owed));
  const notYet = toCents(owed.SECURITY_DEPOSIT);
  return {
    owed: { ...owed, total },
    openInvoices,
    deposits: {
      invoiced: depositInvoiced / 100,
      received: Math.max(0, depositInvoiced - notYet) / 100,
      notYetReceived: notYet / 100,
    },
  };
}

export type SupplierUtilityBalance = {
  /** Share on Invoices not yet paid by Tenants (Uncollected Supplier Utility). */
  uncollected: number;
  /** Share collected from Tenants so far. */
  collected: number;
  /** Paid out to the Supplier (Supplier Payouts). */
  paidOut: number;
};

/**
 * Each Supplier's utility side, worked out from the records (not the books):
 * its share on every Invoice, what Tenants' Payments collected of it, and what
 * was paid out. Owed to the Supplier for utilities = collected − paid out.
 */
export async function supplierUtilityBalances(
  db: Db,
  companyId: string,
  /** Only what happened before this date (for the Opening Balances): Payments and payouts before it; Invoices dated before it (an earlier Payment on a later Invoice counts as collected, its share is held by that Invoice's own entry). */
  before?: Date,
): Promise<Map<string, SupplierUtilityBalance>> {
  const out = new Map<string, SupplierUtilityBalance>();
  const row = (id: string) => {
    const r = out.get(id) ?? { uncollected: 0, collected: 0, paidOut: 0 };
    out.set(id, r);
    return r;
  };
  const providers = (await utilitySubledger().providers(db, companyId)).filter((p) => p.supplierId !== null);
  if (providers.length) {
    const charges = await db.utilityCharge.findMany({
      where: { companyId, isDeleted: false, utilityCompanyId: { in: providers.map((p) => p.id) } },
      select: { invoiceId: true },
    });
    const invoiceIds = [...new Set(charges.map((c) => c.invoiceId).filter((x): x is string => !!x))];
    const invoices = invoiceIds.length
      ? (await db.invoice.findMany({ where: { companyId, id: { in: invoiceIds }, isDeleted: false } })).filter((i) => i.status !== "CANCELLED")
      : [];
    for (const inv of invoices) {
      const shares = await invoiceSupplierSharesFor(db, companyId, inv);
      if (!shares.length) continue;
      const charged = invoiceChargeAmounts(inv);
      const list = (
        await db.financialPayment.findMany({ where: { companyId, invoiceId: inv.id, isDeleted: false, status: { not: "REFUNDED" } } })
      ).sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
      const splits = allocatePaymentsChronologically(charged, list);
      let paid = emptyCharges();
      for (const p of list) {
        if (before && p.paidAt.getTime() >= before.getTime()) continue;
        paid = sumCharges(paid, splits.get(p.id) ?? emptyCharges());
      }
      const collected = paymentSupplierCollections({ shares, charges: charged, paidBefore: emptyCharges(), paidNow: paid });
      const issued = !before || inv.invoiceDate.getTime() < before.getTime();
      if (issued) for (const s of shares) row(s.supplierId).uncollected += toCents(s.amount);
      for (const c of collected) {
        row(c.supplierId).uncollected -= toCents(c.amount);
        row(c.supplierId).collected += toCents(c.amount);
      }
    }
  }
  const payouts = await stockSubledger().supplierPayouts(db, companyId, before);
  for (const p of payouts) row(p.supplierId).paidOut += toCents(p.amount);
  return new Map(
    [...out].map(([id, r]) => [id, { uncollected: r.uncollected / 100, collected: r.collected / 100, paidOut: r.paidOut / 100 }]),
  );
}

export type TenantReceivableRow = {
  tenantId: string;
  tenant: string;
  phone: string | null;
  units: { id: string; label: string; buildingId: string | null; building: string | null }[];
  owed: ChargeAmounts & { total: number };
  openInvoices: number;
  oldestDue: Date | null;
  daysOverdue: number;
  /** Owed by age of the Invoice's due date: not due yet / 1–30 / 31–60 / over 60 days. */
  aging: { current: number; d1_30: number; d31_60: number; d60plus: number };
};

const DAY = 86_400_000;

export type ReceivableAging = TenantReceivableRow["aging"];
export type ReceivableAgeBucket = keyof ReceivableAging;

/** Whole days an amount due on `dueDate` is late at `now` (0 or less: not due yet). */
export function daysLate(dueDate: Date, now: Date): number {
  return Math.floor((now.getTime() - dueDate.getTime()) / DAY);
}

/**
 * The ageing bucket of an amount `late` days late: not due yet / 1-30 / 31-60 /
 * over 60. Exported so every Module ages receivables the same way (brief 8 D:
 * assoc levy arrears reuse it).
 */
export function receivableAgeBucket(late: number): ReceivableAgeBucket {
  return late <= 0 ? "current" : late <= 30 ? "d1_30" : late <= 60 ? "d31_60" : "d60plus";
}

/**
 * Tenant Receivable Tenant by Tenant: what each one still owes, split by
 * charge (rent, Security Deposit, water, electricity, waste), with its Units,
 * open Invoices and how overdue it is. From the Invoices and Payments (the
 * same split the Invoices record), so Σ total = the account's balance.
 */
export async function tenantReceivableByTenant(db: Db, companyId: string, now = new Date()): Promise<TenantReceivableRow[]> {
  const invoices = await db.invoice.findMany({ where: { companyId, isDeleted: false, status: { not: "CANCELLED" } } });
  const payments = invoices.length
    ? await db.financialPayment.findMany({
        where: { companyId, isDeleted: false, status: { not: "REFUNDED" }, invoiceId: { in: invoices.map((i) => i.id) } },
      })
    : [];
  const byInvoice = new Map<string, typeof payments>();
  for (const p of payments) if (p.invoiceId) byInvoice.set(p.invoiceId, [...(byInvoice.get(p.invoiceId) ?? []), p]);

  const rows = new Map<string, TenantReceivableRow>();
  const unitIds = new Set<string>();
  for (const inv of invoices) {
    const open = invoiceOpenAtStart({ charges: invoiceChargeAmounts(inv), payments: byInvoice.get(inv.id) ?? [], start: FAR_FUTURE });
    if (open.total <= 0) continue;
    const r =
      rows.get(inv.tenantId) ??
      ({
        tenantId: inv.tenantId,
        tenant: "",
        phone: null,
        units: [],
        owed: { ...emptyCharges(), total: 0 },
        openInvoices: 0,
        oldestDue: null,
        daysOverdue: 0,
        aging: { current: 0, d1_30: 0, d31_60: 0, d60plus: 0 },
      } as TenantReceivableRow);
    const sum = sumCharges(r.owed, open.byCharge);
    r.owed = { ...sum, total: sumCents(Object.values(sum)) };
    r.openInvoices += 1;
    if (!r.oldestDue || inv.dueDate < r.oldestDue) r.oldestDue = inv.dueDate;
    const bucket = receivableAgeBucket(daysLate(inv.dueDate, now));
    r.aging[bucket] = (toCents(r.aging[bucket]) + toCents(open.total)) / 100;
    if (!r.units.some((u) => u.id === inv.unitId)) r.units.push({ id: inv.unitId, label: "", buildingId: inv.buildingId ?? null, building: null });
    unitIds.add(inv.unitId);
    rows.set(inv.tenantId, r);
  }
  if (!rows.size) return [];

  const [tenants, units] = await Promise.all([
    db.tenant.findMany({
      where: { id: { in: [...rows.keys()] } },
      select: { id: true, displayName: true, contactPhone: true, user: { select: { name: true, phone: true } } },
    }),
    db.unit.findMany({ where: { id: { in: [...unitIds] } }, select: { id: true, unitNumber: true, buildingId: true } }),
  ]);
  const buildings = await db.building.findMany({
    where: { id: { in: [...new Set(units.map((u) => u.buildingId!))] } },
    select: { id: true, name: true },
  });
  const unitById = new Map(units.map((u) => [u.id, u]));
  const buildingName = new Map(buildings.map((b) => [b.id, b.name]));
  for (const t of tenants) {
    const r = rows.get(t.id)!;
    r.tenant = t.user?.name?.trim() || t.displayName?.trim() || "Unnamed tenant";
    r.phone = t.user?.phone ?? t.contactPhone ?? null;
  }
  for (const r of rows.values()) {
    if (!r.tenant) r.tenant = "Unnamed tenant";
    r.units = r.units.map((u) => {
      const unit = unitById.get(u.id);
      const buildingId = unit?.buildingId ?? u.buildingId;
      return {
        id: u.id,
        label: unit ? (/^unit\b/i.test(unit.unitNumber.trim()) ? unit.unitNumber.trim() : `Unit ${unit.unitNumber}`) : "Unit",
        buildingId,
        building: buildingId ? buildingName.get(buildingId) ?? null : null,
      };
    });
    r.daysOverdue = r.oldestDue ? Math.max(0, Math.floor((now.getTime() - r.oldestDue.getTime()) / DAY)) : 0;
  }
  return [...rows.values()].sort((a, b) => b.owed.total - a.owed.total);
}

/** Σ balance of issued, not cancelled Owner Invoices. */
export async function unpaidOwnerInvoicesTotal(db: Db, companyId: string): Promise<number> {
  const rows = await db.ownerInvoice.findMany({
    where: { companyId, status: { not: "CANCELLED" } },
    select: { balance: true },
  });
  return sumCents(rows.map((r) => r.balance ?? 0));
}

/** Σ balance of not cancelled Bulk Utility Bills and Supplier Bills (Owed to Suppliers' detail), from the utility and stock areas. */
export async function unpaidBulkBillsTotal(db: Db, companyId: string): Promise<number> {
  const [bulk, supplier] = await Promise.all([
    utilitySubledger().unpaidBulkBillBalances(db, companyId),
    stockSubledger().unpaidSupplierBillBalances(db, companyId),
  ]);
  return sumCents([...bulk, ...supplier]);
}

/** Salary advances paid out and not yet recovered. Read by the hr area. */
export function outstandingSalaryAdvances(db: Db, companyId: string) {
  return hrSubledger().outstandingSalaryAdvances(db, companyId);
}
