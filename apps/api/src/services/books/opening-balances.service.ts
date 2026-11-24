import { companyTimeZone } from "@/areas/platform/company-time-zone";
import type { Prisma } from "@prisma/client";
import {
  businessDay,
  COMPANY_BOOK,
  ensureChartOfAccounts,
  getBooksStartDate,
  getLedgerTotals,
  postJournalEntry,
  reverseJournalEntry,
  reverseJournalEntryById,
} from "./books.service";
import {
  ownerLedgerBalances,
  outstandingSalaryAdvances,
  shopAccountBalances,
  stockValuationAsOf,
  supplierUtilityBalances,
} from "./books-subledgers.service";
import { builtInAccount, type SystemAccountKey } from "./chart-of-accounts";
import { accountBalance, JournalRuleError, toCents } from "./journal-rules";
import { findActiveOpeningEntry, openingBalancesSource } from "./opening-catch-up.service";
import { hrSubledger, pmSubledger, stockSubledger, utilitySubledger } from "./ports/subledger-port";
import {
  balanceAtStartFromNow,
  capSources,
  depositHeldAtStart,
  documentOpenAtStart,
  invoiceOpenAtStart,
  planOpeningBalances,
  type OpeningLineDraft,
  type OpeningSource,
  type PlannedOpeningLine,
} from "./opening-balances-rules";
import { JOURNAL_SOURCE } from "./posting-plans";

/**
 * Opening Balances at the Books Start Date (admin): pre-filled from the
 * Company's records, edited, and confirmed once into one balanced opening
 * Journal Entry dated the Books Start Date (source OPENING_BALANCES, id =
 * companyId — its unique posting key makes "once" hold). It can be re-opened
 * only by reversing that entry (with a reason), which also reverses any
 * catch-ups posted after it.
 *
 * WHY THIS FILE DOES NOT CALL `assertBooksOpenFor` (the owner, 16 November 2026, 23:25).
 *
 * Thirteen files post a Journal Entry without that check, and eight of them are holes - a person can
 * post into a period the books have closed, because `writeEntry` itself does not check the lock
 * either. This file is one of the five that are NOT holes, and the exemption is written here because
 * it was nowhere in writing before tonight: anybody closing the other eight would otherwise add a
 * check here that refuses the very entry the lock is measured from.
 *
 * THE REASON HERE: this posts the opening entry **dated the Books Start Date itself**. The lock
 * refuses anything before that date, so asserting it would refuse the entry that establishes what
 * "before" means. The boundary cannot be its own gatekeeper.
 *
 * It also re-opens a confirmed set by reversing its entry, which is on the same date for the same
 * reason.
 */

type Db = Prisma.TransactionClient;

const fmt = (n: number) => n.toFixed(2);
const lineLabel = (key: SystemAccountKey) => builtInAccount(key)?.name ?? key;

function keyLine(
  key: SystemAccountKey,
  group: "ASSET" | "LIABILITY",
  amount: number,
  sources: OpeningSource[],
  notes: string[] = [],
): OpeningLineDraft {
  const capped = capSources(sources);
  return {
    key,
    label: lineLabel(key),
    group,
    side: group === "ASSET" ? "DEBIT" : "CREDIT",
    ref: { accountKey: key },
    amount,
    ...capped,
    notes,
  };
}

const sum = (sources: OpeningSource[]) => sources.reduce((s, x) => s + toCents(x.amount), 0) / 100;

/** Σ (debit − credit) or (credit − debit) of a built-in account in the books so far. */
async function bookBalance(db: Db, companyId: string, key: SystemAccountKey): Promise<{ id: string | null; balance: number }> {
  const account = await db.ledgerAccount.findFirst({ where: { companyId, systemKey: key } });
  if (!account) return { id: null, balance: 0 };
  const totals = await getLedgerTotals(db, companyId, { ledgerAccountIds: [account.id] });
  return { id: account.id, balance: accountBalance(builtInAccount(key)!.kind, totals.get(account.id) ?? { debit: 0, credit: 0 }) };
}

