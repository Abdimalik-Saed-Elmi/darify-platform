import { afterEach, describe, expect, it } from "vitest";

import {
  mayCreate,
  registerSheetAllowanceChecker,
  sheetAllowanceCheckerIsRegistered,
  type AllowanceChecker,
} from "./sheet-allowance-port";

/**
 * THE ALLOWANCE PORT FAILS CLOSED (item Z, ticket 03).
 *
 * A plan caps how many buildings a Company may have. Billing owns that arithmetic and platform may
 * not import billing, so the question goes through this port - and the direction it fails in is the
 * whole point of the file, so it is the thing measured here.
 */
afterEach(() => registerSheetAllowanceChecker(null));

describe("unwired", () => {
  it("PLANTED: with no checker registered, an import is refused rather than allowed", async () => {
    /*
     * The tempting default is to allow: nothing is configured, so let it through. That would make a
     * spreadsheet the one way into this system that ignores a paid limit - silently, with a green
     * suite, and only discovered by somebody counting buildings on an invoice.
     *
     * Refusing instead fails loudly: imports stop and somebody wires the port. The route test
     * asserts the real router wires it, so this refusal is not a behaviour anyone meets in practice.
     */
    registerSheetAllowanceChecker(null);
    expect(sheetAllowanceCheckerIsRegistered()).toBe(false);

    const refusal = await mayCreate("665f0000000000000000c001", "buildings", 12);
    expect(refusal?.code).toBe("ALLOWANCE_CHECK_NOT_WIRED");
    expect(refusal?.message).toMatch(/Nothing was created/);
  });

  it("asks nothing at all when there is nothing to create", async () => {
    registerSheetAllowanceChecker(null);
    expect(await mayCreate("665f0000000000000000c001", "buildings", 0)).toBeNull();
  });
});

describe("wired", () => {
  it("asks for the whole file at once, not once per row", async () => {
    /*
     * A company with room for two more buildings uploading a file of fifty must be refused before
     * anything is created. Asking per row would create two and then refuse - the partial landing the
     * whole-file ruling exists to prevent.
     */
    const asked: { companyId: string; resource: string; increment: number }[] = [];
    const checker: AllowanceChecker = async (companyId, resource, increment) => {
      asked.push({ companyId, resource, increment });
      return null;
    };
    registerSheetAllowanceChecker(checker);

    expect(await mayCreate("665f0000000000000000c001", "buildings", 50)).toBeNull();
    expect(asked).toEqual([{ companyId: "665f0000000000000000c001", resource: "buildings", increment: 50 }]);
  });

  it("passes the refusal through as it is, so the person reads billing's own words", async () => {
    registerSheetAllowanceChecker(async () => ({
      code: "PLAN_LIMIT_BUILDINGS",
      message: "Your plan allows 5 buildings and you have 4. Nothing was created.",
      limit: 5,
      current: 4,
      requested: 50,
      planName: "Growth",
    }));

    const refusal = await mayCreate("665f0000000000000000c001", "buildings", 50);
    expect(refusal).toMatchObject({ code: "PLAN_LIMIT_BUILDINGS", limit: 5, current: 4, planName: "Growth" });
  });

  it("the last registration wins, and null unregisters", async () => {
    registerSheetAllowanceChecker(async () => null);
    expect(sheetAllowanceCheckerIsRegistered()).toBe(true);
    registerSheetAllowanceChecker(null);
    expect(sheetAllowanceCheckerIsRegistered()).toBe(false);
  });
});
