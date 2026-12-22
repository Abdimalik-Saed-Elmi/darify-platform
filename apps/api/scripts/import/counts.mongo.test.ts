/*
 * The counts of the source data, against a real mongod.
 *
 * A healthy source is made from the schemas: every copied collection, every field filled, every link
 * pointing at a row that is there. Then one faulty row is planted for EVERY count in the plan, and the
 * ids behind each count must hold the row planted for it and no healthy row.
 *
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27148/?replicaSet=rs0&directConnection=true \
 *     npx vitest run scripts/import/counts.mongo.test.ts
 */
import fs from "fs";
import os from "os";
import path from "path";
import net from "net";
import { MongoClient, ObjectId, type Db, type Document } from "mongodb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { main } from "./count-source";
import { planInput, sourcePlan } from "./counts/input";
import { countsOf, type Count, type Job, type Plan } from "./counts/plan";
import { CannotStart, ReadOnlySource, WriteRefused } from "./counts/read-only";
import { runCounts } from "./counts/run";

const URL = process.env.TIER2_INDEX_TEST_URL;
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\/\?/.test(URL);
const HEALTHY = "import_counts_healthy_test";
const FAULTY = "import_counts_faulty_test";
const OTHER = "import_counts_other_test";
const PARTLY = "import_counts_partly_test";
const uriOf = (database: string) => URL!.replace("/?", `/${database}?`);

/** In every planted value that could be personal or secret; it must never be printed. */
const SECRET = "Planted-Person-0634555777";
const { declaration: d, postgres, prepared, live, enums, ddl } = planInput();
const { plan } = sourcePlan([]);

// ---- a source made from the schemas ---------------------------------------------------------------
let seq = 0;
const baseIds = new Map(d.tables.live.map((model) => [model, new ObjectId()]));
const collectionOf = (model: string) =>
  (prepared.models.get(model) ?? postgres.models.get(model))!.collection;
const sourceField = (model: string, name: string) =>
  prepared.models.get(model)!.fields.find((f) => f.name === name)!;
const typeOf = (model: string, name: string) =>
  (postgres.models.get(model)!.fields.find((f) => f.name === name) ?? sourceField(model, name))
    .type;
const isObjectId = (model: string, name: string) =>
  sourceField(model, name).attributes.includes("@db.ObjectId");
const asStored = (model: string, name: string, id: ObjectId) =>
  isObjectId(model, name) ? id : id.toHexString();

/** `Model.sourceField` -> the model it names. */
const links = new Map<string, string>();
const tables = new Map([...postgres.models.values()].map((m) => [m.collection, m]));
for (const key of ddl.foreignKeys.filter((k) => k.columns.length === 1)) {
  const model = tables.get(key.table)!;
  const name = model.fields.find(
    (f) => f.attributes.includes(`@map("${key.columns[0]}")`) || f.name === key.columns[0],
  )!.name;
  const source = d.renames[`${model.name}.${name}`] ?? name;
  links.set(`${model.name}.${source}`, tables.get(key.target)!.name);
}
for (const [model, columns] of Object.entries(d.idsByTarget))
  for (const column of columns) links.set(column, model);
const uniqueKeys = plan.jobs.flatMap((job) =>
  job.do === "query" && job.key ? [{ collection: job.collection, key: job.key }] : [],
);

type Rows = Map<string, Document[]>;
function put(rows: Rows, collection: string, row: Document): Document {
  rows.set(collection, [...(rows.get(collection) ?? []), row]);
  return row;
}

function healthyValue(model: string, name: string): unknown {
  const label = `${model}.${name}`;
  const link = links.get(label);
  const type = typeOf(model, name);
  if (sourceField(model, name).isList)
    return type === "Int" ? [1, 2] : isObjectId(model, name) ? [] : ["one"];
  if (label in d.unsettled || label === "JournalEntry.reversalOfId" || link === model) return null;
  if (name === "featureKey" && link) return "base-feature";
  if (link) return baseIds.has(link) ? asStored(model, name, baseIds.get(link)!) : null;
  if (type in enums) return enums[type].includes("FIXED") ? "FIXED" : enums[type][0];
  switch (type) {
    case "String":
      return isObjectId(model, name) ? new ObjectId() : `text ${seq}`;
    case "Int":
      return seq;
    case "Float":
      return 1.5;
    case "Boolean":
      return false;
    case "DateTime":
      return new Date(seq * 86_400_000);
    default:
      return { list: [1, { deep: { note: "text" } }], empty: null };
  }
}

