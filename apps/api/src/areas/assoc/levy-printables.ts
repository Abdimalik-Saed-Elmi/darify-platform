/**
 * The printable data of the association's two printed documents (brief 9 AS; round 6 R6-D-3:
 * "every printed receipt and levy notice must name its association"). Levy numbers and receipt
 * numbers are per association (`LVY-2026-00001` exists once in EACH association of a Company), so
 * an unlabelled one is ambiguous evidence. Each printable therefore carries the association's name
 * in its own field, in its title, and in its issuer line, and a test asserts all three.
 *
 * What "the levy notice" is (AS defines it; contract §4): the document that tells ONE owner what ONE
 * Levy charges them, for ONE Unit and ONE period: the levy number, the period, the due date, the
 * amount, what is paid on it so far and what is outstanding, and, if a cancelled payment reopened it,
 * that mark with its date (R6-D-1). It is the levy's equivalent of PM's rent Invoice print. The
 * owner statement (section E) is the multi-period document and already names the association.
 *
 * The receipt is the document for one LevyPayment: number, date, amount, the levies it paid in
 * order, any owner credit left, and, when the payment was cancelled, that it was cancelled and when.
 */
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { companyCurrency } from "@/services/company-currency";
import { NotFoundError } from "@/utils/errors";
import { assertInAssociationScope } from "./record-scope";
import { levyReopeningsOf, reopenedMark } from "./levy-run.service";
import { paidByLevy } from "./levy-payments.service";

type Db = Prisma.TransactionClient;

export type PrintableAssociation = { id: string; name: string };

export type LevyNoticePrintable = {
  document: "LEVY_NOTICE";
  /** "<association name>: Levy notice <levy number>". */
  title: string;
  /** "Issued by <company> for <association>". */
  issuer: string;
  association: PrintableAssociation;
  company: { name: string };
  currency: string;
  owner: { personId: string; name: string };
  unit: { unitId: string; unitNumber: string | null };
  levy: {
    id: string;
    levyNumber: string;
    periodStart: string;
    periodEnd: string;
    dueDate: string;
    amountMinor: number;
    paidMinor: number;
    outstandingMinor: number;
    reopened: boolean;
    reopenedOn: string | null;
    reopenings: { reopenedAt: string; receiptNumber: string; amountMinor: number; reason: string }[];
  };
  generatedAt: string;
};

export type LevyReceiptPrintable = {
  document: "LEVY_RECEIPT";
  /** "<association name>: Receipt <receipt number>". */
  title: string;
  issuer: string;
  association: PrintableAssociation;
  company: { name: string };
  currency: string;
  owner: { personId: string; name: string };
  receipt: {
    id: string;
    receiptNumber: string;
    paidAt: string;
    amountMinor: number;
    status: "PAID" | "CANCELLED";
    cancelledAt: string | null;
    cancelReason: string | null;
    allocations: { sequence: number; levyNumber: string; periodStart: string; amountMinor: number }[];
    /** Applied to no levy: held for the owner as credit. */
    unappliedMinor: number;
  };
  generatedAt: string;
};

async function header(db: Db, companyId: string, associationId: string, personId: string) {
  const [association, company, person] = await Promise.all([
    db.association.findFirst({ where: { id: associationId, companyId, isDeleted: false }, select: { id: true, name: true } }),
    db.company.findFirst({ where: { id: companyId }, select: { name: true } }),
    db.person.findFirst({ where: { id: personId, companyId }, select: { id: true, name: true } }),
  ]);
  if (!association) throw new NotFoundError("Association not found");
  const name = association.name.trim();
  if (!name) throw new Error(`Association ${association.id} has no name; a levy document cannot be printed without it (R6-D-3)`);
  const companyName = company?.name?.trim() || "";
  return {
    association: { id: association.id, name },
    company: { name: companyName },
    issuer: companyName ? `Issued by ${companyName} for ${name}` : `Issued for ${name}`,
    owner: { personId, name: person?.name?.trim() || "Owner" },
    currency: await companyCurrency(companyId, db),
  };
}

