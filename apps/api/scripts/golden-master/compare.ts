/**
 * Golden-master compare: byte-compares two output directories.
 *
 *   npm run golden-master:compare -- <baselineDir> <candidateDir>
 *
 * Prints a sha256 table for every file in either directory, then a readable line diff for each
 * file that differs (or exists on one side only). Exits 0 only when every file is byte-identical.
 * No normalisation happens here: canonicalisation is done once, when a run writes its files.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { judgeExpectedDifferences, type ExpectedDifferencesFile } from "./expected-differences-judge";
import { addedByExtensionSteps } from "./extensions/registry";

const MAX_DIFF_LINES = Number(process.env.GM_DIFF_LINES || 60);

function listFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(path.relative(root, p).split(path.sep).join("/"));
    }
  };
  walk(root);
  return out.sort();
}

const sha = (buf: Buffer) => crypto.createHash("sha256").update(buf).digest("hex");

/** Line diff (LCS) with a few lines of context; long equal runs are elided. */
export function lineDiff(a: string[], b: string[], context = 3): string[] {
  const n = a.length;
  const m = b.length;
  // Trim the common prefix/suffix first so big files with small changes stay cheap.
  let pre = 0;
  while (pre < n && pre < m && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < n - pre && suf < m - pre && a[n - 1 - suf] === b[m - 1 - suf]) suf++;
  const A = a.slice(pre, n - suf);
  const B = b.slice(pre, m - suf);
  const ops: Array<{ t: " " | "-" | "+"; s: string; ai: number; bi: number }> = [];
  if (A.length * B.length > 25_000_000) {
    A.forEach((s, i) => ops.push({ t: "-", s, ai: pre + i, bi: -1 }));
    B.forEach((s, i) => ops.push({ t: "+", s, ai: -1, bi: pre + i }));
  } else {
    const dp: Uint32Array[] = Array.from({ length: A.length + 1 }, () => new Uint32Array(B.length + 1));
    for (let i = A.length - 1; i >= 0; i--)
      for (let j = B.length - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < A.length || j < B.length) {
      if (i < A.length && j < B.length && A[i] === B[j]) {
        ops.push({ t: " ", s: A[i], ai: pre + i, bi: pre + j });
        i++;
        j++;
      } else if (i < A.length && (j >= B.length || dp[i + 1][j] >= dp[i][j + 1])) {
        ops.push({ t: "-", s: A[i], ai: pre + i, bi: -1 });
        i++;
      } else {
        ops.push({ t: "+", s: B[j], ai: -1, bi: pre + j });
        j++;
      }
    }
  }
  const lines: string[] = [];
  const lead = a.slice(Math.max(0, pre - context), pre);
  if (pre - context > 0) lines.push(`@@ line ${pre - context + 1} @@`);
  lead.forEach((s) => lines.push(`  ${s}`));
  let lastPrinted = -1;
  ops.forEach((op, k) => {
    const near = ops.slice(Math.max(0, k - context), k + context + 1).some((o) => o.t !== " ");
    if (op.t !== " " || near) {
      if (lastPrinted !== -1 && k - lastPrinted > 1) lines.push(`@@ line ${op.ai >= 0 ? op.ai + 1 : op.bi + 1} @@`);
      lines.push(`${op.t === " " ? " " : op.t} ${op.s}`);
      lastPrinted = k;
    }
  });
  a.slice(n - suf, Math.min(n, n - suf + context)).forEach((s) => lines.push(`  ${s}`));
  return lines;
}

