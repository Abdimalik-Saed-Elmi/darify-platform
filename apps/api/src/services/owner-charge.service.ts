import { companyTimeZone } from "@/platform/company-time-zone";
import { OwnerLedgerType, type Prisma } from "@prisma/client";
import {
  postOwnerLedgerEntry,
  recalculateOwnerRunningBalances,
} from "@/services/owner-ledger.service";
import { decideOwnerChargeSync } from "@/services/owner-ledger-rules";
import { dayOwnerAcrossHandover } from "@/business/core/ownership-handover";
import { businessDay } from "@/services/books/books.service";
import { JournalRuleError } from "@/services/books/journal-rules";
import { assertUnitsInPm, unitIdsOutsidePm } from "@/business/pm/pm-unit-scope";
import { claimUnitLetting, ensureUnitLettingGuard } from "@/business/pm/reservation/unit-letting-guard";
import { businessDateOf } from "@/utils/business-timezone";

/** referenceType on OWNER_CHARGE rows posted for an Expense. */
export const OWNER_CHARGE_EXPENSE_REFERENCE = "EXPENSE";

/** referenceType on OWNER_CHARGE rows posted for a Supply usage charged to the Owner (referenceId = InventoryUsage.id). */
export const OWNER_CHARGE_SUPPLY_USAGE_REFERENCE = "SUPPLY_USAGE";

/** Owner of the Unit's active Ownership, if any. */
export async function findActiveUnitOwnerId(
  db: Prisma.TransactionClient,
  companyId: string,
  unitId: string,
): Promise<string | null> {
  const ownership = await db.ownership.findFirst({
    where: { companyId, unitId, isDeleted: false, isActive: true },
    orderBy: { startDate: "desc" },
    select: { ownerId: true },
  });
  return ownership?.ownerId ?? null;
}

/**
 * Brief 17 (the owner's ruling of 13 November 2026): "A charge is owed because a service was agreed,
 * never because someone owns something." An Owner Charge (an Expense or a Supply usage charged to the
 * Unit's owner) is a Property Management charge. In a Building with a Property Management period, a
 * Unit with no role in force ON THE DAY OF THE WORK is REFUSED by name,
 * `UNIT_NOT_IN_PROPERTY_MANAGEMENT` (409): the cost may still be recorded as the Company's own,
 * without the owner charge. A Building with no period charges the owner exactly as before.
 * What decides is the per-unit role, never the Management Mandate (every Ownership opens one, ADR-023).
 *
 * The day (ledger review F4): `workDate` is the Expense's date or the usage's `usedAt`, read as the
 * Company's business day, the same day the books and the handover refusal below use. Not the day
 * it is recorded: work done before the Unit joined Property Management is not the owner's to pay,
 * and work done under the agreement is, whenever it is typed in.
 */
export function assertOwnerChargeUnitInPm(db: unknown, companyId: string, unitId: string, workDate: Date): Promise<void> {
  return assertUnitsInPm(db, {
    companyId,
    unitIds: [unitId],
    on: (timeZone) => businessDateOf(workDate, timeZone),
    sentence: (who) =>
      `${who.subject} ${who.verb} not in Property Management on the date of this work, so its owner cannot be charged for it. ` +
      `An owner is charged because a service was agreed, not because they own the unit. ` +
      `Record the cost without charging the owner. Nothing was changed.`,
  });
}

/**
 * Brief 19, ledger re-check R1. Inside the transaction that posts a NEW Owner Charge, before the rule
 * above is read: claim the Unit's letting guard, the document a start-date change of its Building's
 * Property Management period also claims (building-attachment.service.ts). The charge and the change
 * then cannot both commit: whichever is second meets a write conflict, is run again by its
 * transaction runner on a fresh snapshot, and there the rule sees what the other committed (the
 * charge is refused with the rule's own words, or the change names the charge).
 *
 * Only for a Unit in a Building that has a Property Management period. The first read is the
 * Company's period rows: none (every Company before the tick existed) and nothing else is read and
 * nothing at all is written. A Company that has periods, for a Unit whose Building has none: one
 * more read (the Unit's Building), and still no write.
 */
export async function claimOwnerChargeUnit(tx: Prisma.TransactionClient, companyId: string, unitId: string): Promise<void> {
  const periods = await tx.pmBuildingAttachment.findMany({ where: { companyId }, select: { buildingId: true } });
  if (!periods.length) return;
  const unit = await tx.unit.findFirst({ where: { id: unitId, companyId }, select: { buildingId: true } });
  const buildingId = unit?.buildingId;
  if (!buildingId || !periods.some((p) => p.buildingId === buildingId)) return;
  // Made sure of here because this writer is handed its transaction; it is a read once the document exists.
  await ensureUnitLettingGuard(tx, companyId, unitId);
  await claimUnitLetting(tx, companyId, unitId);
}

/** Whether "Charge to owner" may be offered for the Unit on the day of the work (the same test as `assertOwnerChargeUnitInPm`, without the refusal). */
export async function ownerChargeAllowedForUnit(db: unknown, companyId: string, unitId: string, workDate: Date): Promise<boolean> {
  return (await unitIdsOutsidePm(db, companyId, null, (timeZone) => businessDateOf(workDate, timeZone), [unitId])).length === 0;
}

