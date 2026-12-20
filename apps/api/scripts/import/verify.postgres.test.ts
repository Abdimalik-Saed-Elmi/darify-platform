/*
 * The verification of a finished import, on a real mongod and a real PostgreSQL with every migration:
 * a clean import passes, and each planted fault stops it by its own name and for no other reason.
 *
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:<port>/?replicaSet=rs0&directConnection=true \
 *   LEDGER_TOTALS_PG_URL=postgresql://... npx vitest run scripts/import/verify.postgres.test.ts
 *
 * After a new migration, run it once with WRITE_GUARDS=1: it writes verify/guards.json again.
 */
import fs from "fs";
import { createRequire } from "module";
import os from "os";
import path from "path";
import { Decimal128, Double, Long, MongoClient, ObjectId, type Db, type Document } from "mongodb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sqlStatements, type Raw } from "../../src/test-support/pg-race";
import { encryptSmsSecret } from "../../src/utils/sms-credentials-crypto";
import { main } from "./import-data";
import { newId } from "./load/ids";
import { MARKER } from "./load/stage";
import { readLiveShaped, type Rows } from "./test-data/make-live-shaped";
import { FILE, guardsOf } from "./verify/guards";
import { localTarget, ReadOnlyTarget } from "./verify/postgres";
import type { VerifyReport } from "./verify/verify";

const MONGO = process.env.TIER2_INDEX_TEST_URL ?? "";
const PG = process.env.LEDGER_TOTALS_PG_URL ?? "";
const given = /^mongodb:\/\/127\.0\.0\.1:\d+\/\?/.test(MONGO) && PG !== "";
const API = path.join(__dirname, "..", "..");
const SOURCE = "import_source_verify_test";
const STAGE = "import_stage_verify_test";
const KNOWN = "--known-field=Company.businessType";
const KEY = "an invented key for this test";
/** In every credential of the source; it must never be printed or written. */
const SECRET = "Planted-Credential-0634555777";
const mongoUri = (database: string) => MONGO.replace("/?", `/${database}?`);
const pgUrl = (database: string) => {
  const url = new URL(PG);
  url.pathname = `/${database}`;
  return url.href;
};

/** Numbers that two databases could round or read differently, then some of every size. */
const AWKWARD = [
  ...[0, -0, 0.1 + 0.2, 1 / 3, 2 / 3, 1.005, 0.0000005, 0.0000015, -0.0000005, 0.0000004],
  ...[0.1234565, 0.1234575, -0.1234565, 1.0000005, 2.5000005, 123456789.1234565],
  ...[2251799813685248.5, 1e15 + 0.3, 1e21, 5e-324, 1e-7, -1e-7, 99.995, -99.995],
  ...Array.from({ length: 400 }, (_x, i) => {
    const part = Math.abs(Math.sin(i + 1) * 1e4) % 1;
    return (i % 2 ? 1 : -1) * part * 10 ** ((i % 14) - 3);
  }),
];

interface Run {
  code: number;
  printed: string;
  why?: string;
  report: VerifyReport & { verdict: string };
  folder: string;
}

