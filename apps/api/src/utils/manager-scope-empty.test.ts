import type { Request } from "express";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { managerLeaseUnitWhere, managerTenantVisibleWhere, managerVisibleUsersWhere } from "./manager-scope";

/** The three filters a manager's list gets from his Buildings. */
const FILTERS = { managerLeaseUnitWhere, managerTenantVisibleWhere, managerVisibleUsersWhere };
const asked = (buildingIds?: string[]) => ({ ...(buildingIds && { managerScope: { companyId: "c-1", buildingIds } }) }) as Request;

describe.each(Object.entries(FILTERS))("%s", (_name, filter) => {
  it("an administrator, with no manager scope: no filter", () => {
    expect(filter(asked())).toBeUndefined();
  });

  it("a manager with no Buildings: a filter that matches nothing, beside any id the caller asks for", () => {
    expect({ ...filter(asked([])), id: "one" }).toEqual({ AND: [{ id: { in: [] } }], id: "one" });
  });

  it("a manager with Buildings: a filter of those Buildings", () => {
    expect(JSON.stringify(filter(asked(["b-1"])))).toContain('"buildingId":"b-1"');
    expect(JSON.stringify(filter(asked(["b-1", "b-2"])))).toContain('"buildingId":{"in":["b-1","b-2"]}');
  });
});
