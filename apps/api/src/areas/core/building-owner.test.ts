import { describe, expect, it } from "vitest";
import {
  assertCompanyAdmin,
  assertMayChangeOwner,
  assertOwnerGiven,
  BUILDING_OWNER_KINDS,
  businessLabel,
  isDatedOwner,
  type OwnerPeriod,
  ownerOnRecord,
  ownerWord,
} from "./building-owner";

/**
 * The building owner's rules, pure (the owner's ruling of 18 November 2026, 21:10 section 5;
 * BUILDINGS-AND-OWNERS.md section 10). No Prisma: the service half has its own suite.
 */

const C = "c0000000000000000000000a";
const PERSON = "p0000000000000000000000a";
const OTHER_PERSON = "p0000000000000000000000b";
const admin = { userId: "u1", role: "ADMIN", companyId: C };
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const period = (id: string, ownerPersonId: string, from: string, to: string | null = null): OwnerPeriod => ({
  id,
  ownerPersonId,
  effectiveFrom: d(from),
  effectiveTo: to ? d(to) : null,
});

const refusal = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code ?? (e as Error).name;
  }
  return "OK";
};

describe("the building's owner: the rules (section 10)", () => {
  it("there are exactly three kinds, one per attachment, and the kind is never a field on the person", () => {
    // §10.2: "a person attached to a managed building is that building's PM owner; attached to an
    // association as its head owner, they are that; attached to a sale, they are the seller."
    expect(Object.keys(BUILDING_OWNER_KINDS)).toEqual(["PM_BUILDING_ATTACHMENT", "ASSOC_BUILDING_ATTACHMENT", "SALES_BUILDING_ATTACHMENT"]);
    expect(ownerWord("PM_BUILDING_ATTACHMENT")).toBe("owner");
    expect(ownerWord("ASSOC_BUILDING_ATTACHMENT")).toBe("head owner");
    expect(ownerWord("SALES_BUILDING_ATTACHMENT")).toBe("seller");
    expect(businessLabel("ASSOC_BUILDING_ATTACHMENT")).toBe("Association Management");
  });

  it("only the Property Management owner is dated (§10.4: where money is computed from it)", () => {
    expect(isDatedOwner("PM_BUILDING_ATTACHMENT")).toBe(true);
    expect(isDatedOwner("ASSOC_BUILDING_ATTACHMENT")).toBe(false);
    expect(isDatedOwner("SALES_BUILDING_ATTACHMENT")).toBe(false);
  });

  it("the field is REQUIRED: neither given is refused, and the refusal names the business's own word", () => {
    expect(refusal(() => assertOwnerGiven("PM_BUILDING_ATTACHMENT", {}))).toBe("OWNER_REQUIRED");
    expect(refusal(() => assertOwnerGiven("SALES_BUILDING_ATTACHMENT", { ownerPersonId: "   ", companyOwnsIt: false }))).toBe("OWNER_REQUIRED");
    try {
      assertOwnerGiven("SALES_BUILDING_ATTACHMENT", {});
    } catch (e) {
      expect((e as Error).message).toContain("seller");
      expect((e as Error).message).toContain("This company owns it");
    }
  });

  it("a person, or \"This company owns it\", but never both at once", () => {
    expect(assertOwnerGiven("PM_BUILDING_ATTACHMENT", { ownerPersonId: ` ${PERSON} ` })).toEqual({ companyOwnsIt: false, ownerPersonId: PERSON });
    expect(assertOwnerGiven("PM_BUILDING_ATTACHMENT", { companyOwnsIt: true })).toEqual({ companyOwnsIt: true, ownerPersonId: null });
    expect(refusal(() => assertOwnerGiven("PM_BUILDING_ATTACHMENT", { ownerPersonId: PERSON, companyOwnsIt: true }))).toBe("OWNER_AMBIGUOUS");
  });

  it("recording an owner is the company administrator's, checked in the rules and not only at a route", () => {
    expect(refusal(() => assertCompanyAdmin(admin, C, "PM_BUILDING_ATTACHMENT"))).toBe("OK");
    expect(refusal(() => assertCompanyAdmin({ userId: "u1", role: "MANAGER", companyId: C }, C, "PM_BUILDING_ATTACHMENT"))).toBe("NOT_COMPANY_ADMIN");
    expect(refusal(() => assertCompanyAdmin({ userId: "u1", role: "ADMIN", companyId: "c0000000000000000000000b" }, C, "PM_BUILDING_ATTACHMENT"))).toBe("NOT_COMPANY_ADMIN");
    expect(refusal(() => assertCompanyAdmin(null, C, "PM_BUILDING_ATTACHMENT"))).toBe("NOT_COMPANY_ADMIN");
  });

  it("a change of owner closes the period on record and opens a new one; the old one is never rewritten", () => {
    const periods = [period("r1", PERSON, "2026-01-01")];
    const open = assertMayChangeOwner("PM_BUILDING_ATTACHMENT", periods, OTHER_PERSON, d("2026-06-01"));
    expect(open.id).toBe("r1");
    // Half-open: the day the old period ends is the first day of the new one.
    expect(ownerOnRecord([period("r1", PERSON, "2026-01-01", "2026-06-01"), period("r2", OTHER_PERSON, "2026-06-01")])?.id).toBe("r2");
  });

  it("refuses: the same person, no owner on record, a change dated before the owner began, and an undated business", () => {
    const periods = [period("r1", PERSON, "2026-03-01")];
    expect(refusal(() => assertMayChangeOwner("PM_BUILDING_ATTACHMENT", periods, PERSON, d("2026-06-01")))).toBe("OWNER_UNCHANGED");
    expect(refusal(() => assertMayChangeOwner("PM_BUILDING_ATTACHMENT", [], OTHER_PERSON, d("2026-06-01")))).toBe("NO_OWNER_RECORDED");
    expect(refusal(() => assertMayChangeOwner("PM_BUILDING_ATTACHMENT", [period("r1", PERSON, "2026-03-01", "2026-05-01")], OTHER_PERSON, d("2026-06-01")))).toBe("NO_OWNER_RECORDED");
    expect(refusal(() => assertMayChangeOwner("PM_BUILDING_ATTACHMENT", periods, OTHER_PERSON, d("2026-02-28")))).toBe("OWNER_CHANGE_BEFORE_START");
    expect(refusal(() => assertMayChangeOwner("ASSOC_BUILDING_ATTACHMENT", periods, OTHER_PERSON, d("2026-06-01")))).toBe("OWNER_NOT_DATED");
  });

  it("a change on the day the owner on record began is allowed, and the day is a UTC day key", () => {
    const periods = [period("r1", PERSON, "2026-03-01")];
    expect(assertMayChangeOwner("PM_BUILDING_ATTACHMENT", periods, OTHER_PERSON, new Date("2026-03-01T22:30:00.000Z")).id).toBe("r1");
  });
});
