import { syncInvoiceBooks } from "@/services/financial/rent-postings.service";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { LeaseStatus, UtilityType, type Prisma } from "@prisma/client";
import { notTrue, nullOrUnset } from "@/utils/mongo-filters";
import prisma from "@/lib/prisma";
// The fifth ruling (the owner, 16 November 2026): a service charge is raised only inside Property
// Management, judged on the charge's own period. The same shared predicate ruling C's guards use.
import { assertUnitsInPm } from "@/business/pm/pm-unit-scope";
import { utcDayOf } from "@/business/pm/reservation/reservation-rules";
import { UTILITY_CHARGE_PERIOD_INDEX } from "@/lib/partial-unique-indexes";
import { uniqueViolationIsIndex } from "@/lib/unique-violation";
import {
  computeInvoiceStatus,
  generateInvoiceNumber,
} from "@/services/financial/account-ledger.service";
import { recomputeInvoiceBalances } from "@/services/financial/invoice.service";
import {
  addChargesToInvoice,
  placeUtilityCharge,
  priceUtilityCharge,
  type UtilityChargeType,
  type UtilitiesPeriodMode,
} from "./utility-charge-rules";

export class UtilityChargeError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
    this.name = "UtilityChargeError";
  }
}

/** The overlap refusal: the Unit already has a charge of this type for the period (409). */
export function utilityChargeOverlapError(type: UtilityChargeType): UtilityChargeError {
  return new UtilityChargeError(`This unit already has a ${type.toLowerCase()} charge for that period`, 409);
}

/**
 * M14: a P2002 on UtilityCharge_companyId_unitId_type_periodStart_key (MongoDB) or
 * utility_charge_company_id_unit_id_type_period_start_live_key (PostgreSQL, migration 0005). A
 * second charge for the same Unit, type and period start written by a concurrent run (both passed
 * the overlap check) is refused by the native partial unique index; the caller answers it as the
 * overlap refusal. MongoDB names the index; PostgreSQL names only its columns (P3 F1, measured), so
 * both are matched (src/lib/unique-violation.ts).
 */
export function isUtilityChargePeriodTaken(err: unknown): boolean {
  return uniqueViolationIsIndex(err, UTILITY_CHARGE_PERIOD_INDEX, ["companyId", "unitId", "type", "periodStart"]);
}

/**
 * M14: the overlap refusal after the partial unique index refused one of `charges`: the first whose
 * Unit, type and period start another live charge now holds (`id`: the charge itself, when it is
 * being moved rather than created).
 */
export async function periodTakenRefusal(
  companyId: string,
  charges: Array<{ id?: string; unitId: string; type: UtilityChargeType; periodStart: Date | string }>,
): Promise<UtilityChargeError> {
  for (const charge of charges) {
    const taken = await prisma.utilityCharge.findFirst({
      where: {
        companyId,
        unitId: charge.unitId,
        type: charge.type,
        periodStart: new Date(charge.periodStart),
        isDeleted: false,
        ...(charge.id ? { id: { not: charge.id } } : {}),
      },
      select: { id: true },
    });
    if (taken) return utilityChargeOverlapError(charge.type);
  }
  return utilityChargeOverlapError(charges[0]?.type ?? "WATER");
}

export type InHouseRate = {
  utilityCompanyId: string;
  ratePerUnit: number | null;
  fixedAmount: number | null;
  unitLabel: string;
};

export type InHouseRates = Partial<Record<UtilityChargeType, InHouseRate>>;

/**
 * Rates of the Company's in-house Utility Providers that serve a Building
 * (a provider with no assigned Buildings serves them all). This is the rule billing uses
 * (`prepareUtilityCharge`), and the one every screen that shows a Unit's rates must use.
 *
 * `buildingId` null is a Unit with no Building, a Plot (ADR-028). Only a company-wide provider
 * (empty assignedBuildingIds) serves it; a provider assigned to particular Buildings never does.
 * The owner's ruling (round 10, H review F4; R10-R15 (a)): billing is right, and a screen shows
 * the company-wide rates the Plot will actually be billed at.
 */
export async function inHouseRatesForBuilding(
  companyId: string,
  buildingId: string | null,
): Promise<InHouseRates> {
  const providers = await prisma.utilityCompany.findMany({
    where: {
      parentCompanyId: companyId,
      isOwnCompanyUtility: true,
      isActive: true,
      isDeleted: false,
    },
    select: {
      id: true,
      type: true,
      ratePerUnit: true,
      fixedAmount: true,
      unitLabel: true,
      assignedBuildingIds: true,
    },
    orderBy: { createdAt: "asc" },
  });
  const out: InHouseRates = {};
  for (const p of providers) {
    const serves = p.assignedBuildingIds.length === 0 || (buildingId != null && p.assignedBuildingIds.includes(buildingId));
    if (!serves || out[p.type]) continue;
    out[p.type] = {
      utilityCompanyId: p.id,
      ratePerUnit: p.ratePerUnit,
      fixedAmount: p.fixedAmount,
      unitLabel: p.unitLabel,
    };
  }
  return out;
}

