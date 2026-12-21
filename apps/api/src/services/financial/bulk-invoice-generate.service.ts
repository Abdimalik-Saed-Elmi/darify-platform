import { syncInvoiceBooksNow } from "@/services/financial/rent-postings.service";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import {
  attachPendingUtilityCharges,
  inHouseRateReader,
  isUtilityChargePeriodTaken,
  periodTakenRefusal,
  prepareUtilityCharge,
  previousMeterReading,
  UtilityChargeError,
  type PreparedUtilityCharge,
} from "@/services/utility/utility-charge.service";
import {
  addChargesToInvoice,
  type UtilitiesPeriodMode,
  type UtilityChargeType,
} from "@/services/utility/utility-charge-rules";
import {
  InvoiceStatus,
  LeaseStatus,
  RentScheduleStatus,
} from "@prisma/client";
import { format, max, parseISO, startOfDay } from "date-fns";
import prisma from "@/lib/prisma";
import { sortByUnitPlace, unitBuildingId } from "@/utils/unit-place";
import {
  generateInvoiceNumber,
  computeInvoiceStatus,
} from "@/services/financial/account-ledger.service";
import {
  INVOICE_RUN_ATTEMPTS,
  isRentPeriodTaken,
  loadRentCoverageInvoices,
} from "@/services/financial/invoice.service";
import {
  findCoveringInvoice,
  mergeRentPeriods,
  rentPeriodsClash,
  type RentPeriod,
} from "@/services/financial/rent-periods";
import {
  invoiceDueDate,
  monthKeyOf,
  normalizeInvoiceDueDay,
  resolveUtilitiesPeriod,
} from "@/services/financial/invoice-dates";
import {
  isSecurityDepositCovered,
  resolveInvoiceAmounts,
} from "@/services/financial/security-deposit-invoice.service";
import { getOrCreateCompanySettings } from "@/utils/company-settings";
import { nullOrUnset } from "@/utils/mongo-filters";
import {
  BILLING_PERIOD_STANDARD,
  billingPeriodContaining,
  resolveBillingPeriodMonths,
} from "@/utils/lease-period";
import type { RentedLease } from "@/utils/lease-rent";
import { billedRentPeriods, leaseRentNow, rentDiscountNoteNow } from "@/services/financial/lease-discount-history";
import { scheduleFollowsInvoice } from "@/services/rent-schedule.service";
import { toCents } from "@/services/books/journal-rules";

export type ArrearsPeriod = {
  periodStart: string;
  periodEnd: string;
  amount: number;
  dueDate: string;
  alreadyInvoiced: boolean;
  existingInvoiceNumber?: string;
};

export type BulkInvoicePreviewRow = {
  leaseId: string;
  contractNumber: string | null;
  tenant: {
    id: string;
    displayName: string | null;
    contactPhone: string | null;
  };
  unit: {
    id: string;
    unitNumber: string;
    /** null for a Unit with no Building (ADR-028); such rows sort after every Building. */
    building: { id: string; name: string } | null;
  };
  rentAmount: number;
  securityDeposit: number;
  securityDepositCovered: boolean;
  depositStatus: "NONE" | "PAID" | "INVOICED" | "UNINVOICED";
  currentPeriod: {
    periodStart: string;
    periodEnd: string;
    amount: number;
    dueDate: string;
    alreadyInvoiced: boolean;
    existingInvoiceId?: string;
    existingInvoiceNumber?: string;
  };
  arrears: ArrearsPeriod[];
  arrearsTotal: number;
  arrearsCount: number;
  rowStatus: "READY" | "ALREADY_INVOICED" | "HAS_ARREARS" | "NO_ACTION";
  currency: string | null;
  paymentFrequency: string;
  /** In-house utilities the unit can be billed for this period (absent = no provider). */
  utilities: Partial<Record<UtilityChargeType, BulkRowUtility>>;
};

export type BulkRowUtility = {
  ratePerUnit: number | null;
  fixedAmount: number | null;
  unitLabel: string;
  /** Electricity/water only. */
  previousReading: number | null;
  meterSerial: string | null;
  /** A charge for this utility already exists for the utilities period. */
  alreadyCharged: boolean;
};

