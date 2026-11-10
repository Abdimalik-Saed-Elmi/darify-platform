import { describe, expect, it, vi } from "vitest";

// Brief 12 D: a Unit put into sales inventory "now" must start at the beginning of the UTC day, so a
// handover dated to the same day (handover dates are days, not instants) is not refused with
// "the sales inventory role cannot end before it began".
const attach = vi.fn(async (_tx: unknown, args: { effectiveFrom: Date }) => ({ id: "item1", ...args }));
vi.mock("@/lib/prisma", () => ({ default: { $transaction: async (fn: (tx: unknown) => unknown) => fn({}) } }));
vi.mock("@/areas/sales/inventory-item.service", async (orig) => ({ ...(await orig<object>()), attachInventoryItem: (...a: [unknown, { effectiveFrom: Date }]) => attach(...a) }));
vi.mock("@/utils/company-context", () => ({ getCompanyIdOrRespond: () => "co1" }));
vi.mock("@/controller/global/audit/AuditLogController", () => ({ createAuditLog: vi.fn(async () => undefined) }));

import { makeSalesController } from "@/areas/sales/sales.controller";

const res = () => {
  const r: { statusCode?: number; body?: unknown; status: (n: number) => typeof r; json: (b: unknown) => typeof r } = {
    status(n) { r.statusCode = n; return r; },
    json(b) { r.body = b; return r; },
  };
  return r;
};

describe("attach to sales inventory with no date given", () => {
  it("starts at 00:00 UTC of today, not at the current instant", async () => {
    const { attachInventory } = makeSalesController();
    const r = res();
    await attachInventory({ params: { unitId: "u1" }, body: {}, user: { id: "x" } } as never, r as never);
    expect(r.statusCode).toBe(201);
    const from = attach.mock.calls[0][1].effectiveFrom;
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    expect(from.getTime()).toBe(today.getTime());
  });

  it("keeps a date the caller gave", async () => {
    attach.mockClear();
    const { attachInventory } = makeSalesController();
    await attachInventory({ params: { unitId: "u1" }, body: { effectiveFrom: "2026-01-05" }, user: { id: "x" } } as never, res() as never);
    expect(attach.mock.calls[0][1].effectiveFrom.toISOString().slice(0, 10)).toBe("2026-01-05");
  });
});
