import { describe, expect, it } from "vitest";

import { QUOTA_BASES } from "@/business/assoc/quota-basis";
import { QUOTA_BASIS_NAMES, quotaBasisSchema } from "./AssociationValidation";

/**
 * THE TWO LISTS OF BASIS NAMES MUST AGREE.
 *
 * `AssociationValidation.ts` used to import `QUOTA_BASES` from the assoc area, and
 * `module-switch-proof.test.ts` refused it: nothing outside the switched route files, the handover
 * and the Unit's history may import assoc or sales code, so that a company without the module cannot
 * reach it by another path. Rather than widen that guard for a three-string constant, the schema now
 * owns its own list - and a copied list is a list that drifts.
 *
 * So this file is the join, by the same reasoning `harness/catch-up-labels.mjs` is: it compares
 * MEMBERSHIP, not the text of either side, and fails when one gains a name the other has not. A basis
 * added to the computation and forgotten in the schema is a 400 nobody can explain; a basis added to
 * the schema and forgotten in the computation is a request accepted and then thrown.
 */
describe("the schema's basis names and the computation's are the same set", () => {
  it("PLANTED: neither side has a name the other does not", () => {
    expect([...QUOTA_BASIS_NAMES].sort()).toEqual([...QUOTA_BASES].sort());
  });

  /*
   * THIS CASE WAS WRITTEN WITH AN ASSERTION THAT COULD NOT FAIL, and an independent reviewer caught
   * it within the hour. It read:
   *
   *   expect(r.success || JSON.stringify(r.error.issues), `${basis} is accepted`).not.toBe(false);
   *
   * On a FAILED parse `r.success` is false, so the `||` yields a non-empty string, and
   * `.not.toBe(false)` passes. It passed for every possible input, including inputs the schema
   * refuses. Written honestly it was RED, because VALUE requires a `value` per unit and the payload
   * did not carry one - so the test's name was a claim about the schema that the test never checked,
   * which is this project's most common defect, committed in the very file written to demonstrate the
   * opposite.
   *
   * Now: `toBe(true)` with the parse error as the message, and a payload that is valid for each basis.
   */
  it("PLANTED: the schema accepts exactly those names and refuses anything else", () => {
    const UNIT = "665f00000000000000000001";
    for (const basis of QUOTA_BASES) {
      // VALUE needs a figure per unit; AREA and EQUAL refuse one, so the payload differs by basis.
      const units = basis === "VALUE" ? [{ unitId: UNIT, value: 1000 }] : [{ unitId: UNIT }];
      const r = quotaBasisSchema.safeParse({ basis, units });
      expect(r.success, `${basis} must be accepted: ${r.success ? "" : JSON.stringify(r.error.issues)}`).toBe(true);
    }
    const bad = quotaBasisSchema.safeParse({ basis: "SQUARE_ROOT", units: [{ unitId: UNIT }] });
    expect(bad.success, "an unknown basis is refused").toBe(false);
  });

  it("the premise of the case above: one payload shape cannot be parsed for every basis, which is why it builds one per basis", () => {
    /*
     * The guard on the guard. If `quotaBasisSchema` were widened or narrowed so that one of
     * QUOTA_BASES stopped parsing, the case above must go red - which the old version of it would
     * not have. This proves the assertion shape itself discriminates, without waiting for a real
     * divergence to appear.
     */
    const r = quotaBasisSchema.safeParse({ basis: "VALUE", units: [{ unitId: "665f00000000000000000001" }] });
    expect(r.success, "VALUE with no figure is refused, so a payload-blind assertion would be wrong").toBe(false);
  });
});
