/*
 * M2 (m2-associations) - THE HARNESS CLOCK, FROZEN, AND DECLARED AS HARNESS.
 *
 * Loaded into BOTH harness servers (never into the seed, never into the loader) with
 *   NODE_OPTIONS=--require <this file>     and     HARNESS_FROZEN_NOW=<ISO instant>
 *
 * WHY. Three answers of this lane carry a timestamp taken from the clock AT THE REQUEST, not from
 * the database: `generatedAt` on the levy notice and on the receipt, and the arrears `asOf` when the
 * request names none. The two sides answer the same request milliseconds apart, so those values
 * differ by the gap - and the comparator pins a declared class by the CONTENT of its members, so a
 * value that moves every run can never be declared stably. Freezing the clock on both sides at one
 * declared instant turns "now" into a constant the two sides share, exactly as the fixed `asOf` query
 * strings already do for the requests that name a day. A timestamp that STILL differed after this
 * would be a real difference, and would be reported as one.
 *
 * WHAT IT DOES: `Date.now()` and `new Date()` with no argument answer the frozen instant. Every other
 * use of Date (parsing, arithmetic, a Date built from a value) is untouched. Monotonic timers
 * (setTimeout, performance.now, process.hrtime) are untouched, so nothing waits forever.
 */
const iso = process.env.HARNESS_FROZEN_NOW;
if (iso) {
  const FROZEN = Date.parse(iso);
  if (Number.isNaN(FROZEN)) throw new Error(`HARNESS_FROZEN_NOW is not an instant: ${iso}`);
  const RealDate = Date;
  class FrozenDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(FROZEN);
      else super(...args);
    }
    static now() {
      return FROZEN;
    }
  }
  FrozenDate.parse = RealDate.parse;
  FrozenDate.UTC = RealDate.UTC;
  globalThis.Date = FrozenDate;
}
