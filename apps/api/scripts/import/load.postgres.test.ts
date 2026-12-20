/*
 * The whole import, from live-shaped data to PostgreSQL: stage, prepare and load, on a real mongod and
 * a real PostgreSQL with every migration applied.
 *
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:<port>/?replicaSet=rs0&directConnection=true \
 *   LEDGER_TOTALS_PG_URL=postgresql://... npx vitest run scripts/import/load.postgres.test.ts
 */
import { spawn } from "child_process";
import fs from "fs";
import { createRequire } from "module";
import os from "os";
import path from "path";
import { MongoClient, ObjectId, type Db, type Document } from "mongodb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sqlStatements, type Raw } from "../../src/test-support/pg-race";
import { main } from "./import-data";
import { settled } from "./load/before";
import { newId } from "./load/ids";
import type { LoadReport } from "./load/load";
import type { Found, NoneLeftReport } from "./load/none-left";
import type { Kept, Refusal } from "./load/rows";
import { MARKER } from "./load/stage";
import { readLiveShaped, type Rows } from "./test-data/make-live-shaped";

const MONGO = process.env.TIER2_INDEX_TEST_URL ?? "";
const PG = process.env.LEDGER_TOTALS_PG_URL ?? "";
const given = /^mongodb:\/\/127\.0\.0\.1:\d+\/\?/.test(MONGO) && PG !== "";
const API = path.join(__dirname, "..", "..");
const SOURCE = "import_source_live_test";
const STAGE = "import_stage_live_test";
/** In every planted value that could be personal or secret; it must never be printed or written. */
const SECRET = "Planted-Person-0634555777";
const KNOWN = "--known-field=Company.businessType";
const mongoUri = (database: string) => MONGO.replace("/?", `/${database}?`);
const pgUrl = (database: string) => {
  const url = new URL(PG);
  url.pathname = `/${database}`;
  return url.href;
};

interface Run {
  code: number;
  printed: string;
  why?: string;
  report: LoadReport & { verdict: string };
  refused: Refusal[];
  kept: Kept[];
  /** Everything the command printed or wrote, the private folder of `prepare` left out. */
  all: string;
}

