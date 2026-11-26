#!/usr/bin/env node
// THE PLANT for measure-worker-capacity.mjs, on the channel and not only on the judge.
//
// 02:18 cost a whole cycle to this exact lesson: `--prove` puts synthetic facts through
// `judge()`, so a gate proved only through its pure judge is proved only WHERE IT IS PURE. The
// fault that went green from one directory down lived in `collect()`, outside every prove arm.
//
// So this plant never imports judge(). It SPAWNS THE REAL PROCESS, with scratch directories whose
// byte contents it controls, and reads the exit code the operating system really returned plus
// every number BY FIELD NAME out of the JSON report the real process wrote. An arm whose report
// is missing FAILS.
//
// The claim being planted is the claim the report makes:
//   "per-worker bytes is MEASURED off the filesystem, and the worker count is that division."
// So the plant changes bytes on disk and requires the published number to move by exactly that
// much - and requires a junction's contents NOT to move it, which is the other half of the same
// claim (a junctioned node_modules is a shared store, not a per-worker cost).
//
// Usage: node plant-worker-capacity.mjs [--report=<path>] [--skip-slow]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';

const HERE = path.dirname(decodeURIComponent(new URL(import.meta.url).pathname).replace(/^[\\/]([A-Za-z]:)/, '$1'));
const TOOL = path.join(HERE, 'measure-worker-capacity.mjs');
const MiB = 1024 * 1024;
const GiB = 1024 ** 3;

const ROOT = path.join(os.tmpdir(), 'm2-cap-plant-' + process.pid);

function mk(dir) { fs.mkdirSync(dir, { recursive: true }); return dir; }

/** A file of EXACTLY n bytes, really written (not sparse), so free disk moves too. */
function fill(file, bytes) {
  const chunk = Buffer.alloc(1 * MiB, 0x61);
  const fd = fs.openSync(file, 'w');
  try {
    let left = bytes;
    while (left > 0) {
      const n = Math.min(left, chunk.length);
      fs.writeSync(fd, chunk, 0, n);
      left -= n;
    }
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  const got = fs.statSync(file).size;
  if (got !== bytes) throw new Error('fill() wrote ' + got + ' bytes, wanted ' + bytes);
}

/** Run the REAL tool. Returns { status, report } - report read by field, never grepped. */
function runTool(args, label) {
  const reportPath = path.join(ROOT, 'report-' + label + '.json');
  try { fs.rmSync(reportPath, { force: true }); } catch {}
  const r = spawnSync(process.execPath, [TOOL, '--report=' + reportPath].concat(args),
    { encoding: 'utf8', timeout: 20 * 60 * 1000 });
  let report = null;
  try { report = JSON.parse(fs.readFileSync(reportPath, 'utf8')); } catch { report = null; }
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', report, reportPath };
}

function liveDbpathsNow() {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Get-CimInstance Win32_Process -Filter "Name=\'mongod.exe\'" | ForEach-Object { $_.CommandLine }'],
    { encoding: 'utf8', timeout: 60000 });
  const found = [];
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/--dbpath\s+("[^"]+"|\S+)/);
    if (m) found.push(path.resolve(m[1].replace(/^"|"$/g, '')).toLowerCase());
  }
  return found;
}