/** One healthy row, with the parents it alone may have; `change` makes it faulty. */
function plant(rows: Rows, model: string, change: Document = {}, id = new ObjectId()): Document {
  seq += 1;
  const row: Document = { _id: id };
  for (const name of Object.keys(live.models[model]))
    if (name !== "id") row[name] = healthyValue(model, name);
  if (model === "SubscriptionFeatureDefinition" && id === baseIds.get(model))
    row.featureKey = "base-feature";
  for (const [label, { by, to }] of Object.entries(d.idsBySibling)) {
    if (!label.startsWith(`${model}.`)) continue;
    const name = label.split(".")[1];
    const [value, target] = Object.entries(to).find(([, t]) => baseIds.has(t as string))!;
    row[by] = value;
    row[name] = asStored(model, name, baseIds.get(target as string)!);
  }
  // A key of one value of a list is unique only among active rows: a healthy row is not active.
  if (model === "PlatformEmailTemplate") row.isActive = false;
  Object.assign(row, change);
  // A key with no text, number or date of its own is unique only under a parent of its own.
  const varies = (name: string) =>
    !links.has(`${model}.${name}`) && ["String", "Int", "DateTime"].includes(typeOf(model, name));
  for (const { collection, key } of uniqueKeys) {
    if (collection !== collectionOf(model) || key.some((k) => k in change || varies(k))) continue;
    if (!links.has(`${model}.${key[0]}`)) continue;
    const parent = plant(rows, links.get(`${model}.${key[0]}`)!);
    row[key[0]] = parent._id;
  }
  for (const [name, value] of Object.entries(row)) if (value === undefined) delete row[name];
  return put(rows, collectionOf(model), row);
}

function healthy(): Rows {
  const rows: Rows = new Map();
  for (const model of d.tables.live) plant(rows, model, {}, baseIds.get(model));
  for (const model of d.tables.live) for (let i = 0; i < 2; i += 1) plant(rows, model);
  // Values that may repeat: on deleted rows, on cancelled bills, and where a link is empty.
  for (let i = 0; i < 2; i += 1) {
    plant(rows, "Company", { email: "same", isDeleted: true });
    plant(rows, "FinancialPayment", { gatewayReference: null });
    const bill = { billingPeriodStart: new Date(0), billingPeriodEnd: new Date(1) };
    plant(rows, "UtilityBill", { ...bill, status: "CANCELLED" });
  }
  return rows;
}

