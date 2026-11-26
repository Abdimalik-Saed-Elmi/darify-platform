#!/usr/bin/env node
// M2 step 3 - HOW MANY WORKERS DOES THIS MACHINE HOLD, measured.
//
// The owner's 14:30 brief: "One mongod, one Postgres database and one named worktree per worker.
// That is what sets how many run at once - ports and disks, not thinking. MEASURE how many the
// machine holds and use that number."
//
// Three cycle pages have reported "free disk is falling" and flagged it without a number for what
// one worker COSTS, so "the machine is short of disk" was never a measurement - it was a worry.
// This script measures the cost of one worker from the four real resources a lane worker creates,
// and divides.
//
// THE VERDICT IS THIS PROCESS'S EXIT CODE:
//   0  PASS          - every term was measured and at least one worker fits
//   1  FAIL          - every term was measured and NOT ONE worker fits (or --require-workers unmet)
//   2  CANNOT ANSWER - a term is missing, nonsense, or would make the division meaningless.
//                      NEVER a verdict.
//
// Every number in the report comes from the filesystem, `docker exec psql` or a port probe.
// `judge()` is pure: it is handed facts and returns a verdict, and --prove puts synthetic
// fact-sets through THE SAME judge() the real run uses.
//
// AND the lesson of 02:18 is wired in: a gate proved only through its pure judge is proved only
// where it is pure. `--plant` runs THIS PROCESS against scratch directories whose byte sizes the
// plant controls, so collect() is on the side of the claim too.
//
// Usage:
//   node measure-worker-capacity.mjs [--report=<path>] [--require-workers=N] [--reserve-bytes=N]
//   node measure-worker-capacity.mjs --prove [--report=<path>]
//   node measure-worker-capacity.mjs --worktree=<dir> --dbpath=<dir> --outdir=<dir> --pg-bytes=<n>
//     (the paths are inputs the plant names; the VALUES are still measured off the filesystem)

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createConnection } from 'node:net';

// ---------------------------------------------------------------- the pure judge

export const TERM_NAMES = ['worktreeCheckout', 'mongoDbpath', 'laneOutdir', 'pgDatabase'];

const GiB = 1024 ** 3;

/**
 * Pure. facts -> verdict. No filesystem, no network, no child process, no clock.
 */
