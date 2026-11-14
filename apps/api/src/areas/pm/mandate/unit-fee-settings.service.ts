import type { Prisma } from "@prisma/client";
import { assertUnitsInPm, type PmDay } from "@/areas/pm/pm-unit-scope";
import { claimOwnerChargeUnit } from "@/services/owner-charge.service";
import { ensureOpenMandate } from "./mandate.service";

/**
 * Brief 20, ruling G (the owner: "the fee-settings screen check[s] the role, the same way a lease
 * does, with the same refusal sentence"). Setting or changing the Service Fee, or any other fee, on a
 * Unit that is outside Property Management is refused by name, `UNIT_NOT_IN_PROPERTY_MANAGEMENT`
 * (409), in a Building that has a Property Management period. A Building with no period is untouched.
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

/** Saves the Unit's fee terms on its open Mandate (opened if the Unit has none yet). Runs inside the caller's transaction. */
export async function saveUnitFeeSettings(
  tx: Prisma.TransactionClient,
  args: { companyId: string; unitId: string; terms: UnitFeeTerms; on?: PmDay },
) {
  const { companyId, unitId, terms } = args;
  await claimOwnerChargeUnit(tx, companyId, unitId);
  await assertFeeSettingsUnitInPm(tx, companyId, unitId, args.on);

  // Phase 0 step 8: the terms belong to the Unit's open Mandate (opened here if the Unit has none yet).
  const mandate = await ensureOpenMandate(tx, unitId, companyId);
  const existing = await tx.unitFeeSettings.findFirst({
    where: { unitId, companyId, mandateId: mandate.id, isDeleted: false },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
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
