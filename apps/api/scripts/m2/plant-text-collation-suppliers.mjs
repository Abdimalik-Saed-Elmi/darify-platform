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
 * the retake's `source` and `lane` steps - NEVER sukaan_b23_test, which this process cannot even
 * reach (no M2_SOURCE_* variable is read here). fixture-lane.ts then carries the planted documents
 * into BOTH compared sides, like every other fixture row, so the two arms hold the same names and
 * the only thing that can differ is how each engine ORDERS them.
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
const srcDb = process.env.M2_LANE_MONGO_SRC_DB || cannot("M2_LANE_MONGO_SRC_DB unset");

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