// Names of platform and core records. Tenant and staff names are the pm and hr areas' (subledger port).
async function namesOf(db: Db, model: "user" | "unit", ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map<string, string>();
  const rows = (await (db[model] as unknown as { findMany: (a: unknown) => Promise<Record<string, unknown>[]> }).findMany({
    where: { id: { in: unique } },
  })) as Record<string, unknown>[];
  return new Map(
    rows.map((r) => [
      r.id as string,
      String(r.displayName ?? r.name ?? r.fullName ?? r.unitNumber ?? r.email ?? "—"),
    ]),
  );
}

/**
 * Every Opening Balance line, worked out from the records as at the Books
 * Start Date, with what makes it up. Read-only.
 */
export async function gatherOpeningLines(
  db: Db,
  companyId: string,
  start: Date,
): Promise<{ lines: OpeningLineDraft[]; warnings: string[] }> {
  const warnings: string[] = [];
  const tz = await companyTimeZone(db, companyId);
  const day = businessDay(start, tz);
  const lines: OpeningLineDraft[] = [];

  // ---------------------------------------------------- Cash & Bank Accounts
  // Balance now less what the books recorded since the start, so each account
  // agrees with its Ledger Account. An Opening Balance dated on/after the start
  // already posted on its own (CASH_AND_BANK_OPENING) and is in both figures.
  const cashAccounts = await db.account.findMany({
    where: { companyId, isDeleted: false, ...COMPANY_BOOK },
    orderBy: { name: "asc" },
  });
  const cashLedgers = cashAccounts.length
    ? await db.ledgerAccount.findMany({ where: { companyId, cashAndBankAccountId: { in: cashAccounts.map((a) => a.id) } } })
    : [];
  const cashTotals = cashLedgers.length
    ? await getLedgerTotals(db, companyId, { ledgerAccountIds: cashLedgers.map((l) => l.id) })
    : new Map();
  const txBefore = cashAccounts.length
    ? await db.accountTransaction.groupBy({
        by: ["accountId", "type"],
        where: { companyId, accountId: { in: cashAccounts.map((a) => a.id) }, createdAt: { lt: start } },
        _sum: { amount: true },
      })
    : [];
  for (const account of cashAccounts) {
    const ledger = cashLedgers.find((l) => l.cashAndBankAccountId === account.id);
    const recorded = ledger ? accountBalance("ASSET", cashTotals.get(ledger.id) ?? { debit: 0, credit: 0 }) : 0;
    const amount = balanceAtStartFromNow(account.balance, recorded);
    const sources: OpeningSource[] = [
      { id: `${account.id}:now`, label: "Balance now", amount: account.balance, href: "/dashboard/admin/financial/accounts" },
      { id: `${account.id}:since`, label: "Less: recorded in the books since the Books Start Date", amount: -recorded },
    ];
    const notes: string[] = [];
    if (account.openingDate && account.openingBalance != null) {
      notes.push(
        account.openingDate.getTime() < start.getTime()
          ? `Includes its Opening Balance of ${fmt(account.openingBalance)} on ${businessDay(account.openingDate, tz)}.`
          : `Its Opening Balance of ${fmt(account.openingBalance)} on ${businessDay(account.openingDate, tz)} is after the Books Start Date and was posted on its own.`,
      );
    }
    const byDate =
      txBefore
        .filter((t) => t.accountId === account.id)
        .reduce((s, t) => s + (t.type === "CREDIT" ? 1 : -1) * toCents(t._sum?.amount ?? 0), 0) / 100;
    if (Math.abs(toCents(byDate) - toCents(amount)) > 1) {
      notes.push(
        `Transactions recorded before ${day} add up to ${fmt(byDate)}. The difference (${fmt(
          amount - byDate,
        )}) was recorded after that date but never reached the books (most likely before the books were switched on); it is included so the account agrees with its Ledger Account.`,
      );
    }
    lines.push({
      key: `cash:${account.id}`,
      label: account.name,
      group: "ASSET",
      side: "DEBIT",
      ref: { cashAndBankAccountId: account.id },
      amount,
      sources: sources.filter((s) => toCents(s.amount) !== 0),
      sourceCount: sources.filter((s) => toCents(s.amount) !== 0).length,
      notes,
    });
  }

  // ------------------------------------- Invoices: Tenant Receivable & co.
  // The Invoices and Payments are the pm area's (subledger port): Invoices dated
  // before the start, Payments paid before it, Invoices dated on or after it.
  const { invoicesBefore: invoices, invoicesOnOrAfter, paymentsBefore: rentPayments } = await pmSubledger().rentDocumentsAtStart(db, companyId, start);
  const paymentsByInvoice = new Map<string, typeof rentPayments>();
  for (const p of rentPayments) {
    if (!p.invoiceId) continue;
    paymentsByInvoice.set(p.invoiceId, [...(paymentsByInvoice.get(p.invoiceId) ?? []), p]);
  }
  const ownerships = await db.ownership.findMany({
    where: { companyId, isDeleted: false, isActive: true },
    orderBy: { startDate: "desc" },
  });
  const ownerOfUnit = new Map<string, string>();
  for (const o of ownerships) if (!ownerOfUnit.has(o.unitId)) ownerOfUnit.set(o.unitId, o.ownerId);
  const tenantNames = await pmSubledger().tenantNames(db, invoices.map((i) => i.tenantId));

  const receivable: OpeningSource[] = [];
  const ownerRent: OpeningSource[] = [];
  const depositByLease = new Map<string, { invoiced: number; label: string; leaseId: string | null; tenantId: string }>();
  for (const invoice of invoices) {
    const charges = invoice.charges;
    const open = invoiceOpenAtStart({ charges, payments: paymentsByInvoice.get(invoice.id) ?? [], start });
    const tenant = tenantNames.get(invoice.tenantId) ?? "Tenant";
    if (open.total > 0) {
      receivable.push({
        id: invoice.id,
        label: invoice.invoiceNumber,
        detail: tenant,
        date: invoice.invoiceDate,
        amount: open.total,
        href: `/dashboard/admin/financial/invoices/${invoice.id}`,
      });
    }
    // Payments on old Invoices take the Unit's current ownership side (ticket 12).
    const ownerId = ownerOfUnit.get(invoice.unitId);
    if (ownerId && open.byCharge.RENT > 0) {
      ownerRent.push({
        id: invoice.id,
        label: invoice.invoiceNumber,
        detail: tenant,
        date: invoice.invoiceDate,
        amount: open.byCharge.RENT,
        href: `/dashboard/admin/financial/invoices/${invoice.id}`,
      });
    }
    if (charges.SECURITY_DEPOSIT > 0) {
      const k = invoice.leaseId ?? `invoice:${invoice.id}`;
      const row = depositByLease.get(k) ?? { invoiced: 0, label: tenant, leaseId: invoice.leaseId ?? null, tenantId: invoice.tenantId };
      row.invoiced = (toCents(row.invoiced) + toCents(charges.SECURITY_DEPOSIT)) / 100;
      depositByLease.set(k, row);
    }
  }
  // Paid before the start on an Invoice dated on/after it (paid in advance): the
  // Invoice posts its full amount on its own date, but its earlier Payment can
  // never post. So it is taken off what Tenants owed at the start — and its rent
  // share off what the Owner was still waiting for.
  const laterInvoices = new Map(invoicesOnOrAfter.map((i) => [i.id, i]));
  const advanceNotes: string[] = [];
  for (const [invoiceId, list] of paymentsByInvoice) {
    const invoice = laterInvoices.get(invoiceId);
    if (!invoice) continue;
    // Each Payment's rent share is its split in paid order among these Payments (pm works it out).
    const ordered = [...list].sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
    const tenant = (await pmSubledger().tenantNames(db, [invoice.tenantId])).get(invoice.tenantId) ?? "Tenant";
    for (const p of ordered) {
      receivable.push({
        id: `advance:${p.id}`,
        label: p.receiptNumber,
        detail: `Paid before the start for ${invoice.invoiceNumber} (dated ${businessDay(invoice.invoiceDate, tz)}) · ${tenant}`,
        date: p.paidAt,
        amount: -p.amount,
        href: `/dashboard/admin/financial/invoices/${invoice.id}`,
      });
      const rent = p.charges.RENT;
      if (ownerOfUnit.has(invoice.unitId) && rent > 0) {
        ownerRent.push({
          id: `advance:${p.id}`,
          label: p.receiptNumber,
          detail: `Rent paid before the start for ${invoice.invoiceNumber}`,
          date: p.paidAt,
          amount: -rent,
          href: `/dashboard/admin/financial/invoices/${invoice.id}`,
        });
      }
    }
    advanceNotes.push(invoice.invoiceNumber);
  }
  lines.push(keyLine("RENT_RECEIVABLE", "ASSET", sum(receivable), receivable, [
    `What Tenants still owed on Invoices dated before ${day}.`,
    ...(advanceNotes.length
      ? [
          `Less Payments made before ${day} for ${advanceNotes.length} Invoice(s) dated on or after it (${advanceNotes
            .slice(0, 5)
            .join(", ")}${advanceNotes.length > 5 ? "…" : ""}): those Invoices post in full on their own date.`,
        ]
      : []),
  ]));

  // ------------------------------------------------------- Owner Receivable
  // Owner Invoices and their payments are the pm area's records (subledger port).
  const { invoices: ownerInvoices, payments: ownerInvoicePayments } = await pmSubledger().ownerInvoicesBefore(db, companyId, start);
  const ownerNames = await namesOf(db, "user", ownerInvoices.map((i) => i.ownerId));
  const ownerReceivable: OpeningSource[] = ownerInvoices.map((inv) => ({
    id: inv.id,
    label: inv.invoiceNumber,
    detail: ownerNames.get(inv.ownerId) ?? "Owner",
    date: inv.invoiceDate,
    amount: documentOpenAtStart(
      inv.totalAmount,
      ownerInvoicePayments.filter((p) => p.ownerInvoiceId === inv.id),
      start,
    ),
    href: `/dashboard/admin/financial/owner-invoices/${inv.id}`,
  }));
  lines.push(keyLine("OWNER_RECEIVABLE", "ASSET", sum(ownerReceivable), ownerReceivable, [
    `What Owners still owed on Owner Invoices dated before ${day}.`,
  ]));

  // ------------------------------------------------------- Shop Receivable
  const shop = await shopAccountBalances(db, companyId, start);
  const shopTenantNames = await pmSubledger().tenantNames(db, [...shop.keys()]);
  const shopSources: OpeningSource[] = [...shop].map(([tenantId, amount]) => ({
    id: tenantId,
    label: shopTenantNames.get(tenantId) ?? "Tenant",
    amount,
    href: `/dashboard/admin/pos/ledger/${tenantId}`,
  }));
  lines.push(keyLine("SHOP_RECEIVABLE", "ASSET", sum(shopSources), shopSources, [
    `Shop Account balances from Shop sales and payments before ${day}.`,
  ]));

  // ------------------------------------------------------- Salary Advances
  // Outstanding now less what the books recorded since the start. (Until 18 November 2026 the
  // reason given here was "no recovery date is kept on an advance"; one is kept now. The formula is
  // unchanged and still needed, for rows recovered before that and for pre-start recoveries.)
  const advances = await outstandingSalaryAdvances(db, companyId);
  const staffNames = await hrSubledger().employeeNames(db, advances.map((a) => a.employeeId));
  const advancesBooks = await bookBalance(db, companyId, "SALARY_ADVANCES");
  const advanceSources: OpeningSource[] = [
    ...advances.map((a) => ({
      id: a.id,
      label: staffNames.get(a.employeeId) ?? "Staff member",
      detail: "Outstanding now",
      date: a.requestDate,
      amount: a.remainingBalance,
      href: "/dashboard/admin/hrm/advances",
    })),
    { id: "since", label: "Less: recorded in the books since the Books Start Date", amount: -advancesBooks.balance },
  ];
  lines.push(keyLine("SALARY_ADVANCES", "ASSET", sum(advanceSources), advanceSources, [
    "Salary paid out early that staff still owed back at the start.",
  ]));

  // ------------------------------------------------------------------ Stock
  const valuation = await stockValuationAsOf(db, companyId, new Date(start.getTime() - 1));
  for (const kind of ["SUPPLY", "SHOP_PRODUCT"] as const) {
    const items = valuation.items.filter((i) => i.kind === kind);
    const sources: OpeningSource[] = items.map((i) => ({
      id: i.itemId,
      label: i.name,
      detail: `${Math.round(i.quantity * 1000) / 1000} in stock`,
      amount: i.value,
      href: kind === "SUPPLY" ? `/dashboard/admin/inventory/${i.itemId}` : `/dashboard/admin/pos/products/${i.itemId}`,
    }));
    const missing = items.filter((i) => i.costMissingQuantity > 0);
    const notes = [`Stock at batch cost as at ${day} (the Stock valuation).`];
    if (missing.length) {
      const msg = `${missing.length} ${kind === "SUPPLY" ? "Supply" : "Shop Product"} item(s) had stock with no cost (${missing
        .map((i) => i.name)
        .slice(0, 5)
        .join(", ")}${missing.length > 5 ? "…" : ""}); they count $0 here. Set their cost — if you do it after confirming, the value is added against Opening Balances automatically.`;
      notes.push(msg);
      warnings.push(msg);
    }
    lines.push(
      keyLine(kind === "SUPPLY" ? "STOCK_SUPPLIES" : "STOCK_SHOP", "ASSET", valuation.totals.byKind[kind], sources, notes),
    );
  }

  // ------------------------------------------------ Security Deposits Held
  const leaseIds = [...depositByLease.values()].map((r) => r.leaseId).filter((x): x is string => !!x);
  const leases = await pmSubledger().leaseDepositSettlements(db, companyId, leaseIds); // pm's Leases (subledger port)
  const leaseById = new Map(leases.map((l) => [l.id, l]));
  const invoiceLease = new Map(invoices.map((i) => [i.id, i.leaseId ?? null]));
  const depositSources: OpeningSource[] = [...depositByLease.entries()].map(([k, row]) => {
    const lease = row.leaseId ? leaseById.get(row.leaseId) : undefined;
    const applied = rentPayments
      .filter((p) => p.fromSecurityDeposit && row.leaseId && (p.leaseId ?? (p.invoiceId ? invoiceLease.get(p.invoiceId) : null)) === row.leaseId)
      .reduce((s, p) => s + p.amount, 0);
    const settledAt = lease?.terminatedAt ?? lease?.moveOutDate ?? null;
    const deducted =
      lease && settledAt && settledAt.getTime() < start.getTime()
        ? (lease.depositDeductionCleaning ?? 0) + (lease.depositDeductionDamages ?? 0) + (lease.depositDeductionOther ?? 0)
        : 0;
    const refunded =
      lease?.refundDate && lease.refundDate.getTime() < start.getTime() ? lease.refundAmount ?? 0 : 0;
    return {
      id: k,
      label: row.label,
      detail: `Invoiced ${fmt(row.invoiced)}${applied || deducted || refunded ? `, less ${fmt(applied + deducted + refunded)} applied / deducted / refunded` : ""}`,
      amount: depositHeldAtStart({ invoiced: row.invoiced, appliedToRent: applied, deducted, refunded }),
      href: row.leaseId ? `/dashboard/admin/leases/${row.leaseId}` : null,
    };
  });
  lines.push(keyLine("SECURITY_DEPOSITS_HELD", "LIABILITY", sum(depositSources), depositSources, [
    "Security Deposits as invoiced before the start (paid or not), less what was applied, deducted or refunded before it.",
  ]));

  // --------------------------------------------------- Owner Funds Payable
  // The Owner Ledger keeps no event date: balance now less what the books
  // recorded since the start, per Owner.
  const ledgerNow = await ownerLedgerBalances(db, companyId);
  const ofp = await bookBalance(db, companyId, "OWNER_FUNDS_PAYABLE");
  const ofpLines = ofp.id ? await db.journalLine.findMany({ where: { companyId, ledgerAccountId: ofp.id } }) : [];
  const recordedByOwner = new Map<string, number>();
  for (const l of ofpLines) {
    const k = l.ownerId ?? "";
    recordedByOwner.set(k, (recordedByOwner.get(k) ?? 0) + toCents(l.credit) - toCents(l.debit));
  }
  const ownerIds = new Set([...ledgerNow.keys(), ...[...recordedByOwner.keys()].filter(Boolean)]);
  const ofpOwnerNames = await namesOf(db, "user", [...ownerIds]);
  const ofpSources: OpeningSource[] = [...ownerIds].map((ownerId) => ({
    id: ownerId,
    label: ofpOwnerNames.get(ownerId) ?? "Owner",
    detail: `Owner Ledger now ${fmt(ledgerNow.get(ownerId) ?? 0)}`,
    amount: balanceAtStartFromNow(ledgerNow.get(ownerId) ?? 0, (recordedByOwner.get(ownerId) ?? 0) / 100),
    href: `/dashboard/admin/owners/${ownerId}`,
  }));
  const unassigned = recordedByOwner.get("") ?? 0;
  if (unassigned !== 0) {
    ofpSources.push({ id: "unassigned", label: "Recorded with no Owner since the start", amount: -unassigned / 100 });
  }
  lines.push(keyLine("OWNER_FUNDS_PAYABLE", "LIABILITY", sum(ofpSources), ofpSources, [
    "Money held for Owners (Owner Ledger balances) at the start.",
  ]));

  // ---------------------------------------------- Uncollected Owner Rent
  lines.push(keyLine("UNCOLLECTED_OWNER_RENT", "LIABILITY", sum(ownerRent), ownerRent, [
    "The Owner rent part of the unpaid Invoices above (Units owned by an Owner): owed to the Owner once collected.",
  ]));

  // ------------------------------------------- Owed to Suppliers
  // Bulk Utility Bills and their payments are the utility area's records (subledger port).
  const { bills, payments: billPayments } = await utilitySubledger().bulkBillsBefore(db, companyId, start);
  const billSources: OpeningSource[] = bills.map((b) => ({
    id: b.id,
    label: `${b.utilityType.charAt(0)}${b.utilityType.slice(1).toLowerCase()} ${b.periodKey.split("..")[0] ?? ""}`.trim(),
    detail: b.reference ?? null,
    date: b.billDate,
    amount: documentOpenAtStart(b.totalAmount, billPayments.filter((p) => p.bulkUtilityBillId === b.id), start),
    href: `/dashboard/admin/utilities/bulk-bills?bill=${b.id}`,
  }));
  // Supplier Bills and their payments are the stock area's records (subledger port).
  const { bills: supplierBills, payments: supplierPayments } = await stockSubledger().supplierBillsBefore(db, companyId, start);
  const supplierNames = supplierBills.length
    ? await stockSubledger().supplierNames(db, companyId, [...new Set(supplierBills.map((b) => b.supplierId))])
    : new Map<string, string>();
  for (const b of supplierBills) {
    billSources.push({
      id: b.id,
      label: b.billNumber,
      detail: `${supplierNames.get(b.supplierId) ?? "Supplier"} · ${b.description}`,
      date: b.billDate,
      amount: documentOpenAtStart(b.totalAmount, supplierPayments.filter((p) => p.supplierBillId === b.id), start),
      href: `/dashboard/admin/suppliers/${b.supplierId}`,
    });
  }
  // Suppliers' utility share (ADR-0006): collected before the start and not paid
  // out is owed to them; on Invoices before the start, the rest is still uncollected.
  const utility = await supplierUtilityBalances(db, companyId, start);
  const utilityNames = utility.size ? await stockSubledger().supplierNames(db, companyId, [...utility.keys()]) : new Map<string, string>();
  const uncollectedSources: OpeningSource[] = [];
  for (const [supplierId, b] of utility) {
    const owed = Math.round((b.collected - b.paidOut) * 100) / 100;
    if (owed) {
      billSources.push({
        id: `utility:${supplierId}`,
        label: utilityNames.get(supplierId) ?? "Supplier",
        detail: `Utility share collected from Tenants (${fmt(b.collected)}) less paid out (${fmt(b.paidOut)})`,
        amount: owed,
        href: `/dashboard/admin/suppliers/${supplierId}`,
      });
    }
    if (Math.round(b.uncollected * 100)) {
      uncollectedSources.push({
        id: supplierId,
        label: utilityNames.get(supplierId) ?? "Supplier",
        detail: "Its utility share on Invoices Tenants had not paid",
        amount: b.uncollected,
        href: `/dashboard/admin/suppliers/${supplierId}`,
      });
    }
  }
  lines.push(keyLine("OWED_TO_UTILITY_PROVIDERS", "LIABILITY", sum(billSources), billSources, [
    `Supplier Bills and Bulk Utility Bills dated before ${day} that were still unpaid then, and Suppliers' utility share collected but not paid out.`,
  ]));
  lines.push(keyLine("UNCOLLECTED_SUPPLIER_UTILITY", "LIABILITY", sum(uncollectedSources), uncollectedSources, [
    `Suppliers' share of utilities on Invoices before ${day} that Tenants had not paid yet.`,
  ]));

  return { lines, warnings };
}

