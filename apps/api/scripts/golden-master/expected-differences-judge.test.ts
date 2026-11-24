import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { judgeExpectedDifferences, type ExpectedDifferencesFile } from "./expected-differences-judge";

/**
 * THE PLANTED FAILURE FOR THE GOLDEN MASTER'S EXPECTED DIFFERENCES.
 *
 * The owner's standing rule, 16 November 2026, 18:45, after three gates were found wrong in the
 * passing direction in one day:
 *
 *   "A gate is not finished until a planted failure makes it fail. Every gate ships with a test that
 *    breaks the thing the gate is for and asserts that the gate says FAIL. If that test ever stops
 *    failing, the gate has stopped working."
 *
 * So each case below BREAKS the thing this gate exists to catch and asserts the gate says no. If a
 * case here ever goes green without the production code changing, the gate has stopped working and
 * this file is the alarm.
 *
 * The case that matters most is "differs differently": that is the hole the audit found, and the one
 * a file-name-only baseline could not see.
 */

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const EXPECTED: ExpectedDifferencesFile["files"] = {
  "04-trial-balance/trial-balance-2025-02-28.json": { reason: "booksStartDate zone only", candidateSha: SHA_A },
};
const AS_RECORDED = [{ file: "04-trial-balance/trial-balance-2025-02-28.json", candidateSha: SHA_A }];

describe("the golden master's expected differences", () => {
  it("PASSES only when every difference is the one recorded, by name AND content", () => {
    const j = judgeExpectedDifferences(AS_RECORDED, EXPECTED);
    expect(j.ok).toBe(true);
    expect(j.unexpected).toEqual([]);
    expect(j.stale).toEqual([]);
    expect(j.changed).toEqual([]);
    expect(j.unhashed).toEqual([]);
  });

  // ---------------------------------------------------------------- the planted failures

  it("PLANTED: a recorded file whose difference CHANGED fails - the hole the audit found", () => {
    // The file still differs, and it is still on the list. Only its content has changed: a balance
    // could be wrong, a line missing, a total different. Before 16 November 2026 this PASSED.
    const j = judgeExpectedDifferences(
      [{ file: "04-trial-balance/trial-balance-2025-02-28.json", candidateSha: SHA_B }],
      EXPECTED,
    );
    expect(j.ok).toBe(false);
    expect(j.changed).toEqual([
      { file: "04-trial-balance/trial-balance-2025-02-28.json", recorded: SHA_A, found: SHA_B },
    ]);
    expect(j.lines.join("\n")).toContain("DIFFERS DIFFERENTLY");
  });

  it("PLANTED: a file that differs and is not recorded fails", () => {
    const j = judgeExpectedDifferences(
      [...AS_RECORDED, { file: "01-invoices/invoices.json", candidateSha: SHA_B }],
      EXPECTED,
    );
    expect(j.ok).toBe(false);
    expect(j.unexpected).toEqual(["01-invoices/invoices.json"]);
  });

  it("PLANTED: a recorded file that no longer differs fails, rather than being forgiven", () => {
    const j = judgeExpectedDifferences([], EXPECTED);
    expect(j.ok).toBe(false);
    expect(j.stale).toEqual(["04-trial-balance/trial-balance-2025-02-28.json"]);
  });

  it("PLANTED: the old name-only form of an entry fails, so the blind form cannot come back", () => {
    const j = judgeExpectedDifferences(AS_RECORDED, {
      "04-trial-balance/trial-balance-2025-02-28.json": "booksStartDate zone only",
    });
    expect(j.ok).toBe(false);
    expect(j.unhashed).toEqual(["04-trial-balance/trial-balance-2025-02-28.json"]);
  });

  it("PLANTED: nothing differing and nothing recorded is a PASS, but an empty list is not a licence", () => {
    // An empty comparison is genuinely fine - every file identical is the happy case. What must never
    // pass is an empty RECORDED set while files differ, which is the first planted case above.
    expect(judgeExpectedDifferences([], {}).ok).toBe(true);
    expect(judgeExpectedDifferences([{ file: "x.json", candidateSha: SHA_A }], {}).ok).toBe(false);
  });

  // ---------------------------------------------------------------- and the real file on disk

  it("the file the gate actually reads records a sha256 for every entry", () => {
    const file = path.join(__dirname, "expected-differences.json");
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as ExpectedDifferencesFile;
    const entries = Object.entries(parsed.files);
    expect(entries.length).toBeGreaterThan(0);
    for (const [name, entry] of entries) {
      expect(typeof entry, `${name} is recorded by name only`).not.toBe("string");
      const e = entry as { reason: string; candidateSha: string };
      expect(e.candidateSha, `${name} has no candidate sha256`).toMatch(/^[0-9a-f]{64}$/);
      expect(e.reason.length, `${name} has no reason a person can check`).toBeGreaterThan(20);
    }
  });
});
