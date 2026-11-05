/**
 * Pure rules for using a Supply (no Prisma): which Unit a usage is for, and
 * whether its batch cost becomes an Owner Charge ("Charge to Owner").
 * The cost itself always comes from the Stock Batches drawn (ADR-0003); it is
 * never typed.
 */
import { roundMoney, StockRuleError } from "./stock-rules";

/**
 * A usage linked to a Maintenance Request is for that request's Unit (if it
 * has one); otherwise for the Unit chosen, if any.
 */
export function resolveUsageUnit(input: {
  chosenUnitId?: string | null;
  requestUnitId?: string | null;
}): string | null {
  const chosen = input.chosenUnitId?.trim() || null;
  const fromRequest = input.requestUnitId || null;
  if (fromRequest) {
    if (chosen && chosen !== fromRequest) {
      throw new StockRuleError("A usage for a Maintenance Request is for the Maintenance Request's Unit");
    }
    return fromRequest;
  }
  return chosen;
}

/** "Charge to Owner" is offered only for a Unit with an Owner. */
export function canChargeUsageToOwner(input: { unitId: string | null; ownerId: string | null }): boolean {
  return !!input.unitId && !!input.ownerId;
}

export type UsageOwnerCharge = { ownerId: string; unitId: string; amount: number };

/**
 * The Owner Charge a usage posts, or null when it is the Company's own cost.
 * `ownerId` is the Owner of the Unit's active Ownership right now.
 */
export function planUsageOwnerCharge(input: {
  chargeToOwner: boolean;
  unitId: string | null;
  ownerId: string | null;
  draw: { totalCost: number; hasMissingCost: boolean };
}): UsageOwnerCharge | null {
  if (!input.chargeToOwner) return null;
  if (!input.unitId) throw new StockRuleError("Choose the Unit to charge its Owner");
  if (!input.ownerId) throw new StockRuleError("This Unit has no Owner to charge");
  if (input.draw.hasMissingCost) {
    throw new StockRuleError(
      "Some of this stock's cost is missing. Set the batch cost before charging the Owner",
    );
  }
  const amount = roundMoney(input.draw.totalCost);
  if (!(amount > 0)) throw new StockRuleError("This usage cost nothing, so there is nothing to charge");
  return { ownerId: input.ownerId, unitId: input.unitId, amount };
}
