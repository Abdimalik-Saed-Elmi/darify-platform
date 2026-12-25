import { COMPANY_BOOK } from "@/services/books/books.service"; // brief 9 AS (R6-E-1)
import type { Prisma } from "@prisma/client";
import {
  InvoiceStatus,
  OwnerInvoicePaymentSource,
  OwnerLedgerType,
  UserRole,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { uniqueViolationNamesField } from "@/lib/unique-violation";
import { unitBuildingId, unitPlaceName, unitPlaceNamer } from "@/utils/unit-place";
import { RentalProfileMissingError } from "@/business/pm/rental-profile/rental-profile.service";
import { formatMoney } from "@/utils/money";
import { companyCurrency } from "@/services/company-currency";
import {
  getOwnerBalance,
  ownerBalanceForScope,
  ownersWithBalanceGiven,
  postOwnerLedgerEntry,
  recalculateOwnerRunningBalances,
} from "@/services/owner-ledger.service";
import {
  postCashAndBank,
  withCashAndBankTransaction,
} from "@/services/financial/cash-and-bank-posting.service";
import {
  CASH_AND_BANK_REFERENCE,
  planOwnerInvoicePaymentCancellationEntries,
  planOwnerInvoicePaymentEntries,
} from "@/services/financial/cash-and-bank-rules";
import { assertBooksOpenFor } from "@/services/books/books.service";
import { ProRataNotSupportedError, unitsWithProRataMandate } from "@/business/pm/mandate/mandate.service";
import { namePmUnits, pmUnitsPhrase, unitIdsOutsidePm, UNIT_NOT_IN_PROPERTY_MANAGEMENT } from "@/business/pm/pm-unit-scope";
import { claimUnitLetting, ensureUnitLettingGuard } from "@/business/pm/reservation/unit-letting-guard";
import { isRetryableWriteConflict } from "@/services/financial/cash-and-bank-rules";
import {
  postOwnerInvoiceIssued,
  postOwnerInvoicePaymentBooks,
  reverseOwnerInvoiceIssued,
  reverseOwnerInvoicePaymentBooks,
} from "@/services/books/owner-postings.service";
import {
  resolveServiceChargeRate,
  serviceChargeRateUnitSelect,
  withServiceChargeOverride,
  type ResolvedServiceChargeRate,
} from "@/services/service-charge-rate.service";
import {
  canCancelOwnerInvoice,
  cancelledPeriodKey,
  checkPaymentAmount,
  computeOwnerInvoiceStatus,
  defaultDueDate,
  highestSequenceNumber,
  lineRateSource,
  maxFromOwnerBalance,
  monthPeriod,
  nextSequenceNumber,
  recomputeTotals,
  roundMoney,
  summarizeLines,
  unitsByOwnerOnDay,
  validateLines,
  type MonthPeriod,
} from "./owner-invoice-rules";

/**
 * Owner Invoices and Owner Invoice Payments (ADR 0004). Separate from tenant
 * Invoices: own tables, own OSC-YYYY-NNNN numbers. Books posting is deferred
 * to accounting issue 11.
 */

export class OwnerInvoiceError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "OwnerInvoiceError";
  }
}

export const OWNER_INVOICE_NUMBER_PREFIX = "OSC";
export const OWNER_INVOICE_RECEIPT_PREFIX = "OSR";
export const OWNER_INVOICE_PAYMENT_REF = CASH_AND_BANK_REFERENCE.OWNER_INVOICE_PAYMENT;
export const OWNER_INVOICE_PAYMENT_CANCEL_REF = CASH_AND_BANK_REFERENCE.OWNER_INVOICE_PAYMENT_CANCEL;

/** Manager building scope: null for company admins. */
export type BuildingScope = string[] | null;

/** Owner Invoices a manager can see: any line in one of their Buildings. */
export function ownerInvoiceVisibleWhere(
  scope: BuildingScope,
): Prisma.OwnerInvoiceWhereInput {
  if (!scope) return {};
  return { lines: { some: { buildingId: { in: scope } } } };
}

/** A line outside a manager's Buildings; a Unit with no Building is outside every one. */
const lineOutside = (scope: string[]): Prisma.OwnerInvoiceLineWhereInput => ({
  OR: [{ buildingId: null }, { buildingId: { notIn: scope } }],
});

/** Owner Invoices with every line in a manager's Buildings. */
const ownerInvoiceWholeWhere = (scope: string[]): Prisma.OwnerInvoiceWhereInput => ({
  lines: { some: { buildingId: { in: scope } }, none: lineOutside(scope) },
});

/**
 * Owner Invoice Payments a manager is given: those of an Owner Invoice with every line in his Buildings. A payment is
 * for the whole invoice, so one of an invoice that also has lines outside them is left out, as on the invoice's page.
 */
export function ownerInvoicePaymentVisibleWhere(scope: BuildingScope): Prisma.OwnerInvoicePaymentWhereInput {
  if (!scope) return {};
  return { ownerInvoice: ownerInvoiceWholeWhere(scope) };
}

/**
 * An Owner Invoice as it is given to a manager: when it has lines outside his Buildings, the unit count and the amount
 * billed are of his own lines, and what was paid and is owed are left out (null), because a payment is for the whole
 * invoice and belongs to no Building. Unchanged for an administrator, and when every line is his.
 */
export function ownerInvoiceForScope<T extends { unitCount: number; totalAmount: number; paidAmount: number; balance: number }>(
  scope: BuildingScope,
  invoice: T,
  lines: Array<{ buildingId: string | null; amount: number }>,
): Omit<T, "paidAmount" | "balance"> & { paidAmount: number | null; balance: number | null } {
  const his = linesInScope(scope, lines);
  if (his.length === lines.length) return invoice;
  return {
    ...invoice,
    unitCount: his.length,
    totalAmount: roundMoney(his.reduce((s, l) => s + l.amount, 0)),
    paidAmount: null,
    balance: null,
  };
}

function linesInScope<L extends { buildingId: string | null }>(scope: BuildingScope, lines: L[]): L[] {
  return scope ? lines.filter((l) => !!l.buildingId && scope.includes(l.buildingId)) : lines;
}

/**
 * `getOwnerInvoiceDetail` as it is given to a manager: his own lines and their summary, by the rule above. Of an invoice
 * all in his Buildings, what the Owner's balance is and what it can pay are left out when he is not given that balance.
 */
