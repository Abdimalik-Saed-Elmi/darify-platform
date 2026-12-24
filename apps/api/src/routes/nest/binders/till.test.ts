import { describe, expect, it, vi } from "vitest";
import { RequestMethod } from "@nestjs/common";
import type express from "express";

vi.hoisted(() => {
  // The auth middleware's config refuses to load without a secret.
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "x".repeat(48);
});

import { LANE_3_MOVED } from "@/gateway/moved-routes/lane-3";
import { boundBy } from "@/test-support/bound-chain";
import { guardedRoutesOf, tillBinder } from "./till";

const guard: express.RequestHandler = (_req, _res, next) => next();
const routes = {
  "GET /a/:id": { path: "a/:id", method: RequestMethod.GET },
  "POST /a": { path: "a", method: RequestMethod.POST },
};

describe("the till's binder", () => {
  it("a route with no guard of its own, or with two, stops the start-up", () => {
    const first = { on: "GET /a/:id", guard } as const;
    const second = { on: "POST /a", guard } as const;
    expect(guardedRoutesOf(routes, [second, first]).map((r) => r.route)).toEqual(Object.values(routes));
    expect(() => guardedRoutesOf(routes, [first])).toThrow("binders/till.ts: POST /a has 0 guards, expected 1");
    expect(() => guardedRoutesOf(routes, [first, second, second])).toThrow("binders/till.ts: POST /a has 2 guards, expected 1");
  });

  it("binds each of its 20 routes once", () => {
    const moved = LANE_3_MOVED.filter((r) => /\/pos\/(catalog|tenant-units|sales|ledger)/.test(r));
    expect(moved).toHaveLength(20);
    expect(boundBy(tillBinder).map((r) => `${RequestMethod[r.method]} /${r.path}`).sort()).toEqual([...moved].sort());
  });
});
