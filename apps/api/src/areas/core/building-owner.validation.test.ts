import { describe, expect, it } from "vitest";
import { assertOwnerGiven } from "./building-owner";
import { buildingOwnerSchema } from "./building-owner.validation";

/**
 * The owner field at the edge, and the one rule behind it. The pattern of quota-lower-bound.test.ts:
 * the schema and the service must not drift, so both are held to the same answers here.
 */

const PERSON = "a1b2c3d4e5f60718293a4b5c";

describe("the owner field on every door (building-owner.validation.ts)", () => {
  it("takes a person id, or the one click, and refuses anything that is not an id", () => {
    expect(buildingOwnerSchema.safeParse({ ownerPersonId: PERSON }).success).toBe(true);
    expect(buildingOwnerSchema.safeParse({ companyOwnsIt: true }).success).toBe(true);
    expect(buildingOwnerSchema.safeParse({ ownerPersonId: "Hodan Yusuf" }).success).toBe(false);
    expect(buildingOwnerSchema.safeParse({ ownerPersonId: "" }).success).toBe(false);
    // The one click is a flag, never a false one that means "a person, somewhere".
    expect(buildingOwnerSchema.safeParse({ companyOwnsIt: false }).success).toBe(false);
  });

  it("an empty body passes the SCHEMA and is refused by the RULE: the refusal names the owner, not a field", () => {
    expect(buildingOwnerSchema.safeParse({}).success).toBe(true);
    let code = "OK";
    let message = "";
    try {
      assertOwnerGiven("SALES_BUILDING_ATTACHMENT", buildingOwnerSchema.parse({}));
    } catch (e) {
      code = (e as { code: string }).code;
      message = (e as Error).message;
    }
    expect(code).toBe("OWNER_REQUIRED");
    expect(message).toContain("seller");
    expect(message).not.toContain("ownerPersonId");
  });

  it("both at once is refused by the rule, whatever the schema thinks of each field on its own", () => {
    const body = buildingOwnerSchema.parse({ ownerPersonId: PERSON, companyOwnsIt: true });
    expect(() => assertOwnerGiven("PM_BUILDING_ATTACHMENT", body)).toThrowError(/not both/);
  });
});
