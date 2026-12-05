#!/usr/bin/env node
/*
 * M2 (m2-core-admin) — TAKE THIS LANE'S OWN COPY OF THE SOURCE, so the lane owns its source too.
 *
 * Q5's rule, applied to databases: a worker owns its own. This lane is given its own mongod (port
 * 27201, its own --dbpath) and the shared mongod on 27017 is not to be written to or stopped. So
 * the source database the fixture loads FROM is this lane's own copy, taken once, by an exact
 * document copy with `_id`s preserved:
 *
 *   READ  mongodb://127.0.0.1:27017/<source>      one find() per collection, and nothing else
 *   WRITE mongodb://127.0.0.1:27201/<target>      this lane's own mongod, its own dbpath
 *
 * The copy is asserted to have landed by a count read back from the TARGET for every collection,
 * and a mismatch exits non-zero: a lane whose source is not the source it says it is would make
 * every comparison below it meaningless.
 *
 *   node scripts/m2/copy-source-collections.mjs Collection [Collection ...]
 *
 * Environment: M2_SOURCE_MONGO_URI/_DB (read), M2_LANE_MONGO_URI/_SRC_DB (write).
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MongoClient } = require('mongodb');

const SRC_URI = process.env.M2_SOURCE_MONGO_URI || 'mongodb://127.0.0.1:27017';
const SRC_DB = process.env.M2_SOURCE_MONGO_DB || 'sukaan_b23_test';
const LANE_URI = process.env.M2_LANE_MONGO_URI || 'mongodb://127.0.0.1:27201';
const LANE_DB = process.env.M2_LANE_MONGO_SRC_DB || 'm2_core_admin_src';

const collections = process.argv.slice(2);
if (!collections.length) {
  console.error('COPY-SOURCE: no collections named; this would report success having copied nothing');
  process.exit(2);
}
if (SRC_URI === LANE_URI && SRC_DB === LANE_DB) {
  console.error('COPY-SOURCE: source and target are the same database; refusing');
  process.exit(2);
}

const src = new MongoClient(SRC_URI);
const lane = new MongoClient(LANE_URI);
await src.connect();
await lane.connect();
let bad = 0;
try {
  const from = src.db(SRC_DB);
  const to = lane.db(LANE_DB);
  console.log(`# read ${SRC_URI}/${SRC_DB} -> write ${LANE_URI}/${LANE_DB}`);
  for (const name of collections) {
    const docs = await from.collection(name).find({}).toArray();
    await to.collection(name).deleteMany({});
    if (docs.length) await to.collection(name).insertMany(docs);
    const readBack = await to.collection(name).countDocuments();
    const ok = readBack === docs.length;
    if (!ok) bad += 1;
    console.log(`${name}|read=${docs.length}|wroteAndReadBack=${readBack}|${ok ? 'landed' : 'DID NOT LAND'}`);
  }
} finally {
  await src.close();
  await lane.close();
}
if (bad) {
  console.error(`COPY-SOURCE: ${bad} collection(s) did not land`);
  process.exit(1);
}
console.log('# every collection landed, asserted by a count read back from the target.');

/*
 * TICKET 78's FIXTURE-STATE GATE LIVES HERE, and the reason it moved here is a measurement.
 *
 * The owner ruled (5 Dec) that the normalised fixture must be a GATE rather than a memory. It was
 * first wired into retake-port66-lane.sh's `source` step - and that covered SEVEN of the twenty
 * lane drivers. The other thirteen (associations, auth-audit, core-admin, global-platform,
 * inventory, leases, m1c, maintenance-suppliers, messaging-webhooks, owner-tenant-financials,
 * settings, tenancy-people, utility-billing) each copy the source THEMSELVES, so each could forget
 * it - including the suppliers lane, whose three routes Phase 1 was waiting on. "A lane cannot
 * forget it" is only true if the gate is on the thing lanes pass through, and that is THIS
 * SCRIPT: it is how a lane copy comes into existence.
 *
 * 22 OF THE 23 DRIVERS, NOT ALL OF THEM, and PR #67's round-2 review is what made that precise.
 * scripts/m2/retake-core-manager.sh is its own body and migrate-core-manager.mjs reads
 * M2_SOURCE_MONGO_* DIRECTLY, so it never comes through here. That driver now calls
 * gate-fixture-normalised.mjs itself, against the source it is about to read, before its `migrate`
 * step - so ticket 69's M2_CM_SOURCE_MONGO_DB override, a planted lane-local copy, is gated too.
 * Both claims are true where they are written, and neither of them says "every".
 *
 * So the copy refuses to hand back a RAGGED copy. The judge is the same shelled audit the backfill
 * acts on, so the two cannot disagree about what "normalised" means.
 *
 * ONE EXEMPTION, NAMED AND NOT A DEFAULT: M2_ALLOW_RAGGED_SOURCE=yes, for the proofs that have to
 * build a ragged copy on purpose - ticket 78's round trip, its gate proof, and its control arms.
 * The check still RUNS and still prints what it found; only the refusal is withheld.
 */
{
  const { spawnSync } = require('node:child_process');
  // `__dirname` does not exist in an ES module; resolve against this file's own URL.
  const gate = require('node:url').fileURLToPath(new URL('./gate-fixture-normalised.mjs', import.meta.url));
  const ran = spawnSync(process.execPath, [gate, LANE_URI, LANE_DB], { encoding: 'utf8' });
  const allowed = process.env.M2_ALLOW_RAGGED_SOURCE === 'yes';
  const tail = String(ran.stderr || '').trim().split(String.fromCharCode(10)).slice(0, 10).join(String.fromCharCode(10));
  if (ran.error || ran.status === 2) {
    console.error(`COPY-SOURCE: the fixture-state gate could not answer (exit ${ran.status}).` + String.fromCharCode(10) + tail);
    process.exit(2);
  }
  if (ran.status !== 0) {
    console.error(`COPY-SOURCE: ${allowed ? 'the copy is RAGGED, and M2_ALLOW_RAGGED_SOURCE=yes says that is intended' : 'THIS COPY IS NOT NORMALISED'}` + String.fromCharCode(10) + tail);
    if (!allowed) {
      console.error(
        'COPY-SOURCE REFUSES to hand back a ragged copy. In it a missing field and an explicit null are not the same thing, ' +
        "so a `{ field: null }` filter answers differently on the two engines and every declaration below this lane - which " +
        'assumes the normalised world - cannot be read. Run the ticket-78 backfill on the source ' +
        '(scripts/m2/backfill-optional-nulls.mjs, reversible by its journal) and take the copy again. ' +
        'If a RAGGED copy is what you meant, say so: M2_ALLOW_RAGGED_SOURCE=yes.',
      );
      process.exit(1);
    }
  } else {
    console.log('# the copy is NORMALISED: no measured optional scalar is missing from any document (gate-fixture-normalised.mjs, exit 0).');
  }
}