export async function ownerInvoiceDetailForScope<T extends Awaited<ReturnType<typeof getOwnerInvoiceDetail>>>(companyId: string, scope: BuildingScope, detail: T) {
  const lines = linesInScope(scope, detail.lines);
  if (lines.length === detail.lines.length) {
    if ((await ownersWithBalanceGiven(companyId, [detail.owner.id], scope)).has(detail.owner.id)) return detail;
    return { ...detail, ownerBalance: null, maxFromBalance: null, payments: detail.payments.map((p) => ({ ...p, ownerBalanceAfter: null })) };
  }
  return {
    ...ownerInvoiceForScope(scope, detail, detail.lines),
    lines,
    summary: summarizeLines(lines),
    payments: [],
    ownerBalance: null,
    maxFromBalance: null,
  };
}

/** Owner Invoice Payments as they are given to the asker: `ownerBalanceAfter` only of an Owner whose balance he is given. */
export async function ownerInvoicePaymentsForScope<T extends { ownerId: string; ownerBalanceAfter: number | null }>(companyId: string, scope: BuildingScope, payments: T[]): Promise<T[]> {
  if (!scope) return payments;
  const given = await ownersWithBalanceGiven(companyId, [...new Set(payments.map((p) => p.ownerId))], scope);
  return payments.map((p) => (given.has(p.ownerId) ? p : { ...p, ownerBalanceAfter: null }));
}

/** A manager may change an Owner Invoice only when every line is in their Buildings. */
/** A Unit with no Building (null id) is outside every Building scope. */
export function assertInScope(scope: BuildingScope, buildingIds: Array<string | null>) {
  if (!scope) return;
  if (buildingIds.some((id) => !id || !scope.includes(id))) {
    throw new OwnerInvoiceError(
      "This owner invoice covers units outside your buildings",
      403,
      "BUILDING_ACCESS_DENIED",
    );
  }
}

// ------------------------------------------------------------------ includes

export const ownerInvoiceListSelect = {
  id: true,
  invoiceNumber: true,
  periodKey: true,
  periodStart: true,
  periodEnd: true,
  invoiceDate: true,
  dueDate: true,
  unitCount: true,
  totalAmount: true,
  paidAmount: true,
  balance: true,
  status: true,
  notes: true,
  cancelReason: true,
  cancelledAt: true,
  createdAt: true,
  owner: { select: { id: true, name: true, email: true, phone: true } },
} satisfies Prisma.OwnerInvoiceSelect;

export const ownerInvoicePaymentSelect = {
  id: true,
  amount: true,
  source: true,
  reference: true,
  notes: true,
  paidAt: true,
  receiptNumber: true,
  invoiceBalanceAfter: true,
  ownerBalanceAfter: true,
  isCancelled: true,
  cancelledAt: true,
  cancelReason: true,
  createdAt: true,
  ownerId: true,
  ownerInvoiceId: true,
  account: { select: { id: true, name: true, type: true } },
  paymentMethod: { select: { id: true, name: true } },
  recordedBy: { select: { id: true, name: true } },
  owner: { select: { id: true, name: true, email: true, phone: true } },
  ownerInvoice: {
    select: {
      id: true,
      invoiceNumber: true,
      periodStart: true,
      periodEnd: true,
      totalAmount: true,
      balance: true,
      status: true,
    },
  },
} satisfies Prisma.OwnerInvoicePaymentSelect;

// ------------------------------------------------------------------ owners / units

async function loadOwner(companyId: string, ownerId: string) {
  const owner = await prisma.user.findFirst({
    where: {
      id: ownerId,
      companyId,
      role: UserRole.PROPERTY_OWNER,
      isDeleted: false,
    },
    select: { id: true, name: true, email: true, phone: true },
  });
  if (!owner) throw new OwnerInvoiceError("Owner not found", 404);
  return owner;
}

const draftUnitSelect = {
  id: true,
  unitNumber: true,
  unitType: true,
  buildingId: true,
  propertyId: true,
  building: { select: { id: true, name: true } },
  ...serviceChargeRateUnitSelect,
  unitTypeCatalog: {
    select: { id: true, name: true, serviceChargeRate: true },
  },
} satisfies Prisma.UnitSelect;

/** A draft Unit with its override attached from the pm RentalProfile (Phase 0 step 9, ADR-005). */
type DraftUnit = Prisma.UnitGetPayload<{ select: typeof draftUnitSelect }> & { serviceChargeOverride: number | null };

export type DraftLine = {
  unitId: string;
  unitLabel: string;
  /** null for a Unit with no Building (ADR-028); buildingName is then the Property's name. */
  buildingId: string | null;
  buildingName: string;
  unitTypeId: string | null;
  unitTypeName: string;
  /** Resolved monthly rate; null = "No rate — enter manually". */
  rate: number | null;
  rateSource: ResolvedServiceChargeRate["source"];
};

function toDraftLine(unit: DraftUnit, place: (u: DraftUnit) => string = unitPlaceName): DraftLine {
  const resolved = resolveServiceChargeRate(unit);
  return {
    unitId: unit.id,
    unitLabel: unit.unitNumber,
    buildingId: unitBuildingId(unit),
    buildingName: place(unit),
    unitTypeId: unit.unitTypeCatalog?.id ?? null,
    unitTypeName: unit.unitTypeCatalog?.name ?? unit.unitType ?? "",
    rate: resolved.amount,
    rateSource: resolved.source,
  };
}

function sortDraftLines(lines: DraftLine[]): DraftLine[] {
  return [...lines].sort(
    (a, b) =>
      a.buildingName.localeCompare(b.buildingName) ||
      a.unitLabel.localeCompare(b.unitLabel, undefined, { numeric: true }),
  );
}

/**
 * Units each Owner OWNED on the period's first day, for `ownerIds` (or every
 * Owner when omitted). Ownerships are loaded per Unit so a Unit that moved
 * between Owners is billed only to the one holding it on that day.
 *
 * Ownership alone: this is the title test, not what is billed. What is billed is
 * `unitsHeldOnFirstDay` below, which also asks whether the service was agreed.
 */