export type BulkUtilityLine = {
  type: UtilityChargeType;
  currentReading?: number | null;
  readingDate?: Date | null;
  meterSerial?: string | null;
};

export type BulkInvoicePreviewStats = {
  totalEligible: number;
  unpaidDepositCount: number;
  arrearsLeaseCount: number;
  alreadyInvoicedCount: number;
  readyToGenerateCount: number;
};

export type BulkInvoicePreviewResult = {
  periodStart: string;
  periodEnd: string;
  /** Billing Period of the Utility Charges billed with this rent period. */
  utilitiesPeriodStart: string;
  utilitiesPeriodEnd: string;
  /** "yyyy-MM" of the utilities period when it is one calendar month. */
  utilitiesMonth: string;
  /** Company Invoice Due Day (1–28). */
  invoiceDueDay: number;
  /** Default due date of the invoices: the Invoice Due Day of the invoice month. */
  defaultDueDate: string;
  stats: BulkInvoicePreviewStats;
  rows: BulkInvoicePreviewRow[];
};

/**
 * Billing Period of the Utility Charges on these invoices: an explicit month
 * ("yyyy-MM") or dates, else the legacy mode relative to the rent period.
 */
export type UtilitiesPeriodInput = {
  mode?: UtilitiesPeriodMode;
  utilitiesMonth?: string | null;
  utilitiesPeriodStart?: Date | null;
  utilitiesPeriodEnd?: Date | null;
};

export type BulkGenerateSelection = {
  leaseId: string;
  /** Bill the current period rent (default true). */
  includeRent?: boolean;
  includeSecurityDeposit: boolean;
  /** Put the unpaid earlier rent periods on the same invoice. */
  includeBackRent: boolean;
  /** Utility Charges billed on the lease's invoice (utilities period). */
  utilities?: BulkUtilityLine[];
};

export type BulkGenerateResult = {
  createdCount: number;
  skippedCount: number;
  invoiceNumbers: string[];
  errors: Array<{ leaseId: string; message: string }>;
};

function dayKey(d: Date): number {
  return startOfDay(d).getTime();
}

async function resolveDepositStatus(
  companyId: string,
  leaseId: string,
  securityDeposit: number,
): Promise<"NONE" | "PAID" | "INVOICED" | "UNINVOICED"> {
  if (securityDeposit <= 0) return "NONE";

  const depositInvoice = await prisma.invoice.findFirst({
    where: {
      companyId,
      leaseId,
      isDeleted: false,
      includesSecurityDeposit: true,
      status: { not: InvoiceStatus.CANCELLED },
    },
    select: { status: true, balance: true },
    orderBy: { createdAt: "desc" },
  });

  if (!depositInvoice) return "UNINVOICED";
  if (depositInvoice.status === InvoiceStatus.PAID) return "PAID";
  return "INVOICED";
}

function isUnpaidSchedule(status: RentScheduleStatus): boolean {
  return (
    status === RentScheduleStatus.PENDING ||
    status === RentScheduleStatus.PARTIALLY_PAID ||
    status === RentScheduleStatus.OVERDUE
  );
}