/** The rows this count must find. */
function fault(rows: Rows, count: Count, job: Job): Document[] {
  const label = count.id.slice(count.id.indexOf(":") + 1);
  if (count.kind === "missing") return [];
  if (count.kind === "field")
    // The first name is in a schema, so it may be shown; the last could be a person's.
    return [plant(rows, label, { tokenHash: SECRET, leftOverField: SECRET, [SECRET]: 1 })];
  if (count.kind === "closed")
    return [put(rows, collectionOf(label), { _id: new ObjectId(), name: SECRET })];
  if (count.kind === "collection") {
    for (const strange of ["ReservationLink", SECRET])
      put(rows, strange, { _id: new ObjectId(), name: SECRET });
    return [];
  }

  const [, model, column] = /^(\w+)\.(\w+)/.exec(label)!;
  const name = d.renames[`${model}.${column}`] ?? column;
  const type = typeOf(model, name);
  const one = (value: unknown) =>
    plant(rows, model, { [name]: sourceField(model, name).isList ? [value] : value });
  switch (count.kind) {
    case "required":
    case "requiredDefault":
      return [plant(rows, model, { [name]: undefined }), plant(rows, model, { [name]: null })];
    case "type":
      if (name === "id") return [plant(rows, model, { _id: `${SECRET} ${model}` })];
      return [one(type === "String" && !isObjectId(model, name) ? 634555777 : SECRET)];
    case "number":
      return [one(type === "Int" ? 1.5 : NaN), one(SECRET)];
    case "enum":
      return [one(SECRET)];
    case "nul":
      return [one(type === "Json" ? { a: [{ b: `${SECRET}\u0000` }] } : `${SECRET}\u0000`)];
    case "length":
      return [one(`${SECRET}${"x".repeat(2000)}${seq}`)];
    case "rent":
      return [one(1_000_000_000)];
    case "rule": {
      const by = model === "UnitFeeSettings" ? "serviceFeeType" : "discountType";
      return [
        plant(rows, model, { [by]: "PERCENTAGE", [name]: 100.5 }),
        plant(rows, model, { [by]: "FIXED", [name]: -1 }),
      ];
    }
    case "duplicate": {
      const key = (job as Extract<Job, { do: "query" }>).key!;
      const status: Record<string, string> = { UtilityBill: "SENT", WaafiPayTransaction: "PENDING", PlatformWaafiPayTransaction: "PENDING" };
      const alive = model in status ? { status: status[model] } : model === "PlatformEmailTemplate" ? { isActive: true } : {};
      const first = plant(rows, model, alive);
      const again = Object.fromEntries(key.map((k) => [k, first[k]]));
      return [first, plant(rows, model, { ...again, ...alive })];
    }
    case "loginCase":
      return [one(`${SECRET}@x.test`), one(" outer.space@x.test ")];
    case "loginTwins":
      return [one("twin@x.test"), one("Twin@x.test")];
    case "owners": {
      const unitId = plant(rows, "Unit")._id;
      return [1, 2].map(() => plant(rows, "Ownership", { unitId, isActive: true }));
    }
    case "reversal": {
      const reversalOfId = plant(rows, "JournalEntry")._id;
      return [1, 2].map(() => plant(rows, "JournalEntry", { reversalOfId }));
    }
    case "reference":
    case "history":
    case "ambiguous":
    case "unexpected":
    case "unknownKind":
    case "carried": {
      const where = /where (\w+) is (\w+)/.exec(label);
      const unknown = / by (\w+)$/.exec(label);
      const lost =
        name === "featureKey" ? "no-such-feature" : asStored(model, name, new ObjectId());
      return [
        plant(rows, model, {
          [name]: lost,
          ...(where ? { [where[1]]: where[2] } : {}),
          ...(unknown ? { [unknown[1]]: SECRET } : {}),
        }),
      ];
    }
    case "notAnId":
      return [plant(rows, model, { [name]: SECRET, entityType: "LEASE" })];
    case "listMember":
      return [plant(rows, model, { [name]: [new ObjectId()] })];
    case "listRepeat": {
      const join = Object.values(d.tables.join).find((j) => j.from === label)!;
      const item = baseIds.get(join.member[0].toUpperCase() + join.member.slice(1, -2))!;
      return [plant(rows, model, { [name]: [item, item] })];
    }
    default:
      throw new Error(`no fault is written for ${count.kind}`);
  }
}

/**
 * Counts that rightly find more than their own rows, because a fault planted in the same column, or in
 * the column beside it that names the table, is a fault here too. Each number was worked out by hand.
 */