// ------------------------------------------------------------------- view

export type OpeningBalancesView =
  | { status: "NOT_STARTED"; booksStartDate: null; history: ReopenedEntry[] }
  | {
      status: "DRAFT";
      booksStartDate: Date;
      lines: PlannedOpeningLine[];
      totals: { debit: number; credit: number };
      equity: { side: "DEBIT" | "CREDIT"; amount: number } | null;
      canConfirm: boolean;
      warnings: string[];
      history: ReopenedEntry[];
    }
  | {
      status: "CONFIRMED";
      booksStartDate: Date;
      entry: { id: string; date: Date; memo: string; totalAmount: number; createdAt: Date; createdById: string | null };
      lines: { ledgerAccountId: string; name: string; code: string | null; kind: string; memo: string | null; debit: number; credit: number }[];
      catchUps: { id: string; date: Date; memo: string; totalAmount: number }[];
      history: ReopenedEntry[];
    };

// An unset field is not "null" in MongoDB, so active entries are picked out here.
const isActiveEntry = (e: { reversedAt?: Date | null; reversalOfId?: string | null }) => !e.reversedAt && !e.reversalOfId;

type ReopenedEntry = { id: string; createdAt: Date; reversedAt: Date | null; reason: string | null; totalAmount: number };

async function reopenedHistory(db: Db, companyId: string): Promise<ReopenedEntry[]> {
  const rows = await db.journalEntry.findMany({
    where: { companyId, sourceType: JOURNAL_SOURCE.OPENING_BALANCES, sourceId: companyId },
    orderBy: { createdAt: "desc" },
  });
  return rows
    .filter((r) => !r.reversalOfId && r.reversedById)
    .map((r) => ({ id: r.id, createdAt: r.createdAt, reversedAt: r.reversedAt, reason: r.reason, totalAmount: r.totalAmount }));
}