/**
 * A per-request reader of `inHouseRatesForBuilding`, read once per Building and once for the
 * Units with no Building. The bulk rent run preview and the utility unit list read rates through
 * it, so the screen and the charge agree for every Unit, a Plot included (R10-R15 (a)).
 */
export function inHouseRateReader(companyId: string): (buildingId: string | null) => Promise<InHouseRates> {
  const read = new Map<string | null, InHouseRates>();
  return async (buildingId) => {
    const known = read.get(buildingId);
    if (known) return known;
    const rates = await inHouseRatesForBuilding(companyId, buildingId);
    read.set(buildingId, rates);
    return rates;
  };
}

/** Last Meter Reading for a Unit: latest Utility Charge, else latest in-house Utility Bill. */
export async function previousMeterReading(
  companyId: string,
  unitId: string,
  type: UtilityChargeType,
  utilityCompanyId?: string,
): Promise<number> {
  const lastCharge = await prisma.utilityCharge.findFirst({
    where: { companyId, unitId, type, isDeleted: false, currentReading: { not: null } },
    orderBy: { periodEnd: "desc" },
    select: { currentReading: true },
  });
  if (lastCharge?.currentReading != null) return lastCharge.currentReading;
  if (!utilityCompanyId) return 0;
  const lastBill = await prisma.utilityBill.findFirst({
    where: { utilityCompanyId, unitId, status: { not: "CANCELLED" } },
    orderBy: { issueDate: "desc" },
    select: { currentReading: true },
  });
  return lastBill?.currentReading ?? 0;
}

async function activeLeaseForUnit(companyId: string, unitId: string) {
  const lease = await prisma.lease.findFirst({
    where: { companyId, unitId, status: LeaseStatus.ACTIVE, isDeleted: false },
    orderBy: { startDate: "desc" },
    include: {
      unit: { select: { id: true, buildingId: true } },
      tenants: {
        where: { isDeleted: false, isActive: true },
        select: { tenantId: true, role: true },
      },
    },
  });
  if (!lease) return null;
  const primary =
    lease.tenants.find((t) => t.role === "PRIMARY") ??
    lease.tenants.find((t) => t.role !== "GUARANTOR");
  if (!primary) return null;
  return { lease, tenantId: primary.tenantId };
}

/** A Utility Charge that no Invoice carries. */
const unbilledCharge = () => ({ AND: [nullOrUnset("invoiceId", "UtilityCharge")], isDeleted: false }) satisfies Prisma.UtilityChargeWhereInput;
/** One that waits to be billed. A zero charge (no usage) only records the Meter Reading; it is never billed. */
const waitingCharge = () => ({ ...unbilledCharge(), amount: { gt: 0 } }) satisfies Prisma.UtilityChargeWhereInput;

/**
 * Add the waiting charges `where` finds to an Invoice, inside the money transaction, and refresh its totals.
 * The charges and the Invoice are read here, in the transaction that writes them: a charge another request
 * has billed is no longer waiting, and two requests adding to one Invoice conflict and one is re-run. An
 * Invoice cancelled or deleted meanwhile takes none; the charges keep waiting. Returns how many were added.
 */
async function addWaitingChargesToInvoice(
  db: Prisma.TransactionClient,
  invoiceId: string,
  where: Prisma.UtilityChargeWhereInput,
): Promise<number> {
  const invoice = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  if (invoice.status === "CANCELLED" || invoice.isDeleted) return 0;
  const charges = await db.utilityCharge.findMany({
    where: { ...where, ...waitingCharge(), companyId: invoice.companyId },
    select: { id: true, type: true, amount: true },
  });
  if (charges.length === 0) return 0;
  const next = addChargesToInvoice(invoice, charges);
  await db.invoice.update({
    where: { id: invoiceId },
    data: {
      ...next,
      status: computeInvoiceStatus(next.totalAmount, invoice.paidAmount, invoice.dueDate) as never,
    },
  });
  await db.utilityCharge.updateMany({
    where: { id: { in: charges.map((c) => c.id) } },
    data: { invoiceId },
  });
  // Re-post the Invoice's Journal Entry with its new Utility Income (same transaction).
  await syncInvoiceBooks(db, { companyId: invoice.companyId, invoiceId });
  return charges.length;
}

