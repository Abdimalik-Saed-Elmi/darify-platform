/* TICKET 78 - one document of every BSON shape a plain JSON dump would lose, so the EJSON backup's
 * round trip is tested against the types and not against a row count. Writes a throwaway database
 * of its own; refuses 27017 and sukaan_b23_test. */
import { MongoClient, ObjectId, Decimal128, Long, Binary, Timestamp, MinKey, MaxKey } from "mongodb";
const [url, dbName] = process.argv.slice(2);
if (!url || !dbName) { console.error("usage: <url> <db>"); process.exit(2); }
if (/27017/.test(url) || dbName === "sukaan_b23_test") { console.error("PLANT REFUSES the shared mongod/fixture."); process.exit(2); }
const c = new MongoClient(url);
try {
  await c.connect();
  const db = c.db(dbName);
  await db.collection("Shapes").deleteMany({});
  const docs = [
    { _id: new ObjectId("6afd5936cb73743928a01e31"), kind: "objectid-id", ref: new ObjectId("6afd5935cb73743928a01de2"), when: new Date("2026-11-23T15:28:02.651Z"), money: Decimal128.fromString("60882.30"), big: Long.fromString("9007199254740993"), blob: new Binary(Buffer.from([0, 1, 254, 255])), explicitNull: null, nested: { a: [1, 2, { b: null }], c: new Date(0) }, tsv: new Timestamp({ t: 1, i: 2 }) },
    { _id: "a-string-id", kind: "string-id", explicitNull: null /* and `ref` / `when` / `money` ABSENT, which is the shape this whole ticket is about */ },
    { _id: 42, kind: "number-id", min: new MinKey(), max: new MaxKey(), zero: 0, emptyString: "", falseFlag: false, emptyArray: [], emptyDoc: {} },
  ];
  await db.collection("Shapes").insertMany(docs);
  await db.collection("Empty").deleteMany({});
  await db.createCollection("Empty").catch(() => {});
  const n = await db.collection("Shapes").countDocuments();
  const absent = await db.collection("Shapes").countDocuments({ ref: { $exists: false } });
  const nulls = await db.collection("Shapes").countDocuments({ explicitNull: { $exists: true, $eq: null } });
  /* TWO explicit nulls, not three: the number-id document carries no `explicitNull` key at all,
   * which is deliberate - the three documents between them hold a field that is SET, a field that
   * is an EXPLICIT NULL and a field that is ABSENT, the distinction this whole ticket is about.
   * The first version of this assertion said three and so FAILED THE PLANT, and everything below
   * it then passed about nothing. That is why four scripts now refuse an empty answer. */
  if (n !== 3 || absent !== 2 || nulls !== 2) { console.error(`PLANT FAIL: ${n} docs, ${absent} with ref absent, ${nulls} with an explicit null`); process.exit(1); }
  console.error(`PLANT: ${n} documents, ${absent} with an ABSENT field, ${nulls} with an EXPLICIT null, plus one EMPTY collection, in ${dbName}`);
  process.exit(0);
} catch (e) { console.error("PLANT CANNOT ANSWER: " + String(e.message || e).split(String.fromCharCode(10))[0]); process.exit(2); }
finally { await c.close().catch(() => {}); }
