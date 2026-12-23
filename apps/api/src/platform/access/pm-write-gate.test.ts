import { describe, expect, it } from "vitest";
import {
  judgePmGating,
  isReadMethod,
  pmWriteDecision,
  NEVER_GATED_MOUNTS,
  PM_GATED_MOUNTS,
  type ListedForGating,
} from "./pm-write-gate";
import { currentUse, type CurrentUse } from "../entitlements/current-use";

/**
 * THE PLANTED FAILURES FOR THE PROPERTY MANAGEMENT WRITE GATE.
 *
 * The owner's standing rule, 16 November 2026, 18:45:
 *
 *   "A gate is not finished until a planted failure makes it fail. Every gate ships with a test that
 *    breaks the thing the gate is for and asserts that the gate says FAIL. If that test ever stops
 *    failing, the gate has stopped working."
 *
 * And the half he added at 20:30, after a proof of mine ran nowhere because vitest only looked in
 * `src/`: "a planted failure counts only when the runner actually runs it". This file sits in `src`,
 * beside the thing it judges, and is matched by `vitest.config.ts`'s `src/**` include.
 *
 * Two things are broken here, because this gate can fail in two opposite directions and only one of
 * them is the obvious one:
 *
 *   1. a PM write route with no gate            - Property Management writable by a company that
 *                                                 does not hold it. The hole the gate closes.
 *   2. a CORE route WITH the gate               - an association-only company losing a screen it
 *                                                 paid for. His ruling 1 of 20:30 made /branches
 *                                                 core by name; the area register makes five more
 *                                                 core. This direction is the reason he refused to
 *                                                 let the 126-answer review be done as one diff.
 */

const route = (method: string, path: string, gated: boolean): ListedForGating => ({ method, path, gated });
const at = new Date("2026-11-16T20:30:00Z");
const use = (status: string | null): CurrentUse =>
  currentUse(status ? { status: status as never, startsOn: new Date("2026-01-01T00:00:00Z"), endsOn: null } : null, at);

describe("the decision, one branch at a time", () => {
  it("a read is allowed whatever the Company holds - his ruling: only writes are gated", () => {
    for (const method of ["GET", "HEAD", "OPTIONS", "get", "head"]) {
      expect(isReadMethod(method), method).toBe(true);
      expect(pmWriteDecision(method, use(null)), method).toEqual({ allow: true, why: "READ" });
      expect(pmWriteDecision(method, use("suspended")), method).toEqual({ allow: true, why: "READ" });
    }
  });

  it("a write is allowed when the Company holds pm", () => {
    for (const status of ["active", "trial", "past_due", "read_only"]) {
      expect(pmWriteDecision("POST", use(status)), status).toEqual({ allow: true, why: "HAS_PM" });
    }
  });

  it("A WRITE IS REFUSED when the Company does not hold pm, and that is the whole point of it", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      for (const status of [null, "suspended", "archived"]) {
        expect(pmWriteDecision(method, use(status)), `${method} ${status}`).toEqual({ allow: false, why: "NO_PM", code: "MODULE_DISABLED" });
      }
    }
  });

  it("THE LANDMINE, AS A TEST: no Entitlement row at all reads as none, so the backfill had to come first", () => {
    // This is why the owner bought the backfill on its own at 18:45 and the gate only at 20:30. Every
    // paying company held PM with no row; a missing row is `none`; so mounting this gate before the
    // backfill ran would have refused every PM write for every company on the first request.
    expect(use(null).use).toBe("none");
    expect(pmWriteDecision("POST", use(null)).allow).toBe(false);
  });

  it("no mount is on both lists, because that would make the judgement depend on the order", () => {
    const both = PM_GATED_MOUNTS.filter((m) => (NEVER_GATED_MOUNTS as readonly string[]).includes(m));
    expect(both).toEqual([]);
  });
});

describe("the gating judgement over a route list", () => {
  it("passes when every PM write is gated and no core route is", () => {
    const j = judgePmGating([
      route("POST", "/leases", true),
      route("GET", "/leases", true),
      route("DELETE", "/rent-schedules/:id", true),
      route("POST", "/branches", false),
      route("PUT", "/buildings/:id", false),
      route("POST", "/units", false),
    ]);
    expect(j).toEqual({ ok: true, missing: [], overreach: [] });
  });

  it("PLANTED: an ungated PM write route makes it FAIL, and names the route", () => {
    const j = judgePmGating([route("POST", "/leases", true), route("POST", "/reservations/:id/cancel", false)]);
    expect(j.ok).toBe(false);
    expect(j.missing).toEqual(["POST /reservations/:id/cancel (under /reservations, a write with no pm gate)"]);
    expect(j.overreach).toEqual([]);
  });

  it("PLANTED: a gated /branches write makes it FAIL - his ruling 1, as an assertion", () => {
    const j = judgePmGating([route("POST", "/branches", true)]);
    expect(j.ok).toBe(false);
    expect(j.overreach).toEqual(["POST /branches (under /branches, which must never be gated)"]);
    expect(j.missing).toEqual([]);
  });

  it("PLANTED: a gated core route - any of the five the area register corrected - makes it FAIL", () => {
    for (const path of ["/buildings", "/units", "/unit-types", "/facilities", "/ownerships", "/owners"]) {
      const j = judgePmGating([route("POST", path, true)]);
      expect(j.ok, path).toBe(false);
      expect(j.overreach.length, path).toBe(1);
    }
  });

  it("PLANTED: an ungated PM READ is not a failure, because reads were never bought", () => {
    expect(judgePmGating([route("GET", "/leases/:id", false)])).toEqual({ ok: true, missing: [], overreach: [] });
  });

  it("PLANTED: both failures at once are both reported, not just the first", () => {
    const j = judgePmGating([route("POST", "/expenses", false), route("DELETE", "/branches/:id", true)]);
    expect([j.ok, j.missing.length, j.overreach.length]).toEqual([false, 1, 1]);
  });

  it("a route under neither list is left alone: the judgement never guesses", () => {
    expect(judgePmGating([route("POST", "/chat/messages", false), route("POST", "/hrm/payroll", false)])).toEqual({ ok: true, missing: [], overreach: [] });
  });
});