describe.skipIf(!given)("the verification of a finished import", () => {
  vi.setConfig({ testTimeout: 300_000, hookTimeout: 600_000 });
  const { PrismaClient } = createRequire(__filename)(
    path.join(API, "node_modules", ".prisma", "client-postgres"),
  );
  let mongo: MongoClient;
  let admin: Raw;
  let out: string;
  let runs = 0;
  /** A database with the migrations and no row, and one with the clean import. */
  let empty: string;
  let clean: string;
  let verified: Run;
  let stageHash: string;
  const databases: string[] = [];
  const stages = new Set([SOURCE, STAGE]);
  const shown: string[] = [];

  async function within<T>(database: string, work: (pg: Raw) => Promise<T>): Promise<T> {
    const pg: Raw = new PrismaClient({ datasources: { db: { url: pgUrl(database) } }, log: [] });
    try {
      return await work(pg);
    } finally {
      await pg.$disconnect();
    }
  }
  const ask = <T = Document>(database: string, sql: string) =>
    within(database, (pg) => pg.$queryRawUnsafe<T[]>(sql));
  const tell = (database: string, ...statements: string[]) =>
    within(database, async (pg) => {
      for (const sql of statements) await pg.$executeRawUnsafe(sql);
    });
  async function newDatabase(from?: string): Promise<string> {
    const name = `p202_verify_${process.pid}_${databases.length}`;
    databases.push(name);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"${from ? ` TEMPLATE "${from}"` : ""}`);
    return name;
  }

  async function command(args: string[], env: Record<string, string>): Promise<Run> {
    const printed: string[] = [];
    const spies = [process.stdout, process.stderr].map((stream) =>
      vi.spyOn(stream, "write").mockImplementation(((text: unknown) => {
        printed.push(String(text));
        return true;
      }) as never),
    );
    const folder = path.join(out, `run-${(runs += 1)}`);
    let code: number;
    try {
      code = await main([...args, `--out=${folder}`], env);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
    const file = path.join(folder, "report.json");
    const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "{}";
    const report = JSON.parse(text);
    shown.push(printed.join(""), text);
    return { code, printed: printed.join(""), why: report.why, report, folder };
  }
  const load = (target: string, stage = STAGE, ...args: string[]) =>
    command(["load", `--target=${target}`, KNOWN, ...args], {
      IMPORT_STAGE_MONGO_URI: mongoUri(stage),
      IMPORT_TARGET_POSTGRES_URL: pgUrl(target),
    });
  const verify = (target: string, stage = STAGE, args: string[] = [], key = KEY) =>
    command(["verify", `--target=${target}`, KNOWN, ...args], {
      IMPORT_STAGE_MONGO_URI: mongoUri(stage),
      IMPORT_TARGET_POSTGRES_URL: pgUrl(target),
      SMS_CREDENTIALS_KEY: key,
    });

  async function write(db: Db, rows: Rows): Promise<void> {
    await db.dropDatabase();
    for (const [collection, list] of rows) {
      await db.createCollection(collection);
      if (list.length) await db.collection(collection).insertMany(list);
    }
  }
  const hashes = async (db: Db) => {
    const { [MARKER]: _marker, ...rest } = (await db.command({ dbHash: 1 })).collections;
    return rest as Record<string, string>;
  };
  /** A prepared copy with something changed in it, as if the source had held it. */
  async function copyOfStage(name: string, change: (db: Db) => Promise<unknown>): Promise<string> {
    const database = `import_stage_verify_${name}_test`;
    stages.add(database);
    const from = mongo.db(STAGE);
    const to = mongo.db(database);
    const rows: Rows = new Map();
    const raw = { promoteValues: false, promoteLongs: false };
    for (const c of await from.listCollections().toArray())
      rows.set(c.name, await from.collection(c.name).find({}, raw).toArray());
    await write(to, rows);
    await change(to);
    const prepared = await hashes(to);
    await to.collection(MARKER).updateOne({}, { $set: { runId: name, prepared } });
    return database;
  }

  /** What is not a pass: check number -> its lines. The check of the import itself is 0. */
  const faults = (run: Run): Record<string, string[]> =>
    Object.fromEntries(
      (run.report.items ?? [])
        .filter((i) => i.answer !== "pass")
        .map((i) => [/^\d\w?/.exec(i.name)?.[0] ?? "0", i.wrong]),
    );
  /** The clean import with a fault in it, verified. */
  async function planted(...statements: string[]): Promise<Run> {
    const target = await newDatabase(clean);
    await tell(target, ...statements);
    const run = await verify(target);
    await admin.$executeRawUnsafe(`DROP DATABASE "${target}" WITH (FORCE)`);
    expect([run.code, run.report.verdict]).toEqual([1, "STOP"]);
    return run;
  }

  beforeAll(async () => {
    mongo = await new MongoClient(MONGO).connect();
    out = fs.mkdtempSync(path.join(os.tmpdir(), "import-verify-"));
    admin = new PrismaClient({ datasources: { db: { url: PG } }, log: [] });
    empty = await newDatabase();
    const folder = path.join(API, "prisma", "migrations-postgres");
    const migrations = fs.readdirSync(folder).filter((f) => f.endsWith(".sql"));
    await tell(
      empty,
      ...migrations
        .sort()
        .flatMap((f) => sqlStatements(fs.readFileSync(path.join(folder, f), "utf8")))
        .filter((sql) => !/^(BEGIN|COMMIT);$/.test(sql)),
    );
    if (process.env.WRITE_GUARDS)
      await within(empty, async (pg) => {
        const made = await guardsOf((sql) => pg.$queryRawUnsafe(sql));
        fs.writeFileSync(FILE, `${JSON.stringify(made, null, 2)}\n`);
      });

    for (const name of stages) await mongo.db(name).dropDatabase();
    const rows = readLiveShaped();
    vi.stubEnv("SMS_CREDENTIALS_KEY", KEY);
    for (const row of [...rows.values()].flat())
      for (const name of Object.keys(row).filter((n) => n.endsWith("Encrypted")))
        row[name] = encryptSmsSecret(`${SECRET} ${name}`);
    vi.unstubAllEnvs();
    const expenses = rows.get("Expense")!;
    const [expense] = expenses;
    for (const amount of [...AWKWARD.map((n) => new Double(n)), Long.fromNumber(2 ** 40)])
      expenses.push({ ...expense, _id: new ObjectId(), amount });
    await write(mongo.db(SOURCE), rows);
    for (const stage of ["stage", "prepare"]) {
      const { code, why } = await command([stage], {
        IMPORT_SOURCE_MONGO_URI: mongoUri(SOURCE),
        IMPORT_STAGE_MONGO_URI: mongoUri(STAGE),
      });
      expect([why, code]).toEqual([undefined, 0]);
    }
    stageHash = JSON.stringify(await hashes(mongo.db(STAGE)));
    clean = await newDatabase(empty);
    const loaded = await load(clean);
    expect([loaded.why, loaded.code]).toEqual([undefined, 0]);
    verified = await verify(clean);
  });

  afterAll(async () => {
    for (const name of stages) await mongo.db(name).dropDatabase();
    await mongo.close();
    for (const name of databases.reverse())
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$disconnect();
    fs.rmSync(out, { recursive: true, force: true });
  });

  it("says go for a clean import, and compares all of it", async () => {
    expect(faults(verified)).toEqual({});
    expect([verified.code, verified.report.verdict]).toEqual([0, "GO"]);
    expect(verified.report.items).toHaveLength(9);
    expect(verified.printed).toMatch(/133 currency columns, [2-9] companies/);
    expect(verified.printed).toMatch(/[1-9]\d* credentials in 14 columns/);
    for (const { read, landed } of verified.report.models) expect(read).toBe(landed);
  });

  it("holds the migrations as they are now in guards.json", async () => {
    const now = await within(empty, (pg) => guardsOf((sql) => pg.$queryRawUnsafe(sql)));
    expect(JSON.parse(fs.readFileSync(FILE, "utf8"))).toEqual(now);
    expect(Object.keys(now.objects).length).toBeGreaterThan(1000);
  });

  describe("stops for one planted fault, and names it", () => {
    it("one cent in a money column that no route returns", async () => {
      // src/lib/prisma-client-options.ts hides it from every answer.
      const run = await planted(
        `UPDATE salary_advance SET recovered_amount = 0.01 WHERE id = (SELECT min(id) FROM salary_advance)`,
      );
      expect(faults(run)).toEqual({
        "4a": ["salary_advance.recovered_amount: 1 row not equal to the source"],
        "4b": ["salary_advance.recovered_amount: 1 total not equal (per company)"],
      });
      const lines = fs.readFileSync(path.join(run.folder, "private", "rows.ndjson"), "utf8");
      expect(JSON.parse(lines)).toMatchObject({
        ...{ table: "salary_advance", why: "empty in the source", source: null, target: "0.01" },
      });
    });

    it("one cent more in one row, and one cent moved between two rows", async () => {
      const ofOne = `SELECT id FROM expense WHERE amount BETWEEN 1 AND 100 ORDER BY id LIMIT 1`;
      const more = await planted(`UPDATE expense SET amount = amount + 0.01 WHERE id = (${ofOne})`);
      expect(faults(more)).toEqual({
        "4a": ["expense.amount: 1 row not equal to the source"],
        "4b": ["expense.amount: 1 total not equal (per company)"],
      });
      // The total of the company stays the same: only the rows can tell.
      const moved = await planted(
        `UPDATE expense SET amount = CASE amount WHEN 99.995 THEN 100.005 ELSE 0.995 END WHERE amount IN (99.995, 1.005)`,
      );
      expect(faults(moved)).toEqual({
        "4a": ["expense.amount: 2 rows not equal to the source"],
      });
    });

    it("one row moved between two companies, its amount unchanged", async () => {
      const run = await planted(
        `UPDATE expense SET company_id = (SELECT c.id FROM company c WHERE c.id <> company_id ORDER BY c.id LIMIT 1)
          WHERE id = (SELECT id FROM expense WHERE amount > 1 ORDER BY id LIMIT 1)`,
      );
      expect(faults(run)).toEqual({
        "4a": ["expense.company_id: 1 row of another company than in the source"],
        "4b": [
          "expense.(rows): 2 totals not equal (per company)",
          "expense.amount: 2 totals not equal (per company)",
        ],
      });
    });

    it("a line moved to another ledger account, and a minus before a zero", async () => {
      const run = await planted(
        `UPDATE journal_line l SET ledger_account_id = (SELECT a.id FROM ledger_account a
            WHERE a.company_id = l.company_id AND a.id <> l.ledger_account_id ORDER BY a.id LIMIT 1)
          WHERE id = (SELECT id FROM journal_line WHERE debit > 0 ORDER BY id LIMIT 1)`,
      );
      expect(Object.keys(faults(run))).toEqual(["4b"]);
      expect(faults(run)["4b"]).toContain(
        "journal_line.debit: 2 totals not equal (trial balance, per ledger account)",
      );
      const zero = await planted(
        `UPDATE expense SET amount = '-0' WHERE id = (SELECT id FROM expense WHERE amount::text = '0' LIMIT 1)`,
      );
      expect(faults(zero)).toEqual({ "4a": ["expense.amount: 1 row not equal to the source"] });
    });

    it("debits and credits that are not equal", async () => {
      const run = await planted(
        `UPDATE journal_line SET debit = debit + 1 WHERE id = (SELECT id FROM journal_line WHERE debit > 0 ORDER BY id LIMIT 1)`,
      );
      expect(faults(run)["4b"]).toContain(
        "journal_line: debits and credits are not equal in 1 book",
      );
    });

    it("a row that is missing, one too many, one there twice, one in an empty table", async () => {
      const missing = await planted(
        `DELETE FROM notification_delivery WHERE id = (SELECT min(id) FROM notification_delivery)`,
      );
      expect(Object.keys(faults(missing))).toEqual(["1", "4b"]);
      expect(faults(missing)["1"]).toEqual([
        expect.stringMatching(/^notification_delivery: 1 row missing, /),
      ]);

      const copy = (change: string) =>
        `INSERT INTO notification SELECT (jsonb_populate_record(n, '${change}')).*
           FROM notification n WHERE id = (SELECT min(id) FROM notification)`;
      const extra = await planted(copy(`{"id": "planted", "legacy_id": null}`));
      expect(faults(extra)["1"]).toEqual([
        expect.stringMatching(/^notification: 1 row that should not be there, /),
      ]);

      const twice = await planted(
        `DROP INDEX notification_legacy_id_key`,
        copy(`{"id": "planted"}`),
      );
      expect(faults(twice)["1"]).toEqual([
        expect.stringMatching(/^notification: 1 row there twice, /),
      ]);
      expect(faults(twice)["5"]).toEqual([
        "notification: index notification_legacy_id_key: missing",
      ]);

      const full = await planted(
        `INSERT INTO document_number_counter (id, company_id, kind, period, last_number, updated_at)
           SELECT 'planted', id, 'RECEIPT', '2026', 1, now() FROM company LIMIT 1`,
        `DELETE FROM user_utility_company WHERE ctid = (SELECT min(ctid) FROM user_utility_company)`,
      );
      expect(faults(full)).toEqual({
        "1": [
          expect.stringMatching(/^user_utility_company: 1 row missing, /),
          "document_number_counter: 1 row, and it must be empty",
        ],
      });
    });

    it("an old id left in a text, and a list of old ids that is too short", async () => {
      const run = await planted(
        `UPDATE expense SET description = 'see ' || (SELECT legacy_id FROM invoice LIMIT 1)
          WHERE id = (SELECT min(id) FROM expense)`,
      );
      expect(faults(run)).toEqual({ "3": ["expense.description: 1 old id in 1 row"] });
      const short = await planted(`DELETE FROM data_import.source_id WHERE model = 'Invoice'`);
      expect(Object.keys(faults(short))).toEqual(["3"]);
      expect(faults(short)["3"][0]).toMatch(
        /^Invoice: the list of old ids to look for holds 0, and the source [1-9]\d*$/,
      );
    });

    it("an index without its condition, a key not validated or switched off, a membership not set", async () => {
      const [{ name, table, text }] = await ask<{ name: string; table: string; text: string }>(
        clean,
        `SELECT indexname AS name, tablename AS "table", indexdef AS text FROM pg_indexes
          WHERE schemaname = 'public' AND indexdef LIKE '% WHERE %' ORDER BY 1 LIMIT 1`,
      );
      const run = await planted(
        `DROP INDEX "${name}"`,
        text.replace("UNIQUE ", "").replace(/ WHERE .*$/, ""),
        `ALTER TABLE invoice DROP CONSTRAINT invoice_tenant_id_fkey`,
        `ALTER TABLE invoice ADD CONSTRAINT invoice_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenant(id)
           ON UPDATE CASCADE ON DELETE RESTRICT NOT VALID`,
        `ALTER TABLE payroll_line DISABLE TRIGGER ALL`,
        `UPDATE company SET current_membership_id = NULL WHERE id =
           (SELECT id FROM company WHERE current_membership_id IS NOT NULL LIMIT 1)`,
      );
      expect(Object.keys(faults(run))).toEqual(["5"]);
      expect([...faults(run)["5"]].sort()).toEqual(
        [
          `${table}: index ${name}: not as the migrations make it`,
          "invoice: constraint invoice_tenant_id_fkey: not validated",
          "payroll_line: a trigger or foreign key is switched off",
          "company.current_membership_id: 1 row not as in the source",
        ].sort(),
      );
    });

    it("a number that is not the source's, and a counter below the highest one", async () => {
      const receipt = await planted(
        `UPDATE financial_payment SET receipt_number = 'RCP-2026-99999' WHERE id = (SELECT min(id) FROM financial_payment)`,
      );
      expect(Object.keys(faults(receipt))).toEqual(["6"]);
      expect(faults(receipt)["6"]).toEqual([
        expect.stringMatching(/^receipts: the highest number is not the source's, for /),
      ]);
      const journal = await planted(
        `UPDATE journal_entry SET is_manual = true, number = 900 WHERE id = (SELECT min(id) FROM journal_entry)`,
      );
      expect(faults(journal)["6"]).toContain(
        "books_settings.last_manual_journal_number: below the highest number of manual journals, for 1 company",
      );
      const sales = await planted(
        `DELETE FROM pos_sale_counter`,
        `UPDATE pos_sale SET sale_number = 'POS-00900' WHERE id = (SELECT min(id) FROM pos_sale)`,
      );
      expect(faults(sales)["6"]).toContain(
        "pos_sale_counter.last_number: below the highest number of shop sales, for 1 company",
      );
    });

    it("a credential that does not decrypt, or is gone, or another key", async () => {
      const column = "company_sms_settings.api_password_encrypted";
      const [first] = await ask<{ v: string }>(
        clean,
        `SELECT api_password_encrypted AS v FROM company_sms_settings WHERE api_password_encrypted <> '' LIMIT 1`,
      );
      const bytes = Buffer.from(first.v, "base64");
      bytes[40] ^= 1;
      const set = (value: string) =>
        `UPDATE company_sms_settings SET api_password_encrypted = ${value} WHERE api_password_encrypted = '${first.v}'`;
      const run = await planted(set(`'${bytes.toString("base64")}'`));
      expect(faults(run)).toEqual({
        "7": [
          expect.stringMatching(new RegExp(`^${column}: 1 of \\d+ do not decrypt$`)),
          `${column}: 1 not what the source holds`,
        ],
      });
      expect(faults(await planted(set("''")))).toEqual({
        "7": [`${column}: 1 not what the source holds`],
      });
      const other = await verify(clean, STAGE, [], "another key");
      expect([other.code, Object.keys(faults(other))]).toEqual([1, ["7"]]);
    });
  });

  it("stops for refused rows no rule covers, and passes the same rows under a rule", async () => {
    const add = (db: Db, ...rows: Document[]) =>
      (async () => {
        const batches = db.collection("SmsBatch");
        const { _id, ...batch } = (await batches.findOne({}))!;
        for (const row of rows) await batches.insertOne({ ...batch, ...row });
      })();
    const bad = [NaN, Infinity, "12", Decimal128.fromString("12"), 1.5];
    const counts = [...bad, Long.fromNumber(12)].map((recipientCount) => ({ recipientCount }));
    const unruled = await copyOfStage("unruled", (db) =>
      add(db, ...counts, { _id: "not an id", recipientCount: 1 }),
    );
    const target = await newDatabase(empty);
    expect((await load(target, unruled)).code).toBe(1);
    expect(faults(await verify(target, unruled))).toEqual({
      "2": [
        "SmsBatch.id: 1 refused (bad-type), under no written rule",
        "SmsBatch.recipientCount: 5 refused (bad-number), under no written rule",
      ],
    });

    const file = path.join(out, "rules.json");
    const decided = { why: "a test", decidedBy: "nobody", date: "2026-12-20" };
    const rule = { model: "SmsBatch", column: "recipientCount", reason: "bad-number" };
    fs.writeFileSync(file, JSON.stringify([{ ...rule, action: "leave-out", ...decided }]));
    const stage = await copyOfStage("ruled", (db) => add(db, ...counts));
    const ruled = await newDatabase(empty);
    expect((await load(ruled, stage, `--rules=${file}`)).code).toBe(0);
    const passed = await verify(ruled, stage, [`--rules=${file}`]);
    expect([faults(passed), passed.code]).toEqual([{}, 0]);
    // Without its rules it is not the import that this run was asked about.
    const without = await verify(ruled, stage);
    expect(Object.keys(faults(without))).toEqual(["0", "2"]);
    expect(faults(without)["0"][0]).toContain("another --rules");
  });

  it("stops when two entries of one moment would give an owner another balance", async () => {
    // The application takes the highest id of one moment, and the import gives new ids.
    const model = "OwnerLedgerTransaction";
    let ids: ObjectId[];
    do ids = [new ObjectId(), new ObjectId()];
    while (newId(model, String(ids[0])) < newId(model, String(ids[1])));
    const stage = await copyOfStage("moment", async (db) => {
      const ledger = db.collection(model);
      const entry = (await ledger.findOne({ isDeleted: false }))!;
      const createdAt = new Date("2027-01-01T00:00:00Z");
      for (const [i, _id] of ids.entries())
        await ledger.insertOne({ ...entry, _id, createdAt, runningBalance: 100 + i });
    });
    const target = await newDatabase(empty);
    expect((await load(target, stage)).code).toBe(0);
    expect(faults(await verify(target, stage))).toEqual({
      "4b": [
        "owner_ledger_transaction.running_balance: 1 total not equal (owner balances, as the application shows them)",
      ],
    });
  });

  it("compares the old ids that stay with the agreed counts, when they are given", async () => {
    const file = path.join(out, "expect.json");
    fs.writeFileSync(file, JSON.stringify(verified.report.noneLeft));
    const agreed = await verify(clean, STAGE, [`--expect=${file}`]);
    expect([agreed.code, agreed.printed.includes("NOT YET AGREED")]).toEqual([0, false]);

    const target = await newDatabase(clean);
    await tell(
      target,
      `UPDATE expense SET description = 'abcdefabcdefabcdefabcdef' WHERE id = (SELECT min(id) FROM expense)`,
    );
    const unasked = await verify(target);
    expect(unasked.code).toBe(0);
    expect(unasked.printed).toMatch(
      /unknown: \d+ ids?, NOT YET AGREED\n.*expense.description: 1 /s,
    );
    const asked = await verify(target, STAGE, [`--expect=${file}`]);
    expect([asked.code, faults(asked)]).toEqual([
      1,
      { "3": ["unknown, expense.description: 1 in 1 row, and 0 in 0 were agreed"] },
    ]);
    fs.writeFileSync(file, `{"carried": {}}`);
    expect((await verify(clean, STAGE, [`--expect=${file}`])).code).toBe(2);
  });

  it("never passes what it could not ask", async () => {
    const keyless = await verify(clean, STAGE, [], "");
    expect([keyless.code, keyless.report.verdict]).toEqual([2, "COULD NOT ANSWER"]);
    expect(faults(keyless)).toEqual({
      "7": ["could not finish: SMS_CREDENTIALS_KEY is not set, so no credential can be tried"],
    });
    const unloaded = await verify(empty);
    expect(unloaded.code).not.toBe(0);
    expect(faults(unloaded)["0"]).toEqual([
      "could not finish: the target does not hold a finished import",
    ]);
    const changed = await copyOfStage("changed", async () => undefined);
    await mongo
      .db(changed)
      .collection("Notification")
      .updateOne({}, { $set: { title: "x" } });
    const stale = await verify(clean, changed);
    expect([stale.code, faults(stale)]).toEqual([
      2,
      { "0": ["could not finish: the staging copy has changed since it was prepared"] },
    ]);
  });

  it("goes to this computer only, and cannot write", async () => {
    const far = (env: Record<string, string>) =>
      command(["verify", `--target=${clean}`, KNOWN], {
        IMPORT_STAGE_MONGO_URI: mongoUri(STAGE),
        IMPORT_TARGET_POSTGRES_URL: pgUrl(clean),
        ...env,
      });
    const postgres = await far({
      IMPORT_TARGET_POSTGRES_URL: `postgresql://db.example.test/${clean}`,
    });
    expect([postgres.code, postgres.why]).toEqual([2, "the target must be on this computer"]);
    const other = await far({ IMPORT_STAGE_MONGO_URI: "mongodb://db.example.test/import_stage_x" });
    expect([other.code, other.why]).toEqual([2, "the staging copy must be on this computer"]);

    const target = await ReadOnlyTarget.open(localTarget(`${pgUrl(clean)}?host=elsewhere`, clean));
    try {
      await expect(target.view((ask) => ask(`DELETE FROM notification`))).rejects.toThrow(/25006/);
    } finally {
      await target.close();
    }
    expect(JSON.stringify(await hashes(mongo.db(STAGE)))).toBe(stageHash);
  });

  it("refuses a second prepare while one runs, and goes on after one that was cut off", async () => {
    const stage = await copyOfStage("lock", async () => undefined);
    const marker = mongo.db(stage).collection(MARKER);
    const prepare = () => command(["prepare"], { IMPORT_STAGE_MONGO_URI: mongoUri(stage) });
    const { steps } = (await marker.findOne({}))!;
    expect(steps).toHaveLength(5);
    await marker.updateOne({}, { $set: { status: "preparing", lockedBy: process.pid } });
    const second = await prepare();
    expect([second.code, second.why]).toEqual([
      2,
      `another prepare is running on this copy (process ${process.pid})`,
    ]);
    // No process has this number.
    await marker.updateOne({}, { $set: { lockedBy: 2 ** 30 + 1 } });
    expect((await prepare()).code).toBe(0);
    const after = (await marker.findOne({}))!;
    expect([after.status, after.lockedBy]).toEqual(["prepared", undefined]);
  });

  it("shows no credential, address, row id or amount", async () => {
    const [{ id }] = await ask<{ id: string }>(
      clean,
      `SELECT legacy_id AS id FROM expense LIMIT 1`,
    );
    const { host, password } = new URL(PG);
    const all = shown.join("\n");
    expect(all.length).toBeGreaterThan(10_000);
    const never = [SECRET, KEY, id, "123456789.12", new URL(MONGO).host, host, `:${password}@`];
    for (const text of never) expect(all).not.toContain(text);
  });
});
