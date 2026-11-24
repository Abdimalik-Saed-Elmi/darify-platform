import { describe, expect, it, vi } from "vitest";
import { businessDateOf, isKnownTimeZone, resolveCompanyTimeZone } from "./business-timezone";

/**
 * Brief 14 G8 (ledger review F6 item 6): `businessDateOf` is a UTC-midnight date label of the
 * Company's calendar date, never a date built in the process's own zone. An implementation that
 * used `new Date(y, m - 1, d)` passes every suite under TZ=UTC and fails only when the process runs
 * elsewhere, so this suite is run under TZ=UTC and TZ=Africa/Mogadishu by `npm run test:business-day`
 * (scripts/business-day-zones.js), which `npm test` includes.
 */

const utc = (iso: string) => new Date(iso);
const MOG = "Africa/Mogadishu";

describe("businessDateOf: a UTC-midnight label of the Company's calendar date", () => {
  it.each([
    ["2025-11-30T20:59:59Z", MOG, "2025-11-30"], // 23:59:59 on 30 November
    ["2025-11-30T21:00:00Z", MOG, "2025-12-01"], // 00:00:00 on 1 December: the day flips at 21:00Z
    ["2025-11-30T23:00:00Z", MOG, "2025-12-01"], // 02:00, the default run
    ["2025-12-31T20:30:00Z", MOG, "2025-12-31"], // 23:30 on 31 December
    ["2025-12-31T21:00:00Z", MOG, "2026-01-01"], // 00:00 on 1 January
    ["2028-02-28T21:00:00Z", MOG, "2028-02-29"], // 00:00 on 29 February
    ["2025-11-30T23:00:00Z", "UTC", "2025-11-30"],
    ["2025-07-14T16:00:00Z", "Asia/Tokyo", "2025-07-15"],
    ["2025-07-15T02:00:00Z", "America/New_York", "2025-07-14"],
  ])("%s in %s is the date %s, at 00:00:00.000Z exactly", (at, tz, date) => {
    const label = businessDateOf(utc(at), tz);
    expect(label.toISOString()).toBe(`${date}T00:00:00.000Z`);
    expect(label.getUTCHours()).toBe(0);
    expect(label.getTime() % 86_400_000).toBe(0);
  });

  it("is never the process's own midnight: under any non-UTC process zone the two instants differ", () => {
    const label = businessDateOf(utc("2025-11-30T23:00:00Z"), MOG);
    const serverMidnight = new Date(2025, 11, 1); // what a frame-(c) construction would give
    expect(label.getTime()).toBe(Date.UTC(2025, 11, 1));
    if (serverMidnight.getTimezoneOffset() !== 0) {
      // Under TZ=Africa/Mogadishu this is 30 November 21:00Z, three hours before the label.
      expect(label.getTime()).not.toBe(serverMidnight.getTime());
    }
  });
});

describe("resolveCompanyTimeZone and isKnownTimeZone (R10-G2 default, as far as G8 needs it)", () => {
  it("keeps a known IANA name as it is", () => {
    expect(resolveCompanyTimeZone("Asia/Tokyo")).toBe("Asia/Tokyo");
    expect(resolveCompanyTimeZone(" UTC ")).toBe("UTC");
    expect(isKnownTimeZone("America/New_York")).toBe(true);
  });

  it("a missing zone reads as Africa/Mogadishu", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(resolveCompanyTimeZone(null)).toBe(MOG);
    expect(resolveCompanyTimeZone(undefined)).toBe(MOG);
    expect(resolveCompanyTimeZone("   ")).toBe(MOG);
    warn.mockRestore();
  });

  it("an unknown name reads as Africa/Mogadishu and is reported", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(isKnownTimeZone("Mogadishu Time")).toBe(false);
    expect(isKnownTimeZone("Africa/Mogadisho")).toBe(false); // a misspelling, the likely real-world case
    // Note: "EAT" is NOT unknown; ICU accepts legacy abbreviations, so a three-letter code is not a usable negative.
    expect(resolveCompanyTimeZone("Mogadishu Time")).toBe(MOG);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('"Mogadishu Time" is not on the time zone list');
    warn.mockRestore();
  });
});
