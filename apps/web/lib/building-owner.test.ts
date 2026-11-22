import { describe, expect, it } from "vitest";
import {
  OWNER_IS_DATED,
  OWNER_ON_FORM,
  OWNER_WORD,
  emptyOwner,
  ownerBody,
  ownerBodyFor,
  ownerFieldShown,
  ownerGiven,
  ownerOnRecord,
  ownerRequiredFor,
} from "@/app/dashboard/admin/buildings/_components/building-owner-types";

/**
 * THE BUILDING'S OWNER, on the form (the owner's ruling of 18 November 2026, 21:10 section 5;
 * docs/plans/BUILDINGS-AND-OWNERS.md section 10).
 *
 * In lib/, which is where this app's pure web rules are proved (the suite includes lib/** and
 * components/** only), importing the route-local rule as lib/module-off-means-gone.test.ts imports
 * `moduleUseFor` from its own folder. Without this file the form's own rules are unproved: a change
 * that stopped the owner being required would redden nothing on this side.
 *
 * What it pins is what the ruling turns on:
 *   1. the field is REQUIRED - neither a person nor "this company owns it" is not a saveable form;
 *   2. ONE owner record, and the kind is the attachment: only the WORD changes per business;
 *   3. only Property Management's owner is dated (§10.4), because it is the only one money is
 *      computed from. The expensive half stays out by not having dates to argue about;
 *   4. the one click sends `companyOwnsIt`, never a person id invented on this side.
 */

describe("the owner field on the building form (section 10)", () => {
  it("the field is required: nothing chosen is not a form we save", () => {
    expect(ownerGiven(emptyOwner())).toBe(false);
    expect(ownerGiven({ ownerPersonId: "", ownerName: "", companyOwnsIt: false })).toBe(false);
  });

  it("a person chosen, or \"This company owns it\", each satisfies it", () => {
    expect(ownerGiven({ ownerPersonId: "p0000000000000000000000a", ownerName: "Hodan Yusuf", companyOwnsIt: false })).toBe(true);
    expect(ownerGiven({ ownerPersonId: "", ownerName: "", companyOwnsIt: true })).toBe(true);
  });

  it("the one click sends the flag, and a chosen person sends their id: never both, and never an id this side made up", () => {
    expect(ownerBody({ ownerPersonId: "", ownerName: "", companyOwnsIt: true })).toEqual({ companyOwnsIt: true });
    expect(ownerBody({ ownerPersonId: "p0000000000000000000000a", ownerName: "Hodan Yusuf", companyOwnsIt: false })).toEqual({
      ownerPersonId: "p0000000000000000000000a",
    });
  });

  it("one record, three words: the kind is the attachment, never a field on the person", () => {
    expect(OWNER_WORD).toEqual({ pm: "owner", assoc: "head owner", sales: "seller" });
  });

  it("only Property Management's owner is dated", () => {
    expect(OWNER_IS_DATED).toEqual({ pm: true, assoc: false, sales: false });
  });

  it("the three halves move together: rendered, required, sent - all from the one map", () => {
    // The association's attach schema is `.strict()` and its service does not write a head owner yet,
    // so a key it cannot write would be a 400 on a flow that works today. The map is the single answer
    // to "is it rendered?", "is it required?" and "is it sent?" - a reviewer found the last two
    // disagreeing with the first, so that flipping the map would have demanded a field nothing drew.
    //
    // This test cannot see the API: if a door's API side changes, nothing here goes red and somebody
    // must change the map. What it holds is that this side cannot come apart from itself.
    const chosen = { ownerPersonId: "p0000000000000000000000a", ownerName: "Hodan Yusuf", companyOwnsIt: false };
    for (const business of ["pm", "assoc", "sales"] as const) {
      const asked = OWNER_ON_FORM[business];
      expect(ownerFieldShown(business), `rendered for ${business}`).toBe(asked);
      expect(ownerRequiredFor(business), `required for ${business}`).toBe(asked);
      expect(Object.keys(ownerBodyFor(business, chosen)).length > 0, `sent for ${business}`).toBe(asked);
    }
    // And the decision as it stands, which is a recorded fact about the API doors.
    expect(OWNER_ON_FORM).toEqual({ pm: true, sales: true, assoc: false });
    expect(ownerBodyFor("pm", chosen)).toEqual({ ownerPersonId: "p0000000000000000000000a" });
    expect(ownerBodyFor("sales", chosen)).toEqual({ ownerPersonId: "p0000000000000000000000a" });
    expect(ownerBodyFor("assoc", chosen)).toEqual({});
    expect(ownerBodyFor("assoc", { ownerPersonId: "", ownerName: "", companyOwnsIt: true })).toEqual({});
  });

  it("the owner on record reads as a name, as the company itself, or as nothing at all", () => {
    expect(ownerOnRecord({ ownerPersonId: "p1", ownerName: "Hodan Yusuf" })).toBe("Hodan Yusuf");
    expect(ownerOnRecord({ ownerPersonId: "p1", ownerName: "Hamar Homes", ownerIsCompanySelf: true })).toBe("Hamar Homes (the company itself)");
    // An attachment written before the owner existed says nothing, so the row disappears instead of
    // printing a blank name beside "Owner".
    expect(ownerOnRecord({ id: "a1", effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveTo: null, unitCount: 4 })).toBeNull();
    // A row the form never asked about says so, so that it cannot be read as an owner gone missing.
    expect(ownerOnRecord({ ownerPersonId: null, ownerOrigin: "NOT_ASKED" })).toBe("Not recorded (this period predates the owner field)");
    expect(ownerOnRecord({ ownerPersonId: null, ownerOrigin: "RECORDED" })).toBeNull();
    expect(ownerOnRecord(null)).toBeNull();
    expect(ownerOnRecord(undefined)).toBeNull();
  });
});