export async function getBulkInvoicePreview(
  companyId: string,
  periodStart: Date,
  periodEnd: Date,
  buildingIds?: string[],
  utilities: UtilitiesPeriodInput = {},
): Promise<BulkInvoicePreviewResult> {
  const settings = await getOrCreateCompanySettings(companyId);
  const standard =
    settings.billingPeriodStandard ?? BILLING_PERIOD_STANDARD.LEASE_MONTHS;
  const dueDay = normalizeInvoiceDueDay(settings.invoiceDueDay);

  const pStart = startOfDay(periodStart);
  const pEnd = startOfDay(periodEnd);
  const uPeriod = resolveUtilitiesPeriod({
    rentPeriodStart: pStart,
    rentPeriodEnd: pEnd,
    utilitiesMonth: utilities.utilitiesMonth,
    utilitiesPeriodStart: utilities.utilitiesPeriodStart,
    utilitiesPeriodEnd: utilities.utilitiesPeriodEnd,
    mode: utilities.mode,
  });

  const leaseWhere = {
    companyId,
    isDeleted: false,
    isArchived: false,
    status: { in: [LeaseStatus.ACTIVE, LeaseStatus.PENDING] as LeaseStatus[] },
    startDate: { lte: pEnd },
    OR: [nullOrUnset("endDate", "Lease"), { endDate: { gte: pStart } }],
    tenants: {
      some: {
        isActive: true,
        isDeleted: false,
        role: "PRIMARY" as const,
      },
    },
    ...(buildingIds?.length
      ? {
          unit: {
            isDeleted: false,
            buildingId:
              buildingIds.length === 1 ? buildingIds[0] : { in: buildingIds },
          },
        }
      : {}),
  };

  const leases = await prisma.lease.findMany({
    where: leaseWhere,
    include: {
      unit: {
        select: {
          id: true,
          unitNumber: true,
          electricityMeterSerial: true,
          waterMeterSerial: true,
          building: { select: { id: true, name: true } },
        },
      },
      tenants: {
        where: { isActive: true, isDeleted: false, role: "PRIMARY" },
        include: {
          tenant: {
            select: {
              id: true,
              displayName: true,
              contactPhone: true,
            },
          },
        },
        take: 1,
      },
      schedules: {
        where: { isDeleted: false },
        orderBy: { periodStartDate: "asc" },
      },
    },
    orderBy: [{ unit: { building: { name: "asc" } } }, { unit: { unitNumber: "asc" } }],
  });
  // Ticket 68: this orderBy crosses Unit's OPTIONAL building, where PostgreSQL's LEFT JOIN NULL
  // sorts opposite to MongoDB's missing relation (measured both directions; Prisma has no `nulls`
  // for a relation's field - measurement arm P3). UNLIKE the ticket's other three sites, the
  // response order here is NOT the database's: `selectedLeases` below re-sorts in memory, with
  // ADR-028's building-less Units placed explicitly, identically on both arms. The database order
  // reaches the output only through `leaseByUnit`'s first-wins tie - and leases OF ONE UNIT share
  // every key of this orderBy, so their relative order is a tie on BOTH engines (ticket 58's
  // class, not this one). The database order ALSO reaches the output where the stable sort
  // leaves cross-unit (name, unitNumber) ties to Map insertion order - but those ties never
  // cross the missing/present boundary, because the comparator separates null names explicitly
  // (PR #52 review item 5). No repartition is needed at this site; the sweep lists it as covered
  // by this comment's reasoning, and the measurement's M3 lease arm pins the engine behaviour.

  // One row per unit: prefer ACTIVE over PENDING, then latest startDate.
  const leaseByUnit = new Map<string, (typeof leases)[number]>();
  for (const lease of leases) {
    const existing = leaseByUnit.get(lease.unitId);
    if (!existing) {
      leaseByUnit.set(lease.unitId, lease);
      continue;
    }
    const existingIsActive = existing.status === LeaseStatus.ACTIVE;
    const nextIsActive = lease.status === LeaseStatus.ACTIVE;
    if (nextIsActive && !existingIsActive) {
      leaseByUnit.set(lease.unitId, lease);
      continue;
    }
    if (nextIsActive === existingIsActive) {
      if (startOfDay(lease.startDate).getTime() > startOfDay(existing.startDate).getTime()) {
        leaseByUnit.set(lease.unitId, lease);
      }
    }
  }
  const selectedLeases = [...leaseByUnit.values()].sort((a, b) => {
    // Units with no Building (ADR-028) come after every Building.
    const an = a.unit.building?.name ?? null;
    const bn = b.unit.building?.name ?? null;
    const buildingCmp = an != null && bn != null ? an.localeCompare(bn) : an != null ? -1 : bn != null ? 1 : 0;
    if (buildingCmp !== 0) return buildingCmp;
    return a.unit.unitNumber.localeCompare(b.unit.unitNumber, undefined, {
      numeric: true,
    });
  });

  const rows: BulkInvoicePreviewRow[] = [];
  const ratesFor = inHouseRateReader(companyId);

  for (const lease of selectedLeases) {
    const primaryTenant = lease.tenants[0]?.tenant;
    if (!primaryTenant) continue;

    const leaseStart = startOfDay(lease.startDate);
    if (pEnd.getTime() < leaseStart.getTime()) continue;

    const months = resolveBillingPeriodMonths(
      lease.billingPeriodMonths,
      lease.paymentFrequency,
    );

    // Always use the live lease rent of the period, after its discount — never stale schedule amounts.
    const currentRentAmount = (await leaseRentNow(lease, pStart)).rent;

    // Due on the Company's Invoice Due Day of the invoice month (never before the lease starts).
    const dueDate = invoiceDueDate({ invoiceMonth: pStart, dueDay, leaseStart });

    // Rent invoices of the lease (or of its tenant + unit, naming no lease): every rent
    // period they carry (back rent + current) counts as invoiced, so it is never offered again.
    const coverage = await loadRentCoverageInvoices({
      companyId, leaseId: lease.id, tenantId: primaryTenant.id, unitId: lease.unitId, orUnlinked: true,
    });
    const existingCurrent = findCoveringInvoice(coverage, { periodStart: pStart, periodEnd: pEnd });

    const depositAmount = Number(lease.securityDeposit) || 0;
    const depositCovered = await isSecurityDepositCovered(companyId, lease.id);
    const depositStatus = await resolveDepositStatus(
      companyId,
      lease.id,
      depositAmount,
    );

    const arrears: ArrearsPeriod[] = [];

    for (const sched of lease.schedules) {
      const schedStart = startOfDay(sched.periodStartDate);
      const schedEnd = startOfDay(sched.periodEndDate);

      if (schedStart.getTime() < leaseStart.getTime()) continue;
      if (schedEnd.getTime() >= pStart.getTime()) continue;
      if (!isUnpaidSchedule(sched.status)) continue;

      const balance = Math.max(0, (await leaseRentNow(lease, sched.periodStartDate)).rent - sched.paidAmount);
      // In cents: a schedule paid to the cent but stored a float tail short owes nothing.
      if (toCents(balance) <= 0) continue;

      if (findCoveringInvoice(coverage, { periodStart: schedStart, periodEnd: schedEnd })) continue;

      arrears.push({
        periodStart: format(schedStart, "yyyy-MM-dd"),
        periodEnd: format(schedEnd, "yyyy-MM-dd"),
        amount: balance,
        dueDate: format(sched.dueDate, "yyyy-MM-dd"),
        alreadyInvoiced: false,
      });
    }

    if (arrears.length === 0 && months != null) {
      let cursor = leaseStart;
      let guard = 0;
      while (guard < 500) {
        const bounds = billingPeriodContaining(cursor, {
          standard,
          months,
          frequency: lease.paymentFrequency,
          leaseStart,
        });
        if (!bounds) break;

        const bStart = startOfDay(bounds.periodStart);
        const bEnd = startOfDay(bounds.periodEnd);

        if (bEnd.getTime() >= pStart.getTime()) break;

        const hasSchedule = lease.schedules.some(
          (s) =>
            dayKey(s.periodStartDate) === dayKey(bStart) &&
            dayKey(s.periodEndDate) === dayKey(bEnd),
        );

        const owed = hasSchedule ? 0 : (await leaseRentNow(lease, bounds.periodStart)).rent;
        // A period whose whole rent the discount takes owes nothing.
        if (!hasSchedule && !(owed === 0 && (lease.discountAmount ?? 0) > 0)) {
          if (!findCoveringInvoice(coverage, { periodStart: bStart, periodEnd: bEnd })) {
            arrears.push({
              periodStart: format(bStart, "yyyy-MM-dd"),
              periodEnd: format(bEnd, "yyyy-MM-dd"),
              amount: owed,
              dueDate: format(
                invoiceDueDate({ invoiceMonth: bStart, dueDay, leaseStart }),
                "yyyy-MM-dd",
              ),
              alreadyInvoiced: false,
            });
          }
        }

        const nextRef = new Date(bEnd);
        nextRef.setDate(nextRef.getDate() + 1);
        if (nextRef.getTime() <= cursor.getTime()) break;
        cursor = nextRef;
        guard++;
      }
    }

    const arrearsTotal = arrears.reduce((s, a) => s + a.amount, 0);
    const alreadyInvoiced = !!existingCurrent;

    let rowStatus: BulkInvoicePreviewRow["rowStatus"] = "READY";
    if (alreadyInvoiced && arrears.length === 0) {
      rowStatus = "ALREADY_INVOICED";
    } else if (arrears.length > 0) {
      rowStatus = alreadyInvoiced ? "HAS_ARREARS" : "HAS_ARREARS";
    } else if (alreadyInvoiced) {
      rowStatus = "ALREADY_INVOICED";
    } else {
      rowStatus = "READY";
    }

    if (
      alreadyInvoiced &&
      arrears.length === 0 &&
      (depositCovered || depositAmount <= 0)
    ) {
      rowStatus = "NO_ACTION";
    }

    // The rates billing will use (prepareUtilityCharge): a Unit with no Building (ADR-028) gets the
    // company-wide providers' rates (R10-R15 (a)).
    const rates = await ratesFor(unitBuildingId(lease.unit));
    const utilities: BulkInvoicePreviewRow["utilities"] = {};
    for (const type of ["ELECTRICITY", "WATER", "WASTE"] as const) {
      const rate = rates[type];
      if (!rate) continue;
      const alreadyCharged = Boolean(
        await prisma.utilityCharge.findFirst({
          where: {
            companyId,
            unitId: lease.unit.id,
            type,
            isDeleted: false,
            amount: { gt: 0 },
            periodStart: { lte: uPeriod.periodEnd },
            periodEnd: { gte: uPeriod.periodStart },
          },
          select: { id: true },
        }),
      );
      utilities[type] = {
        ratePerUnit: rate.ratePerUnit,
        fixedAmount: rate.fixedAmount,
        unitLabel: rate.unitLabel,
        previousReading:
          type === "WASTE"
            ? null
            : await previousMeterReading(companyId, lease.unit.id, type, rate.utilityCompanyId),
        meterSerial:
          type === "ELECTRICITY"
            ? lease.unit.electricityMeterSerial
            : type === "WATER"
              ? lease.unit.waterMeterSerial
              : null,
        alreadyCharged,
      };
    }

    rows.push({
      leaseId: lease.id,
      contractNumber: lease.contractNumber,
      tenant: primaryTenant,
      unit: lease.unit,
      utilities,
      rentAmount: currentRentAmount,
      securityDeposit: depositAmount,
      securityDepositCovered: depositCovered,
      depositStatus,
      currentPeriod: {
        periodStart: format(pStart, "yyyy-MM-dd"),
        periodEnd: format(pEnd, "yyyy-MM-dd"),
        amount: currentRentAmount,
        dueDate: format(dueDate, "yyyy-MM-dd"),
        alreadyInvoiced,
        existingInvoiceId: existingCurrent?.id,
        existingInvoiceNumber: existingCurrent?.invoiceNumber,
      },
      arrears,
      arrearsTotal,
      arrearsCount: arrears.length,
      rowStatus,
      currency: lease.currency,
      paymentFrequency: lease.paymentFrequency,
    });
  }

  const stats: BulkInvoicePreviewStats = {
    totalEligible: rows.length,
    unpaidDepositCount: rows.filter(
      (r) => r.depositStatus === "UNINVOICED" && r.securityDeposit > 0,
    ).length,
    arrearsLeaseCount: rows.filter((r) => r.arrearsCount > 0).length,
    alreadyInvoicedCount: rows.filter((r) => r.currentPeriod.alreadyInvoiced)
      .length,
    readyToGenerateCount: rows.filter(
      (r) =>
        !r.currentPeriod.alreadyInvoiced ||
        r.arrearsCount > 0 ||
        (r.securityDeposit > 0 && !r.securityDepositCovered),
    ).length,
  };

  return {
    periodStart: format(pStart, "yyyy-MM-dd"),
    periodEnd: format(pEnd, "yyyy-MM-dd"),
    utilitiesPeriodStart: format(uPeriod.periodStart, "yyyy-MM-dd"),
    utilitiesPeriodEnd: format(uPeriod.periodEnd, "yyyy-MM-dd"),
    utilitiesMonth: monthKeyOf(uPeriod.periodStart),
    invoiceDueDay: dueDay,
    defaultDueDate: format(invoiceDueDate({ invoiceMonth: pStart, dueDay }), "yyyy-MM-dd"),
    stats,
    rows: sortByUnitPlace(rows, (r) => r.unit, (r) => r.unit.unitNumber),
  };
}