async function unitsOwnedOnFirstDay(
  companyId: string,
  period: MonthPeriod,
  ownerIds?: string[],
): Promise<Map<string, string[]>> {
  const candidateUnitIds = ownerIds
    ? (
        await prisma.ownership.findMany({
          where: { companyId, ownerId: { in: ownerIds }, isDeleted: false },
          select: { unitId: true },
        })
      ).map((o) => o.unitId)
    : undefined;

  const ownerships = await prisma.ownership.findMany({
    where: {
      companyId,
      isDeleted: false,
      startDate: { lt: new Date(period.start.getTime() + 24 * 3600 * 1000) },
      unit: { isDeleted: false },
      owner: { isDeleted: false, role: UserRole.PROPERTY_OWNER },
      ...(candidateUnitIds ? { unitId: { in: [...new Set(candidateUnitIds)] } } : {}),
    },
    select: {
      ownerId: true,
      unitId: true,
      startDate: true,
      endDate: true,
      isActive: true,
      isDeleted: true,
    },
  });

  // Phase 0 step 8 (ADR-046): the Mandate's periodApportionment governs who owes a split period.
  // WHOLE_PERIOD is the rule below (held on the first day), unchanged. PRO_RATA has no Management
  // Charge treatment yet, so it is refused rather than billed whole in silence; nothing sets it in Phase 0.
  const proRata = await unitsWithProRataMandate(prisma, companyId, period.start, candidateUnitIds ? [...new Set(candidateUnitIds)] : undefined);
  if (proRata.length) throw new ProRataNotSupportedError(proRata);

  const byOwner = unitsByOwnerOnDay(ownerships, period.start);
  if (ownerIds) {
    for (const id of [...byOwner.keys()]) {
      if (!ownerIds.includes(id)) byOwner.delete(id);
    }
  }
  return byOwner;
}

/**
 * Brief 17 (the owner's ruling of 13 November 2026): "A charge is owed because a service was
 * agreed, never because someone owns something."
 *
 * The Units, of those given, that are NOT in Property Management on the period's first day: in a
 * Building with a Property Management period begun by that day, a Unit with no role in force on it
 * (business/pm/pm-unit-scope.ts). The day is the PERIOD's first day, the same day the ownership test
 * uses, never today: a past or future period is judged on its own first day. A Building with no
 * Property Management period contributes nothing, so it bills by ownership exactly as before.
 */
async function unitsOutsidePmOnFirstDay(companyId: string, period: MonthPeriod, unitIds: string[]): Promise<Set<string>> {
  if (!unitIds.length) return new Set();
  return new Set(await unitIdsOutsidePm(prisma, companyId, null, period.start, [...new Set(unitIds)]));
}

/**
 * What the Owner Service Charge bills: the Units each Owner owned on the period's first day
 * (`unitsOwnedOnFirstDay`) that were in Property Management on that day. An Owner left with no Unit
 * has no entry, so the run has no row for them and the draft no line.
 */
async function unitsHeldOnFirstDay(
  companyId: string,
  period: MonthPeriod,
  ownerIds?: string[],
): Promise<Map<string, string[]>> {
  const byOwner = await unitsOwnedOnFirstDay(companyId, period, ownerIds);
  const outside = await unitsOutsidePmOnFirstDay(companyId, period, [...byOwner.values()].flat());
  if (!outside.size) return byOwner;
  for (const [ownerId, unitIds] of [...byOwner]) {
    const inPm = unitIds.filter((id) => !outside.has(id));
    if (inPm.length) byOwner.set(ownerId, inPm);
    else byOwner.delete(ownerId);
  }
  return byOwner;
}

/** For a manager, `scope` leaves out the Units of other Buildings before anything is asked of them. */
async function loadDraftLines(
  companyId: string,
  unitIds: string[],
  scope: BuildingScope = null,
): Promise<DraftLine[]> {
  if (!unitIds.length) return [];
  const units = await prisma.unit.findMany({
    where: { id: { in: unitIds }, companyId, isDeleted: false, ...(scope && { buildingId: { in: scope } }) },
    select: draftUnitSelect,
  });
  // Phase 0 step 9 (ADR-005): the per-Unit override comes from the pm RentalProfile. A live Unit
  // without one is REFUSED (ledger review S7, D1): charging the Unit Type rate where an override may
  // be held is not a defensible figure. The cure is the step 9 backfill.
  try {
    const place = await unitPlaceNamer(prisma, units);
    return sortDraftLines((await withServiceChargeOverride(prisma, units)).map((u) => toDraftLine(u, place)));
  } catch (e) {
    if (e instanceof RentalProfileMissingError) {
      throw new OwnerInvoiceError(
        `Cannot draft: ${e.unitIds.length} Unit(s) have no rental profile (${e.unitIds.join(", ")}). Run the Phase 0 step 9 backfill before invoicing.`,
        409,
        "RENTAL_PROFILE_MISSING",
      );
    }
    throw e;
  }
}

async function findActiveInvoiceForPeriod(ownerId: string, periodKey: string, visible: Prisma.OwnerInvoiceWhereInput = {}) {
  return prisma.ownerInvoice.findFirst({
    where: { ownerId, periodKey, ...visible },
    select: { id: true, invoiceNumber: true, status: true },
  });
}

/**
 * A manager may bill only Units of his Buildings, and only an Owner who held a Unit there on the period's first day.
 * A line whose Unit is no live Unit of the Company is left to the caller, which refuses it as not held.
 */
async function assertLinesAndOwnerInScope(companyId: string, scope: string[], period: MonthPeriod, ownerId: string, lineUnitIds: string[]) {
  const heldUnitIds = (await unitsOwnedOnFirstDay(companyId, period, [ownerId])).get(ownerId) ?? [];
  const units = await prisma.unit.findMany({
    where: { id: { in: [...lineUnitIds, ...heldUnitIds] }, companyId, isDeleted: false },
    select: { id: true, buildingId: true },
  });
  assertInScope(scope, units.filter((u) => lineUnitIds.includes(u.id)).map((u) => u.buildingId));
  const heldInScope = units.some((u) => heldUnitIds.includes(u.id) && !!u.buildingId && scope.includes(u.buildingId));
  if (!heldInScope) assertInScope(scope, [null]);
}

/** Prefilled lines for "New Owner Invoice": every Unit held on the first day. */
export async function draftOwnerInvoice(input: {
  companyId: string;
  ownerId: string;
  month: string;
  scope: BuildingScope;
}) {
  const period = monthPeriod(input.month);
  const owner = await loadOwner(input.companyId, input.ownerId);
  const held = await unitsHeldOnFirstDay(input.companyId, period, [owner.id]);
  const heldUnitIds = held.get(owner.id) ?? [];
  if (input.scope) {
    const units = await prisma.unit.findMany({
      where: { id: { in: heldUnitIds }, companyId: input.companyId, isDeleted: false },
      select: { buildingId: true },
    });
    assertInScope(input.scope, units.map((u) => u.buildingId));
  }
  const lines = await loadDraftLines(input.companyId, heldUnitIds);
  const [existing, ownerBalance] = await Promise.all([
    // A manager is told only of an Owner Invoice he can see.
    findActiveInvoiceForPeriod(owner.id, period.key, ownerInvoiceVisibleWhere(input.scope)),
    ownerBalanceForScope(owner.id, input.companyId, input.scope),
  ]);
  return {
    owner,
    ownerBalance,
    period: {
      key: period.key,
      start: period.start,
      end: period.end,
      defaultDueDate: defaultDueDate(period),
    },
    lines,
    unitsWithoutRate: lines.filter((l) => l.rate == null).length,
    existingInvoice: existing,
  };
}

