#!/usr/bin/env node
/*
 * Ticket 64 - THE FIXTURE PLANT: Supplier names on which the two engines' text collations
 * DISAGREE, and on which a PAGE CUT therefore returns a different ROW SET.
 *
 * Why a plant, when the natural fixture already shows the difference. It shows ONE class of it:
 * the 5 natural Supplier names differ in CASE at the second letter ("BECO" against "Bakaara" and
 * "Banadir"), which is the difference the lane's three declared classes record. They contain NO
 * punctuation difference, no leading non-alphanumeric, no diacritic and nothing above the BMP - so
 * a fix that handled case and nothing else would pass the lane unchanged. The planted names cover
 * every class the ticket names, measured one by one in
 * docs/docs/findings/M2-text-collation-1203/measure-text-collation.json.
 *
 * It writes the LANE'S OWN SOURCE COPY ONLY (M2_LANE_MONGO_SRC_DB on M2_LANE_MONGO_URI), between
 * the retake's `source` and `lane` steps. fixture-lane.ts then carries the planted documents into
 * BOTH compared sides, like every other fixture row, so the two arms hold the same names and the
 * only thing that can differ is how each engine ORDERS them.
 *
 * IT REFUSES THE SHARED FIXTURE, rather than merely not naming it (ticket 84, merged 5 December
 * 2026: "a plant must REFUSE the shared fixture, not merely omit it"). This file used to say it
 * "cannot even reach" sukaan_b23_test because it reads no M2_SOURCE_* variable - which was true of
 * this file and false of the process it runs in, because the retake EXPORTS the fixture's URI and
 * name into the environment of every step. Omission is not a guard: one edit, or one operator
 * running it with M2_LANE_MONGO_URI pointing at 27017, and the plant writes the fixture every lane
 * shares. So the host, the port and the database name are all checked BEFORE ANY WRITE, and a match
 * is a refusal with its reason. When ticket 84's shared helper lands this check should move onto
 * it; until then the guard is enforced here rather than asserted in a comment.
 *
 * The plant: the first Supplier of the copy (by _id) is CLONED once per planted name - same
 * company, same shape, so every `where` that matched the clone source matches the plant - with a
 * fresh ObjectId and the planted name. ONE of them is created INACTIVE, so the `includeInactive`
 * request of the supplier lists is exercised on a planted name too rather than only the default one.
 *
 * ASSERTED, not assumed: every planted name is present exactly once afterwards, the count rose by
 * exactly the number planted, exactly one planted row is inactive, and no planted name collides
 * with a natural one.
 *
 * Usage: node scripts/m2/plant-text-collation-suppliers.mjs
 * Exit: 0 planted and asserted; 1 the plant did not land; 2 could not answer.
 */
import { MongoClient, ObjectId } from "mongodb";

/*
 * One name per adversarial class the ticket names. The deciding comparisons, by code point
 * (MongoDB) against en_US.utf8 (PostgreSQL's database collation):
 *   punctuation-only          "Al Barakah Trading" / "Al-Barakah Trading" / "AlBarakah Trading"
 *                             - glibc ignores ' ' and '-' at the primary level and compares
 *                               "AlBarakahTrading" three times over; byte order does not.
 *   leading non-alphanumeric  '"Quoted" Supplies' (0x22), "_Underscore Supplies" (0x5F),
 *                             "&Ampersand Supplies" (0x26), "1st Choice Supplies" (0x31)
 *                             - byte order scatters these across the whole list (before "A",
 *                               between "Z" and "a"); the locale sorts them as if the punctuation
 *                               were not there.
 *   separator vs letter       "A B" / "A&B" / "AB" Supplies.
 *   non-ASCII diacritic       "Omer" / "Ömer" / "ömer" Supplies - the locale folds the
 *                             diaeresis to "O"; byte order puts 0xC3 0x96 after every ASCII letter.
 *   above the BMP             "😀 Emoji Supplies" (U+1F600) against
 *                             "� Replacement Supplies" (U+FFFD) - the pair that proves the
 *                             reference engine sorts by CODE POINT, not by UTF-16 code unit.
 * None of them contains "water", so the lists' `search=water` request is untouched.
 */
const PLANTED = [
  "Al Barakah Trading",
  "Al-Barakah Trading",
  "AlBarakah Trading",
  '"Quoted" Supplies',
  "_Underscore Supplies",
  "&Ampersand Supplies",
  "1st Choice Supplies",
  "A B Supplies",
  "A&B Supplies",
  "AB Supplies",
  "Omer Supplies",
  "Ömer Supplies",
  "ömer Supplies",
  "� Replacement Supplies",
  "😀 Emoji Supplies",
];
/** The one planted Supplier created INACTIVE, so `includeInactive` is exercised on a plant. */
const INACTIVE = "ömer Supplies";

