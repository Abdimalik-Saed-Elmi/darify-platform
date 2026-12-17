// #205 (P3 M01) - THE LANE'S ONE FIXTURE ADDITION, written into the lane's SOURCE copy (p202_src) after run-lane.sh's
// `source` step and before its `load`, so BOTH arms are built from it and every re-load keeps it.
//
//   node prep-fixture.cjs <lane-mongo-url-with-replicaSet> [db=p202_src]
//
// POST /financial/accounts/:accountId/opening-balance sets the Opening Balance of an account created BEFORE Opening
// Balances existed - and the shared fixture (sukaan_b23_test) has none: its four accounts all carry an openingDate. So
// two such accounts are added, one per mount, each as the screens made it then: no openingBalance, no openingDate, a
// balance of 250 explained by ONE movement (a CREDIT of 250 on 2026-09-10). Setting an Opening Balance on one of them
// moves its balance, re-bases that movement's balanceAfter and posts to the books - the whole of CB3.
// Fixed ObjectIds and instants, so every run loads the same rows. A setup edit cannot do this: the comparator reverts a
// setup row whole on MongoDB and column by column on PostgreSQL, so a row the request also writes cannot be a setup row.
// Then the float noise of the money columns is written as its cent (below). Exit 0 when both accounts and both movements are in place, 2 otherwise.
const path = require("path");
const { createRequire } = require("module");
const { MongoClient, ObjectId } = createRequire(path.resolve(__dirname, "../../../../apps/api/package.json"))("mongodb");

const url = process.argv[2];
const dbName = process.argv[3] || "p202_src";
const COMPANY = new ObjectId("6afd5935cb73743928a01de2");
const ROWS = [
  { tag: "A", account: "6d0100000000000000000a01", movement: "6d0100000000000000000b01" },
  { tag: "M", account: "6d0100000000000000000a02", movement: "6d0100000000000000000b02" },
];

(async () => {
  if (!url) throw new Error("usage: prep-fixture.cjs <mongo-url> [db]");
  const client = await MongoClient.connect(url);
  const db = client.db(dbName);
  if ((await db.collection("Company").countDocuments({ _id: COMPANY })) !== 1) throw new Error("the fixture Company is not in the source copy");
  const at = new Date("2026-08-15T09:00:00.000Z");
  for (const r of ROWS) {
    await db.collection("Account").replaceOne(
      { _id: new ObjectId(r.account) },
      { _id: new ObjectId(r.account), name: `M01 Legacy ${r.tag}`, type: "CASH", balance: 250, isActive: true, isDeleted: false, createdAt: at, updatedAt: at, companyId: COMPANY },
      { upsert: true },
    );
    await db.collection("AccountTransaction").replaceOne(
      { _id: new ObjectId(r.movement) },
      { _id: new ObjectId(r.movement), amount: 250, type: "CREDIT", balanceAfter: 250, description: `M01 legacy receipt ${r.tag}`, createdAt: new Date("2026-09-10T09:00:00.000Z"), companyId: COMPANY, accountId: new ObjectId(r.account) },
      { upsert: true },
    );
  }
  // SECOND, FLOAT NOISE IN THE MONEY COLUMNS OF THE CHECKSUM TABLES. The fixture holds sums MongoDB accumulated by
  // `increment` (Premier Bank's balance is 20757.399999999998). fixture-lane.ts loads the PostgreSQL arm through the
  // Prisma engine, which writes such a double one ulp away (20757.4) - measured in the shakeout: the "(before)" state
  // of the row already differs, before any request. That is the loader's, not M01's, and it would turn the Account
  // checksum red on every route. So each such value is written, in this lane's source copy only, as the cent it
  // means (Math.round(v * 100) / 100), and every one is reported by collection, _id and field.
  const MONEY = { Account: ["balance", "openingBalance"], AccountTransaction: ["amount", "balanceAfter"], BankDeposit: ["amount"], JournalEntry: ["totalAmount"], JournalLine: ["debit", "credit"] };
  const normalised = [];
  for (const [coll, fields] of Object.entries(MONEY)) {
    for (const doc of await db.collection(coll).find({ companyId: COMPANY }, { projection: Object.fromEntries(fields.map((f) => [f, 1])) }).toArray()) {
      const set = {};
      for (const f of fields) {
        const v = doc[f];
        if (typeof v === "number" && Number.isFinite(v) && Math.round(v * 100) / 100 !== v) set[f] = Math.round(v * 100) / 100;
      }
      if (Object.keys(set).length) {
        await db.collection(coll).updateOne({ _id: doc._id }, { $set: set });
        for (const [f, to] of Object.entries(set)) normalised.push({ collection: coll, _id: String(doc._id), field: f, from: doc[f], to });
      }
    }
  }
  const n = await db.collection("Account").countDocuments({ _id: { $in: ROWS.map((r) => new ObjectId(r.account)) }, openingDate: { $exists: false } });
  const m = await db.collection("AccountTransaction").countDocuments({ _id: { $in: ROWS.map((r) => new ObjectId(r.movement)) } });
  await client.close();
  process.stdout.write(JSON.stringify({ db: dbName, legacyAccounts: n, movements: m, normalised }) + "\n");
  process.exit(n === 2 && m === 2 ? 0 : 2);
})().catch((e) => {
  process.stderr.write(String(e && e.stack ? e.stack : e) + "\n");
  process.exit(2);
});