// ------------------------------------------------------------------ numbering

async function nextNumber(
  db: Prisma.TransactionClient,
  kind: "invoice" | "receipt",
  companyId: string,
  year: number,
): Promise<string> {
  const prefix =
    kind === "invoice" ? OWNER_INVOICE_NUMBER_PREFIX : OWNER_INVOICE_RECEIPT_PREFIX;
  const startsWith = `${prefix}-${year}-`;
  const numbers =
    kind === "invoice"
      ? (
          await db.ownerInvoice.findMany({
            where: { companyId, invoiceNumber: { startsWith } },
            select: { invoiceNumber: true },
          })
        ).map((r) => r.invoiceNumber)
      : (
          await db.ownerInvoicePayment.findMany({
            where: { companyId, receiptNumber: { startsWith } },
            select: { receiptNumber: true },
          })
        ).map((r) => r.receiptNumber);
  return nextSequenceNumber(prefix, year, highestSequenceNumber(prefix, year, numbers));
}

/**
 * A P2002 naming `field`. MongoDB reports the index name (camelCase fields inside it); PostgreSQL
 * reports the snake_case columns, even for these Prisma-declared @@unique indexes (P3 F1, measured:
 * ["owner_id", "period_key"]), so a camelCase test alone never matched there.
 */
export function isUniqueViolation(err: unknown, field: string): boolean {
  return uniqueViolationNamesField(err, field);
}

// ------------------------------------------------------------------ create

export type CreateLineInput = { unitId: string; rate: number };

export async function createOwnerInvoice(input: {
  companyId: string;
  ownerId: string;
  month: string;
  dueDate?: Date;
  invoiceDate?: Date;
  notes?: string | null;
  lines: CreateLineInput[];
  createdById?: string | null;
  scope: BuildingScope;
}) {
  const period = monthPeriod(input.month);
  const owner = await loadOwner(input.companyId, input.ownerId);

  const problem = validateLines(input.lines);
  if (problem) throw new OwnerInvoiceError(problem);

  // A manager's Buildings come first: the refusals after this one name the Owner and his Owner Invoice.
  if (input.scope) await assertLinesAndOwnerInScope(input.companyId, input.scope, period, owner.id, input.lines.map((l) => l.unitId));

  const existing = await findActiveInvoiceForPeriod(owner.id, period.key);
  if (existing) {
    // A manager is given the number only of an Owner Invoice he can see.
    const visible =
      !input.scope ||
      (await prisma.ownerInvoice.count({ where: { id: existing.id, ...ownerInvoiceVisibleWhere(input.scope) } })) > 0;
    throw new OwnerInvoiceError(
      visible
        ? `${owner.name} already has owner invoice ${existing.invoiceNumber} for ${period.key}`
        : `${owner.name} already has an owner invoice for ${period.key}`,
      409,
      "OWNER_INVOICE_EXISTS",
    );
  }

  // Lines may only bill Units this Owner held on the period's first day.
  const held = new Set(
    (await unitsOwnedOnFirstDay(input.companyId, period, [owner.id])).get(owner.id) ?? [],
  );
  const notHeld = input.lines.filter((l) => !held.has(l.unitId));
  if (notHeld.length) {
    throw new OwnerInvoiceError(
      `${notHeld.length} unit(s) were not owned by ${owner.name} on ${period.key}-01`,
    );
  }
  // Brief 17: and only Units that were in Property Management on that day. A line naming a Unit that
  // was not is REFUSED by name, never dropped in silence: the whole invoice is refused and nothing is
  // written. Checked here, in the service, so the run, a hand-made invoice and any job meet it alike.
  const outsidePm = await unitsOutsidePmOnFirstDay(input.companyId, period, input.lines.map((l) => l.unitId));
  if (outsidePm.size) await refuseUnitsOutsidePm(prisma, input.companyId, period, [...outsidePm]);
  const drafts = new Map(
    (await loadDraftLines(input.companyId, input.lines.map((l) => l.unitId))).map(
      (d) => [d.unitId, d],
    ),
  );
  assertInScope(input.scope, [...drafts.values()].map((d) => d.buildingId));

  const lines = sortDraftLines([...drafts.values()]).map((d, i) => {
    const rate = roundMoney(input.lines.find((l) => l.unitId === d.unitId)!.rate);
    return {
      companyId: input.companyId,
      unitId: d.unitId,
      buildingId: d.buildingId,
      unitLabel: d.unitLabel,
      buildingName: d.buildingName,
      unitTypeId: d.unitTypeId,
      unitTypeName: d.unitTypeName,
      rate,
      rateSource: lineRateSource({ amount: d.rate, source: d.rateSource }, rate),
      periodStart: period.start,
      periodEnd: period.end,
      amount: rate,
      sortOrder: i,
    };
  });

  const totalAmount = roundMoney(lines.reduce((s, l) => s + l.amount, 0));
  const dueDate = input.dueDate ?? defaultDueDate(period);
  const invoiceDate = input.invoiceDate ?? new Date();

  // Brief 19, ledger re-check R1: the Units of this invoice that stand in a Building with a Property
  // Management period. Each one's letting guard is made sure of here, outside the transaction, and
  // claimed inside it (below). An invoice with no such Unit takes exactly the path it took before.
  const guarded = await unitsUnderPmPeriod(input.companyId, lines);
  for (const unitId of guarded) await ensureUnitLettingGuard(prisma as unknown as Prisma.TransactionClient, input.companyId, unitId);
  let conflicted = false;

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        if (guarded.length) {
          // The guard first, then the rule again on this transaction's own reads: a start-date change
          // of the Building's period claims the same documents (building-attachment.service.ts), so
          // the two cannot both commit. Whichever is second is retried on a fresh snapshot, where
          // this check sees what the other committed and refuses exactly as the check above does.
          for (const unitId of guarded) await claimUnitLetting(tx, input.companyId, unitId);
          const nowOutside = await unitIdsOutsidePm(tx, input.companyId, null, period.start, [...new Set(lines.map((l) => l.unitId))]);
          if (nowOutside.length) await refuseUnitsOutsidePm(tx, input.companyId, period, nowOutside);
        }
        const invoiceNumber = await nextNumber(
          tx,
          "invoice",
          input.companyId,
          invoiceDate.getUTCFullYear(),
        );
        const created = await tx.ownerInvoice.create({
          data: {
            companyId: input.companyId,
            ownerId: owner.id,
            invoiceNumber,
            periodKey: period.key,
            periodStart: period.start,
            periodEnd: period.end,
            invoiceDate,
            dueDate,
            unitCount: lines.length,
            totalAmount,
            paidAmount: 0,
            balance: totalAmount,
            status: computeOwnerInvoiceStatus({
              totalAmount,
              paidAmount: 0,
              dueDate,
            }) as InvoiceStatus,
            notes: input.notes?.trim() || null,
            createdById: input.createdById ?? null,
            lines: { create: lines },
          },
          select: { ...ownerInvoiceListSelect },
        });
        // Owner Receivable against Owner Service Charge Income, with the invoice.
        await postOwnerInvoiceIssued(tx, {
          companyId: input.companyId,
          invoice: { id: created.id, invoiceNumber, ownerId: owner.id, invoiceDate },
          lines: lines.map((l) => ({ amount: l.amount, unitId: l.unitId, buildingId: l.buildingId })),
          createdById: input.createdById,
        });
        return created;
      });
    } catch (err) {
      if (isUniqueViolation(err, "periodKey")) {
        throw new OwnerInvoiceError(
          `${owner.name} already has an owner invoice for ${period.key}`,
          409,
          "OWNER_INVOICE_EXISTS",
        );
      }
      if (isUniqueViolation(err, "invoiceNumber")) continue;
      // Ledger re-check R1: only an invoice that claimed a guard can lose this conflict to a change of
      // its Unit at the same moment. It is tried again; nothing of the lost attempt was written.
      if (guarded.length && isRetryableWriteConflict(err)) {
        conflicted = true;
        continue;
      }
      throw err;
    }
  }
  if (conflicted) {
    throw new OwnerInvoiceError(`A unit of ${owner.name} was being changed by someone else at the same moment. No invoice was created. Try again.`, 409, "CONCURRENT_CHANGE");
  }
  throw new OwnerInvoiceError("Could not allocate an owner invoice number", 500);
}