export async function getOpeningBalances(db: Db, companyId: string): Promise<OpeningBalancesView> {
  const start = await getBooksStartDate(db, companyId);
  const history = await reopenedHistory(db, companyId);
  if (!start) return { status: "NOT_STARTED", booksStartDate: null, history };

  const active = await findActiveOpeningEntry(db, companyId);
  if (active) {
    const lines = await db.journalLine.findMany({ where: { journalEntryId: active.id }, orderBy: { position: "asc" } });
    const accounts = await db.ledgerAccount.findMany({ where: { companyId, id: { in: lines.map((l) => l.ledgerAccountId) } } });
    const cashIds = accounts.map((a) => a.cashAndBankAccountId).filter((x): x is string => !!x);
    const cash = cashIds.length ? await db.account.findMany({ where: { id: { in: cashIds } } }) : [];
    const catchUps = await db.journalEntry.findMany({
      where: { companyId, sourceType: JOURNAL_SOURCE.OPENING_CATCH_UP },
      orderBy: { createdAt: "asc" },
    });
    return {
      status: "CONFIRMED",
      booksStartDate: start,
      entry: {
        id: active.id,
        date: active.date,
        memo: active.memo,
        totalAmount: active.totalAmount,
        createdAt: active.createdAt,
        createdById: active.createdById ?? null,
      },
      lines: lines.map((l) => {
        const a = accounts.find((x) => x.id === l.ledgerAccountId);
        const cashName = a?.cashAndBankAccountId ? cash.find((c) => c.id === a.cashAndBankAccountId)?.name : null;
        return {
          ledgerAccountId: l.ledgerAccountId,
          name: cashName ?? a?.name ?? "Ledger Account",
          code: a?.code ?? null,
          kind: a?.kind ?? "ASSET",
          memo: l.memo ?? null,
          debit: l.debit,
          credit: l.credit,
        };
      }),
      catchUps: catchUps.filter(isActiveEntry).map((e) => ({ id: e.id, date: e.date, memo: e.memo, totalAmount: e.totalAmount })),
      history,
    };
  }

  const { lines: drafts, warnings } = await gatherOpeningLines(db, companyId, start);
  const plan = planOpeningBalances(drafts);
  return {
    status: "DRAFT",
    booksStartDate: start,
    lines: plan.lines,
    totals: plan.totals,
    equity: plan.equity,
    canConfirm: plan.journalLines.length > 0,
    warnings,
    history,
  };
}

