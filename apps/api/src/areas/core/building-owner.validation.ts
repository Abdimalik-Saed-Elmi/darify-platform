import { z } from "zod";
import { recordIdPattern } from "@/utils/record-id";

/**
 * THE OWNER FIELD, for every door that brings a building into a business (the owner's ruling of
 * 18 November 2026, 21:10 section 5, point 2: "the owner field is on that form, and it is required").
 *
 * Three doors write a building attachment - Property Management's, the association's and Real
 * Estate's - and each takes the owner the same way, so it is typed ONCE here, as the typed
 * Participation Quota's bound is (quota.validation.ts, and for the same reason it learned: four doors
 * each writing their own bound is how they came apart).
 *
 * WHY IT LIVES IN CORE. The owner is a core Person, and the rule it mirrors is core's
 * (building-owner.ts `assertOwnerGiven`). Every module may read core, so all three doors import this
 * field; core imports none of them.
 *
 * WHAT IT IS AND IS NOT. It is the request's shape: an id that looks like an id, or the one click.
 * The RULE - that one of the two is required, that they may not both be given, and that the Person is
 * this company's and live - is the service's (`resolveBuildingOwner`), and that is the one that binds:
 * a background job, an import or a bulk upload never passes a request schema. This is the same refusal
 * at the edge, in the request's own words, and if the service's rule changes it changes first.
 */

const OBJECT_ID = recordIdPattern(/^[a-f0-9]{24}$/i);

/** The owner the form chose: a core Person of this company (searched across the whole company). */
export const ownerPersonIdField = z.string().trim().regex(OBJECT_ID, "Choose the owner from the list, or add them");

/**
 * "This company owns it" (point 4): the one click that attaches the company's own Person. A flag and
 * not an id, because the company's own Person is resolved by the service (`ensureCompanySelfPerson`)
 * and never named by a caller - one row, no new concept, and no way for a client to invent one.
 */
export const companyOwnsItField = z.literal(true);

/**
 * The two fields as a request carries them, both optional HERE so that the refusal a user reads comes
 * from the service and says which word this business uses for the owner ("owner", "head owner",
 * "seller") rather than a schema listing two field names.
 */
export const buildingOwnerFields = {
  ownerPersonId: ownerPersonIdField.optional(),
  companyOwnsIt: companyOwnsItField.optional(),
} as const;

/** The same two fields as an object, for a door whose body is built by `z.object({ ... })`. */
export const buildingOwnerSchema = z.object(buildingOwnerFields);
