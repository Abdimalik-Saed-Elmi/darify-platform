import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/*
 * Ticket 54: the sweep is a gate, so it runs in the suite (vitest.config.ts includes scripts/). It
 * must PASS on this tree - every ObjectId-shaped site wrapped in recordIdPattern, the kernel, or
 * carried by a written verdict - and the files it finds wrapped must be exactly the pin table's, so
 * a site migrated without a pin (or a pin whose site was unwrapped) reddens here.
 *
 * The plant proof (an N+1th validator in an unseen spelling, in a file the sweep has never named) is
 * scripts/objectid-sweep/prove-plant.js, run by hand: it writes a file into src/, which a test must not.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { sweep, behavesAsObjectId } = require("./sweep.js");

type Site = { file: string; class: string };

describe("ticket 54: the ObjectId regex sweep", () => {
  const report = sweep();

  it("passes: nothing unclassified, no stale verdict", () => {
    expect(report.unclassified).toEqual([]);
    expect(report.staleVerdicts).toEqual([]);
    expect(report.verdict).toBe("PASS");
  });

  it("finds wrapped sites in exactly the pin table's files", () => {
    const pins: { file: string }[] = JSON.parse(fs.readFileSync(path.join(__dirname, "pins.json"), "utf8")).pins;
    const wrapped = [...new Set((report.sites as Site[]).filter((s) => s.class === "wrapped").map((s) => s.file))].sort();
    expect(wrapped).toEqual(pins.map((p) => p.file).sort());
  });

  it("the behaviour search knows an ObjectId pattern however it is spelt, and nothing else", () => {
    for (const [src, flags] of [["^[0-9a-f]{24}$", "i"], ["^[\\dA-F]{24}$", "i"], ["^(?:[\\da-f]{12}){2}$", "i"], ["\\b[0-9a-f]{24}\\b", "g"]] as const) {
      expect(behavesAsObjectId(src, flags)?.hit, src).toBe(true);
    }
    for (const [src, flags] of [[".*", ""], ["^[0-9a-f]+$", "i"], ["^\\w{24}$", ""], ["^c[a-z0-9]{24}$", ""], ["[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "gi"]] as const) {
      expect(behavesAsObjectId(src, flags)?.hit, src).toBe(false);
    }
  });
});
