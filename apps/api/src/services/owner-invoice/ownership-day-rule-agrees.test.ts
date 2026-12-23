import { describe, expect, it } from "vitest";
import { ownershipsHeldOn, type OwnershipSpanForPeriod } from "@/business/core/ownership-period";
import { ownershipHeldOn } from "./owner-invoice-rules";

/**
 * Brief 8 B: core's `ownersForPeriod` (used by Association levies, and by step 8's Mandate) must
 * decide "who held the Unit on this day" exactly as pm's Management Charge rule does today, so the
 * WHOLE_PERIOD setting means the same thing in both Modules (ADR-046: never two hard-coded answers).
 * This compares the two day tests over a grid of awkward spans and days. pm is unchanged.
 */
describe("core ownershipsHeldOn agrees with pm ownershipHeldOn", () => {
  const days = ["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-10", "2026-03-11", "2026-03-31", "2026-04-01"];
  const times = ["T00:00:00.000Z", "T20:59:59.000Z", "T23:59:59.999Z"];
  const starts = ["2026-01-01", "2026-03-01", "2026-03-11", "2026-04-01"];
  const ends: (string | null)[] = [null, "2026-03-01", "2026-03-11", "2026-03-12", "2026-04-01"];

  it("on every combination of start, end, active, deleted, time of day and day", () => {
    let checked = 0;
    for (const s of starts)
      for (const e of ends)
        for (const isActive of [true, false])
          for (const isDeleted of [false, true])
            for (const t of times) {
              const span: OwnershipSpanForPeriod = {
                id: "o",
                personId: "p",
                startDate: new Date(`${s}${t}`),
                endDate: e ? new Date(`${e}${t}`) : null,
                isActive,
                isDeleted,
                ownerShare: 10_000,
              };
              for (const day of days) {
                const at = new Date(`${day}T00:00:00.000Z`);
                const pm = ownershipHeldOn({ ownerId: "u", unitId: "x", startDate: span.startDate, endDate: span.endDate, isActive, isDeleted }, at);
                const core = ownershipsHeldOn([span], at).length === 1;
                expect(core, `${s}${t} -> ${e} active=${isActive} deleted=${isDeleted} on ${day}`).toBe(pm);
                checked++;
              }
            }
    expect(checked).toBe(starts.length * ends.length * 2 * 2 * times.length * days.length);
  });
});
