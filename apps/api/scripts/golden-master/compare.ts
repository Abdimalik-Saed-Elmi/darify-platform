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
  const files = [...new Set([...listFiles(left), ...listFiles(right)])].sort();
  const width = Math.max(...files.map((f) => f.length), 4);
  console.log(`baseline:  ${path.resolve(left)}`);
  console.log(`candidate: ${path.resolve(right)}\n`);
  console.log(`${"file".padEnd(width)}  ${"sha256 (baseline)".padEnd(64)}  result`);
  const differing: string[] = [];
  for (const f of files) {
    const a = path.join(left, f);
    const b = path.join(right, f);
    const ha = fs.existsSync(a) ? sha(fs.readFileSync(a)) : "(missing)";
    const hb = fs.existsSync(b) ? sha(fs.readFileSync(b)) : "(missing)";
    const same = ha === hb && ha !== "(missing)";
    console.log(`${f.padEnd(width)}  ${ha.padEnd(64)}  ${same ? "identical" : `DIFFERS (candidate ${hb.slice(0, 16)}…)`}`);
    if (!same) differing.push(f);
  }
  for (const f of differing) {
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
  console.log(`\n${files.length - differing.length}/${files.length} files identical${differing.length ? `; ${differing.length} differ` : ""}.`);
  process.exit(differing.length ? 1 : 0);
}

if (require.main === module) main();