/** The levy notice of one Levy (layer 4: the Levy must be in this Company and association). */
export async function getLevyNotice(
  input: { companyId: string; associationId: string; levyId: string; now?: Date },
  db: Db = prisma as unknown as Db,
): Promise<LevyNoticePrintable> {
  const scope = { companyId: input.companyId, associationId: input.associationId };
  const levy = assertInAssociationScope(await db.levy.findFirst({ where: { id: input.levyId } }), scope, "Levy");
  const h = await header(db, input.companyId, input.associationId, levy.personId);
  const unit = await db.unit.findFirst({ where: { id: levy.unitId, companyId: input.companyId }, select: { id: true, unitNumber: true } });
  const paid = (await paidByLevy(db, input.companyId, [levy.id])).get(levy.id) ?? 0;
  const mark = reopenedMark((await levyReopeningsOf(db, input.companyId, [levy.id])).get(levy.id) ?? []);
  return {
    document: "LEVY_NOTICE",
    title: `${h.association.name}: Levy notice ${levy.levyNumber}`,
    ...h,
    unit: { unitId: levy.unitId, unitNumber: unit?.unitNumber ?? null },
    levy: {
      id: levy.id,
      levyNumber: levy.levyNumber,
      periodStart: levy.periodStart.toISOString(),
      periodEnd: levy.periodEnd.toISOString(),
      dueDate: levy.dueDate.toISOString(),
      amountMinor: levy.amountMinor,
      paidMinor: paid,
      outstandingMinor: levy.amountMinor - paid,
      reopened: mark.reopened,
      reopenedOn: mark.reopenedOn?.toISOString() ?? null,
      reopenings: mark.reopenings.map((r) => ({ ...r, reopenedAt: r.reopenedAt.toISOString() })),
    },
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
}

/** The receipt of one LevyPayment (layer 4: the payment must be in this Company and association). */
export async function getLevyReceipt(
  input: { companyId: string; associationId: string; levyPaymentId: string; now?: Date },
  db: Db = prisma as unknown as Db,
): Promise<LevyReceiptPrintable> {
  const scope = { companyId: input.companyId, associationId: input.associationId };
  const payment = assertInAssociationScope(await db.levyPayment.findFirst({ where: { id: input.levyPaymentId } }), scope, "Levy payment");
  const h = await header(db, input.companyId, input.associationId, payment.personId);
  const allocations = await db.levyAllocation.findMany({ where: { companyId: input.companyId, levyPaymentId: payment.id }, orderBy: { sequence: "asc" } });
  const levies = allocations.length
    ? await db.levy.findMany({ where: { companyId: input.companyId, id: { in: allocations.map((a) => a.levyId) } }, select: { id: true, levyNumber: true, periodStart: true } })
    : [];
  const byId = new Map(levies.map((l) => [l.id, l]));
  const applied = allocations.reduce((s, a) => s + a.amountMinor, 0);
  return {
    document: "LEVY_RECEIPT",
    title: `${h.association.name}: Receipt ${payment.receiptNumber}`,
    ...h,
    receipt: {
      id: payment.id,
      receiptNumber: payment.receiptNumber,
      paidAt: payment.paidAt.toISOString(),
      amountMinor: payment.amountMinor,
      status: payment.status,
      cancelledAt: payment.cancelledAt?.toISOString() ?? null,
      cancelReason: payment.cancelReason ?? null,
      allocations: allocations.map((a) => ({
        sequence: a.sequence,
        levyNumber: byId.get(a.levyId)?.levyNumber ?? a.levyId,
        periodStart: byId.get(a.levyId)?.periodStart.toISOString() ?? "",
        amountMinor: a.amountMinor,
      })),
      unappliedMinor: payment.amountMinor - applied,
    },
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
}