/** Bill every waiting charge of a lease (up to `upTo`) on one utility-only Invoice. */
export async function invoicePendingUtilityCharges(input: {
  companyId: string;
  leaseId: string;
  upTo?: Date;
}): Promise<{ invoiceId: string; invoiceNumber: string } | null> {
  const lease = await prisma.lease.findUniqueOrThrow({
    where: { id: input.leaseId },
    select: { unitId: true, unit: { select: { buildingId: true } } },
  });
  const dueDate = new Date();

  // M3: the number comes from the Company's counter inside the transaction; the
  // retrying runner re-runs the whole invoice on a write conflict. The waiting charges are read here too,
  // so a charge another request has just billed is not billed again.
  const invoice = await withCashAndBankTransaction(async (tx) => {
    const pending = await tx.utilityCharge.findMany({
      where: {
        companyId: input.companyId,
        leaseId: input.leaseId,
        ...waitingCharge(),
        ...(input.upTo ? { periodEnd: { lte: input.upTo } } : {}),
      },
      orderBy: { periodEnd: "asc" },
    });
    if (pending.length === 0) return null;
    const amounts = addChargesToInvoice(
      { waterAmount: null, electricityAmount: null, wasteAmount: null, totalAmount: 0, paidAmount: 0 },
      pending,
    );
    const periodStart = new Date(Math.min(...pending.map((c) => c.periodStart.getTime())));
    const periodEnd = new Date(Math.max(...pending.map((c) => c.periodEnd.getTime())));
    const invoiceNumber = await generateInvoiceNumber(input.companyId, tx);
    const created = await tx.invoice.create({
      data: {
        companyId: input.companyId,
        tenantId: pending[pending.length - 1].tenantId,
        unitId: lease.unitId,
        buildingId: lease.unit.buildingId,
        leaseId: input.leaseId,
        invoiceNumber,
        isUtilityOnly: true,
        rentAmount: 0,
        securityDepositAmount: null,
        includesSecurityDeposit: false,
        ...amounts,
        paidAmount: 0,
        status: computeInvoiceStatus(amounts.totalAmount, 0, dueDate) as never,
        dueDate,
        periodStartDate: periodStart,
        periodEndDate: periodEnd,
        notes: "Utility charges",
      },
    });
    await tx.utilityCharge.updateMany({
      where: { id: { in: pending.map((c) => c.id) } },
      data: { invoiceId: created.id },
    });
    await syncInvoiceBooks(tx, { companyId: input.companyId, invoiceId: created.id });
    return created;
  });
  return invoice && { invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber };
}

/**
 * Hook for every newly created rent Invoice: add the lease's waiting Utility
 * Charges for periods up to the Invoice's period end. With
 * `utilitiesPeriod: "PREVIOUS_MONTH"` only charges whose period ended before
 * the rent period starts are added (the current period's charges wait for the
 * next rent Invoice). With an explicit `period`, only waiting charges inside
 * that Billing Period are added (the utilities month chosen for the Invoice).
 */
export async function attachPendingUtilityCharges(
  invoiceId: string,
  opts: {
    utilitiesPeriod?: UtilitiesPeriodMode;
    period?: { periodStart: Date; periodEnd: Date };
  } = {},
): Promise<void> {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      companyId: true,
      leaseId: true,
      periodStartDate: true,
      periodEndDate: true,
      isUtilityOnly: true,
    },
  });
  if (!invoice?.leaseId || invoice.isUtilityOnly) return;
  const periodFilter: Prisma.UtilityChargeWhereInput = opts.period
    ? {
        // ±1 day: charges entered elsewhere may be stored at UTC rather than local midnight.
        periodStart: { gte: new Date(opts.period.periodStart.getTime() - 86_400_000) },
        periodEnd: { lte: new Date(opts.period.periodEnd.getTime() + 86_400_000) },
      }
    : {
        periodEnd:
          opts.utilitiesPeriod === "PREVIOUS_MONTH"
            ? { lt: invoice.periodStartDate }
            : { lte: invoice.periodEndDate },
      };
  const leaseId = invoice.leaseId;
  const added = await withCashAndBankTransaction((tx) => addWaitingChargesToInvoice(tx, invoice.id, { leaseId, ...periodFilter }));
  if (added === 0) return;
  await recomputeInvoiceBalances(invoice.id);
}

export type PreparedUtilityCharge = Prisma.UtilityChargeUncheckedCreateInput & {
  type: UtilityType;
  amount: number;
};