type InvoiceLease = RentedLease & {
  id: string;
  unitId: string;
  paymentFrequency: string;
  securityDeposit: number | null;
  billingDay: number | null;
};

/**
 * One Invoice for a lease: the rent periods asked for (back rent + current,
 * each its own line), the Security Deposit, and the Utility Charges entered for
 * the utilities period. Rent periods another Invoice already covers are left
 * off — no rent period is ever invoiced twice.
 */
async function createLeaseInvoice(input: {
  companyId: string;
  lease: InvoiceLease;
  tenantId: string;
  /** null for a Unit with no Building (ADR-028); Invoice.buildingId is optional. */
  buildingId: string | null;
  rentPeriods: RentPeriod[];
  /** Invoice period when it carries no rent (deposit / utilities only). */
  fallbackPeriod: { periodStart: Date; periodEnd: Date };
  dueDate: Date;
  includeSecurityDeposit: boolean;
  utilities?: BulkUtilityLine[];
  /** Billing Period of the utilities on this invoice. */
  utilitiesPeriod: { periodStart: Date; periodEnd: Date };
  notes?: string;
}): Promise<{ created: boolean; invoiceNumber?: string; error?: string }> {
  const uPeriod = input.utilitiesPeriod;

  const prepared: PreparedUtilityCharge[] = [];
  try {
    for (const u of input.utilities ?? []) {
      prepared.push(
        await prepareUtilityCharge({
          companyId: input.companyId,
          unitId: input.lease.unitId,
          leaseId: input.lease.id,
          type: u.type,
          periodStart: uPeriod.periodStart,
          periodEnd: uPeriod.periodEnd,
          currentReading: u.currentReading,
          readingDate: u.readingDate,
          meterSerial: u.meterSerial,
        }),
      );
    }
  } catch (err) {
    if (err instanceof UtilityChargeError) return { created: false, error: err.message };
    throw err;
  }

  // M14: the number, the Invoice and its Utility Charges are one transaction, so a stop between
  // them leaves nothing, and a concurrent run's second charge for the same Unit, type and period is
  // refused by the partial unique index (answered as the overlap refusal). The retrying runner
  // re-runs the whole invoice on a write conflict (M3), as invoicePendingUtilityCharges does. Which rent
  // periods and whether the deposit are still to be billed is read in it too, so a re-run leaves off what
  // the other request has just billed.
  let created: { id: string; invoiceNumber: string } | null;
  try {
    created = await withCashAndBankTransaction(async (tx) => {
      const coverage = await loadRentCoverageInvoices({
        companyId: input.companyId,
        leaseId: input.lease.id,
        tenantId: input.tenantId,
        unitId: input.lease.unitId,
        orUnlinked: true,
        db: tx,
      });
      const rentPeriods: RentPeriod[] = [];
      for (const p of input.rentPeriods) {
        if (findCoveringInvoice(coverage, p)) continue;
        if (rentPeriods.some((kept) => rentPeriodsClash(kept, p))) continue;
        rentPeriods.push(p);
      }
      const rent = mergeRentPeriods(rentPeriods);
      if (rent) await scheduleFollowsInvoice(tx, input.lease.id, rent.periods);

      const includeDeposit =
        input.includeSecurityDeposit &&
        (Number(input.lease.securityDeposit) || 0) > 0 &&
        !(await isSecurityDepositCovered(input.companyId, input.lease.id, undefined, tx));

      const amounts = resolveInvoiceAmounts({
        includeRent: !!rent,
        includeSecurityDeposit: includeDeposit,
        rentAmountInput: rent?.rentAmount ?? 0,
        leaseSecurityDeposit: input.lease.securityDeposit,
      });
      const totals = addChargesToInvoice(
        { waterAmount: null, electricityAmount: null, wasteAmount: null, totalAmount: amounts.totalAmount, paidAmount: 0 },
        prepared,
      );
      if (!(totals.totalAmount > 0)) return null;

      const isUtilityOnly = !amounts.rentAmount && !amounts.includesSecurityDeposit;
      // Rent invoice: the span of its rent periods; utility-only: the utilities period.
      const period = rent
        ? { periodStart: rent.periodStart, periodEnd: rent.periodEnd }
        : isUtilityOnly && prepared.length > 0
          ? uPeriod
          : input.fallbackPeriod;
      const status = computeInvoiceStatus(totals.totalAmount, 0, input.dueDate);

      const invoiceNumber = await generateInvoiceNumber(input.companyId, tx);
      const invoice = await tx.invoice.create({
        data: {
          companyId: input.companyId,
          tenantId: input.tenantId,
          unitId: input.lease.unitId,
          buildingId: input.buildingId,
          leaseId: input.lease.id,
          invoiceNumber,
          totalAmount: totals.totalAmount,
          rentAmount: amounts.rentAmount,
          ...(rent ? { rentPeriods: await billedRentPeriods(input.lease, rent.periods, tx) } : {}),
          securityDepositAmount: amounts.includesSecurityDeposit
            ? amounts.securityDepositAmount
            : null,
          includesSecurityDeposit: amounts.includesSecurityDeposit,
          waterAmount: totals.waterAmount,
          electricityAmount: totals.electricityAmount,
          wasteAmount: totals.wasteAmount,
          isUtilityOnly,
          paidAmount: 0,
          balance: totals.totalAmount,
          status,
          rentPeriod: input.lease.paymentFrequency as never,
          dueDate: input.dueDate,
          periodStartDate: period.periodStart,
          periodEndDate: period.periodEnd,
          notes: await rentDiscountNoteNow(input.notes ?? "Bulk-generated invoice", input.lease, rent?.periods ?? [], tx),
        },
      });
      for (const charge of prepared) {
        await tx.utilityCharge.create({ data: { ...charge, invoiceId: invoice.id } });
      }
      return invoice;
    }, { maxAttempts: INVOICE_RUN_ATTEMPTS });
  } catch (err) {
    if (isRentPeriodTaken(err)) return { created: false };
    if (!isUtilityChargePeriodTaken(err)) throw err;
    return { created: false, error: (await periodTakenRefusal(input.companyId, prepared)).message };
  }
  if (!created) return { created: false };
  // Waiting charges of the same utilities period join it — once (the charges
  // just created are already on the invoice, so they are not waiting).
  await attachPendingUtilityCharges(created.id, { period: uPeriod });
  await syncInvoiceBooksNow(input.companyId, created.id);

  return { created: true, invoiceNumber: created.invoiceNumber };
}

