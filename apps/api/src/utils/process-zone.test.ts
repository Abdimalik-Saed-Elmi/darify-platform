import { describe, expect, it } from "vitest";
import "./process-zone";
import { startOfDay } from "date-fns";

/** Brief 15 A (R10-G1): the server process's zone never decides a day, whatever TZ it was started with. */
describe("the process zone pin", () => {
  it("makes local-time arithmetic UTC arithmetic, so PM's date-fns periods are UTC-midnight labels", () => {
    expect(process.env.TZ).toBe("UTC");
    expect(new Date(2025, 11, 1).toISOString()).toBe("2025-12-01T00:00:00.000Z");
    expect(startOfDay(new Date("2025-11-30T21:30:00.000Z")).toISOString()).toBe("2025-11-30T00:00:00.000Z");
    expect(startOfDay(new Date("2025-12-01T00:00:00.000Z")).toISOString()).toBe("2025-12-01T00:00:00.000Z");
  });
});