/**
 * Validate and price a Utility Charge for a Unit's current lease without saving
 * it: previous Meter Reading, in-house rate, no overlap with an existing charge.
 * Throws UtilityChargeError with a user-facing message.
 */
export async function prepareUtilityCharge(input: {
  companyId: string;
  unitId: string;
  type: UtilityChargeType;
  periodStart: Date;
  periodEnd: Date;
  currentReading?: number | null;
  readingDate?: Date | null;
  meterSerial?: string | null;
  notes?: string | null;
  createdById?: string | null;
  /** When billing on a specific lease's Invoice, the charge must belong to it. */
  leaseId?: string | null;
}): Promise<PreparedUtilityCharge> {
  if (input.periodEnd < input.periodStart) {
    throw new UtilityChargeError("Period end must be on or after period start");
  }
  const occupied = await activeLeaseForUnit(input.companyId, input.unitId);
  if (!occupied) {
    throw new UtilityChargeError("Unit has no active lease with a tenant to bill");
  }
  const { lease, tenantId } = occupied;
  if (input.leaseId && input.leaseId !== lease.id) {
    throw new UtilityChargeError("Services can only be billed on the unit's active lease");
  }

  const rates = await inHouseRatesForBuilding(input.companyId, lease.unit.buildingId);
  const rate = rates[input.type];
  if (!rate) {
    throw new UtilityChargeError(
      `No in-house ${input.type.toLowerCase()} provider is set up for this building`,
    );
  }

  const overlapping = await prisma.utilityCharge.findFirst({
    where: {
      companyId: input.companyId,
      unitId: input.unitId,
      type: input.type,
      isDeleted: false,
      periodStart: { lte: input.periodEnd },
      periodEnd: { gte: input.periodStart },
    },
    select: { id: true },
  });
  if (overlapping) {
    throw utilityChargeOverlapError(input.type);
  }

  const previousReading =
    input.type === "WASTE"
      ? null
      : await previousMeterReading(input.companyId, input.unitId, input.type, rate.utilityCompanyId);
  let priced;
  try {
    priced = priceUtilityCharge({
      type: input.type,
      previousReading,
      currentReading: input.currentReading,
      ratePerUnit: rate.ratePerUnit,
      fixedAmount: rate.fixedAmount,
    });
  } catch (err) {
    throw new UtilityChargeError(err instanceof Error ? err.message : "Invalid service bill");
  }

  const unitSerials = await prisma.unit.findUnique({
    where: { id: input.unitId },
    select: { electricityMeterSerial: true, waterMeterSerial: true },
  });
  const defaultSerial =
    input.type === "ELECTRICITY"
      ? unitSerials?.electricityMeterSerial
      : input.type === "WATER"
        ? unitSerials?.waterMeterSerial
        : null;

  return {
    companyId: input.companyId,
    unitId: input.unitId,
    leaseId: lease.id,
    tenantId,
    utilityCompanyId: rate.utilityCompanyId,
    type: input.type,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    ...priced,
    readingDate: input.type === "WASTE" ? null : input.readingDate ?? new Date(),
    meterSerial: input.type === "WASTE" ? null : input.meterSerial?.trim() || defaultSerial || null,
    notes: input.notes ?? undefined,
    createdById: input.createdById ?? undefined,
  };
}

/**
 * THE FIFTH RULING: A SERVICE CHARGE IS RAISED ONLY INSIDE PROPERTY MANAGEMENT (the owner,
 * 16 November 2026, 15:40).
 *
 *   "`recordUtilityCharge` refuses outside Property Management, judged on the days of the charge's
 *    own period, never on today - the same shape and the same sentence as ruling C.
 *
 *    The consumption is real, so the instinct is to allow it like rent. But the question is not
 *    whether the water was used; it is whether we are the party entitled to bill for it. Outside the
 *    role we are not. That closes the last unguarded money writer on the pinned list."
 *
 * Judged on the PERIOD, not on today, which is the whole point: a charge entered in April for March
 * is judged on March's days. There is no running-lease exception here, unlike ruling J's invoices:
 * he did not grant one, and the reason he gave is that entitlement to bill for consumption is not
 * the same question as a fee agreed when a lease began.
 */
export function assertUtilityChargeUnitInPm(
  db: unknown,
  companyId: string,
  unitId: string,
  period: { start: Date; end: Date },
): Promise<void> {
  return assertUnitsInPm(db, {
    companyId,
    unitIds: [unitId],
    on: utcDayOf(period.start),
    through: utcDayOf(period.end),
    sentence: (who) =>
      `${who.subject} ${who.verb} not in Property Management for the days of this service charge, so it cannot be billed on it. ` +
      `Add the unit to Property Management on its building's page for those days first. Nothing was changed.`,
  });
}

