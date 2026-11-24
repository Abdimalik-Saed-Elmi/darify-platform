import { OwnerLedgerType, type InventoryUsage, type Prisma } from "@prisma/client";
import { postOwnerLedgerEntry } from "@/services/owner-ledger.service";
import { assertBooksOpenFor, type JournalSource } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { planSupplyUsageJournal } from "@/services/books/stock-posting-plans";
import {
  assertOwnerChargeUnitInPm,
  claimOwnerChargeUnit,
  findActiveUnitOwnerId,
  ownerChargeAllowedForUnit,
  OWNER_CHARGE_SUPPLY_USAGE_REFERENCE,
} from "@/services/owner-charge.service";
import { post, repostAtEventDate, type Posting } from "./stock-postings.service";
import { allocateDraw, parseNumber, StockRuleError, type DrawPlan } from "./stock-rules";
import { drawStock, newStockRecordId, STOCK_DRAW_SOURCE, type StockItemRef } from "./stock.service";
import {
  canChargeUsageToOwner,
  planUsageOwnerCharge,
  resolveUsageUnit,
} from "./supply-usage-rules";

/**
 * Using a Supply (ADR-0003): stock is drawn oldest batch first (or from the
 * batch picked) and the usage costs what those batches cost — never a typed
 * cost. On a Unit with an Owner, "Charge to Owner" posts that cost as an Owner
 * Charge on the Owner's Owner Ledger in the same transaction.
 *
 *   withStockTransaction((tx) => recordSupplyUsage(tx, { companyId, itemId, quantity, ... }))
 */

/** A Building Manager acting outside their Buildings. */
export class StockAccessError extends Error {
  readonly statusCode = 403;
  constructor(message = "Building not in your assignments") {
    super(message);
    this.name = "StockAccessError";
  }
}

export type SupplyUsageInput = {
  companyId: string;
  itemId: string;
  quantity: unknown;
  /** Stock Batch to take it from; omitted = oldest batch first. */
  batchId?: string | null;
  usedAt: Date;
  reason?: string | null;
  projectReference?: string | null;
  maintenanceRequestId?: string | null;
  unitId?: string | null;
  chargeToOwner?: boolean;
  recordedById: string;
  /** A Building Manager's Buildings; null/undefined = all (admins). */
  allowedBuildingIds?: string[] | null;
};

export type SupplyUsageResult = {
  usage: InventoryUsage;
  draw: DrawPlan;
  quantityOnHand: number;
  ownerCharge: { ownerId: string; unitId: string; amount: number; ledgerTransactionId: string } | null;
};

type Place = { maintenanceRequestId: string | null; unitId: string | null; buildingId: string | null };

/** The Maintenance Request and Unit a usage is for, checked against the Company and Manager scope. */
async function resolvePlace(
  db: Prisma.TransactionClient,
  input: {
    companyId: string;
    maintenanceRequestId?: string | null;
    unitId?: string | null;
    allowedBuildingIds?: string[] | null;
  },
): Promise<Place> {
  let request: { id: string; unitId: string | null; buildingId: string } | null = null;
  if (input.maintenanceRequestId) {
    request = await db.maintenanceRequest.findFirst({
      where: { id: input.maintenanceRequestId, companyId: input.companyId, isDeleted: false },
      select: { id: true, unitId: true, buildingId: true },
    });
    if (!request) throw new StockRuleError("Maintenance Request not found");
  }
  const unitId = resolveUsageUnit({ chosenUnitId: input.unitId, requestUnitId: request?.unitId });
  let buildingId = request?.buildingId ?? null;
  if (unitId) {
    const unit = await db.unit.findFirst({
      where: { id: unitId, companyId: input.companyId, isDeleted: false },
      select: { id: true, buildingId: true },
    });
    if (!unit) throw new StockRuleError("Unit not found");
    if (request && unit.buildingId !== request.buildingId) {
      throw new StockRuleError("The Unit is not in the Maintenance Request's Building");
    }
    buildingId = unit.buildingId;
  }
  if (input.allowedBuildingIds && buildingId && !input.allowedBuildingIds.includes(buildingId)) {
    throw new StockAccessError();
  }
  return { maintenanceRequestId: request?.id ?? null, unitId, buildingId };
}

// ----------------------------------------------------------- into the books

/**
 * The Journal Entry a usage posts, planned from the saved record (P2-1: moved
 * here from the books' `stock-postings.service`, so the books read no stock
 * or Maintenance Request record). Null when the usage is not found.
 */