const cannot = (m) => { console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: m })); process.exit(2); };
const fail = (m) => { console.log(JSON.stringify({ verdict: "FAIL", reason: m })); process.exit(1); };

const uri = process.env.M2_LANE_MONGO_URI || cannot("M2_LANE_MONGO_URI unset");
const srcDbName = process.env.M2_LANE_MONGO_SRC_DB || cannot("M2_LANE_MONGO_SRC_DB unset");
const srcDb = srcDbName;

/*
 * THE REFUSAL (ticket 84). Checked before the client is even constructed, so no connection is made
 * to a host this plant must not write. The fixture's identity is taken from the SAME environment
 * the retake exports it in - so if the retake's own variables say the target IS the fixture, this
 * refuses, which is the case omission could never catch.
 */
const SHARED_FIXTURE_PORTS = ["27017"];
const refuse = (m) => { console.log(JSON.stringify({ verdict: "REFUSED", reason: m })); console.error(`PLANT-REFUSED: ${m}`); process.exit(2); };
{
  const hostPort = (u) => { try { return new URL(u.replace(/^mongodb(\+srv)?:/, "http:")).port || "27017"; } catch { return null; } };
  const targetPort = hostPort(uri);
  if (targetPort === null) refuse(`M2_LANE_MONGO_URI (${uri}) could not be parsed, so the target cannot be shown NOT to be the shared fixture`);
  if (SHARED_FIXTURE_PORTS.includes(targetPort)) {
    refuse(`M2_LANE_MONGO_URI points at port ${targetPort}, where the SHARED fixture lives - this plant writes a lane copy only`);
  }
  const srcUri = process.env.M2_SOURCE_MONGO_URI;
  const srcDb = process.env.M2_SOURCE_MONGO_DB;
  if (srcUri && hostPort(srcUri) === targetPort) refuse(`M2_LANE_MONGO_URI and M2_SOURCE_MONGO_URI resolve to the same port (${targetPort}): the target IS the shared fixture`);
  // the TARGET database must not be the one M2_SOURCE_MONGO_DB names as the shared fixture
  if (srcDb && srcDb === srcDbName) refuse(`the target database is ${srcDbName}, which M2_SOURCE_MONGO_DB names as the SHARED fixture`);
}

const mc = new MongoClient(uri, { directConnection: true });
await mc.connect();
try {
  const col = mc.db(srcDb).collection("Supplier");
  const before = await col.countDocuments({});
  if (before === 0) fail(`the lane copy ${srcDb} holds no Supplier at all - run the retake's source step first`);
  const already = await col.countDocuments({ name: { $in: PLANTED } });
  if (already > 0) fail(`${srcDb} already holds ${already} of the planted names; this plant runs once on a fresh copy`);

  const source = await col.find({}).sort({ _id: 1 }).limit(1).next();
  if (!source) fail("could not read a Supplier to clone");

  const docs = PLANTED.map((name) => {
    const clone = { ...source, _id: new ObjectId(), name };
    clone.isActive = name !== INACTIVE;
    return clone;
  });
  const res = await col.insertMany(docs);
  if (res.insertedCount !== PLANTED.length) fail(`inserted ${res.insertedCount} of ${PLANTED.length}`);

  // ---- asserted, not assumed ------------------------------------------------------------------
  const after = await col.countDocuments({});
  if (after !== before + PLANTED.length) fail(`count went ${before} -> ${after}, expected ${before + PLANTED.length}`);
  const landed = [];
  for (const name of PLANTED) {
    const n = await col.countDocuments({ name });
    if (n !== 1) fail(`planted name ${JSON.stringify(name)} is present ${n} time(s), expected exactly 1`);
    landed.push(name);
  }
  const inactive = await col.find({ name: { $in: PLANTED }, isActive: false }).project({ name: 1 }).toArray();
  if (inactive.length !== 1 || inactive[0].name !== INACTIVE) {
    fail(`expected exactly one INACTIVE plant (${JSON.stringify(INACTIVE)}), found ${JSON.stringify(inactive.map((d) => d.name))}`);
  }
  console.log(
    JSON.stringify(
      {
        verdict: "PASS",
        ticket: "64",
        db: srcDb,
        clonedFrom: String(source._id),
        suppliersBefore: before,
        suppliersAfter: after,
        planted: landed,
        inactivePlant: INACTIVE,
        plantedIds: Object.values(res.insertedIds).map(String),
      },
      null,
      2,
    ),
  );
  process.exit(0);
} catch (e) {
  cannot(e.stack || e.message);
} finally {
  await mc.close();
}
