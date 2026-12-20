/** WHICH OLD BACKUPS GO (scripts/install/backup.js). CI's "Fresh install" job runs the nightly backup itself. */
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const { removable } = createRequire(__filename)("./backup.js") as { removable: (names: string[], now: number) => string[] };

const NOW = Date.UTC(2031, 5, 30, 2, 15);
const stamp = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString().replace(/[-:]/g, "").replace(/\..*/, "Z");
const pair = (daysAgo: number, database = "sukaan") => [`${database}-${stamp(daysAgo)}.dump`, `${database}-${stamp(daysAgo)}.json`];

describe("which old backups are removed", () => {
  it("those older than 30 days, with their summaries, whatever the database was called", () => {
    const nights = Array.from({ length: 40 }, (_, i) => pair(i, i > 34 ? "before" : "sukaan"));
    expect(removable(nights.flat(), NOW).sort()).toEqual(nights.slice(31).flat().sort());
  });

  it("never one of the newest 7, however old they are", () => {
    const old = Array.from({ length: 10 }, (_, i) => pair(100 + i));
    expect(removable(old.flat(), NOW).sort()).toEqual(old.slice(7).flat().sort());
    expect(removable(old.slice(0, 7).flat(), NOW)).toEqual([]);
    expect(removable([], NOW)).toEqual([]);
  });

  it("a dump without its summary is not a good one: it does not count among the 7, and is left for a person", () => {
    const good = Array.from({ length: 7 }, (_, i) => pair(60 + i));
    const unfinished = Array.from({ length: 7 }, (_, i) => pair(40 + i)[0]);
    expect(removable([...good.flat(), ...unfinished], NOW)).toEqual([]);
  });

  it("what a cut-off run left goes after two days, and a file it did not write is never touched", () => {
    const [left, running] = [`sukaan-${stamp(3)}.dump.partial`, `sukaan-${stamp(0)}.dump.partial`];
    expect(removable([left, running, "notes.txt", "sukaan-20200101.dump", "sukaan-20200101.json"], NOW)).toEqual([left]);
  });
});
