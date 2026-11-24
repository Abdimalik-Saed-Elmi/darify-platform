import { describe, expect, it, afterEach } from "vitest";

/**
 * ROW 5 OF THE GATE AUDIT: the business-day gate ran twice and checked one thing.
 *
 * `scripts/business-day-zones.js` runs the business-day suites under two process zones, `TZ=UTC` and
 * `TZ=Africa/Mogadishu`, so that "a date built in the process's own zone passes under one and fails
 * under the other". The audit suspected it was checking nothing, and it was right:
 *
 *   `src/utils/process-zone.ts` calls `pinProcessZoneToUtc()` AT MODULE LOAD, which sets
 *   `process.env.TZ = "UTC"` whenever it is anything else — and `business-timezone.ts` imports it.
 *
 * So the Mogadishu pass has its zone overwritten back to UTC before the first assertion runs. **It
 * repeats the UTC pass.** The one assertion written for the other zone sits inside
 * `if (getTimezoneOffset() !== 0)` and cannot execute.
 *
 * AND THE PIN IS RIGHT, which is why this is not a bug to fix but a check to re-aim. "The server
 * process's zone never decides a day" (round 10 R10-G1): pinning it is what makes a developer machine
 * at UTC+3 stop writing 21:00Z midnights. The pin did not break the gate — **the pin made the class of
 * bug the gate was built to catch impossible**, and nobody re-aimed the gate afterwards.
 *
 * So this asserts what can actually be proved, in process, and it is the thing everything else rests
 * on: THE HAZARD IS REAL, AND THE PIN REMOVES IT. If the pin is ever dropped, the second case fails and
 * says so — which the two spawned passes could never do.
 */
const ORIGINAL_TZ = process.env.TZ;

afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

/** A calendar day built the way the PM arithmetic builds one: in the process's own zone. */
const dayInProcessZone = (y: number, m: number, d: number) => new Date(y, m - 1, d).toISOString();

describe("the process zone never decides a day", () => {
  it("THE HAZARD IS REAL: without the pin, a process at UTC+3 writes the previous day at 21:00Z", () => {
    process.env.TZ = "Africa/Mogadishu";
    const iso = dayInProcessZone(2026, 1, 1);
    // Africa/Mogadishu is UTC+3 with no daylight saving, so local midnight is 21:00Z the day before.
    // THIS is the bug the gate was built to catch, and it is real - it just cannot happen any more.
    expect(iso, `in a UTC+3 process, 1 January built locally is ${iso}`).toBe("2025-12-31T21:00:00.000Z");
  });

  it("AND THE PIN REMOVES IT: after it runs, the same construction gives UTC midnight", async () => {
    process.env.TZ = "Africa/Mogadishu";
    const { pinProcessZoneToUtc } = await import("./process-zone");
    pinProcessZoneToUtc();
    expect(process.env.TZ, "the pin must set the process zone to UTC").toBe("UTC");
    expect(dayInProcessZone(2026, 1, 1)).toBe("2026-01-01T00:00:00.000Z");
  });

  it("importing the module is enough: it pins on load, which is why the spawned Mogadishu pass runs in UTC", async () => {
    process.env.TZ = "Africa/Mogadishu";
    // A fresh module registry, so the module-level call runs again rather than being cached.
    const mod = await import(`./process-zone?row5=${Date.now()}`).catch(() => import("./process-zone"));
    void mod;
    expect(process.env.TZ, "merely importing it must leave the process at UTC").toBe("UTC");
  });

  it("and it is idempotent: a process already at UTC is left alone", async () => {
    process.env.TZ = "UTC";
    const { pinProcessZoneToUtc } = await import("./process-zone");
    pinProcessZoneToUtc();
    expect(process.env.TZ).toBe("UTC");
    expect(dayInProcessZone(2026, 1, 1)).toBe("2026-01-01T00:00:00.000Z");
  });
});