export async function usagePosting(db: Prisma.TransactionClient, companyId: string, usageId: string): Promise<Posting | null> {
  const usage = await db.inventoryUsage.findFirst({ where: { id: usageId, companyId } });
  if (!usage) return null;
  let buildingId: string | null = null;
  if (usage.unitId) {
    buildingId = (await db.unit.findFirst({ where: { id: usage.unitId }, select: { buildingId: true } }))?.buildingId ?? null;
  } else if (usage.maintenanceRequestId) {
    buildingId =
      (await db.maintenanceRequest.findFirst({ where: { id: usage.maintenanceRequestId }, select: { buildingId: true } }))
        ?.buildingId ?? null;
  }
  return {
    date: usage.usedAt,
    source: { type: JOURNAL_SOURCE.SUPPLY_USAGE, id: usage.id } as JournalSource,
    memo: usage.chargedToOwner ? "Supply usage (charged to Owner)" : "Supply usage",
    createdById: usage.recordedById ?? null,
    lines: planSupplyUsageJournal({
      totalCost: usage.totalCost,
      maintenanceRequestId: usage.maintenanceRequestId,
      chargedToOwner: usage.chargedToOwner,
      ownerId: usage.ownerId,
      unitId: usage.unitId,
      buildingId,
    }),
  };
}

/** A Supply usage, right after the InventoryUsage is created. */
export async function postSupplyUsageBooks(db: Prisma.TransactionClient, input: { companyId: string; usageId: string }) {
  return post(db, input.companyId, await usagePosting(db, input.companyId, input.usageId));
}

/** Re-post these usages at cost, each at its own date (a batch they drew from was costed). */
export async function repostSupplyUsagesAfterBatchCost(
  db: Prisma.TransactionClient,
  companyId: string,
  usageIds: string[],
  reason: string,
): Promise<void> {
  for (const usageId of usageIds) {
    await repostAtEventDate(db, companyId, await usagePosting(db, companyId, usageId), reason);
  }
}

// ------------------------------------------------------------------ record

export async function recordSupplyUsage(
  tx: Prisma.TransactionClient,
  input: SupplyUsageInput,
): Promise<SupplyUsageResult> {
  const item = await tx.inventoryItem.findFirst({
    where: { id: input.itemId, companyId: input.companyId, isDeleted: false, isActive: true },
    select: { id: true, name: true },
  });
  if (!item) throw new StockRuleError("Supply not found or inactive");

  const quantity = parseNumber(input.quantity);
  if (quantity === null || !(quantity > 0)) {
    throw new StockRuleError("Quantity used must be greater than zero");
  }

  await assertBooksOpenFor(tx, input.companyId, input.usedAt, "This usage");
  const place = await resolvePlace(tx, input);
  const ownerId = place.unitId
    ? await findActiveUnitOwnerId(tx, input.companyId, place.unitId)
    : null;
  // Brief 17 (ledger read A2; the owner's ruling of 13 November 2026): "Charge to Owner" is a Property
  // Management charge, owed because a service was agreed and never because someone owns the Unit. In
  // a Building with a Property Management period, a Unit with no role in force is refused by name
  // (409, UNIT_NOT_IN_PROPERTY_MANAGEMENT) before any stock is drawn; the usage can still be recorded
  // without the charge. A Building with no period charges the owner exactly as before. Ledger review
  // F4: judged on the day the stock was used (`usedAt`), not the day it is recorded.
  if (input.chargeToOwner && place.unitId && ownerId) {
    // Brief 19 (ledger re-check R1): under the Unit's letting guard, so a start-date change of its
    // Building's period cannot commit beside this charge. Nothing is claimed where there is no period.
    await claimOwnerChargeUnit(tx, input.companyId, place.unitId);
    await assertOwnerChargeUnitInPm(tx, input.companyId, place.unitId, input.usedAt);
  }

  const ref: StockItemRef = { companyId: input.companyId, kind: "SUPPLY", itemId: item.id };
  const usageId = newStockRecordId();
  const draw = await drawStock(tx, {
    ...ref,
    quantity,
    batchId: input.batchId || null,
    source: { type: STOCK_DRAW_SOURCE.SUPPLY_USAGE, id: usageId },
    drawnAt: input.usedAt,
  });

  const charge = planUsageOwnerCharge({
    chargeToOwner: !!input.chargeToOwner,
    unitId: place.unitId,
    ownerId,
    draw,
  });
  let ownerCharge: SupplyUsageResult["ownerCharge"] = null;
  if (charge) {
    const ledger = await postOwnerLedgerEntry(
      {
        companyId: input.companyId,
        ownerId: charge.ownerId,
        unitId: charge.unitId,
        type: OwnerLedgerType.OWNER_CHARGE,
        amount: charge.amount,
        note: `Owner charge: ${item.name} × ${quantity}`,
        referenceType: OWNER_CHARGE_SUPPLY_USAGE_REFERENCE,
        referenceId: usageId,
        recordedById: input.recordedById,
      },
      tx,
    );
    ownerCharge = { ...charge, ledgerTransactionId: ledger.id };
  }

  const usage = await tx.inventoryUsage.create({
    data: {
      id: usageId,
      companyId: input.companyId,
      itemId: item.id,
      quantityUsed: quantity,
      balanceAfter: draw.quantityOnHand,
      reason: input.reason?.trim() || null,
      projectReference: input.projectReference?.trim() || null,
      usedAt: input.usedAt,
      recordedById: input.recordedById,
      batchId: input.batchId || null,
      totalCost: draw.totalCost,
      costMissing: draw.hasMissingCost,
      maintenanceRequestId: place.maintenanceRequestId,
      unitId: place.unitId,
      chargedToOwner: !!ownerCharge,
      ownerId: ownerCharge?.ownerId ?? null,
      ownerLedgerTransactionId: ownerCharge?.ledgerTransactionId ?? null,
    },
  });
  // Dr Supplies Used / Repairs & Maintenance / Owner Funds Payable (Owner Charge) / Cr Stock – Supplies.
  await postSupplyUsageBooks(tx, { companyId: input.companyId, usageId: usage.id });

  return { usage, draw, quantityOnHand: draw.quantityOnHand, ownerCharge };
}