/**
 * The refusal of a line for a Unit that is not in Property Management on the period's first day
 * (Brief 17), in one place so that the check before the transaction and the check inside it
 * (Brief 19, ledger re-check R1) say the same words with the same code.
 */
async function refuseUnitsOutsidePm(db: unknown, companyId: string, period: MonthPeriod, outside: readonly string[]): Promise<never> {
  const who = pmUnitsPhrase(await namePmUnits(db, companyId, [...outside]));
  throw new OwnerInvoiceError(
    `${who.subject} ${who.verb} not in Property Management for ${period.key}, so no owner service charge is owed for ${outside.length === 1 ? "it" : "them"}. ` +
      `An owner is charged because a service was agreed, not because they own the unit. No invoice was created.`,
    409,
    UNIT_NOT_IN_PROPERTY_MANAGEMENT,
  );
}

/**
 * Brief 19, ledger re-check R1. Of an invoice's lines, the Units in a Building that has a Property
 * Management period (begun, future or ended): the Units whose role a change of that period's start
 * could move. ONE read, of the period rows of the lines' Buildings; none found (every Building
 * before the tick existed) and nothing else is read or written.
 */
async function unitsUnderPmPeriod(companyId: string, lines: ReadonlyArray<{ unitId: string; buildingId?: string | null }>): Promise<string[]> {
  const buildingIds = [...new Set(lines.flatMap((l) => (l.buildingId ? [l.buildingId] : [])))];
  if (!buildingIds.length) return [];
  const periods = await prisma.pmBuildingAttachment.findMany({ where: { companyId, buildingId: { in: buildingIds } }, select: { buildingId: true } });
  if (!periods.length) return [];
  const attached = new Set(periods.map((p) => p.buildingId));
  return [...new Set(lines.filter((l) => l.buildingId && attached.has(l.buildingId)).map((l) => l.unitId))].sort();
}

// ------------------------------------------------------------------ generate

export type GeneratePreviewRow = {
  owner: { id: string; name: string; email: string; phone: string | null };
  unitCount: number;
  unitsWithoutRate: number;
  totalAmount: number;
  status: "READY" | "ALREADY_INVOICED" | "MISSING_RATES" | "OUT_OF_SCOPE";
  existingInvoice: { id: string; invoiceNumber: string } | null;
};

/**
 * One row per Owner holding Units on the period's first day (Owners with no
 * Units are left out). READY rows are what "Generate" creates. A manager's row counts the Units of his Buildings, and
 * names the month's Owner Invoice only when he can see it (`ownerInvoiceVisibleWhere`).
 */
export async function previewOwnerInvoiceGeneration(input: {
  companyId: string;
  month: string;
  scope: BuildingScope;
}) {
  const period = monthPeriod(input.month);
  const held = await unitsHeldOnFirstDay(input.companyId, period);
  const ownerIds = [...held.keys()];
  const [owners, existing, units, visibleInvoices] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: ownerIds }, companyId: input.companyId },
      select: { id: true, name: true, email: true, phone: true },
    }),
    prisma.ownerInvoice.findMany({
      where: { companyId: input.companyId, periodKey: period.key },
      select: { id: true, invoiceNumber: true, ownerId: true },
    }),
    loadDraftLines(input.companyId, [...held.values()].flat(), input.scope),
    input.scope
      ? prisma.ownerInvoice.findMany({
          where: { companyId: input.companyId, periodKey: period.key, ...ownerInvoiceVisibleWhere(input.scope) },
          select: { id: true },
        })
      : null,
  ]);
  const visibleIds = visibleInvoices && new Set(visibleInvoices.map((i) => i.id));
  const existingByOwner = new Map(existing.map((e) => [e.ownerId, e]));
  const lineByUnit = new Map(units.map((u) => [u.unitId, u]));

  const rows: GeneratePreviewRow[] = [];
  for (const owner of owners) {
    const heldUnitIds = held.get(owner.id) ?? [];
    const lines = heldUnitIds
      .map((id) => lineByUnit.get(id))
      .filter((l): l is DraftLine => Boolean(l));
    if (!lines.length) continue;
    const unitsWithoutRate = lines.filter((l) => l.rate == null).length;
    const inScope = !input.scope || lines.length === heldUnitIds.length;
    const ex = existingByOwner.get(owner.id) ?? null;
    rows.push({
      owner,
      unitCount: lines.length,
      unitsWithoutRate,
      totalAmount: roundMoney(lines.reduce((s, l) => s + (l.rate ?? 0), 0)),
      status: ex
        ? "ALREADY_INVOICED"
        : !inScope
          ? "OUT_OF_SCOPE"
          : unitsWithoutRate > 0
            ? "MISSING_RATES"
            : "READY",
      existingInvoice: ex && (!visibleIds || visibleIds.has(ex.id)) ? { id: ex.id, invoiceNumber: ex.invoiceNumber } : null,
    });
  }
  rows.sort((a, b) => a.owner.name.localeCompare(b.owner.name));

  const ready = rows.filter((r) => r.status === "READY");
  return {
    period: {
      key: period.key,
      start: period.start,
      end: period.end,
      defaultDueDate: defaultDueDate(period),
    },
    rows,
    totals: {
      owners: rows.length,
      ready: ready.length,
      units: ready.reduce((s, r) => s + r.unitCount, 0),
      amount: roundMoney(ready.reduce((s, r) => s + r.totalAmount, 0)),
    },
  };
}