function main() {
  const [left, right] = process.argv.slice(2).filter((x) => !x.startsWith("--"));
  if (!left || !right) {
    console.error("usage: golden-master:compare <baselineDir> <candidateDir>");
    process.exit(2);
  }
  for (const d of [left, right]) {
    if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) {
      console.error(`not a directory: ${d}`);
      process.exit(2);
    }
  }
  const leftFiles = listFiles(left);
  const rightFiles = listFiles(right);
  /*
   * F3 (./extensions): a step appended after the baseline was recorded writes files the baseline cannot have. They are
   * ADDED - listed, never compared, never counted as differing - only when the baseline has nothing under the step's
   * registered directory and the candidate has exactly the files the step registers there. Anything else under it
   * (a registered file missing, a file not registered) is compared as before, so it differs and the gate fails.
   */
  const { added, notes: addedNotes } = addedByExtensionSteps(leftFiles, rightFiles);
  const files = [...new Set([...leftFiles, ...rightFiles])].filter((f) => !added.has(f)).sort();
  const width = Math.max(...files.map((f) => f.length), 4);
  console.log(`baseline:  ${path.resolve(left)}`);
  console.log(`candidate: ${path.resolve(right)}\n`);
  console.log(`${"file".padEnd(width)}  ${"sha256 (baseline)".padEnd(64)}  result`);
  // The candidate's own hash travels with the name: recording WHERE a difference is, without
  // recording WHAT it is, let a recorded file change in any way and still pass. See
  // ./expected-differences.ts for the hole and the rule.
  const differing: Array<{ file: string; candidateSha: string }> = [];
  for (const f of files) {
    const a = path.join(left, f);
    const b = path.join(right, f);
    const ha = fs.existsSync(a) ? sha(fs.readFileSync(a)) : "(missing)";
    const hb = fs.existsSync(b) ? sha(fs.readFileSync(b)) : "(missing)";
    const same = ha === hb && ha !== "(missing)";
    console.log(`${f.padEnd(width)}  ${ha.padEnd(64)}  ${same ? "identical" : `DIFFERS (candidate ${hb.slice(0, 16)}…)`}`);
    if (!same) differing.push({ file: f, candidateSha: hb });
  }
  const note = documentCountNote(left, right);
  if (note) console.log(`\n${note}`);
  for (const { file: f } of differing) {
    const a = path.join(left, f);
    const b = path.join(right, f);
    console.log(`\n=== ${f} ===  (- baseline, + candidate)`);
    if (!fs.existsSync(a) || !fs.existsSync(b)) {
      console.log(fs.existsSync(a) ? "  only in baseline" : "  only in candidate");
      continue;
    }
    const diff = lineDiff(fs.readFileSync(a, "utf8").split("\n"), fs.readFileSync(b, "utf8").split("\n"));
    diff.slice(0, MAX_DIFF_LINES).forEach((l) => console.log(l));
    if (diff.length > MAX_DIFF_LINES) console.log(`… ${diff.length - MAX_DIFF_LINES} more diff lines (GM_DIFF_LINES to show more)`);
  }
  if (note) console.log(`\n${note}`);
  if (added.size) {
    console.log(`\nADDED by a registered appended step (./extensions), absent from the baseline, not compared:`);
    for (const [f, step] of [...added].sort(([a], [b]) => (a < b ? -1 : 1))) console.log(`  ${f}  (${step})`);
  }
  for (const n of addedNotes) console.log(`\nNOT ACCEPTED AS ADDED: ${n}`);
  console.log(
    `\n${files.length - differing.length}/${files.length} files identical${differing.length ? `; ${differing.length} differ` : ""}${added.size ? `; ${added.size} added by appended steps` : ""}.`,
  );

  /*
   * THE VERDICT IS THE EXIT CODE, AND THE EXPECTED DIFFERENCES ARE DATA (the owner's standing rule
   * of 16 November 2026, 05:10: "a verdict is never read out of human-readable output").
   *
   * Four files have differed at every landing for a fortnight - the booksStartDate written in local
   * time against a baseline recorded in UTC - and until tonight the way anyone knew they were THE
   * four was that I read the list and diffed this log against the last landing's. That is a verdict
   * read out of human output, by a person, which is the same bug one layer up.
   *
   * With --expected=<file>, the differing set must EQUAL the recorded set:
   *   - a file that differs and is not in the list  -> FAIL (something moved);
   *   - a file in the list that is now identical    -> FAIL (the list is stale; the entry comes out
   *     deliberately, because a baseline that quietly forgives itself is not a baseline);
   *   - a file in the list that differs DIFFERENTLY -> FAIL. This third one was missing until the
   *     audit of every gate found it on 16 November at 19:00: the recorded set held file NAMES, so
   *     both trial balances, the books health check and the WaafiPay allocation could change in any
   *     way at all - a wrong balance, a missing line - and this gate printed "as expected" and
   *     passed. It was live on every landing that day. An entry now carries the candidate's sha256.
   * Without the flag it behaves exactly as it always has, so nothing that calls it today changes.
   */
  const expectedArg = process.argv.slice(2).find((a) => a.startsWith("--expected="))?.slice("--expected=".length);
  if (!expectedArg) process.exit(differing.length ? 1 : 0);
  if (!fs.existsSync(expectedArg)) {
    console.log(`
EXPECTED-DIFFERENCES FILE NOT FOUND: ${expectedArg}`);
    process.exit(2);
  }
  let expected: ExpectedDifferencesFile["files"] = {};
  try {
    expected = (JSON.parse(fs.readFileSync(expectedArg, "utf8")) as ExpectedDifferencesFile).files ?? {};
  } catch (e) {
    console.log(`
EXPECTED-DIFFERENCES FILE UNREADABLE: ${(e as Error).message}`);
    process.exit(2);
  }

  const judgement = judgeExpectedDifferences(differing, expected);
  console.log(`
expected to differ: ${Object.keys(expected).length} file(s), from ${path.resolve(expectedArg)}`);
  for (const line of judgement.lines) console.log(line);

  if (judgement.unexpected.length) {
    console.log(`
UNEXPECTED DIFFERENCE(S), which is the gate failing:`);
    for (const f of judgement.unexpected) console.log(`  ${f}`);
  }
  if (judgement.stale.length) {
    console.log(`
THESE NO LONGER DIFFER, so the expectation is stale and must be removed by hand:`);
    for (const f of judgement.stale) console.log(`  ${f}`);
  }
  if (judgement.changed.length) {
    console.log(`
THESE DIFFER, BUT NOT IN THE WAY RECORDED - the difference itself has changed, which is the
thing a file-name-only baseline could not see:`);
    for (const c of judgement.changed) {
      console.log(`  ${c.file}`);
      console.log(`    recorded candidate sha256: ${c.recorded}`);
      console.log(`    found    candidate sha256: ${c.found}`);
    }
    console.log(`
  If the new content is correct, record the new sha256 deliberately. Do not widen the entry.`);
  }
  if (judgement.unhashed.length) {
    console.log(`
THESE ARE RECORDED BY NAME WITH NO sha256, which is the old, blind form of this file:`);
    for (const f of judgement.unhashed) console.log(`  ${f}`);
  }

  const counts = `${judgement.unexpected.length} unexpected, ${judgement.stale.length} stale, ${judgement.changed.length} changed, ${judgement.unhashed.length} unhashed`;
  console.log(`
golden master verdict: ${judgement.ok ? `PASS (${differing.length} differ, every one recorded by name AND content)` : `FAIL (${counts})`}`);
  process.exit(judgement.ok ? 0 : 1);
}

