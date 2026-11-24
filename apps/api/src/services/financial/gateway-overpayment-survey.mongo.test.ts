import { spawnSync } from "child_process";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BSON, MongoClient, type Db } from "mongodb";

/**
 * Ledger release condition 4: scripts/gateway-overpayment-survey.ts as a process, against a REAL
 * local mongod with synthetic data only. Runs only when TIER2_INDEX_TEST_URL is set, and only
 * against 127.0.0.1 (the same switch as counter-floor-survey.mongo.test.ts), e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27130/?replicaSet=rs0&directConnection=true npx vitest run src/services/financial/gateway-overpayment-survey.mongo.test.ts
 * It uses its own database (tier2_gateway_survey_test), dropped before each case.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "tier2_gateway_survey_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

const A = new BSON.ObjectId("0000000000000000000000a1");
const B = new BSON.ObjectId("0000000000000000000000b2");
const oid = (n: number) => new BSON.ObjectId(n.toString(16).padStart(24, "0"));
const at = (min: number) => new Date(Date.UTC(2025, 2, 10, 9, min));

const invoice = (id: BSON.ObjectId, companyId: BSON.ObjectId, invoiceNumber: string, extra: Record<string, unknown> = {}) => ({
  _id: id, companyId, invoiceNumber, status: "PAID", isDeleted: false,
  totalAmount: 1200, rentAmount: 600, securityDepositAmount: 600, includesSecurityDeposit: true,
  waterAmount: null, electricityAmount: null, wasteAmount: null, ...extra,
});
let seq = 0;
const payment = (companyId: BSON.ObjectId, invoiceId: BSON.ObjectId, amount: number, rent: number, deposit: number, gatewayReference: string | null = null) => {
  seq += 1;
  return {
    _id: oid(0x1000 + seq), companyId, invoiceId, amount, allocatedRent: rent, allocatedDeposit: deposit,
    allocatedWater: 0, allocatedElectricity: 0, allocatedWaste: 0, gatewayReference, status: "PAID", isDeleted: false,
    receiptNumber: `RCP-2025-${String(seq).padStart(5, "0")}`, paidAt: at(seq), createdAt: at(seq),
  };
};

describe.skipIf(!local)("scripts/gateway-overpayment-survey.ts on a real mongod", () => {
  let client: MongoClient;
  let db: Db;
  const root = path.resolve(__dirname, "..", "..", "..");
  const dbUrl = () => URL!.replace(/\/(\?|$)/, `/${DB}$1`);
  const survey = (env: Record<string, string | undefined>, args: string[]) =>
    spawnSync(process.execPath, [require.resolve("ts-node/dist/bin.js"), "--transpile-only", "scripts/gateway-overpayment-survey.ts", ...args], {
      cwd: root,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env },
      encoding: "utf8",
      timeout: 120_000,
    });
  const snapshot = async () => {
    const out: Record<string, unknown> = {};
    for (const c of (await db.listCollections().toArray()).map((x) => x.name).sort()) {
      out[c] = { docs: await db.collection(c).find({}).sort({ _id: 1 }).toArray(), indexes: await db.collection(c).indexes() };
    }
    return JSON.stringify(out);
  };

  beforeAll(async () => {
    client = new MongoClient(URL!);
    await client.connect();
    db = client.db(DB);
  });
  afterAll(async () => {
    await db?.dropDatabase();
    await client?.close();
  });
  beforeEach(async () => {
    await db.dropDatabase();
    seq = 0;
  });

  it("counts per Company, the two groups apart, prints each hit, exits 0, and changes nothing", async () => {
    const [i1, i2, i3, i4, i5, i6] = [1, 2, 3, 4, 5, 6].map(oid);
    await db.collection("Invoice").insertMany([
      invoice(i1, A, "INV-25-000001"), // A: gateway 1300 -> OVER_TOTAL (100)
      invoice(i2, A, "INV-25-000002"), // A: gateway 600 + manual 600, both rent -> RENT_OVER_WITHIN_TOTAL (600)
      invoice(i3, A, "INV-25-000003"), // A: clean gateway 1200 -> surveyed, not a hit
      invoice(i4, A, "INV-25-000004"), // A: manual only, rent over -> not gateway, not surveyed
      invoice(i5, B, "INV-25-000001"), // B: gateway 1250 -> OVER_TOTAL (50)
      invoice(i6, B, "INV-25-000002", { status: "CANCELLED" }), // B: cancelled -> left out
    ]);
    await db.collection("FinancialPayment").insertMany([
      payment(A, i1, 1300, 700, 600, "REF-A1"),
      payment(A, i2, 600, 600, 0, "REF-A2"),
      payment(A, i2, 600, 600, 0),
      payment(A, i3, 1200, 600, 600, "REF-A3"),
      payment(A, i4, 600, 600, 0),
      payment(A, i4, 600, 600, 0),
      payment(B, i5, 1250, 650, 600, "REF-B1"),
      payment(B, i6, 1300, 700, 600, "REF-B2"),
    ]);
    const before = await snapshot();
    const r = survey({ DATABASE_URL: dbUrl() }, ["--confirm-database", DB]);
    expect(r.status, r.stderr).toBe(0);
    const a = A.toHexString();
    const b = B.toHexString();
    expect(r.stdout).toContain(`COMPANY\t${a}\t3\t1\t100.00\t1\t600.00\t2\t700.00\t0\n`);
    expect(r.stdout).toContain(`COMPANY\t${b}\t1\t1\t50.00\t0\t0.00\t1\t50.00\t0\n`);
    expect(r.stdout).toContain(`OVER_TOTAL\t${a}\tINV-25-000001\t1200.00\t1300.00\t600.00\t700.00\t1\t1\t100.00\t0.00\n`);
    expect(r.stdout).toContain(`RENT_OVER_WITHIN_TOTAL\t${a}\tINV-25-000002\t1200.00\t1200.00\t600.00\t1200.00\t1\t2\t600.00\t600.00\n`);
    expect(r.stdout).toContain(`OVER_TOTAL\t${b}\tINV-25-000001\t1200.00\t1250.00\t600.00\t650.00\t1\t1\t50.00\t0.00\n`);
    expect(r.stdout).not.toContain("INV-25-000003");
    expect(r.stdout).not.toContain("INV-25-000004");
    expect(r.stdout).toMatch(/2 Company\(ies\); 4 gateway-paid Invoice\(s\); OVER_TOTAL 2; RENT_OVER_WITHIN_TOTAL 1\./);
    expect(r.stdout).toMatch(/R5-A2-2: 3 gateway-paid Invoice\(s\) with rent paid over what was billed, 750\.00 of rent over in all; 0 OVER_TOTAL Invoice\(s\) also have a charge over inside the total\./);
    expect(await snapshot()).toBe(before);
  }, 120_000);

  it("an empty database: exit 0, nothing counted, nothing created", async () => {
    const r = survey({ DATABASE_URL: dbUrl() }, ["--confirm-database", DB]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/0 Company\(ies\); 0 gateway-paid Invoice\(s\); OVER_TOTAL 0; RENT_OVER_WITHIN_TOTAL 0\./);
    expect(r.stdout).toMatch(/R5-A2-2: 0 gateway-paid Invoice\(s\) with rent paid over what was billed, 0\.00 of rent over in all; 0 OVER_TOTAL/);
    expect(await db.listCollections().toArray()).toEqual([]);
  }, 120_000);

  it("refuses (exit 2, nothing read): no DATABASE_URL, no or a wrong --confirm-database", async () => {
    const none = survey({}, ["--confirm-database", DB]);
    expect(none.status).toBe(2);
    expect(none.stderr).toMatch(/REFUSED: DATABASE_URL is not set/);
    const wrong = survey({ DATABASE_URL: dbUrl() }, ["--confirm-database", "production"]);
    expect(wrong.status).toBe(2);
    expect(wrong.stderr).toMatch(/REFUSED: --confirm-database must be "tier2_gateway_survey_test"/);
    expect(survey({ DATABASE_URL: dbUrl() }, []).status).toBe(2);
    expect(await db.listCollections().toArray()).toEqual([]);
  }, 120_000);
});
