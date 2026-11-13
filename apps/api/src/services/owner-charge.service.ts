import { companyTimeZone } from "@/areas/platform/company-time-zone";
import { OwnerLedgerType, type Prisma } from "@prisma/client";
import {
  postOwnerLedgerEntry,
  recalculateOwnerRunningBalances,
} from "@/services/owner-ledger.service";
import { decideOwnerChargeSync } from "@/services/owner-ledger-rules";
import { dayOwnerAcrossHandover } from "@/areas/core/ownership-handover";
import { businessDay } from "@/services/books/books.service";
import { JournalRuleError } from "@/services/books/journal-rules";
import { assertUnitsInPm, unitIdsOutsidePm } from "@/areas/pm/pm-unit-scope";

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
 * Unit with no role in force today (the Company's day) is REFUSED by name,
 * `UNIT_NOT_IN_PROPERTY_MANAGEMENT` (409): the cost may still be recorded as the Company's own,
 * without the owner charge. A Building with no period charges the owner exactly as before.
 * What decides is the per-unit role, never the Management Mandate (every Ownership opens one, ADR-023).
 */
export function assertOwnerChargeUnitInPm(db: unknown, companyId: string, unitId: string): Promise<void> {
  return assertUnitsInPm(db, {
    companyId,
    unitIds: [unitId],
    sentence: (who) =>
      `${who.subject} ${who.verb} not in Property Management, so its owner cannot be charged for this. ` +
      `An owner is charged because a service was agreed, not because they own the unit. ` +
      `Record the cost without charging the owner. Nothing was changed.`,
  });
}

/** Whether "Charge to owner" may be offered for the Unit (the same test as `assertOwnerChargeUnitInPm`, without the refusal). */
export async function ownerChargeAllowedForUnit(db: unknown, companyId: string, unitId: string): Promise<boolean> {
  return (await unitIdsOutsidePm(db, companyId, null, undefined, [unitId])).length === 0;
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
    // re-decided, and a charge being removed is never refused.
    await assertOwnerChargeUnitInPm(tx, companyId, repost.unitId);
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