function parseYmd(s: string): Date {
  return startOfDay(parseISO(s));
}

export async function bulkGenerateInvoices(
  companyId: string,
  periodStart: Date,
  periodEnd: Date,
  selections: BulkGenerateSelection[],
  buildingIds?: string[],
  currentPeriodDueDate?: Date,
  utilities: UtilitiesPeriodInput = {},
): Promise<BulkGenerateResult> {
  const settings = await getOrCreateCompanySettings(companyId);
  const dueDay = normalizeInvoiceDueDay(settings.invoiceDueDay);

  const pStart = startOfDay(periodStart);
  const pEnd = startOfDay(periodEnd);
  const uPeriod = resolveUtilitiesPeriod({
    rentPeriodStart: pStart,
    rentPeriodEnd: pEnd,
    utilitiesMonth: utilities.utilitiesMonth,
    utilitiesPeriodStart: utilities.utilitiesPeriodStart,
    utilitiesPeriodEnd: utilities.utilitiesPeriodEnd,
    mode: utilities.mode,
  });

  const preview = await getBulkInvoicePreview(
    companyId,
    pStart,
    pEnd,
    buildingIds,
    utilities,
  );
  const previewByLease = new Map(preview.rows.map((r) => [r.leaseId, r]));

  const invoiceNumbers: string[] = [];
  const errors: BulkGenerateResult["errors"] = [];
  let createdCount = 0;
  let skippedCount = 0;

  for (const sel of selections) {
    const row = previewByLease.get(sel.leaseId);
    if (!row) {
      errors.push({ leaseId: sel.leaseId, message: "Lease not eligible" });
      skippedCount++;
      continue;
    }

    const lease = await prisma.lease.findFirst({
      where: {
        id: sel.leaseId,
        companyId,
        isDeleted: false,
      },
      include: {
        unit: { select: { buildingId: true } },
        tenants: {
          where: { isActive: true, role: "PRIMARY", isDeleted: false },
          take: 1,
        },
      },
    });

    if (!lease || !lease.tenants[0]) {
      errors.push({ leaseId: sel.leaseId, message: "Lease or tenant not found" });
      skippedCount++;
      continue;
    }

    const tenantId = lease.tenants[0].tenantId;
    const leaseStart = startOfDay(lease.startDate);
    const dueDate = currentPeriodDueDate
      ? max([startOfDay(currentPeriodDueDate), leaseStart])
      : invoiceDueDate({ invoiceMonth: pStart, dueDay, leaseStart });

    // Back rent and the current period go on one invoice, one rent line each.
    const rentPeriods: RentPeriod[] = [];
    if (sel.includeBackRent) {
      for (const a of row.arrears) {
        rentPeriods.push({
          periodStart: parseYmd(a.periodStart),
          periodEnd: parseYmd(a.periodEnd),
          dueDate: parseYmd(a.dueDate),
          // Preview arrears amounts are computed from live lease rent (− schedule paid).
          amount: a.amount,
          kind: "BACK_RENT",
        });
      }
    }
    const wantsRent = sel.includeRent !== false && !row.currentPeriod.alreadyInvoiced;
    // Always bill the current period from the live lease rent (preview is advisory); a discount of all of it leaves no line.
    const currentRent = wantsRent ? (await leaseRentNow(lease, pStart)).rent : 0;
    if (currentRent > 0) {
      rentPeriods.push({
        periodStart: pStart,
        periodEnd: pEnd,
        dueDate,
        amount: currentRent,
        kind: "CURRENT",
      });
    }
    const wantsUtilities = (sel.utilities?.length ?? 0) > 0;
    const wantsDeposit = sel.includeSecurityDeposit && row.securityDeposit > 0 && !row.securityDepositCovered;
    if (rentPeriods.length === 0 && !wantsUtilities && !wantsDeposit) continue;

    const hasBackRent = rentPeriods.some((p) => p.kind === "BACK_RENT");
    const result = await createLeaseInvoice({
      companyId,
      lease,
      tenantId,
      buildingId: lease.unit.buildingId,
      rentPeriods,
      fallbackPeriod: { periodStart: pStart, periodEnd: pEnd },
      dueDate,
      includeSecurityDeposit: sel.includeSecurityDeposit,
      utilities: sel.utilities,
      utilitiesPeriod: uPeriod,
      notes:
        rentPeriods.length === 0
          ? "Bulk-generated invoice (utilities / deposit)"
          : hasBackRent
            ? "Bulk-generated invoice (incl. back rent)"
            : "Bulk-generated invoice",
    });

    if (result.created && result.invoiceNumber) {
      createdCount++;
      invoiceNumbers.push(result.invoiceNumber);
    } else {
      if (result.error) errors.push({ leaseId: sel.leaseId, message: result.error });
      skippedCount++;
    }
  }

  return { createdCount, skippedCount, invoiceNumbers, errors };
}
