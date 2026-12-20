// #222 (P3 M02) - FLOAT NOISE IN THE MONEY COLUMNS, written as its cent in the lane's SOURCE copy (p202_src) after
// run-lane.sh's `source` step and before its `load`, so BOTH arms are built from it and every re-load keeps it.
//
//   node prep-fixture.cjs <lane-mongo-url-with-replicaSet> [db=p202_src]
//
// The fixture holds sums MongoDB accumulated by `increment`. fixture-lane.ts loads the PostgreSQL arm through the Prisma
// engine, which can write such a double one ulp away (measured by #205, ../P3-M01-cash-bank/prep-fixture.cjs): the
// loader's difference, not this slice's, and it would turn a checksum red on every route. Each such value is written as
// the cent it means (Math.round(v * 100) / 100) and reported by collection, _id and field. No row is added.
// Exit 0 when no noisy value is left, 2 otherwise.
const path = require("path");
const { createRequire } = require("module");
const { MongoClient, ObjectId } = createRequire(path.resolve(__dirname, "../../../../apps/api/package.json"))("mongodb");

const url = process.argv[2];
const dbName = process.argv[3] || "p202_src";
const COMPANY = new ObjectId("6afd5935cb73743928a01de2");
const MONEY = {
  Invoice: ["totalAmount", "rentAmount", "securityDepositAmount", "waterAmount", "electricityAmount", "wasteAmount", "paidAmount", "balance"],
  UtilityCharge: ["amount"],
  RentSchedule: ["expectedAmount", "paidAmount"],
  FinancialPayment: ["amount", "billedAmount", "discountValue", "allocatedRent", "allocatedDeposit", "allocatedWater", "allocatedElectricity", "allocatedWaste"],
  JournalEntry: ["totalAmount"],
  JournalLine: ["debit", "credit"],
};
const cent = (v) => Math.round(v * 100) / 100;

(async () => {
  if (!url) throw new Error("usage: prep-fixture.cjs <mongo-url> [db]");
  const client = await MongoClient.connect(url);
  const db = client.db(dbName);
  if ((await db.collection("Company").countDocuments({ _id: COMPANY })) !== 1) throw new Error("the fixture Company is not in the source copy");
  const noisy = async () => {
    const out = [];
    for (const [coll, fields] of Object.entries(MONEY)) {
      for (const doc of await db.collection(coll).find({ companyId: COMPANY }, { projection: Object.fromEntries(fields.map((f) => [f, 1])) }).toArray()) {
        for (const f of fields) if (typeof doc[f] === "number" && Number.isFinite(doc[f]) && cent(doc[f]) !== doc[f]) out.push({ collection: coll, _id: String(doc._id), field: f, from: doc[f], to: cent(doc[f]) });
      }
    }
    return out;
  };
  const normalised = await noisy();
  for (const n of normalised) await db.collection(n.collection).updateOne({ _id: new ObjectId(n._id) }, { $set: { [n.field]: n.to } });
  const left = (await noisy()).length;
  await client.close();
  process.stdout.write(JSON.stringify({ db: dbName, normalised, left }) + "\n");
  process.exit(left === 0 ? 0 : 2);
})().catch((e) => {
  process.stderr.write(String(e && e.stack ? e.stack : e) + "\n");
  process.exit(2);
});
