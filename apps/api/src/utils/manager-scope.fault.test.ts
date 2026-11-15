import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Phase 4, item 1 (the owner, 15 November 2026). `requireManagerScope` is mounted router-wide
 * (`src/routes/manager/Manager.Routes.ts:62`), so before this a rejected database read answered
 * **nothing at all** on every manager route: Express 4 does not follow a middleware's promise and
 * this codebase installs no error middleware. The client waited for the proxy's timeout.
 *
 * This file holds the two halves of the ruling: the request ends with something the client can
 * read, AND the fault still reaches the alarm store (catching it is what stops the process-wide
 * catch from seeing it).
 */
const findMany = vi.fn();
const createAuditLog = vi.fn(async () => ({ id: "row" }));

vi.mock("@/lib/prisma", () => ({ default: { building: { findMany: (args: unknown) => findMany(args) } } }));
vi.mock("@/lib/audit-log-writer", () => ({ createAuditLog: (data: unknown) => createAuditLog(data as never) }));
vi.mock("@/utils/logger", () => ({ default: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { requireManagerScope } from "./manager-scope";
import { REQUEST_FAULT_KIND, REQUEST_FAULT_MESSAGE } from "@/lib/request-fault";

const call = async () => {
  const sent: Array<{ status: number; body: unknown }> = [];
  let status = 0;
  const res = {
    headersSent: false,
    status(code: number) {
      status = code;
      return {
        json(body: unknown) {
          sent.push({ status, body });
          return body;
        },
      };
    },
  };
  const req = { user: { companyId: "c-1", buildingIds: ["b-1"] } };
  const next = vi.fn();
  await requireManagerScope(req as never, res as never, next as never);
  return { sent, next };
};

describe("requireManagerScope when the database read rejects", () => {
  beforeEach(() => {
    findMany.mockReset();
    createAuditLog.mockClear();
  });

  it("answers the request instead of leaving it hanging, and does not run the route", async () => {
    findMany.mockRejectedValue(new Error("mongod unreachable"));
    const { sent, next } = await call();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.status).toBe(500);
    expect(sent[0]!.body).toEqual({ success: false, error: REQUEST_FAULT_MESSAGE });
    expect(next).not.toHaveBeenCalled();
  });

  it("raises the alarm it took away from the process-wide catch", async () => {
    findMany.mockRejectedValue(new Error("mongod unreachable"));
    await call();
    expect(createAuditLog).toHaveBeenCalledTimes(1);
    const row = createAuditLog.mock.calls[0]![0] as Record<string, unknown>;
    expect(row.entityId).toBe(REQUEST_FAULT_KIND);
    expect(String(row.description)).toContain("requireManagerScope failed");
    expect("companyId" in row).toBe(false);
  });

  it("a scope that reads cleanly still runs the route, with no alarm", async () => {
    findMany.mockResolvedValue([{ id: "b-1" }]);
    const { sent, next } = await call();
    expect(sent).toEqual([]);
    expect(next).toHaveBeenCalledTimes(1);
    expect(createAuditLog).not.toHaveBeenCalled();
  });

  it("a refusal the helper itself sends is left alone: no alarm, no second answer", async () => {
    findMany.mockResolvedValue([]);
    const { sent, next } = await call();
    // The helper answers 404 BUILDING_NOT_FOUND itself. That is a refusal, not a fault.
    expect(sent).toHaveLength(1);
    expect(sent[0]!.status).toBe(404);
    expect(next).not.toHaveBeenCalled();
    expect(createAuditLog).not.toHaveBeenCalled();
  });
});
