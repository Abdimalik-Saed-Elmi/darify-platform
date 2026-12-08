import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE OWNER'S RULING (1 December 2026): "fix the missing notCancelled(). An omission is not a
 * decision. A cancelled cost counted as cost is a figure that reads as cost and is not."
 *
 * Two proofs, and the second is the one the money review demanded:
 *   1. a cancelled Expense is off the list and out of `summary.expensesTotal`;
 *   2. the route ANSWERS. The old inventoryUsage filter failed Prisma's validation on both
 *      providers ("Unknown argument cancelledAt" — InventoryUsage has no such column in either
 *      schema), so before the fix every /costs call answered 500.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { PrismaMaintenanceStore } from "./prisma-maintenance";

const C = "c1";

/**
 * #163: the costs read left MaintenanceCostController for pm's maintenance module. Its database half is
 * PrismaMaintenanceStore.costRef and .costs (the controller's scope check sits between them); the route's bytes are
 * held by src/gateway/maintenance-handover.test.ts. This test holds the ruling on the store itself.
 */
async function call(params: { maintenanceId: string }) {
  const store = new PrismaMaintenanceStore();
  const ref = await store.costRef(C, params.maintenanceId);
  if (!ref) return { status: 404, body: { success: false, error: "Maintenance request not found" } };
  return { status: 200, body: { success: true, data: await store.costs(C, ref.id) } };
}

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("maintenanceRequest", { id: "mr1", companyId: C, buildingId: "b1", isDeleted: false });
  h.db.seed("expense", {
    id: "e1", companyId: C, maintenanceRequestId: "mr1", title: "New pump", amount: 120.5,
    isOwnerChargeable: false, createdAt: new Date("2026-11-01T00:00:00Z"), cancelledAt: null,
  });
  h.db.seed("expense", {
    id: "e2", companyId: C, maintenanceRequestId: "mr1", title: "Cancelled callout", amount: 80,
    isOwnerChargeable: false, createdAt: new Date("2026-11-02T00:00:00Z"), cancelledAt: new Date("2026-11-03T00:00:00Z"),
  });
});

describe("GET /admin/maintenance-requests/:maintenanceId/costs", () => {
  it("a cancelled Expense is off the list and out of the total, and the route answers 200", async () => {
    const { status, body } = await call({ maintenanceId: "mr1" });
    expect(status).toBe(200);
    const data = (body as { data: { expenses: Array<{ id: string }>; summary: { expensesTotal: number; total: number } } }).data;
    expect(data.expenses.map((e) => e.id)).toEqual(["e1"]);
    expect(data.summary.expensesTotal).toBe(120.5);
    expect(data.summary.total).toBe(120.5);
  });
});