/** Create one Owner Invoice per READY Owner; everyone else is skipped with a reason. */
export async function generateOwnerInvoices(input: {
  companyId: string;
  month: string;
  dueDate?: Date;
  ownerIds?: string[];
  createdById?: string | null;
  scope: BuildingScope;
}) {
  const preview = await previewOwnerInvoiceGeneration(input);
  const created: Array<{ id: string; invoiceNumber: string; ownerName: string; totalAmount: number }> = [];
  const skipped: Array<{ ownerId: string; ownerName: string; reason: string }> = [];

  const period = monthPeriod(input.month);
  for (const row of preview.rows) {
    if (input.ownerIds && !input.ownerIds.includes(row.owner.id)) continue;
    if (row.status !== "READY") {
      skipped.push({
        ownerId: row.owner.id,
        ownerName: row.owner.name,
        reason:
          row.status === "ALREADY_INVOICED"
            ? row.existingInvoice
              ? `Already invoiced (${row.existingInvoice.invoiceNumber})`
              : "Already invoiced"
            : row.status === "MISSING_RATES"
              ? `${row.unitsWithoutRate} unit(s) have no service charge rate — create this invoice manually`
              : "Has units outside your buildings",
      });
      continue;
    }
    try {
      const held = await unitsHeldOnFirstDay(input.companyId, period, [row.owner.id]);
      const drafts = await loadDraftLines(input.companyId, held.get(row.owner.id) ?? []);
      const inv = await createOwnerInvoice({
        companyId: input.companyId,
        ownerId: row.owner.id,
        month: input.month,
        dueDate: input.dueDate,
        createdById: input.createdById,
        scope: input.scope,
        lines: drafts.map((d) => ({ unitId: d.unitId, rate: d.rate ?? 0 })),
      });
      created.push({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        ownerName: row.owner.name,
        totalAmount: inv.totalAmount,
      });
    } catch (err) {
      skipped.push({
        ownerId: row.owner.id,
        ownerName: row.owner.name,
        reason: err instanceof Error ? err.message : "Failed to create",
      });
    }
  }
  return { period: preview.period, created, skipped };
}

// ------------------------------------------------------------------ read

export async function getOwnerInvoiceDetail(
  companyId: string,
  invoiceId: string,
  where: Prisma.OwnerInvoiceWhereInput = {},
) {
  const invoice = await prisma.ownerInvoice.findFirst({
    where: { id: invoiceId, companyId, ...where },
    select: {
      ...ownerInvoiceListSelect,
      cancelledById: true,
      lines: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          unitId: true,
          buildingId: true,
          unitLabel: true,
          buildingName: true,
          unitTypeId: true,
          unitTypeName: true,
          rate: true,
          rateSource: true,
          periodStart: true,
          periodEnd: true,
          amount: true,
        },
      },
      payments: {
        orderBy: { paidAt: "desc" },
        select: ownerInvoicePaymentSelect,
      },
    },
  });
  if (!invoice) throw new OwnerInvoiceError("Owner invoice not found", 404);
  const ownerBalance = await getOwnerBalance(invoice.owner.id, companyId);
  const summary = summarizeLines(invoice.lines);
  return {
    ...invoice,
    summary,
    ownerBalance,
    maxFromBalance: maxFromOwnerBalance({
      invoiceBalance: invoice.balance,
      ownerBalance,
    }),
  };
}

// ------------------------------------------------------------------ recompute

async function recomputeOwnerInvoice(
  tx: Prisma.TransactionClient,
  invoiceId: string,
) {
  const invoice = await tx.ownerInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      totalAmount: true,
      dueDate: true,
      status: true,
      payments: { where: { isCancelled: false }, select: { amount: true } },
    },
  });
  const totals = recomputeTotals({
    totalAmount: invoice.totalAmount,
    activePaymentAmounts: invoice.payments.map((p) => p.amount),
  });
  const status = computeOwnerInvoiceStatus({
    totalAmount: invoice.totalAmount,
    paidAmount: totals.paidAmount,
    dueDate: invoice.dueDate,
    cancelled: invoice.status === InvoiceStatus.CANCELLED,
  });
  return tx.ownerInvoice.update({
    where: { id: invoiceId },
    data: { ...totals, status: status as InvoiceStatus },
    select: { id: true, balance: true, paidAmount: true, status: true },
  });
}

// ------------------------------------------------------------------ cancel invoice

export async function cancelOwnerInvoice(input: {
  companyId: string;
  invoiceId: string;
  reason: string;
  userId?: string | null;
  scope: BuildingScope;
}) {
  const reason = input.reason.trim();
  if (!reason) throw new OwnerInvoiceError("A reason is required to cancel");
  const invoice = await prisma.ownerInvoice.findFirst({
    where: { id: input.invoiceId, companyId: input.companyId },
    select: {
      id: true,
      status: true,
      periodKey: true,
      invoiceNumber: true,
      lines: { select: { buildingId: true } },
      _count: { select: { payments: { where: { isCancelled: false } } } },
    },
  });
  if (!invoice) throw new OwnerInvoiceError("Owner invoice not found", 404);
  assertInScope(input.scope, invoice.lines.map((l) => l.buildingId));
  const check = canCancelOwnerInvoice({
    status: invoice.status,
    activePaymentCount: invoice._count.payments,
  });
  if (!check.ok) throw new OwnerInvoiceError(check.error, 409, "OWNER_INVOICE_HAS_PAYMENTS");

  return prisma.$transaction(async (tx) => {
    // Re-check inside the transaction so a payment recorded meanwhile blocks it.
    const active = await tx.ownerInvoicePayment.count({
      where: { ownerInvoiceId: invoice.id, isCancelled: false },
    });
    if (active > 0) {
      throw new OwnerInvoiceError(
        "Cancel this owner invoice's payments first",
        409,
        "OWNER_INVOICE_HAS_PAYMENTS",
      );
    }
    const cancelled = await tx.ownerInvoice.update({
      where: { id: invoice.id },
      data: {
        status: InvoiceStatus.CANCELLED,
        balance: 0,
        cancelReason: reason,
        cancelledAt: new Date(),
        cancelledById: input.userId ?? null,
        periodKey: cancelledPeriodKey(invoice.periodKey, invoice.id),
      },
      select: ownerInvoiceListSelect,
    });
    // A Reversal of its Journal Entry; the invoice stays, marked Cancelled.
    await reverseOwnerInvoiceIssued(tx, {
      companyId: input.companyId,
      invoiceId: invoice.id,
      reason,
      userId: input.userId,
    });
    return cancelled;
  });
}