/**
 * Confirm the Opening Balances (admin), once: the pre-filled lines with the
 * admin's amounts (key → amount; missing keys keep the suggestion) become one
 * balanced Journal Entry dated the Books Start Date, the difference on
 * Opening Balances equity. `drafts` may be passed when already gathered.
 */
export async function confirmOpeningBalances(
  tx: Db,
  companyId: string,
  input: { amounts?: unknown; memo?: unknown },
  options: { createdById?: string | null; drafts?: OpeningLineDraft[] } = {},
) {
  const start = await getBooksStartDate(tx, companyId);
  if (!start) throw new JournalRuleError("Set the Books Start Date before the Opening Balances");
  const tz = await companyTimeZone(tx, companyId);
  if (await findActiveOpeningEntry(tx, companyId)) {
    throw new JournalRuleError("The Opening Balances are already confirmed. Re-open them first to change them.");
  }
  const amounts =
    input.amounts && typeof input.amounts === "object" && !Array.isArray(input.amounts)
      ? (input.amounts as Record<string, unknown>)
      : {};
  const drafts = options.drafts ?? (await gatherOpeningLines(tx, companyId, start)).lines;
  const plan = planOpeningBalances(drafts, amounts);
  if (plan.journalLines.length === 0) {
    throw new JournalRuleError("Every Opening Balance is zero: there is nothing to post");
  }
  const memo = typeof input.memo === "string" && input.memo.trim() ? input.memo.trim().slice(0, 200) : null;
  const result = await postJournalEntry(
    tx,
    {
      companyId,
      date: start,
      source: openingBalancesSource(companyId),
      memo: memo ? `Opening Balances at ${businessDay(start, tz)}: ${memo}` : `Opening Balances at ${businessDay(start, tz)}`,
      lines: plan.journalLines,
      createdById: options.createdById,
    },
    { strict: true },
  );
  if (result.status !== "POSTED") {
    throw new JournalRuleError("The Opening Balances are already confirmed. Re-open them first to change them.");
  }
  return { entry: result.entry, plan };
}

