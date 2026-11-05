import { OwnerLedgerType, type Prisma } from "@prisma/client";
import {
  postOwnerLedgerEntry,
  recalculateOwnerRunningBalances,
} from "@/services/owner-ledger.service";
import { decideOwnerChargeSync } from "@/services/owner-ledger-rules";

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
