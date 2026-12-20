/**
 * The overlap count on a REAL local mongod, over planted Invoices: it finds each overlap once, leaves alone what the
 * application's rule leaves alone, and sends nothing but reads. Synthetic data, its own database. Runs only when
 * TIER2_INDEX_TEST_URL names 127.0.0.1.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MongoClient, ObjectId, type Db } from "mongodb";
import { countOverlappingRentInvoices, run } from "./count-overlapping-rent-invoices";

const URL = process.env.TIER2_INDEX_TEST_URL;
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

describe.skipIf(!local)("count of overlapping live rent invoices, on a real mongod", { timeout: 60_000 }, () => {
  let client: MongoClient;
  let db: Db;
  const commands: string[] = [];
  const company = new ObjectId();
  const at = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00.000Z` : iso);
  let n = 0;
  const bill = (leaseId: ObjectId | null, from: string, to: string, more: Record<string, unknown> = {}) =>
    db.collection("Invoice").insertOne({ companyId: company, leaseId, invoiceNumber: `INV-${++n}`, status: "PENDING", isDeleted: false, isUtilityOnly: false, rentAmount: 100, periodStartDate: at(from), periodEndDate: at(to), ...more });
  const line = (from: string, to: string) => ({ periodStart: at(from).toISOString(), periodEnd: at(to).toISOString(), amount: 100, kind: "CURRENT" });

  beforeAll(async () => {
    client = new MongoClient(URL!, { monitorCommands: true });
    client.on("commandStarted", (e) => commands.push(e.commandName));
    await client.connect();
    db = client.db("count_overlapping_rent_invoices_test");
  });
  beforeEach(async () => {
    n = 0;
    await db.dropDatabase();
  });
  afterAll(async () => {
    await db?.dropDatabase();
    await client?.close();
  });

  it("finds the same period, a partial overlap and a line inside a multi-period Invoice, and only reads", async () => {
    const [same, partly, many] = [new ObjectId(), new ObjectId(), new ObjectId()];
    await bill(same, "2025-03-01", "2025-03-31");
    await bill(same, "2025-03-01T03:00:00.000Z", "2025-03-30T21:00:00.000Z"); // the same days, stored off midnight
    await bill(partly, "2025-03-01", "2025-03-31");
    await bill(partly, "2025-03-30", "2025-04-30", { rentAmount: undefined }); // an old Invoice: no rentAmount
    await bill(many, "2025-01-01", "2025-04-30", { rentPeriods: [line("2025-01-01", "2025-01-31"), line("2025-04-01", "2025-04-30")] });
    await bill(many, "2025-02-01", "2025-02-28"); // inside the span, between the lines: no overlap
    await bill(many, "2025-04-01", "2025-04-30");
    commands.length = 0;
    const found = await countOverlappingRentInvoices(db);
    expect(new Set(commands)).toEqual(new Set(["find"]));
    expect(found).toMatchObject({ invoicesRead: 7, withoutLease: 0, leases: 3 });
    expect(found.pairs.map((p) => `${p.first} ${p.second}`).sort()).toEqual(["INV-1 INV-2", "INV-3 INV-4", "INV-5 INV-7"]);
    expect(found.pairs.find((p) => p.first === "INV-5")).toMatchObject({ leaseId: String(many), firstPeriod: "2025-04-01..2025-04-30", secondPeriod: "2025-04-01..2025-04-30" });
  });

  it("counts no Invoice that bills no rent, none of another lease, and no shared boundary day", async () => {
    const lease = new ObjectId();
    await bill(lease, "2025-03-01", "2025-04-01");
    await bill(lease, "2025-04-01", "2025-04-30"); // shares 1 April only
    await bill(lease, "2025-03-01", "2025-03-31", { status: "CANCELLED" });
    await bill(lease, "2025-03-01", "2025-03-31", { isDeleted: true });
    await bill(lease, "2025-03-01", "2025-03-31", { isUtilityOnly: true, rentAmount: 0 });
    await bill(lease, "2025-03-01", "2025-03-31", { rentAmount: 0, includesSecurityDeposit: true });
    await bill(new ObjectId(), "2025-03-01", "2025-03-31");
    await bill(null, "2025-03-01", "2025-03-31");
    await bill(null, "2025-03-01", "2025-03-31");
    expect(await countOverlappingRentInvoices(db)).toEqual({ invoicesRead: 6, withoutLease: 2, leases: 0, pairs: [] });
  });

  it("answers 0 or 1 only when it read Invoices: an empty or missing database, or a refusal, is 2", async () => {
    const on = (name: string) => URL!.replace(/\/[^/?]*(\?|$)/, `/${name}$1`);
    const name = db.databaseName;
    expect(await run(on("count_overlapping_no_such_database"), "count_overlapping_no_such_database")).toBe(2);
    expect(await run(on(name), name)).toBe(2); // emptied before this case
    const lease = new ObjectId();
    await bill(lease, "2025-03-01", "2025-03-31", { status: "CANCELLED" });
    expect(await run(on(name), name)).toBe(2); // no live Invoice: nothing was compared
    await bill(lease, "2025-03-01", "2025-03-31");
    expect(await run(on(name), name)).toBe(0);
    await bill(lease, "2025-03-01", "2025-03-31");
    expect(await run(on(name), name)).toBe(1);
    expect(await run(on(name), "another")).toBe(2);
    expect(await run(undefined, name)).toBe(2);
  });
});