/**
 * Record an in-house Utility Charge for a Unit's current lease — from a Meter
 * Reading (electricity, water) or the flat fee (waste) — and bill it.
 */
export async function recordUtilityCharge(input: Parameters<typeof prepareUtilityCharge>[0]) {
  /*
   * THE ROLE QUESTION IS ASKED FIRST, before anything about the charge is worked out.
   *
   * It began life after `prepareUtilityCharge`, and the tests caught what that cost: a unit outside
   * Property Management whose building had no in-house provider was told "no provider is set up"
   * instead of being refused on the role. The owner's refusals are supposed to say the true reason,
   * and the role is the first thing that makes a charge wrong - so it is the first thing checked,
   * and the answer does not depend on how the building happens to be configured.
   */
  await assertUtilityChargeUnitInPm(prisma, input.companyId, input.unitId, {
    start: new Date(input.periodStart),
    end: new Date(input.periodEnd),
  });
  const prepared = await prepareUtilityCharge(input);
  const lease = await prisma.lease.findUniqueOrThrow({
    where: { id: prepared.leaseId },
    select: { id: true, rentAmount: true },
  });

  // M14: a concurrent entry that also passed the overlap check is refused by the index.
  const charge = await prisma.utilityCharge.create({ data: prepared }).catch((err: unknown) => {
    throw isUtilityChargePeriodTaken(err) ? utilityChargeOverlapError(prepared.type) : err;
  });

  // No usage, nothing to bill: the charge only records the Meter Reading.
  if (!(charge.amount > 0)) {
    return prisma.utilityCharge.findUniqueOrThrow({
      where: { id: charge.id },
      include: { invoice: { select: { id: true, invoiceNumber: true, status: true } } },
    });
  }

  // Placed and added in one money transaction: the Invoice chosen is still unpaid and still live when the
  // charge lands on it, and a charge another request has already billed is left where it is.
  const placement = await withCashAndBankTransaction(async (tx) => {
    const invoices = await tx.invoice.findMany({
      where: { companyId: input.companyId, leaseId: lease.id, isDeleted: false, AND: [notTrue("isUtilityOnly", "Invoice")] },
      select: { id: true, periodStartDate: true, periodEndDate: true, paidAmount: true, status: true },
    });
    const place = placeUtilityCharge({
      leaseRent: lease.rentAmount,
      chargePeriodEnd: input.periodEnd,
      invoices,
    });
    if (place.kind === "ATTACH") await addWaitingChargesToInvoice(tx, place.invoiceId, { id: charge.id });
    return place;
  });

  if (placement.kind === "ATTACH") {
    await recomputeInvoiceBalances(placement.invoiceId);
  } else if (placement.kind === "UTILITY_ONLY") {
    await invoicePendingUtilityCharges({
      companyId: input.companyId,
      leaseId: lease.id,
      upTo: input.periodEnd,
    });
  }

  return prisma.utilityCharge.findUniqueOrThrow({
    where: { id: charge.id },
    include: { invoice: { select: { id: true, invoiceNumber: true, status: true } } },
  });
}

/**
 * Remove a charge that has not been billed yet. The write itself decides, in the money transaction: a request
 * that bills the charge at the same moment conflicts with it, and the one re-run sees what the other did.
 */
export async function deletePendingUtilityCharge(companyId: string, chargeId: string) {
  await withCashAndBankTransaction(async (tx) => {
    const removed = await tx.utilityCharge.updateMany({ where: { id: chargeId, companyId, ...unbilledCharge() }, data: { isDeleted: true } });
    if (removed.count > 0) return;
    const held = await tx.utilityCharge.findFirst({ where: { id: chargeId, companyId, isDeleted: false }, select: { id: true } });
    if (!held) throw new UtilityChargeError("Service bill not found", 404);
    throw new UtilityChargeError("This charge is already on an invoice; edit or cancel the invoice instead");
  });
}

/**
 * A lease that has ended will get no more rent Invoices, so its waiting Utility
 * Charges are billed straight away on a utility-only Invoice.
 */
export async function billWaitingChargesIfLeaseEnded(lease: {
  id: string;
  companyId: string;
  status: LeaseStatus;
}): Promise<void> {
  const ended: LeaseStatus[] = [LeaseStatus.TERMINATED, LeaseStatus.EXPIRED, LeaseStatus.CANCELLED];
  if (!ended.includes(lease.status)) return;
  await invoicePendingUtilityCharges({ companyId: lease.companyId, leaseId: lease.id });
}
