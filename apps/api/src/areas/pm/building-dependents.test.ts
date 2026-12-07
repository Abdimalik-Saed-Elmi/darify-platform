import { describe, expect, it, vi } from "vitest";

/** #107 (B6): pm counts what it still has on a Building with exactly the Express handler's two queries. */
const calls: Array<{ model: string; where: unknown }> = [];
vi.mock("@/lib/prisma", () => ({
  default: {
    staffAssignment: { count: async (a: { where: unknown }) => (calls.push({ model: "staffAssignment", where: a.where }), 2) },
    maintenanceRequest: { count: async (a: { where: unknown }) => (calls.push({ model: "maintenanceRequest", where: a.where }), 5) },
  },
}));

import { pmBuildingDependents } from "./building-dependents";

describe("#107 pmBuildingDependents", () => {
  it("counts ACTIVE, live staff assignments and live maintenance requests on the Building", async () => {
    expect(await pmBuildingDependents.count("b-1")).toEqual({ staffAssignments: 2, maintenanceRequests: 5 });
    expect(calls).toEqual([
      { model: "staffAssignment", where: { buildingId: "b-1", isDeleted: false, isActive: true } },
      { model: "maintenanceRequest", where: { buildingId: "b-1", isDeleted: false } },
    ]);
  });
});
