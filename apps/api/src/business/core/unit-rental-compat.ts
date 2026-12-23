/**
 * ADR-018 compatibility shim, part 3, the core side (Phase 0 step 9, ADR-005).
 *
 * The rental fields of a Unit (the five rents, the Occupancy cache and the Management Charge
 * override) live on pm's RentalProfile (src/business/pm/rental-profile/rental-profile.service.ts).
 * The core Unit screens still ACCEPT them in the same request bodies and RETURN them on the same
 * Unit records, because every existing API response is frozen (ADR-018). So a core Unit writer:
 *   1. writes the same values to the Unit's own columns, which are now only the ADR-018 mirror
 *      (`splitRentalFields` names which keys those are);
 *   2. hands them to pm through this file, the ONE place core touches the rental profile.
 *
 * This is the single core -> pm crossing step 9 adds, allowlisted in known-code-violations.ts.
 * It leaves with the mirror (step 13) or at ADR-018's exit, when the Unit screens either move onto
 * the new shape or are composed from core and pm at a composition root.
 */
import {
  createRentalProfile,
  splitRentalFields,
  writeRentalFields,
  type RentalDb,
  type RentalProfilePatch,
} from "@/business/pm/rental-profile/rental-profile.service";

export { splitRentalFields };

/** A Unit this request just created: give it its pm RentalProfile (every Unit has exactly one). */
export async function createRentalProfileForNewUnit(db: RentalDb, unit: { id: string; companyId: string }, values: RentalProfilePatch): Promise<void> {
  await createRentalProfile(db, unit, values);
}

/**
 * A Unit this request just updated, whose mirror columns were written in the same Unit update:
 * hand the changed rental values to pm. An empty patch is a no-op.
 */
export async function handRentalFieldsToPm(db: RentalDb, unit: { id: string; companyId: string }, patch: RentalProfilePatch): Promise<void> {
  if (!Object.keys(patch).length) return;
  await writeRentalFields(db, unit, patch, { mirror: false });
}
