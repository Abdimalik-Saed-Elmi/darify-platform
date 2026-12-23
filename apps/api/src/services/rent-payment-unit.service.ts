import type { Prisma } from "@prisma/client";
import { assertUnitsInPm } from "@/business/pm/pm-unit-scope";
import { claimOwnerChargeUnit } from "@/services/owner-charge.service";
import { businessDateOf } from "@/utils/business-timezone";

/**
 * Brief 20, ruling G (the owner: "Close both: the hand-entered rent payment and the fee-settings
 * screen check the role, the same way a lease does, with the same refusal sentence").
 *
 * A rent Payment typed in by hand against a Unit, with no Invoice to say which letting it belongs to,
 * credits the Unit's owner and takes the Service Fee (owner-ledger.service postOwnerRentCollection).
 * Like a lease, it is refused, by name, `UNIT_NOT_IN_PROPERTY_MANAGEMENT` (409), when the Unit is
 * outside Property Management in a Building that has a Property Management period. A Building with no
 * period is untouched.
 *
 * The day is the Payment's OWN date (`paidAt`, the day the money was paid, read as the Company's
 * business day: the same day recordPaymentInBooks dates the books entry by), never today: a payment
 * recorded late for an earlier month is judged on the day it was paid.
 *
 * POST /payments cannot reach this today: its schema requires an invoice (ADR 0001, paymentCreateSchema.invoiceId), and a typed unit that is not the invoice's own is refused first ("Unit does not match invoice"). The guard stays for a future import or no-invoice route.
 *
 * Rent on an Invoice is not judged here: the Invoice came from a lease that began while the Unit was
 * in Property Management (a lease is refused otherwise), and its rent is not refused while it runs.
 */
export function assertRentPaymentUnitInPm(db: unknown, companyId: string, unitId: string, paidAt: Date): Promise<void> {
  return assertUnitsInPm(db, {
    companyId,
    unitIds: [unitId],
    on: (timeZone) => businessDateOf(paidAt, timeZone),
    sentence: (who) =>
      `${who.subject} ${who.verb} not in Property Management on the day this payment was made, so rent cannot be recorded on it here. ` +
      `Add the unit to Property Management on its building's page for that day first. Nothing was changed.`,
  });
}

/**
 * The Unit a rent Payment is judged on by its own date, or null when none is. Only a Payment typed in
 * against a Unit with NO Invoice is judged here: it is the one rent that no letting speaks for. A
 * Payment on an Invoice is on the Invoice's own Unit (a typed Unit that is not the Invoice's is refused
 * by the caller, as the bulk recording refuses it), and that Invoice's rent was judged when it was
 * raised (a lease, or the hand-made invoice's own days), not on the day it is paid.
 */
export function handEnteredRentUnitId(args: { unitId: string | null | undefined; invoice: unknown | null }): string | null {
  return !args.invoice && args.unitId ? args.unitId : null;
}

/**
 * Inside the transaction that writes the Payment (Brief 19's rule): claim the Unit's letting guard,
 * then read the rule with `tx`. The guard is the document a start-date change of the Building's
 * Property Management period also claims, so the Payment and the change cannot both commit. Only a
 * Unit in a Building with a period writes anything (claimOwnerChargeUnit).
 */
export async function guardRentPaymentUnit(
  tx: Prisma.TransactionClient,
  args: { companyId: string; unitId: string; paidAt: Date },
): Promise<void> {
  await claimOwnerChargeUnit(tx, args.companyId, args.unitId);
  await assertRentPaymentUnitInPm(tx, args.companyId, args.unitId, args.paidAt);
}
