import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * #163: the manager-scope rules the maintenance module carries (domain/maintenance.ts) answer exactly what
 * utils/manager-scope.ts's denyIfManagerBuildingDenied and managerBuildingIdFilter answer - on every branch, for an
 * administrator (no scope), a manager with one Building, a manager with two, and a scope that is empty.
 */
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { denyIfManagerBuildingDenied, managerBuildingIdFilter } from "@/utils/manager-scope";
import { BUILDING_ACCESS_DENIED_BODY, managerBuildingFilter, managerDenied } from "./domain/maintenance";

const SCOPES: Array<string[] | undefined> = [undefined, [], ["b1"], ["b1", "b2"]];
const ASKED: Array<string | null | undefined> = [undefined, null, "", "b1", "b2", "b3"];

function original(scope: string[] | undefined, buildingId: string | null | undefined) {
  let status = 0;
  let body: unknown = null;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: unknown) {
      body = b;
      return res;
    },
  };
  const req = { managerScope: scope ? { buildingIds: scope } : undefined } as unknown as Request;
  const denied = denyIfManagerBuildingDenied(req, res as unknown as Response, buildingId);
  return { denied, status, body, filter: managerBuildingIdFilter(req, buildingId) };
}

describe("the maintenance module's manager scope equals utils/manager-scope's", () => {
  for (const scope of SCOPES) {
    for (const asked of ASKED) {
      it(`scope ${JSON.stringify(scope)}, Building ${JSON.stringify(asked)}`, () => {
        const o = original(scope, asked);
        expect(managerDenied(scope, asked)).toBe(o.denied);
        if (o.denied) expect({ status: o.status, body: o.body }).toEqual({ status: 403, body: BUILDING_ACCESS_DENIED_BODY });
        expect(managerBuildingFilter(scope, asked)).toEqual(o.filter);
      });
    }
  }
});