// ------------------------------------------------------------------ payments

export async function recordOwnerInvoicePayment(input: {
  companyId: string;
  invoiceId: string;
  amount: number;
  source: "OWNER_BALANCE" | "ACCOUNT";
  accountId?: string | null;
  paymentMethodId?: string | null;
  reference?: string | null;
  notes?: string | null;
  paidAt?: Date;
  recordedById?: string | null;
  scope: BuildingScope;
}) {
  const currency = await companyCurrency(input.companyId);
  const fmt = (n: number) => formatMoney(n, currency);

  const invoice = await prisma.ownerInvoice.findFirst({
    where: { id: input.invoiceId, companyId: input.companyId },
    select: {
      id: true,
      invoiceNumber: true,
      ownerId: true,
      status: true,
      lines: { select: { buildingId: true } },
    },
  });
  if (!invoice) throw new OwnerInvoiceError("Owner invoice not found", 404);
  assertInScope(input.scope, invoice.lines.map((l) => l.buildingId));
  if (invoice.status === InvoiceStatus.CANCELLED || invoice.status === InvoiceStatus.PAID) {
    throw new OwnerInvoiceError("Cannot record a payment on a cancelled or fully paid owner invoice");
  }

  if (input.source === "ACCOUNT") {
    if (!input.accountId) throw new OwnerInvoiceError("Choose a Cash & Bank account");
    if (!input.paymentMethodId) throw new OwnerInvoiceError("Choose a payment method");
    const [account, method] = await Promise.all([
      prisma.account.findFirst({
        where: { id: input.accountId, companyId: input.companyId, isDeleted: false, isActive: true, ...COMPANY_BOOK }, // brief 9 AS (R6-E-1): never an association's money Account
        select: { id: true },
      }),
      prisma.paymentMethod.findFirst({
        where: { id: input.paymentMethodId, companyId: input.companyId, isDeleted: false, isActive: true },
        select: { id: true },
      }),
    ]);
    if (!account) throw new OwnerInvoiceError("Cash & Bank account not found");
    if (!method) throw new OwnerInvoiceError("Payment method not found");
  }

  const paidAt = input.paidAt ?? new Date();
  const amount = roundMoney(input.amount);
  // Decided once, before anything is written: for the refusal and for the answer.
  const balanceGiven =
    input.source !== "OWNER_BALANCE" ||
    (await ownersWithBalanceGiven(input.companyId, [invoice.ownerId], input.scope)).has(invoice.ownerId);

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      // The payment, its invoice balance and the Cash & Bank credit commit together; the answer is read before they do.
      const payment = await withCashAndBankTransaction(async (tx) => {
        const fresh = await tx.ownerInvoice.findUniqueOrThrow({
          where: { id: invoice.id },
          select: { balance: true, status: true },
        });
        if (fresh.status === InvoiceStatus.CANCELLED) {
          throw new OwnerInvoiceError("Owner invoice is cancelled");
        }
        await assertBooksOpenFor(tx, input.companyId, paidAt, "The payment date");
        const ownerBalance =
          input.source === "OWNER_BALANCE"
            ? await getOwnerBalance(invoice.ownerId, input.companyId, tx)
            : undefined;
        const check = checkPaymentAmount({
          amount,
          invoiceBalance: fresh.balance,
          source: input.source,
          ownerBalance,
          ownerBalanceWithheld: !balanceGiven,
          formatMoney: fmt,
        });
        if (!check.ok) throw new OwnerInvoiceError(check.error);

        const receiptNumber = await nextNumber(
          tx,
          "receipt",
          input.companyId,
          paidAt.getUTCFullYear(),
        );
        const payment = await tx.ownerInvoicePayment.create({
          data: {
            companyId: input.companyId,
            ownerInvoiceId: invoice.id,
            ownerId: invoice.ownerId,
            amount,
            source:
              input.source === "OWNER_BALANCE"
                ? OwnerInvoicePaymentSource.OWNER_BALANCE
                : OwnerInvoicePaymentSource.ACCOUNT,
            accountId: input.source === "ACCOUNT" ? input.accountId : null,
            paymentMethodId: input.source === "ACCOUNT" ? input.paymentMethodId : null,
            reference: input.reference?.trim() || null,
            notes: input.notes?.trim() || null,
            paidAt,
            receiptNumber,
            invoiceBalanceAfter: roundMoney(Math.max(fresh.balance - amount, 0)),
            recordedById: input.recordedById ?? null,
          },
          select: { id: true },
        });

        if (input.source === "OWNER_BALANCE") {
          const entry = await postOwnerLedgerEntry(
            {
              companyId: input.companyId,
              ownerId: invoice.ownerId,
              type: OwnerLedgerType.OWNER_INVOICE_PAYMENT,
              amount,
              note: `Owner invoice ${invoice.invoiceNumber} paid from balance (${receiptNumber})`,
              referenceType: OWNER_INVOICE_PAYMENT_REF,
              referenceId: payment.id,
              recordedById: input.recordedById,
            },
            tx,
          );
          await tx.ownerInvoicePayment.update({
            where: { id: payment.id },
            data: {
              ownerLedgerTransactionId: entry.id,
              ownerBalanceAfter: entry.runningBalance,
            },
          });
        } else {
          // Lands in the chosen Cash & Bank Account like a tenant Payment; Owner Ledger untouched.
          await postCashAndBank(tx, {
            companyId: input.companyId,
            entries: planOwnerInvoicePaymentEntries({
              source: input.source,
              accountId: input.accountId,
              amount,
            }),
            description: `Owner invoice payment ${receiptNumber} (${invoice.invoiceNumber})`,
            referenceType: OWNER_INVOICE_PAYMENT_REF,
            referenceId: payment.id,
            requireActive: true,
          });
        }

        await postOwnerInvoicePaymentBooks(tx, {
          companyId: input.companyId,
          payment: {
            id: payment.id,
            receiptNumber,
            source: input.source,
            accountId: input.accountId,
            ownerId: invoice.ownerId,
            amount,
            paidAt,
          },
          invoiceNumber: invoice.invoiceNumber,
          recordedById: input.recordedById,
        });

        await recomputeOwnerInvoice(tx, invoice.id);
        return getOwnerInvoicePayment(input.companyId, payment.id, {}, tx);
      });
      return balanceGiven ? payment : { ...payment, ownerBalanceAfter: null };
    } catch (err) {
      if (isUniqueViolation(err, "receiptNumber")) continue;
      throw err;
    }
  }
  throw new OwnerInvoiceError("Could not allocate a receipt number", 500);
}

