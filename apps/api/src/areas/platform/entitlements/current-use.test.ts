import { describe, expect, it } from "vitest";
import { currentUse, ENTITLEMENT_SOURCES, ENTITLEMENT_STATUSES, PHASE_0_WRITABLE_STATUSES, useAllows } from "./current-use";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const AT = d("2026-11-07");
const base = { startsOn: d("2026-01-01"), endsOn: null, trialEndsOn: null };

describe("Current Use, derived from status and dates (ADR-043)", () => {
  it("defines all six statuses and five sources, and Phase 0 writes only active and read_only", () => {
    expect(ENTITLEMENT_STATUSES).toEqual(["trial", "active", "past_due", "read_only", "suspended", "archived"]);
    expect(ENTITLEMENT_SOURCES).toEqual(["plan", "add_on", "trial", "manual_override", "grandfathered"]);
    expect(PHASE_0_WRITABLE_STATUSES).toEqual(["active", "read_only"]);
  });

  it("maps each status to ADR-043's table", () => {
    const use = (status: (typeof ENTITLEMENT_STATUSES)[number]) => currentUse({ ...base, status }, AT);
    expect(use("trial")).toEqual({ use: "full", reason: "TRIAL", warning: null });
    expect(use("active")).toEqual({ use: "full", reason: "ACTIVE", warning: null });
    expect(use("past_due")).toEqual({ use: "full", reason: "PAST_DUE", warning: "PAST_DUE" });
    expect(use("read_only")).toEqual({ use: "read_only", reason: "READ_ONLY", warning: null });
    expect(use("suspended")).toEqual({ use: "none", reason: "SUSPENDED", warning: null });
    expect(use("archived")).toEqual({ use: "none", reason: "ARCHIVED", warning: null });
  });

  it("no row is none (never entitled); before startsOn is none", () => {
    expect(currentUse(null, AT)).toEqual({ use: "none", reason: "NO_ENTITLEMENT", warning: null });
    expect(currentUse({ ...base, status: "active", startsOn: d("2026-11-08") }, AT).use).toBe("none");
    expect(currentUse({ ...base, status: "active", startsOn: AT }, AT).use).toBe("full"); // startsOn inclusive
  });

  it("past endsOn, a full use lapses to read_only; a trial past its end lapses to read_only", () => {
    expect(currentUse({ ...base, status: "active", endsOn: AT }, AT)).toMatchObject({ use: "read_only", reason: "LAPSED" }); // endsOn exclusive
    expect(currentUse({ ...base, status: "active", endsOn: d("2026-11-08") }, AT).use).toBe("full");
    expect(currentUse({ ...base, status: "past_due", endsOn: d("2026-11-01") }, AT).use).toBe("read_only");
    expect(currentUse({ ...base, status: "trial", trialEndsOn: d("2026-11-01") }, AT)).toMatchObject({ use: "read_only", reason: "TRIAL_LAPSED" });
    // A lapse never widens: suspended stays none, read_only stays read_only.
    expect(currentUse({ ...base, status: "suspended", endsOn: d("2026-11-01") }, AT).use).toBe("none");
    expect(currentUse({ ...base, status: "read_only", endsOn: d("2026-11-01") }, AT).use).toBe("read_only");
  });

  it("an unknown status fails closed", () => {
    expect(currentUse({ ...base, status: "bogus" as never }, AT).use).toBe("none");
  });

  it("read_only allows reads only; none allows nothing (ADR-008)", () => {
    expect([useAllows("full", "read"), useAllows("full", "write")]).toEqual([true, true]);
    expect([useAllows("read_only", "read"), useAllows("read_only", "write")]).toEqual([true, false]);
    expect([useAllows("none", "read"), useAllows("none", "write")]).toEqual([false, false]);
  });
});