const ALSO_FOUND: Record<string, number> = {
  // Two of its own, NaN, and (where the value is required) the two rows without one.
  "rule:FinancialPayment.discountValue": 3,
  "rule:Lease.discountAmount": 3,
  "rule:PromoCode.discountValue": 5,
  "rule:UnitFeeSettings.serviceFeeValue": 5,
  // Two of its own, the twin in capitals, and the planted texts with a NUL character and too long.
  "loginCase:User.email": 5,
  // A wrong type in a column that must be empty is also a value in it.
  "unexpected:Notification.relatedEntityId": 2,
  "unexpected:NotificationDelivery.notificationId": 2,
  // An id of the wrong type, with a NUL character (text only) or too long (if indexed) finds nothing.
  "reference:SupplierPayment.cashAndBankTransactionId -> AccountTransaction": 3,
  "history:JournalEntry.sourceId where sourceType is EXPENSE -> Expense": 4,
  "reference:AccountTransaction.referenceId where referenceType is OPENING_BALANCE -> Account": 2,
  "reference:OwnerLedgerTransaction.referenceId where referenceType is FINANCIAL_PAYMENT -> FinancialPayment": 2,
  "reference:OutboundMessage.relatedId where relatedType is MAINTENANCE_REQUEST -> MaintenanceRequest": 3,
  "reference:StockBatch.itemId where itemKind is SUPPLY -> InventoryItem": 2,
  "reference:StockAdjustment.itemId where itemKind is SUPPLY -> InventoryItem": 2,
  "reference:StockBatchDraw.itemId where itemKind is SUPPLY -> InventoryItem": 2,
  "reference:StockBatchDraw.sourceId where sourceType is SUPPLY_USAGE -> InventoryUsage": 2,
  "notAnId:AuditLog.entityId": 4,
  // The same faults, and an empty one where it is required (two rows), in the column that names the kind.
  "unknownKind:JournalEntry.sourceId by sourceType": 5,
  "unknownKind:AccountTransaction.referenceId by referenceType": 4,
  "unknownKind:OwnerLedgerTransaction.referenceId by referenceType": 3,
  "carried:OutboundMessage.relatedId by relatedType": 3,
  "unknownKind:StockBatch.itemId by itemKind": 4,
  "unknownKind:StockAdjustment.itemId by itemKind": 4,
  "unknownKind:StockBatchDraw.itemId by itemKind": 4,
  "unknownKind:StockBatchDraw.sourceId by sourceType": 6,
  "unknownKind:AuditLog.entityId by entityType": 6,
};

/** What `found` must be, when each fault is planted as `fault` plants it. */
function expectedFound(count: Count): number {
  if (count.id in ALSO_FOUND) return ALSO_FOUND[count.id];
  const label = count.id.slice(count.id.indexOf(":") + 1);
  switch (count.kind) {
    case "missing":
      return 0;
    case "required":
    case "requiredDefault":
    case "number":
    case "rule":
    case "collection":
      return 2;
    case "field":
      return 3;
    case "enum": {
      // The unknown kind planted beside an id is outside the same list.
      const asKind = Object.entries(d.idsBySibling).filter(
        ([column, { by }]) => `${column.split(".")[0]}.${by}` === label,
      );
      return 1 + asKind.length;
    }
    case "reference":
    case "history": {
      // So does the wrong type planted in the same column: it names no row.
      const [, model, column] = /^(\w+)\.(\w+)/.exec(label)!;
      const typed = plan.counts.some((c) => c.id === `type:${model}.${column}`);
      return typed && !label.includes(" where ") ? 2 : 1;
    }
    default:
      return 1;
  }
}