export function judge(facts) {
  const problems = [];
  const cannot = (kind, detail) => { problems.push({ kind, detail, fatal: true }); };

  // -- the terms -----------------------------------------------------------
  const terms = Array.isArray(facts && facts.terms) ? facts.terms : null;
  if (!terms) cannot('terms-missing', 'facts.terms is not an array');

  const seen = new Set();
  let perWorkerBytes = 0;
  if (terms) {
    for (const t of terms) {
      if (!t || typeof t.name !== 'string') { cannot('term-unnamed', JSON.stringify(t)); continue; }
      if (seen.has(t.name)) { cannot('term-duplicated', t.name); continue; }
      seen.add(t.name);
      if (t.bytes === null || t.bytes === undefined) { cannot('term-unmeasured', t.name); continue; }
      if (typeof t.bytes !== 'number' || !Number.isFinite(t.bytes) || t.bytes < 0) {
        cannot('term-not-a-size', t.name + '=' + JSON.stringify(t.bytes)); continue;
      }
      if (t.measuredFrom === undefined || t.measuredFrom === null || t.measuredFrom === '') {
        cannot('term-has-no-source', t.name); continue;
      }
      perWorkerBytes += t.bytes;
    }
    for (const want of TERM_NAMES) if (!seen.has(want)) cannot('term-absent', want);
  }

  // A footprint of zero divides into an unbounded number of workers. That is not an answer.
  if (problems.length === 0 && perWorkerBytes <= 0) {
    cannot('footprint-is-zero', 'the four terms summed to 0 bytes, so the division is meaningless');
  }

  // -- the disk ------------------------------------------------------------
  const free = facts && facts.disk ? facts.disk.freeBytes : undefined;
  const reserve = facts && facts.disk ? facts.disk.reserveBytes : undefined;
  if (typeof free !== 'number' || !Number.isFinite(free) || free < 0) {
    cannot('free-bytes-not-measured', JSON.stringify(free));
  }
  if (typeof reserve !== 'number' || !Number.isFinite(reserve) || reserve < 0) {
    cannot('reserve-bytes-not-declared', JSON.stringify(reserve));
  }

  // -- the ports -----------------------------------------------------------
  const portsFree = facts && facts.ports ? facts.ports.free : undefined;
  if (typeof portsFree !== 'number' || !Number.isFinite(portsFree) || portsFree < 0) {
    cannot('ports-not-probed', JSON.stringify(portsFree));
  }

  if (problems.some((p) => p.fatal)) {
    return {
      verdict: 'CANNOT_ANSWER', exitCode: 2, perWorkerBytes: null,
      workersThatFit: null, diskBound: null, portBound: null, bound: null,
      reclaimableBytes: null, reclaimableDbpaths: null, dbpathsInUseNotReclaimable: null,
      workersAfterReclaim: null,
      requireWorkers: (facts && facts.requireWorkers) ?? null, requireWorkersMet: null,
      problems,
    };
  }

  const spendable = Math.max(0, free - reserve);
  const diskBound = Math.floor(spendable / perWorkerBytes);
  const portBound = portsFree;
  const workersThatFit = Math.min(diskBound, portBound);
  const bound = diskBound <= portBound ? 'disk' : 'ports';

  // Reclaimable is REPORTED and never credited to workersThatFit: nothing has been deleted.
  // A dbpath with a live mongod on it is in use and is not reclaimable at any price; a dbpath
  // whose liveness could not be established is not counted either.
  const abandoned = Array.isArray(facts.abandoned && facts.abandoned.dbpaths) ? facts.abandoned.dbpaths : [];
  const inUse = abandoned.filter((d) => d && d.listening === true);
  const reclaimable = abandoned.filter((d) => d && d.listening === false
    && typeof d.bytes === 'number' && Number.isFinite(d.bytes) && d.bytes >= 0);
  const reclaimableBytes = reclaimable.reduce((a, d) => a + d.bytes, 0);
  const workersAfterReclaim = Math.min(
    Math.floor(Math.max(0, free + reclaimableBytes - reserve) / perWorkerBytes),
    portBound,
  );

  const requireWorkers = facts.requireWorkers ?? null;
  const requireWorkersMet = requireWorkers === null ? null : workersThatFit >= requireWorkers;

  const verdict = workersThatFit >= 1 ? 'PASS' : 'FAIL';
  let exitCode = verdict === 'PASS' ? 0 : 1;
  if (requireWorkersMet === false) exitCode = 1;

  return {
    verdict, exitCode, perWorkerBytes, workersThatFit, diskBound, portBound, bound,
    reclaimableBytes, reclaimableDbpaths: reclaimable.length,
    dbpathsInUseNotReclaimable: inUse.length, workersAfterReclaim,
    requireWorkers, requireWorkersMet, problems,
  };
}

// ---------------------------------------------------------------- collect()

/**
 * Read-only recursive byte count. NEVER follows a reparse point: the lane worktrees junction
 * apps/api/node_modules at C:/dev/darify-platform/apps/api/node_modules, so node_modules is a
 * SHARED store and not a per-worker cost - following the junction would charge one store to
 * every worker.
 */
export function dirBytes(dir) {
  let total = 0;
  let files = 0;
  let links = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      let st;
      try { st = fs.lstatSync(p); } catch { continue; }
      if (st.isSymbolicLink()) { links++; continue; }
      if (st.isDirectory()) {
        // A Windows junction is a directory carrying a reparse point. lstat reports it as a
        // directory, so ask for a link target explicitly.
        let isReparse = false;
        try { fs.readlinkSync(p); isReparse = true; } catch { isReparse = false; }
        if (isReparse) { links++; continue; }
        stack.push(p);
      } else if (st.isFile()) {
        total += st.size;
        files++;
      }
    }
  }
  return { bytes: total, files, reparsePointsSkipped: links };
}

function sizeOf(label, dir) {
  if (!dir) return { name: label, bytes: null, measuredFrom: null, note: 'no path given' };
  if (!fs.existsSync(dir)) return { name: label, bytes: null, measuredFrom: dir, note: 'path does not exist' };
  const m = dirBytes(dir);
  return { name: label, bytes: m.bytes, measuredFrom: dir, files: m.files,
           reparsePointsSkipped: m.reparsePointsSkipped };
}

function portFree(port) {
  return new Promise((resolve) => {
    const s = createConnection({ host: '127.0.0.1', port });
    let settled = false;
    const done = (free) => { if (settled) return; settled = true; try { s.destroy(); } catch {} resolve(free); };
    s.setTimeout(400);
    s.on('connect', () => done(false));     // somebody is listening
    s.on('timeout', () => done(true));
    s.on('error', () => done(true));
  });
}