export async function getOwnerInvoicePayment(
  companyId: string,
  paymentId: string,
  where: Prisma.OwnerInvoicePaymentWhereInput = {},
  db: Prisma.TransactionClient = prisma,
) {
  const payment = await db.ownerInvoicePayment.findFirst({
    where: { id: paymentId, companyId, ...where },
    select: ownerInvoicePaymentSelect,
  });
  if (!payment) throw new OwnerInvoiceError("Owner invoice payment not found", 404);
  return payment;
}

/** Cancel a payment and reverse its effect (Owner Ledger debit or Cash & Bank credit). */
export async function cancelOwnerInvoicePayment(input: {
  companyId: string;
  paymentId: string;
  reason: string;
  userId?: string | null;
  scope: BuildingScope;
}) {
  const reason = input.reason.trim();
  if (!reason) throw new OwnerInvoiceError("A reason is required to cancel");
  const payment = await prisma.ownerInvoicePayment.findFirst({
    where: { id: input.paymentId, companyId: input.companyId },
    select: {
      id: true,
      amount: true,
      source: true,
      accountId: true,
      ownerId: true,
      receiptNumber: true,
      paidAt: true,
      isCancelled: true,
      ownerInvoiceId: true,
      ownerInvoice: {
        select: { invoiceNumber: true, lines: { select: { buildingId: true } } },
      },
    },
  });
  if (!payment) throw new OwnerInvoiceError("Owner invoice payment not found", 404);
  assertInScope(input.scope, payment.ownerInvoice.lines.map((l) => l.buildingId));
  if (payment.isCancelled) throw new OwnerInvoiceError("Payment is already cancelled", 409);
  // Decided before anything is written, as when a payment is recorded; so is the answer read before the commit.
  const balanceGiven =
    payment.source !== OwnerInvoicePaymentSource.OWNER_BALANCE ||
    (await ownersWithBalanceGiven(input.companyId, [payment.ownerId], input.scope)).has(payment.ownerId);

  const cancelled = await withCashAndBankTransaction(async (tx) => {
    await assertBooksOpenFor(tx, input.companyId, payment.paidAt, "This payment");
    const updated = await tx.ownerInvoicePayment.updateMany({
      where: { id: payment.id, isCancelled: false },
      data: {
        isCancelled: true,
        cancelledAt: new Date(),
        cancelReason: reason,
        cancelledById: input.userId ?? null,
      },
    });
    if (updated.count === 0) throw new OwnerInvoiceError("Payment is already cancelled", 409);

    if (payment.source === OwnerInvoicePaymentSource.OWNER_BALANCE) {
      await tx.ownerLedgerTransaction.updateMany({
        where: {
          companyId: input.companyId,
          ownerId: payment.ownerId,
          referenceId: payment.id,
          type: OwnerLedgerType.OWNER_INVOICE_PAYMENT,
          isDeleted: false,
        },
        data: { isDeleted: true },
      });
      await recalculateOwnerRunningBalances(tx, input.companyId, payment.ownerId);
    } else {
      // Reversal may hit an account deactivated since (not deleted).
      await postCashAndBank(tx, {
        companyId: input.companyId,
        entries: planOwnerInvoicePaymentCancellationEntries({
          source: payment.source,
          accountId: payment.accountId,
          amount: payment.amount,
        }),
        description: `Owner invoice payment cancelled ${payment.receiptNumber} (${payment.ownerInvoice.invoiceNumber})`,
        referenceType: OWNER_INVOICE_PAYMENT_CANCEL_REF,
        referenceId: payment.id,
      });
    }
    await reverseOwnerInvoicePaymentBooks(tx, {
      companyId: input.companyId,
      paymentId: payment.id,
      reason,
      userId: input.userId,
    });

    await recomputeOwnerInvoice(tx, payment.ownerInvoiceId);
    return getOwnerInvoicePayment(input.companyId, payment.id, {}, tx);
  });
  return balanceGiven ? cancelled : { ...cancelled, ownerBalanceAfter: null };
}

// ------------------------------------------------------------------ owner profile totals

/**
 * Owner profile stat cards: unpaid Owner Invoices and this year's payments. A manager's sums take only invoices with
 * every line in his Buildings. Where one with lines outside them too would belong in a sum, the figure is left out
 * (null), as in the Owner Invoice totals; it still counts as an open invoice.
 */
export async function ownerServiceChargeTotals(input: {
  companyId: string;
  ownerId: string;
  scope: BuildingScope;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const yearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const openWhere: Prisma.OwnerInvoiceWhereInput = {
    companyId: input.companyId,
    ownerId: input.ownerId,
    status: { in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE] },
  };
  const paidWhere: Prisma.OwnerInvoicePaymentWhereInput = {
    companyId: input.companyId,
    ownerId: input.ownerId,
    isCancelled: false,
    paidAt: { gte: yearStart },
  };
  const whole = input.scope ? ownerInvoiceWholeWhere(input.scope) : null;
  const inPart = input.scope && { AND: [ownerInvoiceVisibleWhere(input.scope), { lines: { some: lineOutside(input.scope) } }] };
  const [open, paid, openInPart, paidInPart] = await Promise.all([
    prisma.ownerInvoice.aggregate({ where: { ...openWhere, ...whole }, _sum: { balance: true }, _count: { _all: true } }),
    prisma.ownerInvoicePayment.aggregate({ where: { ...paidWhere, ...(whole && { ownerInvoice: whole }) }, _sum: { amount: true } }),
    inPart ? prisma.ownerInvoice.count({ where: { ...openWhere, ...inPart } }) : 0,
    inPart ? prisma.ownerInvoicePayment.count({ where: { ...paidWhere, ownerInvoice: inPart } }) : 0,
  ]);
  return {
    outstanding: openInPart ? null : roundMoney(open._sum.balance ?? 0),
    openInvoices: open._count._all + openInPart,
    paidThisYear: paidInPart ? null : roundMoney(paid._sum.amount ?? 0),
  };
}
