import { describe, expect, it } from "vitest";
import { handOverUnit, HandoverRefused, type HandoverPorts } from "./unit-handover";

/**
 * R9-32c (Brief 14 G8): "the transfer date is in the future" compares against the Company's business
 * day, not the UTC day. Before this fix, between 00:00 and 03:00 in Mogadishu a handover dated today
 * was refused, because the UTC day was still yesterday. The check runs before any database read, so
 * these cases need no mongod: the sales port throws a marker the moment it is reached, which proves
 * the date check was passed. The full path runs in unit-handover.mongo.test.ts.
 */

class ReachedTheSalesPort extends Error {}

const ports: HandoverPorts = {
  source: {
    module: "sales",
    closedSale: async () => {
      throw new ReachedTheSalesPort("date check passed");
    },
    detach: async () => {
      throw new Error("not reached");
    },
  },
  targets: {
    pm: {
      module: "pm",
      acceptsJointOwnership: false,
      check: async () => undefined,
      attach: async () => {
        throw new Error("not reached");
      },
    },
  },
  listeners: [],
};

const utc = (iso: string) => new Date(iso);
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const noDb = {} as never;

const attempt = (transferDate: Date, now: Date, timeZone?: string | null) =>
  handOverUnit(noDb, ports, { companyId: "c", unitId: "u", saleRef: "d", to: "pm", transferDate, now, timeZone });

describe("R9-32c: the transfer date is measured against the Company's business day", () => {
  it("01:00 local on 1 December in Mogadishu (22:00Z on 30 November): a transfer dated 1 December is today, and is accepted", async () => {
    await expect(attempt(day("2025-12-01"), utc("2025-11-30T22:00:00Z"), "Africa/Mogadishu")).rejects.toBeInstanceOf(ReachedTheSalesPort);
  });

  it("01:00 local on 1 December: a transfer dated 2 December is tomorrow, and is refused", async () => {
    await expect(attempt(day("2025-12-02"), utc("2025-11-30T22:00:00Z"), "Africa/Mogadishu")).rejects.toMatchObject({ code: "FUTURE_TRANSFER" });
  });

  it("the same instant for a UTC Company is 22:00 on 30 November, so 1 December is still the future there", async () => {
    await expect(attempt(day("2025-12-01"), utc("2025-11-30T22:00:00Z"), "UTC")).rejects.toMatchObject({ code: "FUTURE_TRANSFER" });
  });

  it("23:30 local on 31 December: 1 January is tomorrow and is refused", async () => {
    await expect(attempt(day("2026-01-01"), utc("2025-12-31T20:30:00Z"), "Africa/Mogadishu")).rejects.toMatchObject({ code: "FUTURE_TRANSFER" });
  });

  it("01:00 local on 1 January 2026 (22:00Z on 31 December 2025): 1 January is today and is accepted", async () => {
    await expect(attempt(day("2026-01-01"), utc("2025-12-31T22:00:00Z"), "Africa/Mogadishu")).rejects.toBeInstanceOf(ReachedTheSalesPort);
  });

  it("a transfer date sent with a time of day is still the day: 1 December 10:00Z at 01:00 local on 1 December is accepted", async () => {
    await expect(attempt(utc("2025-12-01T10:00:00Z"), utc("2025-11-30T22:00:00Z"), "Africa/Mogadishu")).rejects.toBeInstanceOf(ReachedTheSalesPort);
  });

  it("no zone handed in reads as Africa/Mogadishu (R10-G2 default), never as the UTC day", async () => {
    await expect(attempt(day("2025-12-01"), utc("2025-11-30T22:00:00Z"), undefined)).rejects.toBeInstanceOf(ReachedTheSalesPort);
    await expect(attempt(day("2025-12-01"), utc("2025-11-30T22:00:00Z"), null)).rejects.toBeInstanceOf(ReachedTheSalesPort);
    await expect(attempt(day("2025-12-01"), utc("2025-11-30T22:00:00Z"), "  ")).rejects.toBeInstanceOf(ReachedTheSalesPort);
  });

  it("a zone that is not an IANA name is refused with its own sentence (ledger review F3): the check refuses rather than guesses", async () => {
    const err = await attempt(day("2025-12-01"), utc("2025-11-30T22:00:00Z"), "Mogadishu Time").catch((e) => e);
    expect(err).toBeInstanceOf(HandoverRefused);
    expect(err.code).toBe("COMPANY_TIMEZONE_INVALID");
    expect(err.message).toBe('The Company\'s time zone "Mogadishu Time" is not a recognised zone, so today\'s date cannot be decided. Correct it in the Company settings, then record the handover.');
    expect(err.details).toEqual({ timeZone: "Mogadishu Time" });
    // The same through the port, which is how the HTTP path reads it.
    const viaPort: HandoverPorts = { ...ports, companyTimeZone: async () => "Africa/Mogadisho" }; // a misspelling ("EAT" would pass: ICU knows the abbreviation)
    await expect(handOverUnit(noDb, viaPort, { companyId: "c", unitId: "u", saleRef: "d", to: "pm", transferDate: day("2025-12-01"), now: utc("2025-11-30T22:00:00Z") })).rejects.toMatchObject({ code: "COMPANY_TIMEZONE_INVALID" });
  });

  it("with no zone handed in, the zone is read through the companyTimeZone port (platform's reader of Company.timezone), for this Company", async () => {
    const asked: string[] = [];
    const withPort: HandoverPorts = { ...ports, companyTimeZone: async (_db, companyId) => (asked.push(companyId), "Africa/Mogadishu") };
    const go = (tz?: string) => handOverUnit(noDb, withPort, { companyId: "c", unitId: "u", saleRef: "d", to: "pm", transferDate: day("2025-12-01"), now: utc("2025-11-30T22:00:00Z"), timeZone: tz });
    await expect(go()).rejects.toBeInstanceOf(ReachedTheSalesPort);
    expect(asked).toEqual(["c"]);
    // A zone handed in by the caller wins over the port, as the harness's `now` does over the clock.
    await expect(go("UTC")).rejects.toMatchObject({ code: "FUTURE_TRANSFER" });
    expect(asked).toEqual(["c"]);
  });

  it("the refusal is a HandoverRefused carrying the date label it refused", async () => {
    const err = await attempt(day("2025-12-02"), utc("2025-11-30T22:00:00Z"), "Africa/Mogadishu").catch((e) => e);
    expect(err).toBeInstanceOf(HandoverRefused);
    expect(err.details).toEqual({ transferDate: "2025-12-02T00:00:00.000Z" });
  });
});