export type SupplyUsagePreview = {
  /** The batch split and its cost; null when no quantity was given. */
  split: DrawPlan | null;
  /** Why the quantity cannot be used (e.g. not enough stock). */
  error: string | null;
  unitId: string | null;
  /** The Unit's Owner: "Charge to Owner" is offered only when set. */
  owner: { id: string; name: string } | null;
  canChargeToOwner: boolean;
};

/**
 * What a usage would take and cost, without writing anything: the batch split
 * (oldest first or the batch picked) and the Unit's Owner, for the form.
 */
export async function previewSupplyUsage(
  db: Prisma.TransactionClient,
  input: {
    companyId: string;
    itemId: string;
    quantity?: unknown;
    batchId?: string | null;
    maintenanceRequestId?: string | null;
    unitId?: string | null;
    allowedBuildingIds?: string[] | null;
    /** When the stock was (or will be) used; now when omitted. Decides whether "Charge to Owner" is offered (ledger review F4). */
    usedAt?: Date | null;
  },
): Promise<SupplyUsagePreview> {
  const place = await resolvePlace(db, input);
  const ownerId = place.unitId ? await findActiveUnitOwnerId(db, input.companyId, place.unitId) : null;
  const owner = ownerId
    ? await db.user.findFirst({ where: { id: ownerId }, select: { id: true, name: true } })
    : null;

  let split: DrawPlan | null = null;
  let error: string | null = null;
  const quantity = parseNumber(input.quantity);
  if (quantity !== null) {
    const batches = await db.stockBatch.findMany({
      where: {
        companyId: input.companyId,
        itemKind: "SUPPLY",
        itemId: input.itemId,
        quantityLeft: { gt: 0 },
      },
    });
    try {
      split = allocateDraw(batches, quantity, { batchId: input.batchId || null });
    } catch (e) {
      if (!(e instanceof StockRuleError)) throw e;
      error = e.message;
    }
  }

  return {
    split,
    error,
    unitId: place.unitId,
    owner: owner ? { id: owner.id, name: owner.name } : null,
    // Brief 17 (A2): offered only for a Unit with an Owner that is in Property Management, so the
    // form never shows a box the service would refuse.
    canChargeToOwner:
      canChargeUsageToOwner({ unitId: place.unitId, ownerId }) &&
      !!place.unitId &&
      (await ownerChargeAllowedForUnit(db, input.companyId, place.unitId, input.usedAt ?? new Date())),
  };
}