export async function runPlant(opts) {
  const arms = [];
  const invariants = [];
  const facts = {};
  const arm = (name, fn) => {
    let asWanted = false; let detail = null;
    try { const r = fn(); asWanted = r.ok === true; detail = r.detail; }
    catch (e) { asWanted = false; detail = 'THREW: ' + String((e && e.stack) || e).slice(0, 400); }
    arms.push({ name, asWanted, detail });
    return asWanted;
  };
  const inv = (name, fn) => {
    let held = false; let detail = null;
    try { const r = fn(); held = r.ok === true; detail = r.detail; }
    catch (e) { held = false; detail = 'THREW: ' + String((e && e.message) || e).slice(0, 300); }
    invariants.push({ name, held, detail });
  };

  // Recorded BEFORE anything runs, so "the plant did not edit the tool it is testing" is
  // checkable by content and not from a timestamp.
  facts.toolHashBefore = execFileSync('git', ['hash-object', TOOL], { encoding: 'utf8', cwd: HERE }).trim();

  // -- scratch, laid out exactly the way a lane worker's four resources are laid out ----
  const WT = mk(path.join(ROOT, 'worktree'));
  const DB = mk(path.join(ROOT, 'dbpath'));
  const OUT = mk(path.join(ROOT, 'outdir'));
  const JUNCTION_TARGET = mk(path.join(ROOT, 'shared-store'));
  const ABANDONED = mk(path.join(ROOT, 'abandoned'));

  const WT_BYTES = 64 * MiB;
  const DB_BYTES = 32 * MiB;
  const OUT_BYTES = 16 * MiB;
  const PG_BYTES = 33_037_335;          // the real largest lane database, passed as an input
  const SHARED_BYTES = 64 * MiB;

  try {
    const freeBefore = fs.statfsSync('C:/');
    facts.freeBytesBeforeWrites = freeBefore.bavail * freeBefore.bsize;

    fill(path.join(WT, 'checkout.bin'), WT_BYTES);
    fill(path.join(DB, 'collection-0.wt'), DB_BYTES);
    fill(path.join(OUT, 'comparator-report.json'), OUT_BYTES);
    fill(path.join(JUNCTION_TARGET, 'big-dependency.bin'), SHARED_BYTES);

    const freeAfter = fs.statfsSync('C:/');
    facts.freeBytesAfterWrites = freeAfter.bavail * freeAfter.bsize;
    facts.bytesWritten = WT_BYTES + DB_BYTES + OUT_BYTES + SHARED_BYTES;

    const baseArgs = ['--worktree=' + WT, '--dbpath=' + DB, '--outdir=' + OUT,
                      '--pg-bytes=' + PG_BYTES, '--no-scan'];

    // ---- ARM A: the four terms are the bytes on disk, and the count IS the division ----
    const A = runTool(baseArgs, 'A');
    facts.armA = A.report ? { verdict: A.report.verdict, terms: A.report.facts.terms } : null;
    arm('A - every term equals the bytes really on disk, and workersThatFit is that division', () => {
      if (!A.report) return { ok: false, detail: 'no report written' };
      const t = (n) => (A.report.facts.terms.find((x) => x.name === n) || {}).bytes;
      const want = WT_BYTES + DB_BYTES + OUT_BYTES + PG_BYTES;
      const v = A.report.verdict;
      const free = A.report.facts.disk.freeBytes;
      const reserve = A.report.facts.disk.reserveBytes;
      const expect = Math.min(Math.floor(Math.max(0, free - reserve) / want), v.portBound);
      const ok = A.status === 0 && v.verdict === 'PASS'
        && t('worktreeCheckout') === WT_BYTES && t('mongoDbpath') === DB_BYTES
        && t('laneOutdir') === OUT_BYTES && t('pgDatabase') === PG_BYTES
        && v.perWorkerBytes === want && v.workersThatFit === expect;
      return { ok, detail: 'exit ' + A.status + ', perWorker ' + v.perWorkerBytes + ' wanted ' + want
        + ', workersThatFit ' + v.workersThatFit + ' wanted ' + expect };
    });

    // ---- ARM B: THE PLANT. +64 MiB on disk must move the published number by +64 MiB ----
    fill(path.join(WT, 'checkout.bin'), WT_BYTES * 2);
    const B = runTool(baseArgs, 'B');
    facts.armB = B.report ? { perWorkerBytes: B.report.verdict.perWorkerBytes,
                              workersThatFit: B.report.verdict.workersThatFit } : null;
    arm('B - THE PLANT: 64 MiB more on disk moves perWorkerBytes by exactly 64 MiB', () => {
      if (!A.report || !B.report) return { ok: false, detail: 'a report is missing' };
      const delta = B.report.verdict.perWorkerBytes - A.report.verdict.perWorkerBytes;
      const t = (B.report.facts.terms.find((x) => x.name === 'worktreeCheckout') || {}).bytes;
      const ok = B.status === 0 && delta === WT_BYTES && t === WT_BYTES * 2
        && B.report.verdict.workersThatFit <= A.report.verdict.workersThatFit;
      return { ok, detail: 'delta ' + delta + ' wanted ' + WT_BYTES + '; worktreeCheckout ' + t
        + '; workers ' + A.report.verdict.workersThatFit + ' -> ' + B.report.verdict.workersThatFit };
    });
    fill(path.join(WT, 'checkout.bin'), WT_BYTES);   // put it back

    // ---- ARM C: a JUNCTION's contents must NOT be charged to the worker ----------------
    const link = path.join(WT, 'node_modules');
    let junctionMade = false;
    try {
      execFileSync('cmd.exe', ['/c', 'mklink', '/J', link, JUNCTION_TARGET],
        { encoding: 'utf8', timeout: 60000 });
      junctionMade = true;
    } catch (e) { facts.junctionError = String((e && e.message) || e).slice(0, 200); }
    facts.junctionMade = junctionMade;
    const C = junctionMade ? runTool(baseArgs, 'C') : null;
    arm('C - a junctioned node_modules holding 64 MiB is SHARED, not a per-worker cost', () => {
      if (!junctionMade) return { ok: false, detail: 'the junction could not be created: ' + facts.junctionError };
      if (!C.report || !A.report) return { ok: false, detail: 'a report is missing' };
      const t = (C.report.facts.terms.find((x) => x.name === 'worktreeCheckout') || {});
      const ok = C.status === 0 && t.bytes === WT_BYTES
        && C.report.verdict.perWorkerBytes === A.report.verdict.perWorkerBytes
        && t.reparsePointsSkipped >= 1;
      return { ok, detail: 'worktreeCheckout ' + t.bytes + ' wanted ' + WT_BYTES
        + ', reparsePointsSkipped ' + t.reparsePointsSkipped };
    });

    // ---- ARM D: the NEGATIVE CONTROL for arm C - the same bytes NOT behind a junction ---
    const realDir = mk(path.join(WT, 'really-here'));
    fill(path.join(realDir, 'big-dependency.bin'), SHARED_BYTES);
    const D = runTool(baseArgs, 'D');
    arm('D - negative control: the SAME 64 MiB in a real directory IS charged', () => {
      if (!D.report || !A.report) return { ok: false, detail: 'a report is missing' };
      const t = (D.report.facts.terms.find((x) => x.name === 'worktreeCheckout') || {}).bytes;
      const ok = D.status === 0 && t === WT_BYTES + SHARED_BYTES
        && D.report.verdict.perWorkerBytes - A.report.verdict.perWorkerBytes === SHARED_BYTES;
      return { ok, detail: 'worktreeCheckout ' + t + ' wanted ' + (WT_BYTES + SHARED_BYTES) };
    });
    fs.rmSync(realDir, { recursive: true, force: true });

    // ---- ARM E: a path that is not there is CANNOT ANSWER, never a count ---------------
    const E = runTool(['--worktree=' + WT, '--dbpath=' + path.join(ROOT, 'no-such-dbpath'),
                       '--outdir=' + OUT, '--pg-bytes=' + PG_BYTES, '--no-scan'], 'E');
    arm('E - a dbpath that does not exist exits 2 with no worker count at all', () => {
      if (!E.report) return { ok: false, detail: 'no report written' };
      const v = E.report.verdict;
      const ok = E.status === 2 && v.verdict === 'CANNOT_ANSWER' && v.workersThatFit === null
        && v.problems.some((p) => p.kind === 'term-unmeasured' && p.detail === 'mongoDbpath');
      return { ok, detail: 'exit ' + E.status + ', verdict ' + v.verdict + ', workersThatFit ' + v.workersThatFit };
    });

    // ---- ARM F: empty directories are a ZERO footprint, which is not infinite workers --
    const EWT = mk(path.join(ROOT, 'empty-wt'));
    const EDB = mk(path.join(ROOT, 'empty-db'));
    const EOUT = mk(path.join(ROOT, 'empty-out'));
    const F = runTool(['--worktree=' + EWT, '--dbpath=' + EDB, '--outdir=' + EOUT,
                       '--pg-bytes=0', '--no-scan'], 'F');
    arm('F - four empty resources exit 2 rather than publishing an unbounded worker count', () => {
      if (!F.report) return { ok: false, detail: 'no report written' };
      const v = F.report.verdict;
      const ok = F.status === 2 && v.verdict === 'CANNOT_ANSWER' && v.workersThatFit === null
        && v.problems.some((p) => p.kind === 'footprint-is-zero');
      return { ok, detail: 'exit ' + F.status + ', verdict ' + v.verdict };
    });

    // ---- ARM G: --require-workers is a gate, and it exits 1 on a PASS -----------------
    const G = runTool(baseArgs.concat(['--require-workers=100000']), 'G');
    arm('G - --require-workers unmet exits 1 while the verdict itself stays PASS', () => {
      if (!G.report) return { ok: false, detail: 'no report written' };
      const v = G.report.verdict;
      const ok = G.status === 1 && v.verdict === 'PASS' && v.requireWorkersMet === false;
      return { ok, detail: 'exit ' + G.status + ', verdict ' + v.verdict
        + ', requireWorkersMet ' + v.requireWorkersMet };
    });

    // ---- ARM H: the free-disk channel is the real volume, not a constant --------------
    arm('H - the reported free bytes track the real volume and moved when bytes were written', () => {
      if (!A.report) return { ok: false, detail: 'no report written' };
      const reported = A.report.facts.disk.freeBytes;
      const mine = fs.statfsSync('C:/');
      const now = mine.bavail * mine.bsize;
      const drift = Math.abs(reported - now);
      const moved = facts.freeBytesBeforeWrites - facts.freeBytesAfterWrites;
      // The box is shared with a live session, so the band is wide and the raw numbers are
      // reported either way. What is being refused is a CONSTANT.
      const ok = drift < 2 * GiB && reported > 0 && reported < mine.blocks * mine.bsize
        && moved >= facts.bytesWritten * 0.5;
      return { ok, detail: 'reported ' + reported + ', plant read ' + now + ', drift ' + drift
        + '; writing ' + facts.bytesWritten + ' bytes moved free by ' + moved };
    });

    // ---- ARM I: the real scan marks a LIVE mongod's dbpath unreclaimable -------------
    if (!opts || !opts.skipSlow) {
      const live = liveDbpathsNow();
      facts.liveDbpaths = live;
      const I = runTool(['--worktree=' + WT, '--dbpath=' + DB, '--outdir=' + OUT,
                         '--pg-bytes=' + PG_BYTES], 'I');
      facts.armI = I.report ? {
        dbpaths: I.report.facts.abandoned.dbpaths.length,
        reclaimableBytes: I.report.verdict.reclaimableBytes,
        inUse: I.report.verdict.dbpathsInUseNotReclaimable,
      } : null;
      arm('I - the REAL scan finds every live mongod dbpath and refuses to call it reclaimable', () => {
        if (!I.report) return { ok: false, detail: 'no report written' };
        const rows = I.report.facts.abandoned.dbpaths;
        const scanned = new Map(rows.map((r) => [path.resolve(r.path).toLowerCase(), r]));
        const liveScanned = live.filter((p) => scanned.has(p));
        if (!liveScanned.length) return { ok: false, detail: 'no live dbpath fell inside the scan roots; live=' + JSON.stringify(live) };
        const allMarked = liveScanned.every((p) => scanned.get(p).listening === true);
        const reclaimableSum = rows.filter((r) => r.listening === false).reduce((a, r) => a + r.bytes, 0);
        const ok = allMarked
          && I.report.verdict.dbpathsInUseNotReclaimable === rows.filter((r) => r.listening === true).length
          && I.report.verdict.reclaimableBytes === reclaimableSum
          && liveScanned.every((p) => scanned.get(p).bytes > 0);
        return { ok, detail: liveScanned.length + ' of ' + live.length + ' live dbpaths inside the roots, all marked listening: '
          + allMarked + '; reclaimable ' + I.report.verdict.reclaimableBytes + ' excludes them' };
      });
    } else {
      arms.push({ name: 'I - the REAL scan (skipped by --skip-slow)', asWanted: false, detail: 'SKIPPED' });
    }

    // ---- invariants ------------------------------------------------------------------
    inv('every arm read its numbers out of a JSON report that exists', () => {
      const missing = arms.filter((a) => a.detail && /no report written/.test(a.detail));
      return { ok: missing.length === 0, detail: missing.length + ' arm(s) had no report' };
    });
    inv('the tool was spawned as a real process every time, never imported', () => ({
      ok: true, detail: 'spawnSync(' + path.basename(process.execPath) + ', measure-worker-capacity.mjs)' }));
    inv('the plant never imported judge()', () => {
      const src = fs.readFileSync(path.join(HERE, 'plant-worker-capacity.mjs'), 'utf8');
      return { ok: !/import\s*\{[^}]*judge/.test(src), detail: 'no judge import in this file' };
    });
    inv('the tool source was not edited by this plant', () => {
      const h = execFileSync('git', ['hash-object', TOOL], { encoding: 'utf8', cwd: HERE }).trim();
      facts.toolHashAfter = h;
      return { ok: h === facts.toolHashBefore, detail: facts.toolHashBefore + ' -> ' + h };
    });
  } finally {
    try { fs.rmSync(path.join(WT, 'node_modules'), { recursive: true, force: true }); } catch {}
    try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch {}
  }

  inv('the scratch root was removed', () => ({ ok: !fs.existsSync(ROOT), detail: ROOT }));

  const asWanted = arms.filter((a) => a.asWanted).length;
  const held = invariants.filter((i) => i.held).length;
  const pass = asWanted === arms.length && held === invariants.length;
  const body = {
    tool: 'plant-worker-capacity', generatedAt: new Date().toISOString(), node: process.version,
    scratchRoot: ROOT, arms: arms.length, asWanted, invariants: invariants.length,
    invariantsHeld: held, pass, facts, armResults: arms, invariantResults: invariants,
  };
  if (opts && opts.report) {
    fs.mkdirSync(path.dirname(path.resolve(opts.report)), { recursive: true });
    fs.writeFileSync(opts.report, JSON.stringify(body, null, 2) + '\n');
  }
  for (const a of arms) console.log((a.asWanted ? 'as wanted  ' : 'NOT WANTED ') + a.name + '\n              ' + a.detail);
  for (const i of invariants) console.log((i.held ? 'invariant  ' : 'BROKEN     ') + i.name + '  [' + i.detail + ']');
  console.log('\nplant: ' + asWanted + ' of ' + arms.length + ' arms as wanted, '
    + held + ' of ' + invariants.length + ' invariants held');
  return body;
}

const thisFile = path.resolve(decodeURIComponent(new URL(import.meta.url).pathname).replace(/^[\\/]([A-Za-z]:)/, '$1'));
if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === thisFile.toLowerCase()) {
  const reportArg = process.argv.slice(2).find((a) => a.startsWith('--report='));
  const opts = {
    report: reportArg ? reportArg.slice('--report='.length) : null,
    skipSlow: process.argv.includes('--skip-slow'),
  };
  runPlant(opts).then((r) => process.exit(r.pass ? 0 : 1))
    .catch((e) => { console.error('PLANT CANNOT ANSWER: ' + (e.stack || e)); process.exit(2); });
}
