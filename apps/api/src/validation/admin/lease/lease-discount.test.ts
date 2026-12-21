import { describe, expect, it } from "vitest";
import { leaseDiscountAfterEdit, leaseDiscountFault } from "./lease-discount";
import { leaseCreateSchema, leaseUpdateSchema } from "./LeaseValidation";

const NEW = { startDate: "2026-12-01", numberOfMonths: 12, rentAmount: 300, tenants: [{ tenantId: "t" }] };
const refusal = (r: { success: boolean; error?: { flatten(): { fieldErrors: Record<string, string[] | undefined> } } }) => r.error?.flatten().fieldErrors ?? null;

describe("a lease's discount, whichever database holds it", () => {
  it.each([
    [{}, undefined, undefined],
    [{ discountType: null, discountAmount: null }, null, null],
    [{ discountType: " " }, null, undefined],
    [{ discountType: "NONE", discountAmount: 0 }, "NONE", 0],
    [{ discountType: " FIXED ", discountAmount: "20" }, "FIXED", 20],
    [{ discountType: "FIXED", discountAmount: 0 }, "FIXED", 0],
    [{ discountType: "PERCENTAGE", discountAmount: 100 }, "PERCENTAGE", 100],
  ])("a new lease takes %j", (sent, discountType, discountAmount) => {
    const r = leaseCreateSchema.safeParse({ ...NEW, ...sent });
    expect(refusal(r)).toBeNull();
    expect([r.data?.discountType, r.data?.discountAmount]).toEqual([discountType, discountAmount]);
  });

  it.each([
    [{ discountType: "percentage", discountAmount: 5 }, "discountType"],
    [{ discountType: 5, discountAmount: 5 }, "discountType"],
    [{ discountType: "PERCENTAGE", discountAmount: 100.01 }, "discountAmount"],
    [{ discountType: "PERCENTAGE" }, "discountAmount"],
    [{ discountType: "FIXED" }, "discountAmount"],
    [{ discountType: "FIXED", discountAmount: -1 }, "discountAmount"],
    [{ discountType: "FIXED", discountAmount: "Infinity" }, "discountAmount"],
    [{ discountType: "FIXED", discountAmount: "ten" }, "discountAmount"],
    [{ discountType: "FIXED", discountAmount: " " }, "discountAmount"],
    [{ discountType: "PERCENTAGE", discountAmount: true }, "discountAmount"],
    [{ discountType: "FIXED", discountAmount: [5] }, "discountAmount"],
    [{ discountType: "FIXED", discountAmount: 20, numberOfMonths: null }, "discountAmount"],
    [{ discountType: "NONE", discountAmount: 5 }, "discountAmount"],
    [{ discountAmount: 5 }, "discountAmount"],
  ])("a new lease refuses %j, naming %s", (sent, field) => {
    expect(Object.keys(refusal(leaseCreateSchema.safeParse({ ...NEW, ...sent })) ?? {})).toEqual([field]);
  });

  it("an edit that names no discount says nothing of it", () => {
    expect(leaseUpdateSchema.parse({ notes: "x" })).toEqual({ notes: "x" });
    expect(leaseUpdateSchema.safeParse({}).success).toBe(false);
    expect(leaseDiscountAfterEdit({ discountType: "SPECIAL", discountAmount: 50 }, {})).toBeNull();
  });

  const FIXED_50 = { discountType: "FIXED", discountAmount: 50 };
  it.each([
    // stored, sent, after, the field at fault
    [FIXED_50, { discountType: "PERCENTAGE" }, { discountType: "PERCENTAGE", discountAmount: null }, "discountAmount"],
    [FIXED_50, { discountType: "PERCENTAGE", discountAmount: 5 }, { discountType: "PERCENTAGE", discountAmount: 5 }, undefined],
    [FIXED_50, { discountType: "FIXED" }, FIXED_50, undefined],
    [{ ...FIXED_50, discountAmount: 150 }, { discountType: "PERCENTAGE", discountAmount: 150 }, { discountType: "PERCENTAGE", discountAmount: 150 }, "discountAmount"],
    [FIXED_50, { discountAmount: 150 }, { discountType: "FIXED", discountAmount: 150 }, undefined],
    [{ discountType: "PERCENTAGE", discountAmount: 10 }, { discountAmount: 150 }, { discountType: "PERCENTAGE", discountAmount: 150 }, "discountAmount"],
    [FIXED_50, { discountType: "NONE" }, { discountType: "NONE", discountAmount: null }, undefined],
    [FIXED_50, { discountType: "NONE", discountAmount: 0 }, { discountType: "NONE", discountAmount: null }, undefined],
    [FIXED_50, { discountType: "NONE", discountAmount: 50 }, { discountType: "NONE", discountAmount: 50 }, "discountAmount"],
    [FIXED_50, { discountType: null }, { discountType: null, discountAmount: null }, undefined],
    [FIXED_50, { discountAmount: null }, { discountType: "FIXED", discountAmount: null }, "discountAmount"],
    [{ discountType: null, discountAmount: null }, { discountAmount: 5 }, { discountType: null, discountAmount: 5 }, "discountAmount"],
    [{ discountType: null, discountAmount: null }, { discountAmount: 0 }, { discountType: null, discountAmount: 0 }, undefined],
    [{ discountType: null, discountAmount: null }, { discountType: "FIXED" }, { discountType: "FIXED", discountAmount: null }, "discountAmount"],
    // An old MongoDB row may hold any text as its type.
    [{ discountType: "SPECIAL", discountAmount: 50 }, { discountAmount: 5 }, { discountType: "SPECIAL", discountAmount: 5 }, "discountType"],
  ])("a lease of %j edited with %j is judged as it will be", (stored, sent, after, field) => {
    expect(leaseDiscountAfterEdit(stored, sent)).toEqual(after);
    expect(leaseDiscountFault(after)?.field).toBe(field);
  });
});