describe.skipIf(!local)("the counts of the source data on a real mongod", () => {
  vi.setConfig({ testTimeout: 300_000, hookTimeout: 300_000 });
  let client: MongoClient;
  let out: string;
  const planted = new Map<string, string[]>();
  const healthyIds = new Set<string>();

  async function write(database: string, rows: Rows): Promise<void> {
    const db: Db = client.db(database);
    await db.dropDatabase();
    for (const [collection, documents] of rows)
      await db.collection(collection).insertMany(documents);
  }

  beforeAll(async () => {
    client = new MongoClient(URL!);
    await client.connect();
    out = fs.mkdtempSync(path.join(os.tmpdir(), "import-counts-"));
    await write(HEALTHY, healthy());

    const rows = healthy();
    for (const list of rows.values()) for (const row of list) healthyIds.add(String(row._id));
    for (const job of plan.jobs)
      for (const count of countsOf(job))
        planted.set(
          count.id,
          fault(rows, count, job).map(({ _id }) =>
            _id instanceof ObjectId ? _id.toHexString() : "(not an ObjectId)",
          ),
        );
    await write(FAULTY, rows);
  });
  afterAll(async () => {
    for (const database of [HEALTHY, FAULTY, OTHER, PARTLY])
      await client.db(database).dropDatabase();
    await client.close();
    fs.rmSync(out, { recursive: true, force: true });
  });

  const fingerprint = async (database: string) =>
    (await client.db(database).command({ dbHash: 1 })).md5 as string;
  const run = (
    database: string,
    more: Partial<Parameters<typeof runCounts>[1]> = {},
    counts: Plan = plan,
  ) =>
    runCounts(counts, {
      uri: uriOf(database),
      schemaSha: "test",
      timeLimitMs: 60_000,
      ...more,
    });
  /** The command as it is typed: everything it prints, and the files it writes. */
  const type = async (name: string, args: string[], uri: string | undefined) => {
    const printed: string[] = [];
    const keep = (text: unknown) => {
      printed.push(String(text));
      return true;
    };
    const spies = [process.stdout, process.stderr].map((stream) =>
      vi.spyOn(stream, "write").mockImplementation(keep as never),
    );
    const folder = path.join(out, name);
    let code: number;
    try {
      code = await main([`--out=${folder}`, ...args], uri, { serverSelectionMs: 2000 });
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
    const files = fs.existsSync(folder) ? fs.readdirSync(folder).sort() : [];
    const written = files.map((f) => fs.readFileSync(path.join(folder, f), "utf8"));
    return { code, printed: printed.join(""), files, all: [...printed, ...written].join("\n") };
  };

  it("finds nothing in healthy data, with every count answered", async () => {
    const report = await run(HEALTHY);
    const notZero = report.results.filter((r) => r.found !== 0);
    expect(notZero.map((r) => `${r.id} ${r.found} ${r.why}`)).toEqual([]);
    expect(report.results).toHaveLength(plan.counts.length);
    expect(report).toMatchObject({
      verdict: "OK",
      exitCode: 0,
      database: HEALTHY,
      hostKind: "this computer",
    });
    expect(Object.keys(report.rowsRead)).toHaveLength(d.tables.live.length);
    expect(Object.entries(report.rowsRead).filter(([, n]) => !n)).toEqual([]);
  });

  it("finds the rows planted for every single count, and no healthy row", async () => {
    const found = new Map<string, Set<string>>();
    const hidden = new Map<string, string[]>();
    const report = await run(FAULTY, {
      onId: (count, id) => found.set(count.id, (found.get(count.id) ?? new Set()).add(id)),
      onHiddenName: (count, name) =>
        hidden.set(count.id, [...(hidden.get(count.id) ?? []), name].sort()),
    });
    const lost = report.results.filter((r) => r.status === "COULD NOT RUN");
    expect(lost.map((r) => `${r.id} ${r.why}`)).toEqual([]);
    const missed = [...planted].flatMap(([id, rows]) =>
      rows.filter((row) => !found.get(id)?.has(row)).map((row) => `${id} ${row}`),
    );
    expect(missed).toEqual([]);
    const wrong = [...found].flatMap(([id, rows]) =>
      [...rows].filter((row) => healthyIds.has(row)).map((row) => `${id} ${row}`),
    );
    expect(wrong).toEqual([]);
    const otherwise = report.results.filter((r) => r.found !== expectedFound(r));
    expect(otherwise.map((r) => `${r.id} ${r.found} not ${expectedFound(r)}`)).toEqual([]);

    const byId = new Map(report.results.map((r) => [r.id, r]));
    // Only a name that a schema holds is in the report; the rest are handed over apart.
    expect(byId.get("collection:all")).toMatchObject({
      names: { ReservationLink: 0 },
      namesNotShown: 1,
    });
    expect(hidden.get("collection:all")).toEqual([SECRET]);
    expect(byId.get("field:Unit")).toMatchObject({ names: { tokenHash: 1 }, namesNotShown: 2 });
    expect(hidden.get("field:Unit")).toEqual([SECRET, "leftOverField"]);
    for (const id of [
      "ambiguous:AuditLog.entityId where entityType is OWNERSHIP -> Ownership or User",
      "ambiguous:AuditLog.entityId where entityType is INVOICE -> Invoice or OwnerInvoice",
      "reference:JournalEntry.sourceId where sourceType is OPENING_BALANCES -> Company",
    ])
      expect(byId.get(id)).toMatchObject({ status: "NEEDS A DECISION", found: 1 });
    expect(byId.get("notAnId:AuditLog.entityId")).toMatchObject({ status: "OK", found: 4 });
    // What is already ruled on is reported and is never something to decide.
    expect(byId.get("history:AuditLog.userId -> User")!.status).toBe("OK");
    expect(byId.get("reference:Unit.companyId -> Company")!.status).toBe("NEEDS A DECISION");
    expect(report.exitCode).toBe(1);
  });

  it("sends only read commands and leaves the database as it was", async () => {
    const before = await fingerprint(FAULTY);
    const sent = new Set<string>();
    const noLimit = new Set<string>();
    const onSent = (name: string, command: Document) => {
      sent.add(name);
      if (command.maxTimeMS !== 60_000) noLimit.add(name);
    };
    const { rowsRead } = await run(FAULTY, { onSent, onId: () => undefined });
    // A page at a time: every row comes, one per page here.
    const source = await ReadOnlySource.open(uriOf(FAULTY), { timeLimitMs: 60_000, onSent });
    let rows = 0;
    const pages = { aggregate: "Facility", pipeline: [], cursor: { batchSize: 1 } };
    for await (const _row of source.rows(pages)) rows += 1;
    await source.close();
    expect(rows).toBe(rowsRead.Facility);
    expect([...sent].sort()).toEqual([
      "aggregate",
      "connectionStatus",
      "endSessions",
      "getMore",
      "hello",
      "listCollections",
      "listIndexes",
    ]);
    // The driver's own two, which carry on or end a session, take their limit from the first command.
    expect([...noLimit].sort()).toEqual(["endSessions", "getMore"]);
    expect(await fingerprint(FAULTY)).toBe(before);
  });

  it("refuses every way to write before anything is sent", async () => {
    const before = await fingerprint(HEALTHY);
    const sent: string[] = [];
    const source = await ReadOnlySource.open(uriOf(HEALTHY), {
      timeLimitMs: 5000,
      onSent: (command) => sent.push(command),
    });
    await source.one({ hello: 1 });
    expect(sent).toContain("hello");
    const already = sent.length;
    const writes: Document[] = [
      { insert: "Unit", documents: [{ a: 1 }] },
      { update: "Unit", updates: [{ q: {}, u: { $set: { a: 1 } }, multi: true }] },
      { delete: "Unit", deletes: [{ q: {}, limit: 0 }] },
      { findAndModify: "Unit", remove: true },
      { findandmodify: "Unit", remove: true },
      { bulkWrite: 1, ops: [], nsInfo: [] },
      { create: "New" },
      { drop: "Unit" },
      { dropDatabase: 1 },
      { createIndexes: "Unit", indexes: [{ key: { a: 1 }, name: "a" }] },
      { dropIndexes: "Unit", index: "*" },
      { collMod: "Unit", validator: {} },
      { convertToCapped: "Unit", size: 1 },
      { renameCollection: "a.Unit", to: "a.Other" },
      { mapReduce: "Unit", map: "", reduce: "", out: "Copy" },
      { createUser: "u", pwd: "p", roles: [] },
      { explain: { aggregate: "Unit", pipeline: [], cursor: {} } },
      { aggregate: "Unit", pipeline: [{ $out: "Copy" }], cursor: {} },
      { aggregate: "Unit", pipeline: [{ $merge: { into: "Copy" } }], cursor: {} },
    ];
    for (const command of writes) {
      await expect(source.one(command)).rejects.toBeInstanceOf(WriteRefused);
      await expect(source.rows(command).next()).rejects.toBeInstanceOf(WriteRefused);
    }
    expect(sent.slice(already)).toEqual([]);
    await source.close();
    expect(await fingerprint(HEALTHY)).toBe(before);
  });

  it("prints no planted value, no address and no id; the ids go to their own file", async () => {
    const typed = await type("faulty", ["--ids"], uriOf(FAULTY));
    expect(typed.code).toBe(1);
    expect(typed.files).toEqual(["ids.ndjson", "report.json", "report.txt"]);
    const report = ["report.json", "report.txt"].map((f) =>
      fs.readFileSync(path.join(out, "faulty", f), "utf8"),
    );
    for (const text of [typed.printed, ...report])
      for (const hidden of [SECRET, "634555777", "leftOverField", "127.0.0.1", "mongodb://"])
        expect(text.includes(hidden), hidden).toBe(false);
    expect(typed.printed).toContain(
      "Unit: 3 fields: tokenHash (1 row), 2 names not shown here (--ids writes them down)",
    );
    expect(typed.printed).not.toMatch(/[0-9a-f]{24}/);
    expect(typed.printed).toContain(`Database:    ${FAULTY}`);
    expect(typed.printed).toContain("RESULT: NEEDS A DECISION (exit code 1)");
    const lines = fs
      .readFileSync(path.join(out, "faulty", "ids.ndjson"), "utf8")
      .trim()
      .split("\n");
    const rows = lines.map((line) => JSON.parse(line));
    const strange = rows.filter(
      (row) => !("name" in row) && !/^([0-9a-f]{24}|\(not an ObjectId\))$/.test(row.id),
    );
    expect(strange).toEqual([]);
    expect(rows).toContainEqual({ count: "field:Unit", name: "leftOverField", rows: 1 });
    // Short enough to read: one line for what is fine, whatever the number of checks.
    expect(typed.printed).toContain("Rows in tables that must be empty (40 checks)");
  });

  it("exits 0 on healthy data, and writes no ids file unless asked", async () => {
    const typed = await type("healthy", [], uriOf(HEALTHY));
    expect(typed.code).toBe(0);
    expect(typed.files).toEqual(["report.json", "report.txt"]);
    expect(typed.printed).toContain("RESULT: OK (exit code 0)");
  });

  it("counts a field named as handled, and no longer asks about it", async () => {
    const { plan: withField } = sourcePlan(["Unit.leftOverField"]);
    const byId = new Map((await run(FAULTY, {}, withField)).results.map((r) => [r.id, r]));
    expect(byId.get("knownField:Unit.leftOverField")).toMatchObject({ status: "OK", found: 1 });
    expect(byId.get("field:Unit")).toMatchObject({ found: 2, names: { tokenHash: 1 } });
  });

  it("never reads a collection that is not there as a clean zero", async () => {
    const gone = ["PosSaleCounter", "UtilityCompanyPdfSettings"];
    const rows = healthy();
    for (const collection of gone) rows.delete(collection);
    await write(PARTLY, rows);

    const report = await run(PARTLY);
    expect(report.exitCode).toBe(1);
    const asked = report.results.filter((r) => !gone.includes(r.collection));
    expect(asked.filter((r) => r.status !== "OK")).toMatchObject([
      {
        id: "missing:all",
        status: "NEEDS A DECISION",
        found: 2,
        names: { [gone[0]]: 0, [gone[1]]: 0 },
      },
    ]);
    const notAsked = report.results.filter((r) => gone.includes(r.collection));
    expect(notAsked.length).toBeGreaterThan(20);
    expect(notAsked.filter((r) => r.status !== "NO COLLECTION" || r.found !== null)).toEqual([]);
    expect(report.rowsRead[gone[0]]).toBeNull();

    const half = await type("half", [`--known-missing=${gone[0]}`], uriOf(PARTLY));
    expect(half.code).toBe(1);
    expect(half.printed).toContain(`the whole database: 1 collection: ${gone[1]}`);
    const both = await type(
      "both",
      gone.map((g) => `--known-missing=${g}`),
      uriOf(PARTLY),
    );
    expect(both.code).toBe(0);
    expect(both.printed).toContain(`the whole database: 2 collections: ${gone.join(", ")}`);
    expect(both.printed).toContain(`Not asked, no such collection: ${notAsked.length}.`);
    expect(both.printed).toMatch(/PosSaleCounter +no such collection/);
  });

  it("ends when the server goes silent, with what is left shown as not run", async () => {
    let silent = false;
    const sockets: net.Socket[] = [];
    const { hostname, port } = new globalThis.URL(URL!.replace("mongodb:", "http:"));
    const proxy = net.createServer((near) => {
      const far = net.connect(Number(port), hostname);
      sockets.push(near, far);
      for (const [from, to] of [
        [near, far],
        [far, near],
      ]) {
        from.on("data", (data) => void (silent || to.write(data)));
        from.on("error", () => undefined);
        from.on("close", () => to.destroy());
      }
    });
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    try {
      let asked = 0;
      const through = (proxy.address() as net.AddressInfo).port;
      const started = Date.now();
      const report = await run(HEALTHY, {
        uri: uriOf(HEALTHY).replace(`:${port}/`, `:${through}/`),
        timeLimitMs: 3000,
        graceMs: 500,
        serverSelectionMs: 1000,
        onSent: (name) => {
          if (name === "aggregate") silent = ++asked > 10;
        },
      });
      expect(Date.now() - started).toBeLessThan(30_000);
      expect(report.exitCode).toBe(2);
      expect(report.results.some((r) => r.status === "OK")).toBe(true);
      const last = report.results[report.results.length - 1];
      expect(last).toMatchObject({ status: "COULD NOT RUN", found: null });
      expect(last.why).toMatch(/NoAnswerInTime|MongoNetwork/);
    } finally {
      sockets.forEach((socket) => socket.destroy());
      proxy.close();
    }
  });

  it("refuses a report folder it cannot use before it asks anything", async () => {
    // Nothing listens there: an answer about the folder proves that the folder came first.
    const nowhere = "mongodb://127.0.0.1:1/some";
    const used = path.join(out, "used");
    fs.mkdirSync(used);
    fs.writeFileSync(path.join(used, "report.txt"), "earlier");
    const inRepository = path.join(__dirname, "not-here", "report");
    const linked = path.join(out, "linked");
    fs.symlinkSync(__dirname, linked, "junction");
    for (const [folder, why] of [
      [used, "already holds a report"],
      [path.join(used, "report.txt"), "cannot be used"],
      [inRepository, "inside a code repository"],
      [path.join(linked, "report"), "inside a code repository"],
    ]) {
      const typed = await type("folder", [`--out=${folder}`], nowhere);
      expect(typed.code).toBe(2);
      expect(typed.printed).toContain(why);
    }
    fs.unlinkSync(linked);
    expect(fs.readFileSync(path.join(used, "report.txt"), "utf8")).toBe("earlier");
    expect(fs.existsSync(path.dirname(inRepository))).toBe(false);
    expect(fs.existsSync(path.join(__dirname, "report"))).toBe(false);
  });

  it.each([
    ["a wrong database name", () => uriOf("import_counts_no_such_test"), "holds no collections"],
    ["no database name", () => URL, "with a database name in it"],
    ["no address", () => undefined, "is not set"],
    ["a server that is not there", () => "mongodb://127.0.0.1:1/some", "could not be reached"],
    [
      "a login that is refused",
      () => uriOf(HEALTHY).replace("//", `//someone:${SECRET}@`),
      "could not be reached",
    ],
  ])("exits 2 on %s", async (name, uri, why) => {
    const typed = await type(name, [], uri());
    expect(typed.code).toBe(2);
    expect(typed.printed).toContain("RESULT: COULD NOT RUN (exit code 2)");
    expect(typed.printed).toContain(why);
    for (const hidden of [SECRET, "someone", "127.0.0.1"])
      expect(typed.all.includes(hidden), hidden).toBe(false);
  });

  it("exits 2 on an option it does not know, and does not repeat it", async () => {
    for (const option of [
      uriOf(HEALTHY),
      "--write",
      "--known-field=Nothing.here",
      "--known-missing=Nothing",
    ]) {
      const typed = await type("option", [option], uriOf(HEALTHY));
      expect(typed.code).toBe(2);
      expect(typed.files).toEqual([]);
      expect(typed.printed).not.toContain(option);
    }
  });

  it("does not start on a database of something else", async () => {
    await client.db(OTHER).collection("Company").insertOne({ name: "x" });
    await expect(run(OTHER)).rejects.toThrow(CannotStart);
  });

  it("never shows a count that could not run as zero", async () => {
    const id = "reversal:JournalEntry.reversalOfId";
    const jobs = plan.jobs.map((job) =>
      job.do === "query" && job.count.id === id
        ? { ...job, pipeline: [{ $match: { $expr: { $noSuchOperator: 1 } } }] }
        : job,
    );
    const report = await run(HEALTHY, {}, { ...plan, jobs });
    const lost = report.results.filter((r) => r.status !== "OK");
    expect(lost).toMatchObject([{ id, status: "COULD NOT RUN", found: null }]);
    expect(report.exitCode).toBe(2);
    // A count the run never came to.
    const forgotten = await run(HEALTHY, {}, { ...plan, jobs: plan.jobs.slice(1) });
    expect(forgotten.exitCode).toBe(2);
    expect(forgotten.results[0]).toMatchObject({ status: "COULD NOT RUN", found: null });
  });
});
