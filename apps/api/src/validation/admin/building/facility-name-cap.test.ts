import { describe, expect, it } from "vitest";
import {
  facilityBulkCreateSchema,
  facilityCompanyCreateSchema,
  facilityUpdateSchema,
} from "./BuildingValidation";

/**
 * Issue #117 (owner ruling 6 Dec 2026): a facility name is at most 200 characters, on every door that
 * writes the name Facility's (company_id, name) unique index holds - create, bulk create and update.
 * Over the cap the request is refused with the house 400 shape (`error` = zod's flattened fieldErrors)
 * and the ruled message "Name must be 200 characters or fewer".
 *
 * Measured, not assumed: a 3,005-character name answered 201 on MongoDB and 500 on PostgreSQL
 * ("index row size 3048 exceeds btree version 4 maximum 2704"), write comparator probe of PR #116.
 */
const MESSAGE = "Name must be 200 characters or fewer";
const of = (n: number) => "n".repeat(n);

describe("#117: a facility name is capped at 200 characters", () => {
  it("create: 200 characters pass, 201 are refused with the ruled message as the house fieldErrors", () => {
    expect(facilityCompanyCreateSchema.safeParse({ name: of(200) }).success).toBe(true);
    const r = facilityCompanyCreateSchema.safeParse({ name: of(201) });
    expect(r.success).toBe(false);
    expect(r.success ? null : r.error.flatten().fieldErrors).toEqual({ name: [MESSAGE] });
  });

  it("the cap is counted after trimming, so surrounding spaces never refuse a name", () => {
    const r = facilityCompanyCreateSchema.safeParse({ name: `  ${of(200)}  ` });
    expect(r.success && r.data.name.length).toBe(200);
  });

  it("the blank-name refusal is unchanged, and wins over nothing", () => {
    const r = facilityCompanyCreateSchema.safeParse({ name: "   " });
    expect(r.success ? null : r.error.flatten().fieldErrors).toEqual({ name: ["Name is required"] });
  });

  it("bulk create: an over-long item name is refused", () => {
    expect(facilityBulkCreateSchema.safeParse({ items: [{ name: of(200) }] }).success).toBe(true);
    const r = facilityBulkCreateSchema.safeParse({ items: [{ name: "ok" }, { name: of(201) }] });
    expect(r.success).toBe(false);
    expect(r.success ? [] : r.error.issues.map((i) => [i.path.join("."), i.message])).toEqual([["items.1.name", MESSAGE]]);
  });

  it("update: an over-long name is refused", () => {
    expect(facilityUpdateSchema.safeParse({ name: of(200) }).success).toBe(true);
    const r = facilityUpdateSchema.safeParse({ name: of(201) });
    expect(r.success ? null : r.error.flatten().fieldErrors).toEqual({ name: [MESSAGE] });
  });
});
