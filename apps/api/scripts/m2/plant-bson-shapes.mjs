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

  /*
   * INDEXES, because the backup's index arm was an UNRUN CONTROL and the review caught it: both
   * proof collections carried `"indexes": []`, so `indexesMade` was 0 while the tool's own comment
   * claimed a restore without the unique indexes hands back a different database. The reviewer
   * dumped the real fixture with the tool and found 452 indexes across 141 of 146 collections, so
   * the arm that was never exercised is the arm that matters on the one irreversible write.
   *
   * Three shapes, chosen because each can fail differently on restore: a COMPOUND index (key order
   * and direction have to survive), a UNIQUE index (the restore inserts documents BEFORE replaying
   * it, so a duplicate would make createIndex throw), and a PARTIAL-FILTER unique index (its
   * `partialFilterExpression` is BSON that has to round-trip - and F14 is the live defect that
   * comes from a partial filter nobody checked). One index also lives on the EMPTY collection,
   * which is the case the first restore dropped entirely.
   */
  await db.collection("Shapes").createIndex({ kind: 1, when: -1 }, { name: "kind_when_compound" });
  await db.collection("Shapes").createIndex({ kind: 1 }, { name: "kind_unique", unique: true });
  await db.collection("Shapes").createIndex(
    { ref: 1 },
    { name: "ref_unique_partial", unique: true, partialFilterExpression: { ref: { $exists: true }, kind: "objectid-id" } },
  );
  await db.collection("Empty").createIndex({ neverUsed: 1 }, { name: "empty_collection_index" });
  const shapeIndexes = (await db.collection("Shapes").listIndexes().toArray()).filter((i) => i.name !== "_id_");
  const emptyIndexes = (await db.collection("Empty").listIndexes().toArray()).filter((i) => i.name !== "_id_");
  if (shapeIndexes.length !== 3 || emptyIndexes.length !== 1) {
    console.error(`PLANT FAIL: ${shapeIndexes.length} indexes on Shapes (want 3) and ${emptyIndexes.length} on Empty (want 1)`);
    process.exit(1);
  }
  if (!shapeIndexes.some((i) => i.unique) || !shapeIndexes.some((i) => i.partialFilterExpression)) {
    console.error("PLANT FAIL: the planted indexes do not include a unique one and a partial-filter one");
    process.exit(1);
  }
  const n = await db.collection("Shapes").countDocuments();
  const absent = await db.collection("Shapes").countDocuments({ ref: { $exists: false } });
  const nulls = await db.collection("Shapes").countDocuments({ explicitNull: { $exists: true, $eq: null } });
  /* TWO explicit nulls, not three: the number-id document carries no `explicitNull` key at all,
   * which is deliberate - the three documents between them hold a field that is SET, a field that
   * is an EXPLICIT NULL and a field that is ABSENT, the distinction this whole ticket is about.
   * The first version of this assertion said three and so FAILED THE PLANT, and everything below
   * it then passed about nothing. That is why four scripts now refuse an empty answer. */
  if (n !== 3 || absent !== 2 || nulls !== 2) { console.error(`PLANT FAIL: ${n} docs, ${absent} with ref absent, ${nulls} with an explicit null`); process.exit(1); }
  console.error(`PLANT: ${n} documents, ${absent} with an ABSENT field, ${nulls} with an EXPLICIT null, 4 indexes (compound, unique, partial-filter unique, and one on the EMPTY collection), in ${dbName}`);
  process.exit(0);
} catch (e) { console.error("PLANT CANNOT ANSWER: " + String(e.message || e).split(String.fromCharCode(10))[0]); process.exit(2); }
finally { await c.close().catch(() => {}); }
