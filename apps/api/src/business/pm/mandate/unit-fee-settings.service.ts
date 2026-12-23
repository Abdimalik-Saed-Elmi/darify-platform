import type { Prisma } from "@prisma/client";
import { assertUnitsInPm, type PmDay } from "@/business/pm/pm-unit-scope";
import { claimOwnerChargeUnit } from "@/services/owner-charge.service";
import { activeMandateForUnit, ensureOpenMandate } from "./mandate.service";

/**
 * Brief 20, ruling G (the owner: "the fee-settings screen check[s] the role, the same way a lease
 * does, with the same refusal sentence"). A write that CREATES or RAISES the Service Fee or any other fee
 * (`feeWriteRaisesCharge`) on a Unit that is outside Property Management is refused by name,
 * `UNIT_NOT_IN_PROPERTY_MANAGEMENT` (409), in a Building that has a Property Management period. A write
 * that lowers or clears a charge is allowed (ledger review F5: a fee already on such a Unit keeps being
 * taken on its invoices, and this is the one screen that can stop it). A Building with no period is untouched.
 *
 * The day is today in the Company's zone unless the caller gives one (the request carries no
 * effective date today). The check and the write are in the caller's transaction, after the Unit's
 * letting guard is claimed (Brief 19's rule). Reading the fee (feeSettingsForUnit) and the seed's
 * createFeeSettingsUnderMandate are not touched.
 */
export function assertFeeSettingsUnitInPm(db: unknown, companyId: string, unitId: string, on?: PmDay): Promise<void> {
  return assertUnitsInPm(db, {
    companyId,
    unitIds: [unitId],
    on,
    sentence: (who) =>
      `${who.subject} ${who.verb} not in Property Management, so a fee cannot be set on it. ` +
      `Add the unit to Property Management on its building's page first. Nothing was changed.`,
  });
}

export type UnitFeeTerms = {
  serviceFeeType: "PERCENTAGE" | "FIXED";
  serviceFeeValue: number;
  additionalFees: Prisma.InputJsonValue;
};

/** Named fees folded by name, values summed (one OTHER_FEE is posted per entry, so two of a name charge their sum); a name whose entries differ in kind is "MIXED". */
const namedFeesOf = (json: unknown): Map<string, { type: string; value: number }> => {
  const folded = new Map<string, { type: string; value: number }>();
  for (const f of Array.isArray(json) ? json : []) {
    const x = f as { name?: unknown; type?: unknown; value?: unknown } | null;
    if (!x || typeof x.name !== "string" || !(Number(x.value) > 0)) continue;
    const seen = folded.get(x.name);
    folded.set(x.name, { type: seen && seen.type !== String(x.type) ? "MIXED" : String(x.type), value: (seen?.value ?? 0) + Number(x.value) });
  }
  return folded;
};

/**
 * Whether a fee write CREATES or RAISES a charge (ledger review F5). Read per charge, not on a total,
 * because a percentage and a fixed amount cannot be added: the Service Fee is one charge and each named
 * fee is another, by its name, with the values of entries sharing a name summed on both sides (the ledger posts one fee per entry). A charge is raised when the new terms hold it and the stored terms did
 * not (no row, no such name, or a value of 0), when its value is larger, or when its kind changed
 * (percentage to fixed or back: cannot be shown to be lower, so it counts as raising). A write that
 * only lowers charges, removes them or sets them to 0 raises nothing, and is the way to stop a fee on
 * a Unit that is outside Property Management.
 */
export function feeWriteRaisesCharge(
  stored: { serviceFeeType: string; serviceFeeValue: number; additionalFees: unknown } | null,
  next: UnitFeeTerms,
): boolean {
  const service = Number(next.serviceFeeValue);
  if (service > 0 && (!stored || stored.serviceFeeType !== next.serviceFeeType || service > Number(stored.serviceFeeValue))) return true;
  const before = namedFeesOf(stored?.additionalFees);
  return [...namedFeesOf(next.additionalFees)].some(([name, fee]) => {
    const old = before.get(name);
    return !old || old.type !== fee.type || fee.value > old.value;
  });
}

/** Saves the Unit's fee terms on its open Mandate (opened if the Unit has none yet). Runs inside the caller's transaction. */
export async function saveUnitFeeSettings(
  tx: Prisma.TransactionClient,
  args: { companyId: string; unitId: string; terms: UnitFeeTerms; on?: PmDay },
) {
  const { companyId, unitId, terms } = args;
  await claimOwnerChargeUnit(tx, companyId, unitId);

  // What is stored, read without opening a Mandate: the refusal comes before any write.
  const open = await activeMandateForUnit(tx, unitId, companyId);
  const stored = open
    ? await tx.unitFeeSettings.findFirst({
        where: { unitId, companyId, mandateId: open.id, isDeleted: false },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      })
    : null;
  // Only a write that creates or raises a charge is judged; one that lowers or clears a charge is allowed (F5).
  if (feeWriteRaisesCharge(stored, terms)) await assertFeeSettingsUnitInPm(tx, companyId, unitId, args.on);

  // Phase 0 step 8: the terms belong to the Unit's open Mandate (opened here if the Unit has none yet).
  const mandate = open ?? (await ensureOpenMandate(tx, unitId, companyId));
  const existing =
    stored ??
    (await tx.unitFeeSettings.findFirst({
      where: { unitId, companyId, mandateId: mandate.id, isDeleted: false },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }));
  const settings = existing
    ? await tx.unitFeeSettings.update({
        where: { id: existing.id },
        data: { serviceFeeType: terms.serviceFeeType, serviceFeeValue: terms.serviceFeeValue, additionalFees: terms.additionalFees },
      })
    : await tx.unitFeeSettings.create({
        data: { companyId, unitId, mandateId: mandate.id, serviceFeeType: terms.serviceFeeType, serviceFeeValue: terms.serviceFeeValue, additionalFees: terms.additionalFees },
      });
  return { existing, settings };
}