async function probePorts(lo, hi) {
  const checks = [];
  for (let p = lo; p <= hi; p++) checks.push(portFree(p).then((f) => ({ port: p, free: f })));
  const rows = await Promise.all(checks);
  return {
    range: [lo, hi], probed: rows.length,
    free: rows.filter((r) => r.free).length,
    taken: rows.filter((r) => !r.free).map((r) => r.port),
  };
}

function pgDatabaseBytes(container) {
  const sql = "select datname, pg_database_size(datname) from pg_database where datname like 'm2%' order by 2 desc;";
  try {
    const out = execFileSync('docker', ['exec', container, 'psql', '-U', 'sukaan', '-d', 'postgres',
      '-t', '-A', '-F', '|', '-c', sql], { encoding: 'utf8', timeout: 60000 });
    const rows = out.split(/\r?\n/).filter(Boolean).map((l) => {
      const parts = l.split('|');
      return { datname: parts[0], bytes: Number(parts[1]) };
    }).filter((r) => r.datname && Number.isFinite(r.bytes));
    if (!rows.length) return { bytes: null, measuredFrom: container + ':pg_database', note: 'no m2* database found' };
    // The LARGEST existing lane database, because a new worker should be budgeted at the worst
    // case already observed and not at the average.
    return { bytes: rows[0].bytes, measuredFrom: container + ':' + rows[0].datname, all: rows };
  } catch (e) {
    return { bytes: null, measuredFrom: container + ':pg_database', note: String((e && e.message) || e).slice(0, 240) };
  }
}

/** The dbpaths a LIVE mongod is pointed at, read from the process table, not guessed from names. */
function liveDbpaths() {
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_Process -Filter "Name=\'mongod.exe\'" | ForEach-Object { $_.CommandLine }'],
      { encoding: 'utf8', timeout: 60000 });
    const found = [];
    for (const line of out.split(/\r?\n/)) {
      const m = line.match(/--dbpath\s+("[^"]+"|\S+)/);
      if (m) found.push(path.resolve(m[1].replace(/^"|"$/g, '')).toLowerCase());
    }
    return found;
  } catch { return null; }
}

async function collect(opts) {
  const s = fs.statfsSync('C:/');
  const disk = {
    drive: 'C:', freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize,
    reserveBytes: opts.reserveBytes,
    reserveReason: 'left unspent so a lane run that grows its dbpath mid-run cannot fill the volume',
  };

  const terms = [
    sizeOf('worktreeCheckout', opts.worktree),
    sizeOf('mongoDbpath', opts.dbpath),
    sizeOf('laneOutdir', opts.outdir),
  ];
  if (opts.pgBytes !== null) {
    terms.push({ name: 'pgDatabase', bytes: opts.pgBytes, measuredFrom: 'given on the command line' });
  } else {
    const pg = pgDatabaseBytes(opts.pgContainer);
    terms.push({ name: 'pgDatabase', bytes: pg.bytes, measuredFrom: pg.measuredFrom,
                 note: pg.note, all: pg.all });
  }

  const ports = await probePorts(opts.portLo, opts.portHi);

  const live = liveDbpaths();
  const abandoned = { dbpaths: [], totalBytes: 0, liveMongodDbpaths: live, scanned: Boolean(opts.scanAbandoned) };
  if (opts.scanAbandoned) {
    const roots = [];
    for (const base of opts.abandonedRoots) {
      let entries = [];
      try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch { continue; }
      for (const e of entries) {
        if (!e.isDirectory()) continue;
        if (!/^\.mongo-/.test(e.name) && !/-mongo$/.test(e.name)) continue;
        roots.push(path.join(base, e.name));
      }
    }
    for (const r of roots) {
      const key = path.resolve(r).toLowerCase();
      const listening = live === null ? null : live.includes(key);
      const m = dirBytes(r);
      abandoned.dbpaths.push({ path: r, bytes: m.bytes, files: m.files, listening });
      abandoned.totalBytes += m.bytes;
    }
  }

  return { disk, terms, ports, abandoned, requireWorkers: opts.requireWorkers };
}

// ---------------------------------------------------------------- --prove

