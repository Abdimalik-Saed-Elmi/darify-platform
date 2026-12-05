#!/usr/bin/env node
/*
 * TICKET 78 - THE EJSON BACKUP THE SHARED-FIXTURE RUN TAKES FIRST, and its restore.
 *
 * The ticket's criterion 4 asks for "an EJSON backup" before the backfill touches
 * `sukaan_b23_test`. This machine has no `mongodump` (only mongosh and the server are installed),
 * so the backup is taken by this script: one file per collection, canonical (relaxed=false)
 * Extended JSON, one document per line, documents ordered by `_id` so two dumps of the same data
 * are byte-identical.
 *
 * A BACKUP NOBODY HAS RESTORED IS NOT A BACKUP. `--restore` reads a dump back into a NAMED
 * database, and scripts/m2/sha256-collections.mjs over the original and the restored copy is what
 * says the round trip was faithful - canonical EJSON keeps the BSON type, which is the whole
 * reason a plain JSON dump would not do (`ObjectId` becomes `{}`, a `Date` becomes a string, a
 * `Decimal128` loses its exactness - and ticket 78 learned the ObjectId half of that the hard way
 * from its own journal).
 *
 *   node scripts/m2/ejson-backup-database.mjs --dump    <mongoUrl> <db> <dir>
 *   node scripts/m2/ejson-backup-database.mjs --restore <mongoUrl> <db> <dir>
 *
 * `--dump` only READS. `--restore` refuses a database that already holds a collection, so it can
 * never half-overwrite a live one, and it refuses port 27017 and `sukaan_b23_test` unless
 * SUKAAN_BACKFILL_ALLOW_SHARED=yes - the same positive refusal as the backfill, which is the shape
 * ticket 84 asks every plant for.
 *
 * Verdict is the exit code: 0 done, 1 an assertion failed, 2 could not answer.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { MongoClient } from "mongodb";
import { EJSON } from "bson";

const argv = process.argv.slice(2);
const DUMP = argv.includes("--dump"), RESTORE = argv.includes("--restore");
const [url, dbName, dir] = argv.filter((a) => !a.startsWith("--"));
if (!url || !dbName || !dir || DUMP === RESTORE) {
  console.error("usage: (--dump|--restore) <mongoUrl> <db> <dir>");
  process.exit(2);
}
if (RESTORE && process.env.SUKAAN_BACKFILL_ALLOW_SHARED !== "yes") {
  if (/(^|[^0-9])27017([^0-9]|$)/.test(url)) { console.error("RESTORE REFUSES: port 27017 is the shared mongod."); process.exit(2); }
  if (dbName === "sukaan_b23_test") { console.error("RESTORE REFUSES: sukaan_b23_test is the shared fixture."); process.exit(2); }
}

const safe = (n) => n.replace(/[^A-Za-z0-9_.-]/g, "_");
const client = new MongoClient(url);
try {
  await client.connect();
  const db = client.db(dbName);

  if (DUMP) {
    mkdirSync(dir, { recursive: true });
    const names = (await db.listCollections({ type: "collection" }, { nameOnly: true }).toArray())
      .map((c) => c.name).filter((n) => !n.startsWith("system.")).sort();
    const manifest = { verdict: "BACKUP TAKEN", db: dbName, takenAt: new Date().toISOString(), collections: {} };
    for (const name of names) {
      const docs = await db.collection(name).find({}).sort({ _id: 1 }).toArray();
      const lines = docs.map((d) => EJSON.stringify(d, { relaxed: false })).join("\n");
      writeFileSync(join(dir, `${safe(name)}.ejson`), docs.length ? lines + "\n" : "");
      /* THE INDEXES, because this backup is the safety net for a WRITE to the shared fixture and a
       * restore that hands back the rows without the unique indexes hands back a different
       * database. `_id_` is created by the server and is not replayed. */
      const indexes = (await db.collection(name).listIndexes().toArray()).filter((i) => i.name !== "_id_");
      manifest.collections[name] = { file: `${safe(name)}.ejson`, documents: docs.length, indexes };
    }
    /* A BACKUP OF NOTHING IS NOT A BACKUP, and it must not exit 0. This refusal was added
     * because the first run of prove-ejson-backup.sh did exactly that: its plant failed, the
     * dump wrote a manifest naming 0 collections, and the comparison of the dump against the
     * restore answered "BACKUP FAITHFUL: 0 collections, 0 differing" - a pass about a run that
     * never happened, produced by this ticket's own tooling. */
    if (!names.length) {
      console.error(`BACKUP REFUSES: ${dbName} names no collection, so "backed up" would be a claim about nothing.`);
      process.exit(1);
    }
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 1));
    console.error(`BACKUP TAKEN: ${names.length} collections of ${dbName} -> ${dir}`);
    process.exit(0);
  }

  /* RESTORE */
  const manifestPath = join(dir, "manifest.json");
  if (!existsSync(manifestPath)) { console.error(`RESTORE CANNOT ANSWER: no manifest.json in ${dir}`); process.exit(2); }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (manifest.verdict !== "BACKUP TAKEN") { console.error(`RESTORE CANNOT ANSWER: ${dir} is not a completed backup.`); process.exit(2); }
  const already = await db.listCollections({ type: "collection" }, { nameOnly: true }).toArray();
  if (already.filter((c) => !c.name.startsWith("system.")).length) {
    console.error(`RESTORE REFUSES: ${dbName} already holds ${already.length} collection(s). Restore into an empty database.`);
    process.exit(2);
  }
  if (!Object.keys(manifest.collections).length) { console.error(`RESTORE CANNOT ANSWER: ${dir} names no collection.`); process.exit(2); }
  let bad = 0, total = 0, emptied = 0, indexesMade = 0;
  for (const [name, info] of Object.entries(manifest.collections)) {
    const text = readFileSync(join(dir, info.file), "utf8");
    const docs = text.split("\n").filter(Boolean).map((l) => EJSON.parse(l, { relaxed: false }));
    if (docs.length !== info.documents) { console.error(`RESTORE FAIL ${name}: ${docs.length} documents in the file, manifest says ${info.documents}`); bad += 1; continue; }
    /* AN EMPTY COLLECTION HAS TO BE CREATED EXPLICITLY, and this line is here because the proof
     * caught its absence: `insertMany` of nothing creates nothing, so the first version of this
     * script restored 1 of the 2 collections it had dumped and prove-ejson-backup.sh answered
     * "BACKUP NOT FAITHFUL ... differing: [Empty]", exit 1. An empty collection is not nothing -
     * it can carry indexes, and a lane reading it gets "collection does not exist" instead of an
     * empty answer. (It is also why a lane copy taken by copy-source-collections.mjs reports an
     * empty source collection as `noCollection` rather than `emptyCollection` in the audit.) */
    await db.createCollection(name).catch(() => {});
    if (!docs.length) emptied += 1;
    if (docs.length) await db.collection(name).insertMany(docs);
    const readBack = await db.collection(name).countDocuments();
    if (readBack !== info.documents) { console.error(`RESTORE FAIL ${name}: read back ${readBack}, expected ${info.documents}`); bad += 1; }
    total += readBack;
    for (const spec of info.indexes ?? []) {
      const { v, key, name: iname, ...opts } = spec;
      try { await db.collection(name).createIndex(key, { name: iname, ...opts }); indexesMade += 1; }
      catch (e) { console.error(`RESTORE FAIL ${name}: index ${iname} did not replay: ${String(e.message || e).split(String.fromCharCode(10))[0]}`); bad += 1; }
    }
    const indexesBack = (await db.collection(name).listIndexes().toArray()).filter((i) => i.name !== "_id_").length;
    if (indexesBack !== (info.indexes ?? []).length) { console.error(`RESTORE FAIL ${name}: ${indexesBack} indexes present, manifest names ${(info.indexes ?? []).length}`); bad += 1; }
  }
  const unseen = readdirSync(dir).filter((f) => f.endsWith(".ejson") && !Object.values(manifest.collections).some((c) => c.file === f));
  if (unseen.length) { console.error(`RESTORE FAIL: ${unseen.length} .ejson file(s) the manifest does not name: ${unseen.join(", ")}`); bad += 1; }
  console.error(`${bad ? "RESTORE FAIL" : "RESTORED"}: ${Object.keys(manifest.collections).length} collections (${emptied} of them empty and created explicitly), ${total} documents, ${indexesMade} index(es) replayed, into ${dbName}`);
  process.exit(bad ? 1 : 0);
} catch (e) {
  console.error("BACKUP CANNOT ANSWER: " + String(e.message || e).split(String.fromCharCode(10))[0]);
  process.exit(2);
} finally { await client.close().catch(() => {}); }
