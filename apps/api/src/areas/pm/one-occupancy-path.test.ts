import { describe, expect, it } from "vitest";
import { computeFeeAmount, postOwnerRentCollection } from "@/services/owner-ledger.service";
import {
  leaseCreateSchema,
  leaseUpdateSchema,
} from "@/validation/admin/lease/LeaseValidation";

/**
 * THE TWO THINGS THE ONE-OCCUPANCY-PATH RULING TURNS ON, AND NEITHER HAD A TEST.
 *
 * The owner, 23 November 2026, 17:00 section 1: "rented versus owner-occupied is withdrawn. There is
 * one occupancy path... Even the owner, if he wants to live in his own unit, is handled as a tenant
 * and as nothing else." And: "The management fee answers itself. The company's 8% is computed from
 * the lease. **A lease at zero earns zero.**"
 *
 * An independent review found that the heart of the change was unpinned: **no test in the repository
 * parsed `leaseCreateSchema` or `leaseUpdateSchema`**, so the by-name refusals and the removal of the
 * rent-positivity guard rested on nothing, and nothing proved zero rent earns zero fee. The
 * behaviour was verified by hand - and a hand-run is not a gate. This file is the gate.
 *
 * WHY THE OLD VALIDATOR MUST FAIL THESE. Owner-occupied carried TWO exemptions nothing else had: no
 * tenant was required, and the rent was excused from the positivity check. So against the old code
 * "rent 0 with a tenant" was REFUSED (it was not owner-occupied, so rent had to be positive) and
 * "occupantType: OWNER" was ACCEPTED. Both assertions below invert.
 */

const base = {
  startDate: new Date("2026-01-01T00:00:00.000Z"),
  rentAmount: 0,
  tenants: [{ tenantId: "665f0000000000000000t001" }],
};

describe("one occupancy path: the lease validator", () => {
  it("A LEASE AT ZERO IS A LEASE - rent 0 with a tenant is accepted", () => {
    // Refused by the old validator: rent had to be positive unless the lease was owner-occupied,
    // which is exactly what made the owner-at-zero case impossible to record without the flag.
    const r = leaseCreateSchema.safeParse(base);
    expect(r.success, r.success ? "" : JSON.stringify(r.error.issues)).toBe(true);
  });

  it("every lease needs a tenant, the owner's included", () => {
    const r = leaseCreateSchema.safeParse({ ...base, tenants: [] });
    expect(r.success).toBe(false);
    const message = r.success ? "" : r.error.issues.map((i) => i.message).join(" ");
    expect(message).toContain("At least one tenant is required");
    // The sentence tells them what to do, because "required" alone does not say who the owner is now.
    expect(message).toContain("the tenant of that");
  });

  it("negative rent is still refused: zero is a figure, below zero is a mistake", () => {
    const r = leaseCreateSchema.safeParse({ ...base, rentAmount: -1 });
    expect(r.success).toBe(false);
  });

  it("occupantType OWNER is REFUSED BY NAME, not coerced to TENANT", () => {
    // Accepted by the old validator - it chose the second path. Coercing it would accept an answer
    // and drop it, which is the fault this ruling exists to end.
    const r = leaseCreateSchema.safeParse({ ...base, occupantType: "OWNER" });
    expect(r.success).toBe(false);
    const message = r.success ? "" : r.error.issues.map((i) => i.message).join(" ");
    expect(message).toContain("Occupancy has one path");
    expect(message).toContain("put his Person in tenants");
  });

  it("occupancyType OWNER_OCCUPIED is refused by name on a LEASE", () => {
    const r = leaseCreateSchema.safeParse({ ...base, occupancyType: "OWNER_OCCUPIED" });
    expect(r.success).toBe(false);
    expect(r.success ? "" : r.error.issues.map((i) => i.message).join(" ")).toContain(
      "occupancyType is withdrawn",
    );
  });

  it("the words that survive still parse: TENANT and RENTAL", () => {
    expect(leaseCreateSchema.safeParse({ ...base, occupantType: "TENANT" }).success).toBe(true);
    expect(leaseCreateSchema.safeParse({ ...base, occupancyType: "RENTAL" }).success).toBe(true);
  });

  it("the update schema refuses the same two words, and only when occupancy is touched", () => {
    expect(leaseUpdateSchema.safeParse({ occupantType: "OWNER" }).success).toBe(false);
    expect(leaseUpdateSchema.safeParse({ occupancyType: "OWNER_OCCUPIED" }).success).toBe(false);
    // A lease edited for its rent alone does not have to name a tenant.
    expect(leaseUpdateSchema.safeParse({ rentAmount: 500 }).success).toBe(true);
  });
});

describe("one occupancy path: a lease at zero earns zero", () => {
  /**
   * THE EARLY RETURN IS THE WHOLE CLAIM, and it is easy to mistake for a trivial guard. The review
   * found why: `computeFeeAmount` returns the flat value for a FIXED fee **regardless of rent**, so a
   * FIXED fee on a zero-rent lease would bill in full. Nothing downstream stops it. The only thing
   * holding that shut is `postOwnerRentCollection` returning before it ever reads the fee settings.
   */
  it("a FIXED fee would bill in full on zero rent - which is why nothing may reach it", () => {
    expect(computeFeeAmount(0, "FIXED", 150)).toBe(150);
    expect(computeFeeAmount(0, "PERCENTAGE", 8)).toBe(0);
  });

  it("so a zero-rent collection posts NOTHING, and never reads a fee at all", async () => {
    // The tx throws on any access: if the function touched the database on zero rent, this fails
    // with that error instead of returning null - so the assertion is "it did not get that far".
    const tx = new Proxy(
      {},
      {
        get(_t, prop) {
          throw new Error(`a zero-rent collection must post nothing, but it read tx.${String(prop)}`);
        },
      },
    );
    /*
     * Every value here ROUNDS TO ZERO at two decimals, which is the test the function applies:
     * `Math.round(Math.abs(rent) * 100) / 100`. Note the `Math.abs` - **a negative rent is taken as
     * its magnitude**, so -12 is collected as 12 and does NOT return early. That is pre-existing
     * behaviour, it is unreachable from the API (the validator refuses rent below zero, pinned
     * above), and it is written down here because the first version of this test assumed -12 would
     * return null and was wrong about the code rather than finding a fault in it.
     */
    for (const rentAmount of [0, -0, 0.004, -0.004]) {
      await expect(
        postOwnerRentCollection(tx as never, {
          companyId: "665f0000000000000000c001",
          unitId: "665f0000000000000000u001",
          rentAmount,
        } as never),
      ).resolves.toBeNull();
    }
  });
});