const DELETED_PLAN = "f00df00df00df00df00df00d";
const ON_DELETED_PLAN = "f00df00df00df00df00df00e";
describe.skipIf(!given)("the data import, from live-shaped data to PostgreSQL", () => {
  vi.setConfig({ testTimeout: 300_000, hookTimeout: 300_000 });
  const { plans, input } = settled();
  const collectionOf = (model: string) => plans.get(model)!.collection;
  const { PrismaClient } = createRequire(__filename)(
    path.join(API, "node_modules", ".prisma", "client-postgres"),
  );
  let mongo: MongoClient;
  let admin: Raw;
  let out: string;
  let runs = 0;
  const databases: string[] = [];
  const stages = new Set([SOURCE, STAGE]);
  const everything: string[] = [];

  function client(database: string): Raw {
    return new PrismaClient({ datasources: { db: { url: pgUrl(database) } }, log: [] });
  }
  async function ask<T = Document>(database: string, sql: string): Promise<T[]> {
    const pg = client(database);
    try {
      return await pg.$queryRawUnsafe<T[]>(sql);
    } finally {
      await pg.$disconnect();
    }
  }
  async function tell(database: string, ...statements: string[]): Promise<void> {
    const pg = client(database);
    try {
      for (const sql of statements) await pg.$executeRawUnsafe(sql);
    } finally {
      await pg.$disconnect();
    }
  }
  /** After a given database that is itself a scratch one, so that it is clear whose these are. */
  const PREFIX = `${/\/(p202_\w+)/.exec(PG)?.[1] ?? "p202"}_import_${process.pid}`;
  const TEMPLATE = `${PREFIX}_0`;
  /** An empty database with every migration, or a copy of another one. */
  async function newTarget(from = TEMPLATE): Promise<string> {
    const name = `${PREFIX}_${databases.length}`;
    databases.push(name);
    await admin.$executeRawUnsafe(
      `CREATE DATABASE "${name}"${name === TEMPLATE ? "" : ` TEMPLATE "${from}"`}`,
    );
    return name;
  }

  async function command(args: string[], env: Record<string, string>): Promise<Run> {
    const printed: string[] = [];
    const keep = (text: unknown) => {
      printed.push(String(text));
      return true;
    };
    const spies = [process.stdout, process.stderr].map((stream) =>
      vi.spyOn(stream, "write").mockImplementation(keep as never),
    );
    const folder = path.join(out, `run-${(runs += 1)}`);
    let code: number;
    try {
      code = await main([...args, `--out=${folder}`], env);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
    return { code, ...readRun(folder, printed.join("")) };
  }
  function readRun(folder: string, printed: string): Omit<Run, "code"> {
    const read = (name: string) => {
      const file = path.join(folder, name);
      return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    };
    const lines = (name: string) =>
      read(name)
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    const report = JSON.parse(read("report.json") || "{}");
    const all = [printed, read("report.json"), read("refused.ndjson"), read("kept.ndjson")].join(
      "\n",
    );
    everything.push(all);
    return {
      printed,
      why: report.why,
      report,
      refused: lines("refused.ndjson"),
      kept: lines("kept.ndjson"),
      all,
    };
  }
  const load = (target: string, stage = STAGE, ...args: string[]) =>
    command(["load", `--target=${target}`, KNOWN, ...args], {
      IMPORT_STAGE_MONGO_URI: mongoUri(stage),
      IMPORT_TARGET_POSTGRES_URL: pgUrl(target),
    });
  const checksums = (run: Run) =>
    Object.fromEntries(run.report.models.map((m) => [m.model, [m.landed, m.refused, m.checksum]]));

  async function write(db: Db, rows: Rows): Promise<void> {
    await db.dropDatabase();
    for (const [collection, list] of rows) {
      await db.createCollection(collection);
      if (list.length) await db.collection(collection).insertMany(list);
    }
  }
  const hashOf = async (database: string) =>
    (await mongo.db(database).command({ dbHash: 1 })).md5 as string;

  /** A prepared copy with something changed in it, as if the source had held it. */
  async function copyOfStage(
    name: string,
    change: (db: Db) => Promise<void>,
    stage = STAGE,
  ): Promise<string> {
    const database = `import_stage_${name}_test`;
    stages.add(database);
    const from = mongo.db(stage);
    const to = mongo.db(database);
    const rows: Rows = new Map();
    for (const c of await from.listCollections().toArray())
      rows.set(c.name, await from.collection(c.name).find().toArray());
    await write(to, rows);
    await change(to);
    const { [MARKER]: _marker, ...prepared } = (await to.command({ dbHash: 1 })).collections;
    await to.collection(MARKER).updateOne({}, { $set: { runId: name, prepared } });
    return database;
  }

  let clean: Run;
  let cleanTarget: string;
  let sourceHash: string;

  beforeAll(async () => {
    mongo = await new MongoClient(MONGO).connect();
    out = fs.mkdtempSync(path.join(os.tmpdir(), "import-load-"));
    const pg = new URL(PG);
    admin = client(pg.pathname.slice(1));
    await newTarget();
    const folder = path.join(API, "prisma", "migrations-postgres");
    const files = fs.readdirSync(folder).filter((f) => f.endsWith(".sql"));
    await tell(
      TEMPLATE,
      ...files
        .sort()
        .flatMap((f) => sqlStatements(fs.readFileSync(path.join(folder, f), "utf8")))
        .filter((sql) => !/^(BEGIN|COMMIT);$/.test(sql)),
    );

    for (const name of stages) await mongo.db(name).dropDatabase();
    const rows = readLiveShaped();
    // Also a deleted plan that never had a version, with a price of its own.
    const plans = rows.get("SubscriptionPlan")!;
    const { currentVersion: _none, ...plan } = plans[0];
    plans.push({
      ...plan,
      _id: new ObjectId(DELETED_PLAN),
      name: "Deleted plan",
      monthlyPrice: 37.5,
      isDeleted: true,
    });
    // And a membership still on it.
    const memberships = rows.get("CompanyMembership")!;
    memberships.push({
      ...memberships[0],
      _id: new ObjectId(ON_DELETED_PLAN),
      planId: new ObjectId(DELETED_PLAN),
    });
    await write(mongo.db(SOURCE), rows);
    sourceHash = await hashOf(SOURCE);
    const env = {
      IMPORT_SOURCE_MONGO_URI: mongoUri(SOURCE),
      IMPORT_STAGE_MONGO_URI: mongoUri(STAGE),
    };
    const staged = await command(["stage"], env);
    expect(staged.printed).toContain("COPIED");
    const prepared = await command(["prepare"], env);
    expect(prepared.printed).toContain("PREPARED");
    cleanTarget = await newTarget();
    clean = await load(cleanTarget);
  });

  afterAll(async () => {
    for (const name of stages) await mongo.db(name).dropDatabase();
    await mongo.close();
    for (const name of databases.reverse())
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$disconnect();
    fs.rmSync(out, { recursive: true, force: true });
  });

  /** What PostgreSQL holds, as text. */
  const tableOf = (model: string) => input.postgres.models.get(model)!.collection;
  const inCopy = async (stage: string, model: string) =>
    (await mongo.db(stage).collection(collectionOf(model)).find().toArray()) as Document[];
  /** For every model: rows in the copy = rows in PostgreSQL + rows listed as refused. Counted here. */
  async function countersAddUp(run: Run, target: string, stage: string): Promise<void> {
    const landed = await ask<{ model: string; n: number }>(
      target,
      [...plans.keys()]
        .map((m) => `SELECT '${m}' AS model, count(*)::int AS n FROM "${tableOf(m)}"`)
        .join(" UNION ALL "),
    );
    const counted: Record<string, number[]> = {};
    const expected: Record<string, number[]> = {};
    for (const { model, n } of landed) {
      const read = await mongo.db(stage).collection(collectionOf(model)).countDocuments();
      const refused = run.refused.filter((r) => r.model === model).length;
      counted[model] = [read, n, refused];
      expected[model] = [n + refused, n, refused];
    }
    expect(counted).toEqual(expected);
    const reported = run.report.models.filter((m) => plans.has(m.model));
    expect(
      Object.fromEntries(reported.map((m) => [m.model, [m.read, m.landed, m.refused]])),
    ).toEqual(counted);
  }

  it("loads every row of live-shaped data, and refuses none", async () => {
    expect(clean.refused).toEqual([]);
    expect(clean.printed).toContain("LOADED (exit code 0)");
    expect(clean.code).toBe(0);
    await countersAddUp(clean, cleanTarget, STAGE);
    const empty = clean.report.models.filter((m) => !m.read).map((m) => m.model);
    // The fill scripts make the rows of these from others; every copied model has rows.
    expect(empty.filter((m) => input.declaration.tables.live.includes(m))).toEqual([]);
  });

  it("holds the same values and the same links as the copy, compared by this test itself", async () => {
    const oldIds = new Map<string, Map<string, string>>();
    for (const model of plans.keys()) {
      const rows = await ask<{ id: string; old: string }>(
        cleanTarget,
        `SELECT id, legacy_id AS old FROM "${tableOf(model)}"`,
      );
      oldIds.set(model, new Map(rows.map((r) => [r.id, r.old])));
    }
    const listed = new Set(clean.kept.map((k) => `${k.model}.${k.column} ${k.oldId}`));
    const differ: string[] = [];
    let compared = 0;
    for (const plan of plans.values()) {
      const rows = await ask(cleanTarget, `SELECT * FROM "${plan.table}"`);
      const there = new Map(rows.map((r) => [r.legacy_id, r]));
      for (const row of await inCopy(STAGE, plan.model)) {
        const made = there.get(String(row._id))!;
        for (const c of plan.columns) {
          const label = `${plan.model}.${c.name}`;
          if (c.name === "id" || c.derived || c.idsInside || c.link?.to) continue;
          if (listed.has(`${label} ${row._id}`)) continue;
          const from = row[c.source] ?? (c.isList ? [] : null);
          const to = made[c.column];
          compared += 1;
          // A link is compared by the old id of the row it leads to.
          const ids = c.link?.target && oldIds.get(c.link.target)!;
          const expected = ids && from !== null ? [from].flat().map(String) : from;
          const found = ids && to !== null ? [to].flat().map((id) => ids.get(id)) : to;
          if (from === null && c.takesDefault) continue;
          if (JSON.stringify(sorted(found)) !== JSON.stringify(sorted(expected)))
            differ.push(label);
        }
      }
    }
    expect([...new Set(differ)]).toEqual([]);
    expect(compared).toBeGreaterThan(50_000);
  });

  it("gives a deleted plan its version 1 at its own price, and pins its membership to it", async () => {
    const versions = await ask(
      cleanTarget,
      `SELECT v.version, v.monthly_price AS price, m.legacy_id AS membership
         FROM subscription_plan_version v JOIN subscription_plan p ON p.id = v.plan_id
         LEFT JOIN company_membership m ON m.plan_version_id = v.id AND m.plan_id = p.id
        WHERE p.legacy_id = '${DELETED_PLAN}' AND p.is_deleted`,
    );
    expect(versions).toEqual([{ version: 1, price: 37.5, membership: ON_DELETED_PLAN }]);
  });

  it("keeps history that names a deleted record, and lists it", async () => {
    const kinds = clean.kept.map((k) => `${k.model}.${k.column} ${k.kind}`);
    for (const line of [
      "AuditLog.entityId target-deleted",
      "AuditLog.userId target-deleted",
      "AuditLog.entityId not-an-id",
      "JournalEntry.sourceId target-deleted",
      "JournalEntry.createdById target-deleted",
      "OutboundMessage.relatedId free-text-kind",
    ])
      expect(kinds).toContain(line);
    const [gone] = clean.kept.filter((k) => k.model === "JournalEntry" && k.column === "sourceId");
    const [{ source_id }] = await ask(
      cleanTarget,
      `SELECT source_id FROM journal_entry WHERE legacy_id = '${gone.oldId}'`,
    );
    expect(source_id).toBe(newId(gone.target!, gone.targetOldId!));
  });

  it("sets what it wrote empty at first, fills the tables made from lists, and voids cancelled bills", async () => {
    const companies = await ask(
      cleanTarget,
      `SELECT c.legacy_id AS company, m.legacy_id AS membership FROM company c
         JOIN company_membership m ON m.id = c.current_membership_id`,
    );
    const expected = (await inCopy(STAGE, "Company")).filter((c) => c.currentMembershipId);
    expect(companies).toEqual(
      expected.map((c) => ({ company: String(c._id), membership: String(c.currentMembershipId) })),
    );
    expect(expected.length).toBeGreaterThan(0);
    const joined = Object.keys(input.declaration.tables.join).map(
      (m) => clean.report.models.find((r) => r.model === m)!.landed,
    );
    expect(joined).toEqual([2, 3, 2]);
    const bills = await ask(
      cleanTarget,
      `SELECT status::text AS status, is_voided AS voided, count(*)::int AS n FROM utility_bill GROUP BY 1, 2 ORDER BY 1`,
    );
    expect(bills).toEqual([
      { status: "CANCELLED", voided: true, n: 2 },
      { status: "DRAFT", voided: false, n: 1 },
      { status: "PAID", voided: false, n: 1 },
      { status: "SENT", voided: false, n: 1 },
    ]);
  });

  it("gives equal checksums on a second empty database, whatever the size of a batch", async () => {
    const second = await load(await newTarget(), STAGE, "--batch=37");
    expect(second.code).toBe(0);
    expect(checksums(second)).toEqual(checksums(clean));
    expect(second.kept).toEqual(clean.kept);
  });

  it("writes nothing when it has finished already, and stops when a row was changed since", async () => {
    const before = await ask(cleanTarget, `SELECT max(xmin::text::bigint)::text AS x FROM invoice`);
    const again = await load(cleanTarget);
    expect([again.code, again.report.wroteNothing]).toEqual([0, true]);
    expect(checksums(again)).toEqual(checksums(clean));
    expect(
      await ask(cleanTarget, `SELECT max(xmin::text::bigint)::text AS x FROM invoice`),
    ).toEqual(before);

    const one = `WHERE id = (SELECT min(id) FROM invoice)`;
    await tell(cleanTarget, `UPDATE invoice SET balance = balance + 0.01 ${one}`);
    const changed = await load(cleanTarget);
    expect([changed.code, changed.why]).toEqual([
      2,
      "Invoice: the table is not what the import wrote",
    ]);
  });

  it("goes on after it was killed in the middle of a model, and in the last step", async () => {
    const target = await newTarget();
    const lines = (await inCopy(STAGE, "JournalLine")).map((r) => String(r._id)).sort();
    const holder = client(`${target}`);
    // The import waits at one row, so that it is certainly in the middle when it is killed.
    const waitAt = (table: string, when: string) => [
      `CREATE OR REPLACE FUNCTION test_wait() RETURNS trigger LANGUAGE plpgsql AS $f$
         BEGIN PERFORM pg_advisory_xact_lock_shared(42); RETURN NEW; END $f$`,
      `CREATE TRIGGER test_wait BEFORE INSERT ON "${table}" FOR EACH ROW ${when} EXECUTE FUNCTION test_wait()`,
    ];
    const killAtTheWait = async () => {
      const folder = path.join(out, `killed-${(runs += 1)}`);
      const child = spawn(
        process.execPath,
        [
          ...["-r", "ts-node/register/transpile-only", "-r", "tsconfig-paths/register"],
          ...["scripts/import/import-data.ts", "load"],
          ...[`--target=${target}`, KNOWN, "--batch=200", `--out=${folder}`],
        ],
        {
          cwd: API,
          stdio: "ignore",
          env: {
            ...process.env,
            IMPORT_STAGE_MONGO_URI: mongoUri(STAGE),
            IMPORT_TARGET_POSTGRES_URL: pgUrl(target),
          },
        },
      );
      const ended = new Promise((resolve) => child.on("exit", (code) => resolve(code ?? "killed")));
      let exited = false;
      void ended.then(() => (exited = true));
      const waiting = () =>
        holder.$queryRawUnsafe<{ pid: number }[]>(
          `SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND objid = 42 AND NOT granted`,
        );
      let found = await waiting();
      while (!found.length && !exited) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        found = await waiting();
      }
      expect(found).toHaveLength(1);
      child.kill("SIGKILL");
      expect(await ended).toBe("killed");
      await holder.$queryRawUnsafe(`SELECT pg_terminate_backend(${found[0].pid}, 10000)`);
    };
    try {
      await holder.$executeRawUnsafe(`SELECT pg_advisory_lock(42)`);
      for (const sql of waitAt("journal_line", `WHEN (NEW.legacy_id = '${lines[700]}')`))
        await holder.$executeRawUnsafe(sql);
      await killAtTheWait();
      const [{ n }] = await holder.$queryRawUnsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM journal_line`,
      );
      expect(n).toBe(600);

      await holder.$executeRawUnsafe(`DROP TRIGGER test_wait ON journal_line`);
      for (const sql of waitAt("user_utility_company", "")) await holder.$executeRawUnsafe(sql);
      await killAtTheWait();
      const [run] = await holder.$queryRawUnsafe<Document[]>(
        `SELECT status, (SELECT count(*)::int FROM company WHERE current_membership_id IS NOT NULL) AS set
           FROM data_import.run`,
      );
      expect(run).toEqual({ status: "loading", set: 0 });
      await holder.$executeRawUnsafe(`DROP TRIGGER test_wait ON user_utility_company`);
      await holder.$queryRawUnsafe(`SELECT pg_advisory_unlock(42)`);
    } finally {
      await holder.$disconnect();
    }
    const resumed = await load(target);
    expect(resumed.why).toBeUndefined();
    expect([resumed.code, resumed.report.wroteNothing]).toEqual([0, false]);
    expect(checksums(resumed)).toEqual(checksums(clean));
    expect(resumed.kept).toEqual(clean.kept);
  });

  describe("ids held outside a relation, and the check that none is left", () => {
    const check = async (target: string) => {
      const run = await command(["none-left", `--target=${target}`], {
        IMPORT_TARGET_POSTGRES_URL: pgUrl(target),
      });
      return { ...run, report: run.report as unknown as NoneLeftReport & { verdict: string } };
    };
    const names = (list: Found[]) => list.map((f) => `${f.table}.${f.column}`);
    const table = "a_table_nobody_declared";
    let stage: string;
    let target: string;
    /** The old ids that were planted, by model. */
    const old: Record<string, string> = {};
    let entry: ObjectId;
    /** The old id of a record deleted for good, which history still names. */
    let gone: string;
    /** An entry whose source is text with that id inside. */
    const aboutGone = new ObjectId();
    const last = () => new ObjectId(`ffff${String(new ObjectId()).slice(4)}`);
    const ofAFee = last();

    beforeAll(async () => {
      stage = await copyOfStage("ids", async (db) => {
        const of = (model: string) => db.collection(collectionOf(model));
        for (const model of ["Building", "Person", "Expense", "Allowance", "Company", "Tenant"])
          old[model] = String((await of(model).findOne({}, { sort: { _id: -1 } }))!._id);
        const set = async (model: string, change: Document) => {
          const row = (await of(model).findOne({}, { sort: { _id: 1 } }))!;
          await of(model).updateOne({ _id: row._id }, { $set: change });
        };
        await set("JournalLine", { buildingId: new ObjectId(old.Building) });
        entry = new ObjectId();
        const { reversalOfId: _r, ...good } = (await of("JournalEntry").findOne({
          sourceType: "EXPENSE",
        }))!;
        await of("JournalEntry").insertOne({
          ...good,
          _id: entry,
          sourceId: old.Expense,
          postingKey: `${old.Company}:EXPENSE:${old.Expense}:reversed:${entry}`,
        });
        await set("UnitEvent", {
          personIds: [new ObjectId(old.Person)],
          summary: {
            facts: {
              state: { ownerUserId: old.Person, [old.Building]: [{ deep: `x:${old.Tenant}` }] },
            },
          },
        });
        await set("PayrollLine", {
          allowanceBreakdown: [{ id: old.Allowance, name: "a", amount: 1.1 }],
        });
        await set("AuditLog", {
          newData: { id: old.Building, list: [old.Tenant] },
          description: `Changed ${old.Building}`,
        });
        await set("OutboundMessage", { relatedType: "a free text", relatedId: old.Tenant });

        gone = clean.kept.find(
          (k) => `${k.model}.${k.column}` === "JournalEntry.sourceId",
        )!.targetOldId!;
        await of("JournalEntry").insertOne({
          ...good,
          _id: aboutGone,
          sourceType: "OPENING_CATCH_UP",
          sourceId: `batch:${gone}`,
          postingKey: `${old.Company}:OPENING_CATCH_UP:batch:${gone}`,
        });
        // A log line about a table neither schema has: one names an id the import knows, one does not.
        // Both sort last, because the tests read the first line.
        const { _id, ...line } = (await of("AuditLog").findOne({ entityType: "PROCESS" }))!;
        for (const [id, entityId] of [
          [ofAFee, old.Tenant],
          [last(), String(_id).replace(/^.{4}/, "abcd")],
        ])
          await of("AuditLog").insertOne({
            ...line,
            _id: id as ObjectId,
            entityType: "SYSTEM_FEE",
            entityId,
          });
        for (const model of ["SmsMessage", "Notification"])
          await set(model, { body: `See ${old.Building}` });
      });
      target = await newTarget();
      expect((await load(target, stage)).code).toBe(0);
    });

    it("translates one of each kind, and leaves evidence byte for byte", async () => {
      const now: Record<string, string> = {};
      for (const model of Object.keys(old))
        [{ id: now[model] }] = await ask<{ id: string }>(
          target,
          `SELECT id FROM "${tableOf(model)}" WHERE legacy_id = '${old[model]}'`,
        );
      const first = async (model: string, columns: string, by = "ASC") =>
        (
          await ask(
            target,
            `SELECT ${columns} FROM "${tableOf(model)}" ORDER BY legacy_id ${by} LIMIT 1`,
          )
        )[0];
      const { id: newEntry, ...posted } = (
        await ask(
          target,
          `SELECT id, source_id, posting_key FROM journal_entry WHERE legacy_id = '${entry}'`,
        )
      )[0];
      expect({
        one: await first("JournalLine", "building_id"),
        bySibling: posted.source_id,
        text: posted.posting_key,
        listAndJson: await first("UnitEvent", "person_ids, summary"),
        json: await first("PayrollLine", "allowance_breakdown"),
        evidence: await first("AuditLog", "new_data, description"),
      }).toEqual({
        one: { building_id: now.Building },
        bySibling: now.Expense,
        text: `${now.Company}:EXPENSE:${now.Expense}:reversed:${newEntry}`,
        listAndJson: {
          person_ids: [now.Person],
          summary: {
            facts: {
              state: { ownerUserId: now.Person, [now.Building]: [{ deep: `x:${now.Tenant}` }] },
            },
          },
        },
        json: { allowance_breakdown: [{ id: now.Allowance, name: "a", amount: 1.1 }] },
        evidence: {
          new_data: { id: old.Building, list: [old.Tenant] },
          description: `Changed ${old.Building}`,
        },
      });
    });

    it("finds none left, does not report evidence, and changes nothing", async () => {
      const run = await check(target);
      const { report } = run;
      expect([run.code, report.verdict, run.why]).toEqual([0, "NONE LEFT", undefined]);
      expect(report.left).toEqual([]);
      // Free text that the load carried and listed is counted apart; so is the id of a deleted record.
      // And under a kind that names no row here, by the name of the kind.
      const SYSTEM_FEE = 1;
      expect(report.carried).toEqual([
        { table: "audit_log", column: "entity_id", rows: 1, ids: 1, kinds: { SYSTEM_FEE } },
        { table: "outbound_message", column: "related_id", rows: 1, ids: 1 },
      ]);
      expect(report.unknown).toContainEqual({
        ...{ table: "audit_log", column: "entity_id", rows: 1, ids: 1, kinds: { SYSTEM_FEE } },
      });
      expect(run.printed).toContain("audit_log.entity_id: 1 in 1 rows (SYSTEM_FEE 1)");
      // One of them is in a column of ids, under a kind that holds text.
      expect(report.deleted).toHaveLength(2);
      expect(report.deleted).toEqual(
        expect.arrayContaining([
          { table: "journal_entry", column: "source_id", rows: 1, ids: 1 },
          { table: "journal_entry", column: "posting_key", rows: 4, ids: 4 },
        ]),
      );
      // It says which table it is at.
      const at = [...run.printed.matchAll(/^searching (\w+) \(table (\d+) of (\d+)\)$/gm)];
      expect(at.map((m) => Number(m[2]))).toEqual(at.map((_m, i) => i + 1));
      expect([at.length, Number(at[0]?.[3])]).toEqual([report.tables, report.tables]);
      for (const name of ["sms_message.body", "notification.body"])
        expect(report.notSearched).toContain(name);
      const reported = names([...report.carried, ...report.deleted, ...report.unknown]);
      expect(reported.filter((name) => report.notSearched.includes(name))).toEqual([]);
      expect(report.notSearched).toHaveLength(Object.keys(input.declaration.evidence).length);
      const [{ n }] = await ask<{ n: number }>(
        target,
        `SELECT count(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND column_name <> 'legacy_id'
            AND (data_type IN ('text', 'character varying', 'jsonb', 'json') OR udt_name = '_text')`,
      );
      expect(report.columns).toBe(n - report.notSearched.length);
      for (const id of [...Object.values(old), String(entry)]) expect(run.all).not.toContain(id);
      const again = await load(target, stage);
      expect([again.code, again.report.wroteNothing]).toEqual([0, true]);
    });

    it("is quiet about nothing else: the same old ids a little to the side all fail", async () => {
      const copy = await newTarget(target);
      const key = async (table: string, where: string) =>
        (
          await ask<{ id: string }>(
            copy,
            `SELECT id FROM "${table}" WHERE ${where} ORDER BY id LIMIT 1`,
          )
        )[0].id;
      const live = old.Tenant;
      const inEntry = async (kind: string, value: string) => {
        const id = await key(
          "journal_entry",
          `source_type = '${kind}' AND legacy_id <> '${aboutGone}'`,
        );
        return `UPDATE journal_entry SET source_id = '${value}' WHERE id = '${id}'`;
      };
      const message = await key("outbound_message", "related_type = 'INVOICE'");
      await tell(
        copy,
        // The load's own list says it carried this one, and its type is a declared one.
        `UPDATE outbound_message SET related_id = '${live}' WHERE id = '${message}'`,
        `INSERT INTO data_import.kept (model, old_id, column_name, kind)
           SELECT 'OutboundMessage', legacy_id, 'relatedId', 'free-text-kind' FROM outbound_message WHERE id = '${message}'`,
        // An undeclared type that the load did not list.
        `DELETE FROM data_import.kept k USING outbound_message o
          WHERE k.model = 'OutboundMessage' AND k.old_id = o.legacy_id AND o.related_id = '${live}' AND o.id <> '${message}'`,
        // A record deleted for good, named by its id alone; and a record that is here, inside text.
        await inEntry("EXPENSE", gone),
        await inEntry("OPENING_CATCH_UP", `batch:${live}`),
        // The log line is listed, and is now about a tenant.
        `UPDATE audit_log SET entity_type = 'TENANT' WHERE legacy_id = '${ofAFee}'`,
        // Beside a message's body.
        `UPDATE notification SET title = 'See ${live}' WHERE id = (SELECT min(id) FROM notification)`,
      );
      const { code, report } = await check(copy);
      expect(code).toBe(1);
      expect(names(report.left).sort()).toEqual([
        "audit_log.entity_id",
        "journal_entry.source_id",
        "notification.title",
        "outbound_message.related_id",
      ]);
      const count = (column: string) => report.left.find((f) => f.column === column)!.ids;
      expect([count("source_id"), count("related_id"), count("entity_id")]).toEqual([2, 2, 1]);
      expect(report.carried).toEqual([]);

      // A kind that names no row here is carried only when the load listed the row.
      await tell(
        copy,
        `UPDATE audit_log SET entity_type = 'SYSTEM_FEE' WHERE legacy_id = '${ofAFee}'`,
        `DELETE FROM data_import.kept WHERE kind = 'no-row-kind'`,
      );
      const unlisted = await check(copy);
      expect(names(unlisted.report.left)).toContain("audit_log.entity_id");
    });

    it("goes on when the server ends long statements by itself", async () => {
      const copy = await newTarget(target);
      // A table whose one value takes longer to read than the server allows.
      await tell(
        copy,
        `CREATE TYPE slow AS (word text)`,
        `CREATE FUNCTION slow_text(slow) RETURNS text LANGUAGE plpgsql AS $f$
           BEGIN PERFORM pg_sleep(4); RETURN ($1).word; END $f$`,
        `CREATE CAST (slow AS text) WITH FUNCTION slow_text(slow)`,
        `CREATE TABLE ${table} (value slow)`,
        `INSERT INTO ${table} VALUES (ROW('${old.Tenant}')::slow)`,
        `ALTER DATABASE "${copy}" SET statement_timeout = '3s'`,
      );
      const run = await check(copy);
      expect([run.why, run.code]).toEqual([undefined, 1]);
      expect(names(run.report.left)).toEqual([`${table}.value`]);
    });

    it("fails when a translation is removed: each such column, its exact count, and no other", async () => {
      const removed = [
        "JournalEntry.sourceId",
        "UnitEvent.sourceRef",
        "UnitEvent.summary",
        "PayrollLine.allowanceBreakdown",
        // One id, and a list of ids. Both are in the copy as ObjectIds, which only a translation takes;
        // as text the load has nothing to stop at, and that is the mistake to find.
        "JournalLine.buildingId",
        "UnitEvent.personIds",
      ];
      const asText = await copyOfStage(
        "ids_as_text",
        async (db) => {
          const each = (model: string, change: Document) =>
            db.collection(collectionOf(model)).updateMany({}, [{ $set: change }]);
          const text = (value: string) => ({ $toString: value });
          await each("JournalLine", { buildingId: text("$buildingId") });
          await each("UnitEvent", {
            personIds: { $map: { input: "$personIds", as: "p", in: text("$$p") } },
          });
        },
        stage,
      );
      const columns = removed.map((label) => {
        const [model, name] = label.split(".");
        return { model, column: plans.get(model)!.columns.find((c) => c.name === name)! };
      });
      const before = columns.map(({ column }) => ({ ...column }));
      const broken = await newTarget();
      let loaded: Run;
      try {
        for (const { column } of columns)
          Object.assign(column, { link: undefined, idsInside: false });
        loaded = await load(broken, asText);
      } finally {
        columns.forEach(({ column }, i) => Object.assign(column, before[i]));
      }
      // The load itself notices nothing.
      expect(loaded.code).toBe(0);
      // In a column that names a record, the old id of a deleted one is a failure too.
      const all = new Set(loaded.kept.flatMap((k) => k.targetOldId ?? []));
      for (const model of plans.keys())
        for (const row of await inCopy(stage, model)) all.add(String(row._id));
      const expected: string[] = [];
      for (const { model, column } of columns) {
        const inRows = (await inCopy(stage, model)).map((row) => {
          // Text with a deleted record's id inside is as the load leaves it, translated or not.
          if (column.name === "sourceId" && aboutGone.equals(row._id)) return 0;
          const words = (JSON.stringify(row[column.source] ?? null).match(/\w+/g) ??
            []) as string[];
          return new Set(words.filter((word) => all.has(word))).size;
        });
        const ids = inRows.reduce((sum, n) => sum + n, 0);
        expect(ids).toBeGreaterThan(0);
        expected.push(`${tableOf(model)}.${column.column} ${inRows.filter(Boolean).length} ${ids}`);
      }
      const lines = (list: Found[]) => list.map((f) => `${f.table}.${f.column} ${f.rows} ${f.ids}`);
      const found = await check(broken);
      expect([found.code, found.report.verdict]).toEqual([1, "OLD IDS LEFT"]);
      expect(lines(found.report.left).sort()).toEqual(expected.sort());

      // Every form of text, in a table that no declaration names.
      await tell(
        broken,
        `CREATE TABLE ${table} (legacy_id text, plain varchar(99), upper_case text, beside_hex text, list text[], as_json json, as_key jsonb, escaped jsonb, stranger text)`,
        `INSERT INTO ${table} VALUES (NULL, 'a-${old.Tenant}-b', '${old.Tenant.toUpperCase()}', 'fee${old.Tenant}ab',
           ARRAY['${old.Tenant}', '${old.Person}'], '["${old.Tenant}"]', '{"${old.Tenant}": 1}', '["\\b${old.Tenant}"]', 'abcdefabcdefabcdefabcdef')`,
      );
      const more = await check(broken);
      expect(more.code).toBe(1);
      expect(lines(more.report.left).sort()).toEqual(
        [
          ...expected,
          ...["plain", "upper_case", "beside_hex", "as_json", "as_key", "escaped"].map(
            (c) => `${table}.${c} 1 1`,
          ),
          `${table}.list 1 2`,
        ].sort(),
      );
      expect(lines(more.report.unknown)).toContain(`${table}.stranger 1 1`);
      for (const id of Object.values(old)) expect(more.all).not.toContain(id);
    });

    it("does not answer for a database that holds no finished import", async () => {
      const empty = await check(await newTarget());
      expect([empty.code, empty.why]).toEqual([2, "the target does not hold a finished import"]);
    });
  });

  describe("with faults planted in the copy", () => {
    let stage: string;
    let target: string;
    let run: Run;
    /** "Model oldId [item]" -> reason, column. */
    const expected: Record<string, string> = {};
    const rowsOf: Record<string, string> = {};
    const hex = () => new ObjectId(`beef${(made += 1).toString(16).padStart(20, "0")}`);
    let made = 0;

    beforeAll(async () => {
      stage = await copyOfStage("faults", async (db) => {
        const missing = hex();
        const added = { _id: { $gte: new ObjectId("f00d".padEnd(24, "0")) } };
        /** A copy of a good row with something changed; `fault` is what must become of it. */
        const plant = async (model: string, fault: string | undefined, change: Document) => {
          const rows = db.collection(collectionOf(model));
          const good = (await rows.findOne({
            _id: { $lt: new ObjectId("beef".padEnd(24, "0")) },
          }))!;
          const row: Document = { ...(good ?? (await rows.findOne(added))), _id: hex(), ...change };
          for (const key of Object.keys(row)) if (row[key] === undefined) delete row[key];
          await rows.insertOne(row);
          if (fault) expected[`${model} ${row._id}`] = fault;
          return row;
        };
        // ---- a fault of its own -------------------------------------------------------------------
        await plant("Expense", "missing-parent categoryId", { categoryId: missing });
        await plant("Expense", "bad-number amount", { amount: NaN });
        await plant("Expense", "bad-number amount", { amount: SECRET });
        await plant("Expense", "bad-type expenseDate", { expenseDate: SECRET });
        await plant("Expense", "nul-character title", { title: `${SECRET}\u0000` });
        await plant("Expense", "required-missing title", { title: undefined });
        await plant("Unit", "bad-number floorNumber", { floorNumber: 2 ** 31, unitNumber: "P1" });
        await plant("Unit", "bad-number floorNumber", { floorNumber: 1.5, unitNumber: "P2" });
        await plant("Unit", "duplicate (row)", { unitNumber: "P3", isDeleted: false });
        delete expected[`Unit ${new ObjectId(`beef${made.toString(16).padStart(20, "0")}`)}`];
        await plant("Unit", "duplicate (row)", { unitNumber: "P3", isDeleted: false });
        // Only text that does not shrink is too long for an index. Over 8 kB PostgreSQL no longer names it.
        const long = Array.from({ length: 1500 }, (_, i) =>
          String.fromCodePoint(0x4e00 + ((i * 7919) % 20000)),
        );
        await plant("Building", "too-long (row)", { code: long.join("") });
        await plant("UtilityBill", "required-missing isVoided", { isVoided: undefined });
        const lease = (await db.collection("Lease").findOne())!;
        const invoice = (year: number, fault?: string) =>
          plant("Invoice", fault, {
            leaseId: lease._id,
            invoiceNumber: `P-${year}`,
            rentPeriods: null,
            periodStartDate: new Date(Date.UTC(year, 0, 1)),
            periodEndDate: new Date(Date.UTC(year, 0, 31)),
            dueDate: new Date("2041-02-01"),
            notes: "planted",
          });
        await invoice(2041);
        await invoice(2042, "duplicate-period (row)");
        await db.collection<Document>("Expense").insertOne({
          ...(await db.collection("Expense").findOne())!,
          _id: SECRET as never,
        });

        // ---- a parent that is refused, and what names it ------------------------------------------
        const building = await plant("Building", "bad-enum buildingKind", { buildingKind: SECRET });
        const unit = await plant("Unit", "parent-refused buildingId", {
          buildingId: building._id,
          unitNumber: "P4",
        });
        await plant("Expense", "parent-refused unitId", { unitId: unit._id });
        // The fault of its own is the one that is named.
        await plant("Expense", "bad-number amount", { unitId: unit._id, amount: Infinity });

        // ---- a parent that loads later ------------------------------------------------------------
        const company = await plant("Company", "parent-refused currentMembershipId", {
          name: "Third Invented Company",
          email: "third@example.test",
          code: "THIRD",
        });
        const membership = await plant("CompanyMembership", "bad-enum status", {
          companyId: company._id,
          status: SECRET,
        });
        await db
          .collection("Company")
          .updateOne({ _id: company._id }, { $set: { currentMembershipId: membership._id } });
        await plant("Building", "parent-refused companyId", { companyId: company._id, code: "C3" });
        const second = await plant("JournalEntry", "bad-type date", { date: 5, postingKey: "p:2" });
        const field = input.prepared.models
          .get("JournalEntry")!
          .fields.find((f) => f.name === "reversedById")!;
        const first = await plant("JournalEntry", "parent-refused reversedById", {
          postingKey: "p:1",
          reversedById: field.attributes.includes("@db.ObjectId") ? second._id : String(second._id),
        });
        await plant("JournalLine", "parent-refused journalEntryId", { journalEntryId: first._id });
        rowsOf.entry = String(first._id);

        // ---- an id that could name two tables -----------------------------------------------------
        const both = hex();
        const schedule = await db.collection("RentSchedule").findOne();
        await db.collection("RentSchedule").insertOne({ ...schedule!, _id: both });
        await db.collection("Lease").insertOne({ ...lease, _id: both });
        await plant("AuditLog", "ambiguous-target entityId", {
          entityType: "RENT_SCHEDULE",
          entityId: String(both),
        });
        await plant("AuditLog", "ambiguous-target entityId", {
          entityType: "PAYMENT",
          entityId: String(missing),
        });

        // ---- members of a list --------------------------------------------------------------------
        const utility = await plant("UtilityCompany", "bad-enum type", {
          type: SECRET,
          assignedBuildingIds: [],
        });
        const clerk = (await db
          .collection("User")
          .findOne({ "utilityCompanyIds.1": { $exists: true } }))!;
        const list = [...clerk.utilityCompanyIds, missing, utility._id, clerk.utilityCompanyIds[0]];
        await db
          .collection("User")
          .updateOne({ _id: clerk._id }, { $set: { utilityCompanyIds: list } });
        for (const [i, reason] of [
          [2, "list-member-missing"],
          [3, "parent-refused"],
          [4, "duplicate"],
        ] as const)
          expected[`UserUtilityCompany ${clerk._id} ${i + 1}: ${list[i]}`] =
            `${reason} utilityCompanyId`;

        // ---- what a written rule may settle -------------------------------------------------------
        await plant("SmsMessage", "missing-parent buildingId", { buildingId: missing });
        await plant("Notification", "missing-parent userId", { userId: missing });
        await plant("Notification", "required-missing type", { type: undefined });
      });
      target = await newTarget();
      // The overlap of rent periods is asked before a load begins. Should one still reach PostgreSQL, it
      // answers with this code; a constraint of the same kind on other columns stands in for it here.
      await tell(
        target,
        `ALTER TABLE invoice ADD CONSTRAINT planted_excl EXCLUDE USING gist
           (lease_id WITH =, due_date WITH =) WHERE (notes = 'planted')`,
      );
      run = await load(target, stage);
    });

    it("refuses each planted row for its own reason, and no other row", () => {
      expect(run.why).toBeUndefined();
      const found = run.refused.map((r) => [
        [r.model, r.oldId, r.item].filter(Boolean).join(" "),
        `${r.reason} ${r.column ?? "(row)"}`,
      ]);
      const noId = found.filter(([key]) => key.includes("not an ObjectId"));
      expect(noId).toEqual([
        [expect.stringMatching(/^Expense \(not an ObjectId, row \d+\)$/), "bad-type id"],
      ]);
      expect(Object.fromEntries(found.filter((f) => !noId.includes(f)))).toEqual(expected);
      expect(run.code).toBe(1);
      expect(run.printed).toContain("NEEDS A DECISION");
      expect(run.refused.find((r) => r.reason === "too-long")!.index).toBe("building_code_idx");
      expect(run.refused.find((r) => r.reason === "duplicate-period")!.index).toBe("planted_excl");
    });

    it("adds up for every model, and lists nothing as kept for a row that it took back", async () => {
      await countersAddUp(run, target, stage);
      expect(run.kept.filter((k) => k.oldId === rowsOf.entry)).toEqual([]);
      for (const model of ["CompanyMembership", "JournalEntry"])
        expect(run.refused.some((r) => r.model === model && r.companyOldId)).toBe(true);
    });

    it("goes by written rules: an empty link, a standard value, a message left out", async () => {
      const rule = (model: string, column: string, reason: string, action: string) => ({
        ...{ model, column, reason, action },
        ...{ why: "a test", decidedBy: "a test", date: "2026-12-20" },
      });
      const file = path.join(out, "import-rules.json");
      fs.writeFileSync(
        file,
        JSON.stringify([
          rule("SmsMessage", "buildingId", "missing-parent", "set-empty"),
          rule("Notification", "type", "required-missing", "take-default"),
          rule("Notification", "userId", "missing-parent", "leave-out"),
        ]),
      );
      const ruled = await load(await newTarget(), stage, `--rules=${file}`);
      const keys = (list: Refusal[]) =>
        new Set(list.map((r) => `${r.model}.${r.column} ${r.reason}`));
      const settledByRule = [...keys(run.refused)].filter((k) => !keys(ruled.refused).has(k));
      expect(settledByRule.filter((k) => !k.startsWith("Invoice"))).toEqual([
        "Notification.type required-missing",
        "SmsMessage.buildingId missing-parent",
      ]);
      expect(ruled.report.uncovered).toBe(ruled.refused.length - 1);
      expect(
        ruled.kept
          .filter((k) => ["set-empty", "take-default"].includes(k.kind))
          .map((k) => k.model),
      ).toEqual(["Notification", "SmsMessage"]);
    });
  });

  describe("stops before it writes a row", () => {
    it("on a collection, a field or a table the declaration does not cover", async () => {
      const guards = input.postgres.models.get("BooksRepostGuard")!.collection;
      const stage = await copyOfStage("uncovered", async (db) => {
        await db.collection("Notification").drop();
        await db.collection("PlantedCollection").insertOne({ name: SECRET });
        await db.collection(guards).insertOne({ name: SECRET });
        await db.collection("Expense").updateOne({}, { $set: { plantedField: SECRET } });
      });
      const target = await newTarget();
      const stopped = await load(target, stage);
      expect(stopped.code).toBe(1);
      for (const name of [
        "Notification",
        "collection:all",
        "closed:BooksRepostGuard",
        "field:Expense",
      ])
        expect(stopped.why).toContain(name);
      expect(await ask(target, `SELECT to_regclass('data_import.run')::text AS notes`)).toEqual([
        { notes: null },
      ]);
    });

    it("on a missing collection, until it is named as known", async () => {
      const stage = await copyOfStage("missing", async (db) => {
        await db.collection("InvoiceReminder").drop();
      });
      const target = await newTarget();
      const stopped = await load(target, stage);
      expect(stopped.code).toBe(1);
      expect(stopped.why).toContain("InvoiceReminder");
      const named = await load(target, stage, "--known-missing=InvoiceReminder");
      expect(named.code).toBe(0);
    });

    it("on two live invoices that bill the same days of one lease, and when that cannot be asked", async () => {
      const stage = await copyOfStage("overlap", async (db) => {
        const invoices = db.collection("Invoice");
        const one = (await invoices.findOne({ leaseId: { $ne: null }, status: "PAID" }))!;
        const days = {
          ...one,
          rentAmount: 10,
          rentPeriods: null,
          isUtilityOnly: false,
          status: "PENDING",
          notes: SECRET,
          periodStartDate: new Date("2041-01-01"),
          periodEndDate: new Date("2041-01-31"),
        };
        for (const invoiceNumber of ["P-1", "P-2"])
          await invoices.insertOne({ ...days, _id: new ObjectId(), invoiceNumber });
      });
      const target = await newTarget();
      const { leaseId } = (await mongo.db(stage).collection("Invoice").findOne({ notes: SECRET }))!;
      const stopped = await load(target, stage);
      expect([stopped.code, stopped.report.verdict]).toEqual([1, "NEEDS A DECISION"]);
      expect(stopped.why).toContain(
        "1 pairs of live rent invoices bill the same days, on 1 leases",
      );
      expect(stopped.why).toContain(`lease ${leaseId}`);

      const unreadable = await copyOfStage("unreadable", async (db) => {
        await db
          .collection("Invoice")
          .updateMany({ rentPeriods: { $ne: null } }, { $set: { rentPeriods: [null] } });
        await db.collection("Invoice").updateMany({}, { $set: { periodStartDate: SECRET } });
      });
      const unanswered = await load(target, unreadable);
      expect([unanswered.code, unanswered.report.verdict]).toEqual([2, "STOPPED"]);
      expect(unanswered.why).toContain("could not be compared");
      expect(await ask(target, `SELECT to_regclass('data_import.run')::text AS notes`)).toEqual([
        { notes: null },
      ]);
    });

    it("on a target that is not named, not empty, or filled from another copy", async () => {
      const env = {
        IMPORT_STAGE_MONGO_URI: mongoUri(STAGE),
        IMPORT_TARGET_POSTGRES_URL: pgUrl(cleanTarget),
      };
      const unnamed = await command(["load", KNOWN], env);
      expect([unnamed.code, unnamed.why]).toEqual([
        2,
        "name the target database with --target=NAME",
      ]);
      const other = await command(["load", KNOWN, "--target=another"], env);
      expect(other.why).toBe("--target is not the database that the target address names");

      const used = await newTarget();
      await tell(
        used,
        `INSERT INTO company (id, name, phone, email, country, city, currency, timezone, updated_at)
           VALUES ('x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', now())`,
      );
      expect((await load(used)).why).toBe(
        "the target database is not empty: company holds rows already",
      );
      const foreign = await copyOfStage("foreign", async () => undefined);
      expect((await load(cleanTarget, foreign)).why).toContain("holds an import of another copy");
    });

    it("on a copy that is not prepared, or was changed after that, or is not on this computer", async () => {
      const changed = await copyOfStage("changed", async () => undefined);
      await mongo
        .db(changed)
        .collection("Expense")
        .updateOne({}, { $set: { amount: 1 } });
      const target = await newTarget();
      expect((await load(target, changed)).why).toBe(
        "the staging copy has changed since it was prepared",
      );
      await mongo
        .db(changed)
        .collection(MARKER)
        .updateOne({}, { $set: { status: "staged" } });
      expect((await load(target, changed)).why).toContain("not been through the prepare stage");
      const far = await command(["load", KNOWN, `--target=${target}`], {
        IMPORT_STAGE_MONGO_URI: "mongodb://db.example.test/import_stage_x",
      });
      expect(far.why).toBe("the staging copy must be on this computer");
    });

    it("when a fill script fails: two live bills of one customer and period", async () => {
      const stage = await copyOfStage("bills", async (db) => {
        const bills = db.collection("UtilityBill");
        const bill = (await bills.findOne({ status: "PAID" }))!;
        for (const { name } of await bills.listIndexes().toArray())
          if (name !== "_id_") await bills.dropIndex(name);
        await bills.updateMany({}, { $unset: { isVoided: "" } });
        const { isVoided: _is, ...old } = bill;
        await bills.insertOne({ ...old, _id: new ObjectId(), notes: SECRET });
      });
      const steps = [
        "phase0-through-step9-with-8",
        "backfill-plan-versions",
        "backfill-pm-entitlements",
      ];
      await mongo
        .db(stage)
        .collection(MARKER)
        .updateOne({}, { $set: { status: "preparing", steps } });
      const stopped = await command(["prepare"], { IMPORT_STAGE_MONGO_URI: mongoUri(stage) });
      expect(stopped.code).toBe(2);
      expect(stopped.why).toContain("utility-bill-index-up ended with exit code");
      expect((await load(await newTarget(), stage)).why).toContain("prepare stage");
    });
  });

  it("leaves the source as it was, and never prints or writes a value or an address", async () => {
    expect(await hashOf(SOURCE)).toBe(sourceHash);
    const { host, password } = new URL(PG);
    const all = everything.join("\n");
    expect(all.length).toBeGreaterThan(10_000);
    for (const text of [SECRET, new URL(MONGO).host, host, `:${password}@`])
      expect(all).not.toContain(text);
  });
});

/** Object keys in one order: PostgreSQL keeps JSON keys in its own. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, v]) => [k, sorted(v)]),
    );
  return value;
}
