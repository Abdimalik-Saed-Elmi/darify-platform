import { describe, expect, it } from "vitest";
import { currentUse, ENTITLEMENT_SOURCES, ENTITLEMENT_STATUSES, PHASE_0_WRITABLE_STATUSES, useAllows } from "./current-use";

/**
 * TWO STATES, AND NO DATE THAT ACTS BY ITSELF (the owner, PLATFORM.md section 4, and his note of
 * 16 November 2026, 05:10).
 *
 * This file used to pin the opposite, which is why it was rewritten rather than deleted: it asserted
 * that a trial past its end date, an active entitlement past `endsOn` and a past-due one past
 * `endsOn` all lapsed to `read_only` on their own. They did, and his ruling on reading that was:
 *
 *   "A company would arrive on Monday to a product that had taken itself away over the weekend, and
 *    the first they would know is a tenant asking why the invoice did not go out. Delete all three.
 *    Nothing in this system ever reduces what a paying company can do without a person deciding it
 *    and a record of who decided."
 *
 * So the cases below are the same cases, inverted on purpose: the dates are still there, they still
 * mean something to the platform dashboard, and they do not act.
 */
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const AT = d("2026-11-07");
const base = { startsOn: d("2026-01-01"), endsOn: null, trialEndsOn: null };

describe("Current Use, derived from the status (ADR-043; ADR-008 superseded)", () => {
  it("defines the five settable statuses and five sources, and Phase 0 writes on and off", () => {
    // read_only is absent on purpose: it is withdrawn as a company-facing state, so the one writer
    // refuses it, while the TYPE still carries it for rows that already hold it.
    expect(ENTITLEMENT_STATUSES).toEqual(["trial", "active", "past_due", "suspended", "archived"]);
    expect(ENTITLEMENT_STATUSES).not.toContain("read_only");
    expect(ENTITLEMENT_SOURCES).toEqual(["plan", "add_on", "trial", "manual_override", "grandfathered"]);
    // On and off: the two things a person may set, and nothing in between.
    expect(PHASE_0_WRITABLE_STATUSES).toEqual(["active", "suspended"]);
  });

  it("maps each status to one of two states", () => {
    const use = (status: (typeof ENTITLEMENT_STATUSES)[number]) => currentUse({ ...base, status }, AT);
    expect(use("trial")).toEqual({ use: "full", reason: "TRIAL", warning: null });
    expect(use("active")).toEqual({ use: "full", reason: "ACTIVE", warning: null });
    expect(use("past_due")).toEqual({ use: "full", reason: "PAST_DUE", warning: "PAST_DUE" });
    expect(use("suspended")).toEqual({ use: "none", reason: "SUSPENDED", warning: null });
    expect(use("archived")).toEqual({ use: "none", reason: "ARCHIVED", warning: null });
  });

  it("no row is none (never entitled); before startsOn is none, which is not a reduction", () => {
    expect(currentUse(null, AT)).toEqual({ use: "none", reason: "NO_ENTITLEMENT", warning: null });
    expect(currentUse({ ...base, status: "active", startsOn: d("2026-11-08") }, AT).use).toBe("none");
    expect(currentUse({ ...base, status: "active", startsOn: AT }, AT).use).toBe("full"); // startsOn inclusive
  });

  it("NO DATE TAKES ANYTHING AWAY: a passed endsOn and a finished trial both stay full", () => {
    // Every line in this case asserted the opposite until 16 November 2026.
    expect(currentUse({ ...base, status: "active", endsOn: AT }, AT)).toEqual({ use: "full", reason: "ACTIVE", warning: null });
    expect(currentUse({ ...base, status: "active", endsOn: d("2020-01-01") }, AT).use).toBe("full");
    expect(currentUse({ ...base, status: "past_due", endsOn: d("2026-11-01") }, AT)).toEqual({ use: "full", reason: "PAST_DUE", warning: "PAST_DUE" });
    expect(currentUse({ ...base, status: "trial", trialEndsOn: d("2026-11-01") }, AT)).toEqual({ use: "full", reason: "TRIAL", warning: null });
    expect(currentUse({ ...base, status: "trial", trialEndsOn: d("2020-01-01"), endsOn: d("2020-06-01") }, AT).use).toBe("full");
  });

  it("a person's decision still takes it away, and no date widens it", () => {
    // suspended and archived are decisions, each with a reason and a name against it (ADR-043).
    expect(currentUse({ ...base, status: "suspended", endsOn: d("2026-11-01") }, AT).use).toBe("none");
    expect(currentUse({ ...base, status: "archived", trialEndsOn: d("2099-01-01") }, AT).use).toBe("none");
  });

  it("the withdrawn read_only state reads as FULL, so shipping this change took nothing away", () => {
    // The alternative was `none`, which would have switched off every company anybody had put in the
    // half-state, the moment this deployed. The reason is its own word so they can be listed and
    // given a decision - on or off - by a person.
    expect(currentUse({ ...base, status: "read_only" }, AT)).toEqual({ use: "full", reason: "READ_ONLY_WITHDRAWN", warning: null });
    expect(currentUse({ ...base, status: "read_only", endsOn: d("2020-01-01") }, AT).use).toBe("full");
  });

  it("an unknown status fails closed", () => {
    expect(currentUse({ ...base, status: "bogus" as never }, AT).use).toBe("none");
  });

  it("there is no state that reads but does not write: on is on, off is off", () => {
    expect([useAllows("full", "read"), useAllows("full", "write")]).toEqual([true, true]);
    expect([useAllows("none", "read"), useAllows("none", "write")]).toEqual([false, false]);
    // The mode no longer changes the answer, which is what "two states" means in one line.
    expect(useAllows("full", "write")).toBe(useAllows("full", "read"));
  });
});
