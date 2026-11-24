/*
 * WHY THIS FILE IS NAMED `-judge` (17 November 2026, and it is the sharpest lesson of the night).
 *
 * It was `expected-differences.ts`, beside the data file `expected-differences.json`. Both importers
 * wrote `from "./expected-differences"`, and under ts-node - which is what the GATE runs - Node's
 * CommonJS resolution tries `.js`, `.json`, `.node` before ts-node's `.ts`, so that specifier
 * resolved to the JSON:
 *
 *     require.resolve(".../expected-differences")  ->  expected-differences.json
 *     keys: note, files        typeof judgeExpectedDifferences: undefined
 *
 * So every landing since 19:00 on 16 November crashed here with "judgeExpectedDifferences is not a
 * function" instead of judging the golden master. It failed CLOSED, so nothing wrong was pushed - but
 * the check the owner was told was built was not running at all.
 *
 * AND THE PROOF WAS GREEN THE WHOLE TIME. `expected-differences.test.ts` imported the same specifier
 * and passed, because vitest resolves `.ts` first. The owner's rule of 20:30 was "a planted failure
 * counts only when the runner actually runs it"; this is the next turn of that screw - the proof ran,
 * in a resolver the gate never uses. A proof is only worth what the runner that matters says.
 *
 * The name now cannot be shadowed by any data file, and `prove-golden-master-judge.sh` runs the real
 * compare under the real ts-node, so the resolver itself is under test.
 */
/**
 * JUDGING THE GOLDEN MASTER'S EXPECTED DIFFERENCES — as a pure function, so a planted failure can
 * prove the judgement fails.
 *
 * The owner's standing rule, 16 November 2026, 18:45, after three gate holes in one day:
 *
 *   "A gate is not finished until a planted failure makes it fail. Every gate ships with a test that
 *    breaks the thing the gate is for and asserts that the gate says FAIL. If that test ever stops
 *    failing, the gate has stopped working."
 *
 * And the hole this file closes, which the audit of every gate found first:
 *
 *   `expected-differences.json` recorded FILE NAMES ONLY, and the check asked "does this file differ?"
 *   So both trial balances, the books health check and the WaafiPay allocation could change in ANY
 *   way — a wrong balance, a missing line, a different total — and the gate would print "as expected"
 *   and pass. That was live on every landing today. Recording where a difference is, without
 *   recording WHAT it is, is not a baseline.
 *
 * So an expected difference now carries the candidate's own sha256, and three things fail:
 *
 *   1. a file differs that is not recorded             — something moved;
 *   2. a recorded file no longer differs               — the record is stale and must be removed by
 *                                                        hand, because a baseline that forgives
 *                                                        itself is not a baseline;
 *   3. a recorded file differs DIFFERENTLY             — the hash is not the one recorded. This is
 *                                                        the one the gate could not see.
 */

export type ExpectedDifference = {
  /** Why this file is expected to differ, in a sentence a person can check. */
  reason: string;
  /** The candidate's sha256 when the difference was recorded. Any other content fails. */
  candidateSha: string;
};

export type ExpectedDifferencesFile = {
  note?: string;
  files: Record<string, ExpectedDifference | string>;
};

export type DifferingFile = { file: string; candidateSha: string };

export type Judgement = {
  ok: boolean;
  /** Differs and is not recorded. */
  unexpected: string[];
  /** Recorded and no longer differs. */
  stale: string[];
  /** Recorded, still differs, but not in the way that was recorded. */
  changed: Array<{ file: string; recorded: string; found: string }>;
  /** Recorded with a name only, from before hashes were required. */
  unhashed: string[];
  lines: string[];
};

/** Pure: no filesystem, no process. Everything the gate decides, decided here. */
export function judgeExpectedDifferences(
  differing: DifferingFile[],
  expected: ExpectedDifferencesFile["files"],
): Judgement {
  const recorded = Object.keys(expected).sort();
  const foundByFile = new Map(differing.map((d) => [d.file, d.candidateSha]));

  const unexpected = differing.map((d) => d.file).filter((f) => !recorded.includes(f)).sort();
  const stale = recorded.filter((f) => !foundByFile.has(f));
  const changed: Judgement["changed"] = [];
  const unhashed: string[] = [];
  const lines: string[] = [];

  for (const file of recorded) {
    const entry = expected[file];
    const reason = typeof entry === "string" ? entry : entry.reason;
    const recordedSha = typeof entry === "string" ? null : entry.candidateSha;
    const found = foundByFile.get(file);

    if (!found) {
      lines.push(`  NO LONGER DIFFERS  ${file} - ${reason}`);
      continue;
    }
    if (!recordedSha) {
      unhashed.push(file);
      lines.push(`  NO RECORDED SHA    ${file} - ${reason}`);
      continue;
    }
    if (recordedSha !== found) {
      changed.push({ file, recorded: recordedSha, found });
      lines.push(`  DIFFERS DIFFERENTLY ${file} - recorded ${recordedSha.slice(0, 16)}…, found ${found.slice(0, 16)}…`);
      continue;
    }
    lines.push(`  as expected        ${file} - ${reason}`);
  }

  return {
    ok: unexpected.length === 0 && stale.length === 0 && changed.length === 0 && unhashed.length === 0,
    unexpected,
    stale,
    changed,
    unhashed,
    lines,
  };
}