export function proveArms() {
  const T = (name, bytes, from) => ({ name, bytes, measuredFrom: from === undefined ? 'synthetic' : from });
  const four = (a, b, c, d) => [T('worktreeCheckout', a), T('mongoDbpath', b), T('laneOutdir', c), T('pgDatabase', d)];
  const base = (terms, free, extra) => Object.assign({
    disk: { freeBytes: free, reserveBytes: 1 * GiB }, terms,
    ports: { free: 50 }, abandoned: { dbpaths: [] }, requireWorkers: null,
  }, extra || {});

  return [
    { name: 'all four measured and plenty of disk -> PASS, and the count IS the division',
      facts: base(four(200e6, 250e6, 50e6, 33e6), 10 * GiB),
      want: (v) => v.verdict === 'PASS' && v.exitCode === 0 && v.perWorkerBytes === 533e6
        && v.workersThatFit === Math.floor((10 * GiB - GiB) / 533e6) && v.bound === 'disk' },

    { name: 'a term that was never measured is CANNOT ANSWER, never a count',
      facts: base([T('worktreeCheckout', 200e6), T('mongoDbpath', null), T('laneOutdir', 50e6), T('pgDatabase', 33e6)], 10 * GiB),
      want: (v) => v.verdict === 'CANNOT_ANSWER' && v.exitCode === 2 && v.workersThatFit === null
        && v.problems.some((p) => p.kind === 'term-unmeasured' && p.detail === 'mongoDbpath') },

    { name: 'not one worker fits -> FAIL exit 1, and 0 is still an ANSWER rather than CANNOT',
      facts: base(four(200e6, 250e6, 50e6, 33e6), 1.2 * GiB),
      want: (v) => v.verdict === 'FAIL' && v.exitCode === 1 && v.workersThatFit === 0 },

    { name: 'exactly one worker fits -> PASS with 1',
      facts: base(four(200e6, 250e6, 50e6, 33e6), 1 * GiB + 600e6),
      want: (v) => v.verdict === 'PASS' && v.workersThatFit === 1 },

    { name: 'a zero footprint is CANNOT ANSWER, NOT an unbounded worker count',
      facts: base(four(0, 0, 0, 0), 10 * GiB),
      want: (v) => v.verdict === 'CANNOT_ANSWER' && v.exitCode === 2
        && v.problems.some((p) => p.kind === 'footprint-is-zero') },

    { name: 'ports, not disk, can be the bound - and then the count is the ports',
      facts: base(four(200e6, 250e6, 50e6, 33e6), 100 * GiB, { ports: { free: 3 } }),
      want: (v) => v.verdict === 'PASS' && v.workersThatFit === 3 && v.bound === 'ports' },

    { name: 'a term with no source path is CANNOT ANSWER - a size with no provenance is a typed number',
      facts: base([T('worktreeCheckout', 200e6), T('mongoDbpath', 250e6), T('laneOutdir', 50e6), T('pgDatabase', 33e6, '')], 10 * GiB),
      want: (v) => v.verdict === 'CANNOT_ANSWER' && v.problems.some((p) => p.kind === 'term-has-no-source') },

    { name: 'reclaimable disk is REPORTED and never credited to the count - nothing has been deleted',
      facts: base(four(200e6, 250e6, 50e6, 33e6), 1.2 * GiB,
        { abandoned: { dbpaths: [{ path: 'a', bytes: 5 * GiB, listening: false }] } }),
      want: (v) => v.workersThatFit === 0 && v.verdict === 'FAIL' && v.exitCode === 1
        && v.reclaimableBytes === 5 * GiB && v.workersAfterReclaim > 0 },

    { name: 'a dbpath WITH A LIVE MONGOD on it is not reclaimable at any price',
      facts: base(four(200e6, 250e6, 50e6, 33e6), 1.2 * GiB,
        { abandoned: { dbpaths: [{ path: 'live', bytes: 4 * GiB, listening: true },
                                 { path: 'dead', bytes: 1 * GiB, listening: false }] } }),
      want: (v) => v.reclaimableBytes === 1 * GiB && v.dbpathsInUseNotReclaimable === 1
        && v.reclaimableDbpaths === 1 },

    { name: 'a dbpath whose liveness could NOT be established is not counted as reclaimable',
      facts: base(four(200e6, 250e6, 50e6, 33e6), 1.2 * GiB,
        { abandoned: { dbpaths: [{ path: 'unknown', bytes: 9 * GiB, listening: null }] } }),
      want: (v) => v.reclaimableBytes === 0 && v.reclaimableDbpaths === 0
        && v.dbpathsInUseNotReclaimable === 0 },

    { name: 'one term named twice would double the footprint, so it is CANNOT ANSWER',
      facts: base([T('worktreeCheckout', 200e6), T('worktreeCheckout', 200e6), T('mongoDbpath', 250e6),
                   T('laneOutdir', 50e6), T('pgDatabase', 33e6)], 10 * GiB),
      want: (v) => v.verdict === 'CANNOT_ANSWER' && v.problems.some((p) => p.kind === 'term-duplicated') },

    { name: 'a missing fourth term is named BY NAME rather than silently summed over',
      facts: base([T('worktreeCheckout', 200e6), T('mongoDbpath', 250e6), T('laneOutdir', 50e6)], 10 * GiB),
      want: (v) => v.verdict === 'CANNOT_ANSWER'
        && v.problems.some((p) => p.kind === 'term-absent' && p.detail === 'pgDatabase') },

    { name: 'unprobed ports are CANNOT ANSWER - an unknown port count is not "plenty"',
      facts: base(four(200e6, 250e6, 50e6, 33e6), 10 * GiB, { ports: { free: null } }),
      want: (v) => v.verdict === 'CANNOT_ANSWER' && v.problems.some((p) => p.kind === 'ports-not-probed') },

    { name: 'free bytes that are nonsense are refused rather than divided',
      facts: base(four(200e6, 250e6, 50e6, 33e6), -1),
      want: (v) => v.verdict === 'CANNOT_ANSWER' && v.problems.some((p) => p.kind === 'free-bytes-not-measured') },

    { name: '--require-workers unmet exits 1 WHILE the verdict stays PASS - two separate fields',
      facts: base(four(200e6, 250e6, 50e6, 33e6), 5 * GiB, { requireWorkers: 20 }),
      want: (v) => v.verdict === 'PASS' && v.requireWorkersMet === false && v.exitCode === 1 },

    { name: '--require-workers met leaves exit 0',
      facts: base(four(200e6, 250e6, 50e6, 33e6), 5 * GiB, { requireWorkers: 3 }),
      want: (v) => v.verdict === 'PASS' && v.requireWorkersMet === true && v.exitCode === 0 },

    { name: 'a negative size is not a size',
      facts: base([T('worktreeCheckout', -5), T('mongoDbpath', 250e6), T('laneOutdir', 50e6), T('pgDatabase', 33e6)], 10 * GiB),
      want: (v) => v.verdict === 'CANNOT_ANSWER' && v.problems.some((p) => p.kind === 'term-not-a-size') },

    { name: 'an undeclared reserve is refused - an undeclared reserve is a budget nobody chose',
      facts: { disk: { freeBytes: 10 * GiB }, terms: four(200e6, 250e6, 50e6, 33e6),
               ports: { free: 50 }, abandoned: { dbpaths: [] } },
      want: (v) => v.verdict === 'CANNOT_ANSWER'
        && v.problems.some((p) => p.kind === 'reserve-bytes-not-declared') },
  ];
}

