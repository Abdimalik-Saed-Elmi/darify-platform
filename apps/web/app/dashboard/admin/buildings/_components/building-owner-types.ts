// Follows: app/dashboard/admin/buildings/_components/businesses-types.ts (route-local types, labels and
// small pure helpers beside the step that uses them; catalogue pattern 24). Its own file rather than
// lines inside that one, because the owner is its own subject and nothing else here needs it.
//
// THE BUILDING'S OWNER (the owner's ruling of 18 November 2026, 21:10 section 5; docs/plans/
// BUILDINGS-AND-OWNERS.md section 10).
//
// ONE OWNER RECORD, AND THE KIND IS THE ATTACHMENT (§10.2). The owner is a core Person, searched
// across the WHOLE company (GET /admin/persons) and created inline when the search finds nothing.
// There is no owner type and no "kind of owner" field on the person: the same record is this
// building's owner under Property Management, its head owner under an association and the seller
// under Real Estate. The only thing that differs below is the WORD each business uses.

import type { BusinessKey } from "./businesses-types";

export const OWNER_WORD: Record<BusinessKey, string> = {
  pm: "owner",
  assoc: "head owner",
  sales: "seller",
};

/**
 * WHICH DOORS ASK FOR THE OWNER, and this is a fact about the API rather than a preference.
 *
 * ALL THREE, as of 23 November 2026 (item AB; the owner, 17:00 section 2: "A building registered
 * through the association door must capture its owner like every other door... The ruling says the
 * owner is named at registration with no exceptions, and one of the three doors is currently an
 * exception.")
 *
 * The association was `false` here until today for a reason that was true when it was written: its
 * attach schema is `.strict()` and its service did not write a head owner, so sending the key would
 * have turned a working attach into a 400, and asking for an answer without sending it would have
 * dropped it. The API half of AB declares the fields on that schema and writes them, so the reason
 * has expired - and the map is the one place that had to change.
 *
 * THE TWO HALVES MUST TRAVEL TOGETHER, and this is not a style point: the assoc service now REQUIRES
 * the head owner, so between the API half and this line every association attach from this form was
 * refused `OWNER_REQUIRED`. Flipping this map is what makes the form send what the API now demands.
 *
 * WHAT THE TEST BESIDE IT CAN AND CANNOT SEE. It holds the THREE HALVES OF THIS SIDE together - is the
 * field rendered, is it required, is it sent - so none of them can be changed without the others. It
 * cannot see the API at all: it is a web test, and if the assoc door starts accepting the field (or
 * either of the other two stops), nothing here goes red and somebody has to change this map. An
 * earlier version of this comment claimed the test "fails the moment this map and the three API doors
 * disagree", which was not true of anything in this repository.
 */
export const OWNER_ON_FORM: Record<BusinessKey, boolean> = { pm: true, sales: true, assoc: true };

/**
 * The three halves, each from the one map, so they cannot come apart (the pair that did was "asked"
 * and "sent"): whether the form RENDERS the field, whether a save is REFUSED without it, and whether
 * the attach body CARRIES it.
 */
export const ownerFieldShown = (business: BusinessKey): boolean => OWNER_ON_FORM[business];
export const ownerRequiredFor = (business: BusinessKey): boolean => OWNER_ON_FORM[business];

/** Only Property Management's owner is dated, because it is the only one money is computed from (§10.4). */
export const OWNER_IS_DATED: Record<BusinessKey, boolean> = { pm: true, assoc: false, sales: false };

/**
 * What the form holds about the owner. Either a Person was chosen (or added inline), or "This company
 * owns it" was clicked, which attaches the company's own Person - one row, no second concept (§10.7).
 */
export type OwnerDraft = { ownerPersonId: string; ownerName: string; companyOwnsIt: boolean };

export const emptyOwner = (): OwnerDraft => ({ ownerPersonId: "", ownerName: "", companyOwnsIt: false });

/** The field is REQUIRED (the owner's point 2): no person and not the company is not a building we save. */
export const ownerGiven = (o: OwnerDraft) => o.companyOwnsIt || !!o.ownerPersonId;

/** What the attach call carries: the Person chosen, or the one click. Never both (the API refuses both). */
export const ownerBody = (o: OwnerDraft): Record<string, unknown> =>
  o.companyOwnsIt ? { companyOwnsIt: true } : { ownerPersonId: o.ownerPersonId };

/**
 * What ONE DOOR's attach call carries. A door that does not ask for the owner sends nothing — one
 * function, so "asked" and "sent" cannot come apart; the fault a reviewer once found was exactly
 * that pair disagreeing.
 *
 * ALL THREE DOORS ASK NOW (item AB, 23 November 2026), so today the guard never fires. It stays
 * because the shape of the rule is right, not because a door is excepted. This block used to carry
 * the association's reason — `.strict()` refusing a key its service could not write — and that
 * reason expired when the assoc side started writing the field. Corrected after the independent
 * review named it: three other comments in this file were updated and this one was missed, and a
 * comment describing code that no longer exists is a defect here (L-25).
 */
export const ownerBodyFor = (business: BusinessKey, o: OwnerDraft): Record<string, unknown> => (OWNER_ON_FORM[business] ? ownerBody(o) : {});

/**
 * The owner as an attachment answers it. Every field is optional, so a period type that does not
 * declare them can still be read here: an attachment written before the owner existed has none, and
 * that reads as "no owner on record" rather than as a blank name.
 */
export type OwnerRead = {
  ownerPersonId?: string | null;
  /**
   * Why there is no owner on the row, when there is none (the marker asked for on 19 November 2026,
   * after a reviewer's point: a row that predates the field read exactly like a row whose owner a bug
   * dropped, and ADR-023 and ADR-025 both settled that an assumption is marked IN THE DATA).
   *   RECORDED  - somebody put an owner there, so `ownerPersonId` is set;
   *   NOT_ASKED - the row was written before the form asked, and nobody has been asked since.
   * Absent means the API does not send it yet, and then nothing is claimed either way.
   */
  ownerOrigin?: "RECORDED" | "NOT_ASKED" | null;
  ownerName?: string | null;
  /** True when the building's owner is the company itself (its own Person). */
  ownerIsCompanySelf?: boolean | null;
  /** Property Management only (§10.4): the day the owner on record took the building. */
  ownerFrom?: string | null;
};

/**
 * The owner of an attachment in force, as one line for a detail list. Null when none is on record.
 *
 * It takes any attachment period, because the three period types (businesses-types.ts) do not declare
 * the owner fields: they are read from what the API sends, and the API carries them from the schema
 * change this work needs. Nothing is guessed - an attachment with no owner on record reads as nothing
 * at all, and the Detail row disappears rather than printing an empty name. When the period types
 * declare the fields, this signature narrows to OwnerRead and the cast goes.
 */
export function ownerOnRecord(period: Record<string, unknown> | null | undefined): string | null {
  const p = (period ?? {}) as OwnerRead;
  // A row the form never asked about SAYS SO, rather than disappearing: "no owner here" and "the
  // owner went missing" must not look the same on a screen.
  if (!p.ownerPersonId) return p.ownerOrigin === "NOT_ASKED" ? "Not recorded (this period predates the owner field)" : null;
  if (p.ownerIsCompanySelf) return `${p.ownerName ?? "This company"} (the company itself)`;
  return p.ownerName ?? "On record";
}