/** The Expense's date as books dates it (event-postings.service expenseDateOf); now when the row is not there. */
async function expenseWorkDate(tx: Prisma.TransactionClient, companyId: string, expenseId: string): Promise<Date> {
  const row = await tx.expense.findFirst({ where: { id: expenseId, companyId }, select: { expenseDate: true, createdAt: true } });
  return row?.expenseDate ?? row?.createdAt ?? new Date();
}

/** Brief 9 B1: refuses an Owner Charge for an Expense dated before a handover of its Unit (see syncExpenseOwnerCharge). */
async function assertChargeAfterHandover(
  tx: Prisma.TransactionClient,
  args: { companyId: string; expenseId: string; unitId: string },
): Promise<void> {
  const row = await tx.expense.findFirst({ where: { id: args.expenseId, companyId: args.companyId }, select: { expenseDate: true, createdAt: true } });
  if (!row) return;
  const tz = await companyTimeZone(tx, args.companyId);
  // The Expense's date, as books dates it (event-postings.service expenseDateOf), as a business day.
  const across = await dayOwnerAcrossHandover(tx, { companyId: args.companyId, unitId: args.unitId, day: businessDay(row.expenseDate ?? row.createdAt, tz) });
  if (!across) return;
  throw new JournalRuleError(
    `This Expense is dated before the Unit was sold (handover on ${across.handover.transferDate.slice(0, 10)}). Charged now it would go to the new Owner, though the cost was in the previous Owner's time, so it is refused. Record it without the owner charge, or as a correction to the previous Owner.`,
  );
}

/**
 * Make the Owner Ledger match an Expense: post, adjust or reverse its Owner
 * Charge. Pass `expense: null` when the Expense is deleted. Runs inside the
 * caller's DB transaction.
 */
export async function syncExpenseOwnerCharge(
  tx: Prisma.TransactionClient,
  params: {
    companyId: string;
    expenseId: string;
    expense: {
      title: string;
      amount: number;
      unitId: string | null;
      isOwnerChargeable: boolean;
      /** The Expense's date (expenseDate ?? createdAt). When omitted it is read from the Expense row. */
      date?: Date | null;
    } | null;
    recordedById?: string | null;
  },
) {
  const { companyId, expenseId, expense } = params;

  const existingRows = await tx.ownerLedgerTransaction.findMany({
    where: {
      companyId,
      type: OwnerLedgerType.OWNER_CHARGE,
      referenceType: OWNER_CHARGE_EXPENSE_REFERENCE,
      referenceId: expenseId,
      isDeleted: false,
    },
    select: { id: true, ownerId: true, unitId: true, amount: true },
  });
  const first = existingRows[0];
  const existing = first
    ? {
        ownerId: first.ownerId,
        unitId: first.unitId ?? "",
        amount: existingRows.reduce((sum, r) => sum + r.amount, 0),
      }
    : null;

  const activeOwnerId =
    expense?.unitId && expense.isOwnerChargeable
      ? await findActiveUnitOwnerId(tx, companyId, expense.unitId)
      : null;

  const decision = decideOwnerChargeSync({
    existing,
    expense: expense
      ? {
          isOwnerChargeable: expense.isOwnerChargeable,
          amount: expense.amount,
          unitId: expense.unitId,
          activeOwnerId,
        }
      : null,
  });

  if (decision.reverseExisting) {
    await tx.ownerLedgerTransaction.updateMany({
      where: { id: { in: existingRows.map((r) => r.id) } },
      data: { isDeleted: true },
    });
    for (const ownerId of new Set(existingRows.map((r) => r.ownerId))) {
      await recalculateOwnerRunningBalances(tx, companyId, ownerId);
    }
  }

  const repost = decision.post;
  // Brief 9 B1 (ledger review I, the Owner Charge gap): a NEW charge goes to the Unit's live Owner.
  // When a handover lies after the Expense's date, that Owner is the buyer, but the repair was in
  // the seller's time. Refused (the round 6 policy for late pre-transfer money: record a correction),
  // only then, so every other Unit keeps today's behaviour. A charge kept on its first Owner (an
  // edit, decideOwnerChargeSync) is not re-decided.
  if (repost && expense && repost.ownerId === activeOwnerId && !(existing && existing.ownerId === repost.ownerId && existing.unitId === repost.unitId)) {
    // Brief 17: a NEW charge is owed only for a Unit in Property Management. Decided on the same
    // condition as the handover refusal below: a charge kept on its first Owner (an edit) is not
    // re-decided, and a charge being removed is never refused. Ledger review F4: on the Expense's
    // own date, as the handover refusal is. Brief 19 (ledger re-check R1): under the Unit's letting
    // guard, so a start-date change of its Building's period cannot commit beside this charge.
    await claimOwnerChargeUnit(tx, companyId, repost.unitId);
    await assertOwnerChargeUnitInPm(tx, companyId, repost.unitId, expense.date ?? (await expenseWorkDate(tx, companyId, expenseId)));
    await assertChargeAfterHandover(tx, { companyId, expenseId, unitId: repost.unitId });
  }
  if (repost && expense) {
    await postOwnerLedgerEntry(
      {
        companyId,
        ownerId: repost.ownerId,
        unitId: repost.unitId,
        type: OwnerLedgerType.OWNER_CHARGE,
        amount: repost.amount,
        note: `Owner charge: ${expense.title}`,
        referenceType: OWNER_CHARGE_EXPENSE_REFERENCE,
        referenceId: expenseId,
        recordedById: params.recordedById,
      },
      tx,
    );
  }

  return {
    reversed: decision.reverseExisting ? existingRows.length : 0,
    posted: repost ? 1 : 0,
  };
}
