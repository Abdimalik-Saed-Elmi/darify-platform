import { Injectable } from "@nestjs/common";
import type { InvoiceStatus, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { companyTimeZone } from "@/areas/platform/company-time-zone";
import { getBulkInvoicePreview } from "@/services/financial/bulk-invoice-generate.service";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { allocatePaymentsChronologically, emptyCharges, invoiceChargeAmounts, sumCharges, type InvoiceChargeFields, type PaymentChargeFields } from "@/services/financial/charges";
import { getInvoiceReminderContext, sendInvoiceReminder } from "@/services/financial/invoice-reminder.service";
import { assertInvoiceCancellable, syncInvoiceBooks } from "@/services/financial/rent-postings.service";
import { businessMonthDateRange, getZonedParts } from "@/utils/business-timezone";
import type { BuildingScope, InvoiceListQuery, InvoiceRegister, ReminderOutcome, ReminderRequest, Row, UtilitiesPeriod } from "../application/invoice-register";

const invoiceInclude = {
  tenant: {
    select: {
      id: true,
      displayName: true,
      contactEmail: true,
      contactPhone: true,
    },
  },
  unit: {
    select: {
      id: true,
      unitNumber: true,
      building: { select: { id: true, name: true } },
    },
  },
  lease: {
    select: { id: true, contractNumber: true, paymentFrequency: true },
  },
  // Each Utility Charge keeps its own Billing Period; invoices show it per line
  // with the previous and current Meter Readings (the rest is in the report).
  utilityCharges: {
    where: { isDeleted: false },
    orderBy: { type: "asc" },
    select: {
      type: true,
      periodStart: true,
      periodEnd: true,
      previousReading: true,
      currentReading: true,
      unitsUsed: true,
      amount: true,
    },
  },
} satisfies Prisma.InvoiceInclude;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Collected amount per charge (same payment allocation as the reports). */
function withCollectedSplit<
  T extends InvoiceChargeFields & {
    payments: Array<PaymentChargeFields & { id: string }>;
  },
>(invoice: T) {
  const { payments, ...rest } = invoice;
  let collected = emptyCharges();
  for (const split of allocatePaymentsChronologically(invoiceChargeAmounts(invoice), payments).values()) {
    collected = sumCharges(collected, split);
  }
  return {
    ...rest,
    charges: invoiceChargeAmounts(invoice),
    collected,
    collectedRent: round2(collected.RENT),
    collectedDeposit: round2(collected.SECURITY_DEPOSIT),
  };
}

/**
 * PM'S INVOICES ON THE BOOKS' OWN SERVICES (issue #222, P3 M02): each method is the Prisma call or the transaction the
 * Express handler made, moved here unchanged (InvoiceController.ts at the pinned ref): same filters, same order.
 */
@Injectable()
export class ServiceInvoiceRegister implements InvoiceRegister {
  async kpis(companyId: string, scope: BuildingScope): Promise<Record<string, number>> {
    const invoices = await prisma.invoice.findMany({
      where: { companyId, isDeleted: false, ...(scope as Prisma.InvoiceWhereInput) },
      select: { status: true, balance: true, totalAmount: true },
    });
    return {
      total: invoices.length,
      pending: invoices.filter((i) => i.status === "PENDING").length,
      overdue: invoices.filter((i) => i.status === "OVERDUE").length,
      paid: invoices.filter((i) => i.status === "PAID").length,
      partiallyPaid: invoices.filter((i) => i.status === "PARTIALLY_PAID").length,
      amountOutstanding: invoices
        .filter((i) => !["PAID", "CANCELLED"].includes(i.status))
        .reduce((s, i) => s + i.balance, 0),
    };
  }

  async list(companyId: string, query: InvoiceListQuery, scope: BuildingScope): Promise<{ data: unknown[]; totalItems: number }> {
    const { tab, status, tenantId, unitId, search, month, year, dateFrom, dateTo, dueDateFrom, dueDateTo, page, limit } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.InvoiceWhereInput = {
      companyId,
      isDeleted: false,
      ...(tenantId ? { tenantId } : {}),
      ...(unitId ? { unitId } : {}),
      ...(scope as Prisma.InvoiceWhereInput),
    };

    if (tab === "cancelled") {
      where.status = "CANCELLED";
    } else if (status === "UNPAID") {
      where.status = { in: ["PENDING", "OVERDUE"] };
    } else if (status === "PAID_OR_PARTIAL") {
      where.status = { in: ["PAID", "PARTIALLY_PAID"] };
    } else if (status) {
      where.status = status as InvoiceStatus;
    } else {
      where.status = { not: "CANCELLED" };
    }

    if (month) {
      // Brief 15 A: the Company's zone decides the month (and this year), never the server's.
      const tz = await companyTimeZone(prisma, companyId);
      const filterYear = year ?? getZonedParts(new Date(), tz).year;
      // Calendar month of invoice periodStartDate (month billed FOR), in the Company's zone.
      const { from: periodMonthStart, to: periodMonthEnd } =
        businessMonthDateRange(filterYear, month, tz);
      where.periodStartDate = {
        gte: periodMonthStart,
        lte: periodMonthEnd,
      };
    }

    if (dateFrom || dateTo) {
      where.invoiceDate = {};
      if (dateFrom) where.invoiceDate.gte = new Date(dateFrom);
      if (dateTo) where.invoiceDate.lte = new Date(dateTo);
    }

    if (dueDateFrom || dueDateTo) {
      where.dueDate = {};
      if (dueDateFrom) where.dueDate.gte = new Date(dueDateFrom);
      if (dueDateTo) {
        const end = new Date(dueDateTo);
        end.setHours(23, 59, 59, 999);
        where.dueDate.lte = end;
      }
    }

    if (search) {
      where.OR = [
        { invoiceNumber: { contains: search, mode: "insensitive" } },
        { tenant: { displayName: { contains: search, mode: "insensitive" } } },
        { unit: { unitNumber: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [rows, totalItems] = await Promise.all([
      prisma.invoice.findMany({
        where,
        skip,
        take: limit,
        /*
         * TICKET 72: A TOTAL ORDER, because `invoiceDate` is a DAY and this read is paged.
         *
         * `orderBy: { invoiceDate: "desc" }` alone is not a total order - 92 of the fixture's 93
         * live invoices sit in three tie groups of 28, 32 and 32 - and every page boundary this
         * route serves (after row 5, 10 and 50) falls INSIDE a tie group. An engine then breaks the
         * tie however it likes, so the same slot holds a different invoice - with a different
         * tenant, unit and MONEY - on MongoDB and on PostgreSQL. Measured, before this key was
         * chosen, in docs/docs/findings/M2-invoice-tiebreak-1203/.
         *
         * WHY THESE KEYS, AND NOT `{ id: "desc" }` (which ticket 72 called "likely"):
         *  - `id` is NOT the same value on the two engines. The PostgreSQL row's id is a `cuid()`
         *    (schema.postgres.prisma) and the lane loader's is sha256("m2|Invoice|<ObjectId>") in
         *    base36, neither of them order-isomorphic to the ObjectId. MEASURED: ordering by id
         *    makes the two arms' sequences diverge at the SECOND ROW
         *    (measure-tiebreak-portability.mjs, `id_desc.bothArmsIdentical: false`). It would
         *    replace a cut-page difference with an order difference on every page - exactly what
         *    the ticket warned of.
         *  - `createdAt` is a timestamp the import copies verbatim, so no collation is involved,
         *    and it orders BOTH arms identically (measured, `createdAt_desc`).
         *  - `invoiceNumber` is unique per company by constraint (@@unique([companyId,
         *    invoiceNumber])) and this read is always company-scoped, so it makes the order TOTAL
         *    BY CONSTRUCTION rather than by observation of one fixture; it also orders both arms
         *    identically on the real column in the real container (measured, `invoiceNumber_desc`).
         *
         *  - `legacy_id` WAS considered and is not used. It is the one PostgreSQL column that IS
         *    order-isomorphic to the ObjectId, so `{ legacyId: "desc" }` would have ordered the two
         *    arms alike - but it exists only for the import (ADR-055: written once, never looked up
         *    by application code, and ticket 17's check proves that), so it is not a column the
         *    product may sort on. It would not have preserved Mongo's order either; the next
         *    paragraph makes that impossible for ANY key.
         *
         * THIS IS AN INTENTIONAL BEHAVIOUR CHANGE, NOT A PRESERVATION - AND PRESERVATION IS
         * IMPOSSIBLE RATHER THAN MERELY HARD.
         *
         * IT IS NOT THE SCAN ORDER, SO DO NOT TRY TO "RESTORE" IT WITH hint({ $natural: 1 }).
         * MongoDB's within-tie order is a DETERMINISTIC FUNCTION OF THE LAYOUT THROUGH A NON-STABLE
         * BLOCKING $sort, which is not the same thing as the layout's own order, and the measurement
         * says so in three fields: `naturalEqualsObserved: false`,
         * `candidates.natural.reproduces: false` (0 of 1 companies, diverging at the SECOND ROW) and
         * `ascSortedEqualsItsNatural: false`
         * (docs/docs/findings/M2-invoice-tiebreak-1203/measure/lane-copy-layout-control.json). What
         * the layout control does show is that the output MOVES when the layout changes
         * (`insertionOrderChangedTheSortOutput: true`), each layout stable on itself - so the order
         * is decided by the layout without being readable off it.
         *
         * AND IT DEPENDS ON THE MATCHED SET, NOT ONLY ON THE ROWS. In this route's own pre-fix
         * captures, hassan's `?buildingId=` list and his unfiltered list share 31 invoices and put
         * them in a DIFFERENT RELATIVE ORDER, diverging at the FIRST shared row (recomputable from
         * the two manifests in M2-invoice-tiebreak-1203/mongo-bytes/before). The same two rows come
         * back in opposite order depending on which OTHER rows the query matched - so no ORDER BY
         * key, no index hint, no $natural and not even a persisted rank column could reproduce it:
         * there is no per-row value to reproduce.
         *
         * Today's MongoDB answer is also not even self-consistent across pages - 2 of 93 invoices
         * are returned on BOTH page 1 and page 2 and 2 others on NEITHER - which this total order
         * ends.
         */
        orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }, { invoiceNumber: "desc" }],
        include: {
          ...invoiceInclude,
          // Same payment fields / ordering as rent-collection report.
          payments: {
            where: { isDeleted: false },
            orderBy: [{ paidAt: "asc" }, { id: "asc" }],
            select: {
              id: true,
              amount: true,
              allocatedRent: true,
              allocatedDeposit: true,
              allocatedWater: true,
              allocatedElectricity: true,
              allocatedWaste: true,
            },
          },
        },
      }),
      prisma.invoice.count({ where }),
    ]);

    return { data: rows.map(withCollectedSplit), totalItems };
  }

  async detail(companyId: string, invoiceId: string): Promise<{ buildingId: string | null | undefined; data: unknown } | null> {
    const row = await prisma.invoice.findFirst({
      where: { id: invoiceId, companyId, isDeleted: false },
      include: {
        ...invoiceInclude,
        payments: {
          where: { isDeleted: false },
          orderBy: { createdAt: "desc" },
          include: {
            paymentMethod: { select: { id: true, name: true } },
            account: { select: { id: true, name: true } },
          },
        },
      },
    });
    if (!row) return null;

    const { collected, charges } = withCollectedSplit({
      ...row,
      payments: row.payments
        .filter((p) => p.status !== "REFUNDED")
        .sort((x, y) => x.paidAt.getTime() - y.paidAt.getTime() || x.id.localeCompare(y.id)),
    });
    return { buildingId: row.buildingId ?? row.unit?.building?.id, data: { ...row, charges, collected } };
  }

  async live(companyId: string, invoiceId: string): Promise<{ id: string; buildingId: string | null; invoiceNumber: string } | null> {
    return prisma.invoice.findFirst({
      where: { id: invoiceId, companyId, isDeleted: false },
      select: { id: true, buildingId: true, invoiceNumber: true },
    });
  }

  async placeOf(companyId: string, invoiceId: string): Promise<{ buildingId: string | null | undefined } | null> {
    const row = await prisma.invoice.findFirst({
      where: { id: invoiceId, companyId, isDeleted: false },
      select: { buildingId: true, unit: { select: { buildingId: true } } },
    });
    return row && { buildingId: row.buildingId ?? row.unit?.buildingId };
  }

  async cancel(companyId: string, invoiceId: string, reason: string, byUserId: string | undefined): Promise<Row> {
    // Cancelling reverses its Journal Entry; refused while it still has Payments.
    return withCashAndBankTransaction(async (tx) => {
      await assertInvoiceCancellable(tx, companyId, invoiceId);
      const row = await tx.invoice.update({
        where: { id: invoiceId },
        data: { status: "CANCELLED", balance: 0 },
        include: invoiceInclude,
      });
      await syncInvoiceBooks(tx, { companyId, invoiceId, createdById: byUserId, reason });
      return row;
    }) as unknown as Promise<Row>;
  }

  async reminderContext(companyId: string, invoiceId: string): Promise<unknown> {
    return getInvoiceReminderContext(companyId, invoiceId);
  }

  async sendReminder(request: ReminderRequest): Promise<ReminderOutcome> {
    return sendInvoiceReminder(request);
  }

  async bulkPreview(companyId: string, periodStart: Date, periodEnd: Date, buildingIds: string[] | undefined, utilities: UtilitiesPeriod): Promise<unknown> {
    return getBulkInvoicePreview(companyId, periodStart, periodEnd, buildingIds, utilities);
  }
}