export function runProve() {
  const arms = proveArms();
  const results = arms.map((a) => {
    let v = null; let threw = null;
    try { v = judge(a.facts); } catch (e) { threw = String((e && e.message) || e); }
    let ok = false;
    if (threw === null) { try { ok = a.want(v) === true; } catch { ok = false; } }
    return { name: a.name, asWanted: ok, threw, verdict: v ? v.verdict : null,
             exitCode: v ? v.exitCode : null, workersThatFit: v ? v.workersThatFit : null };
  });
  const asWanted = results.filter((r) => r.asWanted).length;
  return { mode: 'prove', arms: results.length, asWanted, pass: asWanted === results.length, results };
}

// ---------------------------------------------------------------- main

function parse(argv) {
  const o = {
    report: null, prove: false, requireWorkers: null, reserveBytes: 1 * GiB,
    worktree: null, dbpath: null, outdir: null, pgBytes: null,
    pgContainer: 'sukaan-pg', portLo: 27300, portHi: 27349, scanAbandoned: true,
    abandonedRoots: ['C:/dev', 'C:/dev/sukaan-wt'],
  };
  for (const a of argv) {
    if (a === '--prove') o.prove = true;
    else if (a === '--no-scan') o.scanAbandoned = false;
    else if (a.startsWith('--report=')) o.report = a.slice('--report='.length);
    else if (a.startsWith('--require-workers=')) o.requireWorkers = Number(a.slice('--require-workers='.length));
    else if (a.startsWith('--reserve-bytes=')) o.reserveBytes = Number(a.slice('--reserve-bytes='.length));
    else if (a.startsWith('--worktree=')) o.worktree = a.slice('--worktree='.length);
    else if (a.startsWith('--dbpath=')) o.dbpath = a.slice('--dbpath='.length);
    else if (a.startsWith('--outdir=')) o.outdir = a.slice('--outdir='.length);
    else if (a.startsWith('--pg-bytes=')) o.pgBytes = Number(a.slice('--pg-bytes='.length));
    else if (a.startsWith('--pg-container=')) o.pgContainer = a.slice('--pg-container='.length);
    else if (a.startsWith('--ports=')) {
      const parts = a.slice('--ports='.length).split('-').map(Number);
      o.portLo = parts[0]; o.portHi = parts[1];
    }
  }
  return o;
}