/**
 * Re-open confirmed Opening Balances (admin, with a reason): the opening entry
 * and every catch-up after it are reversed on the Books Start Date, so the
 * pre-fill can be reviewed and confirmed again. Nothing is deleted.
 */
export async function reopenOpeningBalances(
  tx: Db,
  companyId: string,
  input: { reason?: unknown },
  options: { createdById?: string | null } = {},
) {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) throw new JournalRuleError("Give a reason for re-opening the Opening Balances");
  const start = await getBooksStartDate(tx, companyId);
  if (!start) throw new JournalRuleError("The books have not started");
  const result = await reverseJournalEntry(tx, {
    companyId,
    source: openingBalancesSource(companyId),
    date: start,
    reason,
    createdById: options.createdById,
  });
  if (result.status !== "REVERSED") throw new JournalRuleError("The Opening Balances are not confirmed");
  const catchUps = await tx.journalEntry.findMany({
    where: { companyId, sourceType: JOURNAL_SOURCE.OPENING_CATCH_UP },
  });
  const active = catchUps.filter(isActiveEntry);
  for (const entry of active) {
    await reverseJournalEntryById(tx, {
      companyId,
      entryId: entry.id,
      date: start,
      reason: `Opening Balances re-opened: ${reason}`,
      createdById: options.createdById,
    });
  }
  return { reversal: result.reversal, catchUpsReversed: active.length };
}

/** Seed the chart first so every line's account exists (production path). */
export async function prepareOpeningBalances(db: Db, companyId: string) {
  await ensureChartOfAccounts(db, companyId);
}