/**
 * Explanation only (it never changes the exit code): when a collection the outputs reference holds
 * a different number of documents, R1's creation-ordinal labels shift for every later document in it,
 * so the line diff is much larger than the change. Counts come from each run's manifest.json.
 */
export function documentCountNote(left: string, right: string): string | null {
  const read = (dir: string): Record<string, number> | null => {
    const p = path.join(dir, "manifest.json");
    if (!fs.existsSync(p)) return null;
    try {
      return (JSON.parse(fs.readFileSync(p, "utf8")) as { documentCounts?: Record<string, number> }).documentCounts ?? null;
    } catch {
      return null;
    }
  };
  const a = read(left);
  const b = read(right);
  if (!a || !b) return a || b ? "NOTE: only one side's manifest.json has document counts, so counts were not compared" : null;
  return countChangeNote(a, b);
}

export function countChangeNote(a: Record<string, number>, b: Record<string, number>): string | null {
  const changed = [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .sort()
    .filter((c) => (a[c] ?? 0) !== (b[c] ?? 0))
    .map((c) => `${c} ${a[c] ?? 0} -> ${b[c] ?? 0}`);
  if (!changed.length) return null;
  return (
    `NOTE: document count changed: ${changed.join(", ")}; R1 id labels are creation ordinals, ` +
    "so every later id label shifts and the diff will look much larger than the change"
  );
}

if (require.main === module) main();