function write(reportPath, body) {
  if (!reportPath) return;
  fs.mkdirSync(path.dirname(path.resolve(reportPath)), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(body, null, 2) + '\n');
}

const gib = (n) => (n === null || n === undefined ? 'n/a' : (n / GiB).toFixed(3) + ' GiB');
const mib = (n) => (n === null || n === undefined ? 'n/a' : (n / 1024 ** 2).toFixed(1) + ' MiB');

async function main() {
  const opts = parse(process.argv.slice(2));

  if (opts.prove) {
    const r = runProve();
    write(opts.report, Object.assign({ generatedAt: new Date().toISOString(), node: process.version }, r));
    for (const x of r.results) console.log((x.asWanted ? 'as wanted  ' : 'NOT WANTED ') + x.name);
    console.log('\n--prove: ' + r.asWanted + ' of ' + r.arms + ' as wanted');
    process.exit(r.pass ? 0 : 1);
  }

  const facts = await collect(opts);
  const v = judge(facts);
  write(opts.report, {
    tool: 'measure-worker-capacity', generatedAt: new Date().toISOString(),
    node: process.version, cwd: process.cwd(), inputs: opts, facts, verdict: v,
  });

  console.log('free on ' + facts.disk.drive + ': ' + gib(facts.disk.freeBytes) + ' of '
    + gib(facts.disk.totalBytes) + '   (reserve ' + gib(facts.disk.reserveBytes) + ')');
  for (const t of facts.terms) {
    console.log('  ' + t.name.padEnd(18) + mib(t.bytes).padStart(12) + '   ' + (t.measuredFrom || '-'));
  }
  console.log('  ' + 'PER WORKER'.padEnd(18) + mib(v.perWorkerBytes).padStart(12));
  console.log('ports ' + facts.ports.range[0] + '-' + facts.ports.range[1] + ': '
    + facts.ports.free + ' free of ' + facts.ports.probed);
  console.log('\nWORKERS THAT FIT: ' + v.workersThatFit + '   (disk allows ' + v.diskBound
    + ', ports allow ' + v.portBound + '; bound by ' + v.bound + ')');
  console.log('dbpaths on disk: ' + facts.abandoned.dbpaths.length + ' holding '
    + gib(facts.abandoned.totalBytes) + '; reclaimable ' + gib(v.reclaimableBytes) + ' over '
    + v.reclaimableDbpaths + ' of them (' + v.dbpathsInUseNotReclaimable + ' in use, not reclaimable)');
  console.log('if that were freed: ' + v.workersAfterReclaim + ' workers would fit. NOTHING HAS BEEN DELETED.');
  if (v.requireWorkers !== null) {
    console.log('--require-workers=' + v.requireWorkers + ': ' + (v.requireWorkersMet ? 'MET' : 'NOT MET'));
  }
  console.log('\nverdict: ' + v.verdict + ' (exit ' + v.exitCode + ')');
  for (const p of v.problems) console.log('  problem ' + p.kind + ': ' + p.detail);
  process.exit(v.exitCode);
}

const thisFile = path.resolve(decodeURIComponent(new URL(import.meta.url).pathname).replace(/^[\\/]([A-Za-z]:)/, '$1'));
const invokedAs = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (thisFile.toLowerCase() === invokedAs.toLowerCase()) {
  main().catch((e) => { console.error('CANNOT ANSWER: ' + (e.stack || e)); process.exit(2); });
}
