/*
 * Data import: makes live-shaped.ndjson.gz, invented data in the shape of the source BEFORE any
 * backfill, so that the tests go through the prepare stage too. The import itself never reads it.
 *
 *   1. In a clone of the application being imported, on an empty local database (replica set):
 *        npx prisma db push
 *        npm run db:seed
 *        npm run db:seed:demo -- --confirm-demo
 *   2. Here, from apps/api:
 *        npx ts-node --transpile-only scripts/import/test-data/make-live-shaped.ts \
 *          mongodb://127.0.0.1:<port>/<database>
 *
 * The seed goes through that application's own services, so its rows are what real use writes. This
 * file then replaces addresses and numbers that could be somebody's, and adds what the seed lacks.
 */
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { BSON, MongoClient, ObjectId, type Document } from "mongodb";
import { planInput } from "../counts/input";
import { loadedModels } from "../checks";

export const FILE = path.join(__dirname, "live-shaped.ndjson.gz");
const { EJSON } = BSON;
const { declaration: d, postgres, prepared, live, enums } = planInput();
export type Rows = Map<string, Document[]>;

/** One line per row: [collection, row]; a collection without rows is a line of its own. */
export function readLiveShaped(): Rows {
  const rows: Rows = new Map();
  const text = zlib.gunzipSync(fs.readFileSync(FILE)).toString("utf8");
  for (const line of text.split("\n").filter(Boolean)) {
    const [collection, row] = EJSON.parse(line, { relaxed: true }) as [string, Document?];
    rows.set(collection, [...(rows.get(collection) ?? []), ...(row ? [row] : [])]);
  }
  return rows;
}

const collectionOf = (model: string) => prepared.models.get(model)!.collection;

/** Addresses and numbers that could reach somebody, and the one password hash. */
function invented(value: unknown): unknown {
  if (typeof value === "string")
    return value
      .replace(/@(gmail|yahoo|hotmail|outlook)\.com/g, "@example.test")
      .replace(/(?<!\d)(\+?252|0)?6\d{8}(?!\d)/g, "+252600000000")
      .replace(/^\$2[aby]\$.*/, "invented-password-hash");
  if (Array.isArray(value)) return value.map(invented);
  if (value && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, invented(v)]));
  return value;
}

function additions(rows: Rows): void {
  let made = 0;
  // In no seeded id's range, and the same on every run.
  const id = () => new ObjectId(`f00d${(made += 1).toString(16).padStart(20, "0")}`);
  const all = (model: string) => rows.get(collectionOf(model)) ?? [];
  const put = (model: string, row: Document) => {
    rows.set(collectionOf(model), [...all(model), row]);
    return row;
  };
  const company = all("Company")[0];
  const field = (model: string, name: string) =>
    prepared.models.get(model)!.fields.find((f) => f.name === name)!;
  const asStored = (model: string, name: string, of: ObjectId) =>
    field(model, name).attributes.includes("@db.ObjectId") ? of : of.toHexString();

  const targets = new Map<string, string>();
  for (const model of loadedModels(d))
    for (const f of postgres.models.get(model)!.fields)
      for (const column of f.relationFields ?? []) targets.set(`${model}.${column}`, f.type);
  for (const [model, columns] of Object.entries(d.idsByTarget))
    for (const column of columns) targets.set(column, model);
  for (const [column, from] of Object.entries(d.renames))
    targets.set(`${column.split(".")[0]}.${from}`, "Company");

  const value = (model: string, name: string): unknown => {
    const label = `${model}.${name}`;
    const { type, isList } = field(model, name);
    const target = targets.get(label);
    if (isList) return type === "Int" ? [7, 3, 1] : [];
    if (label in d.unsettled || label === "JournalEntry.reversalOfId") return null;
    if (name === "featureKey") return all("SubscriptionFeatureDefinition")[0].featureKey;
    if (target) {
      const row = target === model ? undefined : all(target)[0];
      return row ? asStored(model, name, row._id) : null;
    }
    if (type in enums) return enums[type].includes("FIXED") ? "FIXED" : enums[type][0];
    switch (type) {
      case "String":
        return `invented ${name} ${made}`;
      case "Int":
        return made;
      case "Float":
        return 12.35;
      case "Boolean":
        return false;
      case "DateTime":
        return new Date(Date.UTC(2026, 8, 1, 9, 0, made));
      default:
        return [{ name: "invented", note: "text", amount: 1.1 }];
    }
  };
  const fresh = (model: string, change: Document = {}): Document => {
    const row: Document = { _id: id() };
    for (const name of Object.keys(live.models[model]))
      if (name !== "id") row[name] = value(model, name);
    for (const [label, { by, to }] of Object.entries(d.idsBySibling)) {
      const [of, name] = label.split(".");
      if (of !== model) continue;
      const [kind, target] = Object.entries(to).find(
        ([, t]) => typeof t === "string" && prepared.models.has(t) && all(t).length,
      )!;
      row[by] = kind;
      row[name] = asStored(model, name, all(target as string)[0]._id);
    }
    return put(model, { ...row, ...change });
  };

  // ---- a second company, so that rows of two companies are never mixed up -------------------------
  const { _id: _own, currentMembershipId: _m, ...shape } = company;
  const second = put("Company", {
    ...shape,
    _id: id(),
    name: "Second Invented Company",
    email: "second@example.test",
    code: "SECOND",
  });
  const clerk = fresh("User", {
    companyId: second._id,
    role: "ADMIN",
    email: "clerk@example.test",
    utilityCompanyIds: [],
  });

  // ---- two rows for every collection the seed leaves empty, parents first -------------------------
  const empty = d.tables.live.filter((model) => !all(model).length);
  const waiting = new Set(empty);
  while (waiting.size) {
    const ready = [...waiting].filter((model) =>
      Object.keys(live.models[model]).every((name) => {
        const target = targets.get(`${model}.${name}`);
        return !target || target === model || !waiting.has(target);
      }),
    );
    if (!ready.length) throw new Error(`cannot order ${[...waiting].join(", ")}`);
    for (const model of ready) {
      fresh(model);
      waiting.delete(model);
    }
  }

  // ---- bills as they were written before `isVoided` existed ---------------------------------------
  rows.set(collectionOf("UtilityBill"), []);
  const period = (month: number) => ({
    billingPeriodStart: new Date(Date.UTC(2026, month, 1)),
    billingPeriodEnd: new Date(Date.UTC(2026, month + 1, 0)),
  });
  for (const [month, status] of [
    [7, "CANCELLED"],
    [7, "CANCELLED"],
    [7, "PAID"],
    [8, "SENT"],
    [9, "DRAFT"],
  ] as const) {
    const bill = fresh("UtilityBill", { ...period(month), status });
    delete bill.isVoided;
  }

  // ---- the three lists that become tables --------------------------------------------------------
  const utilities = all("UtilityCompany").map((u) => u._id);
  const buildings = all("Building").map((b) => b._id);
  clerk.utilityCompanyIds = utilities.slice(0, 2);
  all("UtilityCompany")[0].assignedBuildingIds = buildings;
  all("PromoCode")[0].companyIds = [company._id, second._id];

  // ---- a link of every kind that the source can hold ----------------------------------------------
  const kinds = (label: string) => Object.entries(d.idsBySibling[label].to);
  for (const label of Object.keys(d.idsBySibling)) {
    const [model, name] = label.split(".");
    if (!d.tables.live.includes(model)) continue;
    const { by } = d.idsBySibling[label];
    for (const [kind, to] of kinds(label)) {
      if (all(model).some((row) => row[by] === kind)) continue;
      const target = [to].flat().find((t) => prepared.models.has(t) && all(t).length);
      if (!target) continue;
      const of = all(target)[0]._id as ObjectId;
      const row = fresh(model, { [by]: kind, [name]: asStored(model, name, of) });
      if (model === "JournalEntry") row.postingKey = `${company._id}:${kind}:${of}`;
      // Beside a batch draw's source there is a second link, to its item.
      if (model === "StockBatchDraw" || model === "StockAdjustment" || model === "StockBatch")
        Object.assign(row, {
          itemKind: kind in { SUPPLY: 1, SHOP_PRODUCT: 1 } ? kind : row.itemKind,
        });
    }
  }
  fresh("JournalEntry", {
    sourceType: "OPENING_CATCH_UP",
    sourceId: `batch:${all("StockBatch")[0]._id}`,
    postingKey: `${company._id}:OPENING_CATCH_UP:batch:${all("StockBatch")[0]._id}`,
  });
  fresh("AuditLog", { entityType: "PROCESS", entityId: "a-process-name" });
  fresh("AuditLog", { entityType: "LEASE", entityId: "unknown" });
  fresh("OutboundMessage", { relatedType: "a free text", relatedId: "anything" });

  // ---- history that names a record deleted for good, one for each of the five --------------------
  const gone = id();
  fresh("AuditLog", { entityType: "COMPANY", entityId: gone.toHexString(), companyId: null });
  fresh("AuditLog", { entityType: "USER", entityId: gone.toHexString(), userId: gone });
  for (const kind of ["INVOICE", "EXPENSE", "PAYROLL_LINE"])
    fresh("JournalEntry", {
      sourceType: kind,
      sourceId: asStored("JournalEntry", "sourceId", gone),
      postingKey: `${company._id}:${kind}:${gone}`,
      createdById: asStored("JournalEntry", "createdById", gone),
    });

  // ---- ids inside text, as the application writes them --------------------------------------------
  all("CompanyWhatsAppSettings")[0].webClientId = `company_${company._id}`;
  all("UtilityCompanyWhatsAppSettings")[0].webClientId = `utility_${utilities[0]}`;
  all("NotificationDelivery")[0].dedupeKey = `lease:${all("Lease")[0]._id}:${clerk._id}`;
  const entry = all("JournalEntry")[0];
  put("JournalEntry", {
    ...entry,
    _id: id(),
    postingKey: `${company._id}:MANUAL:${entry._id}`,
    reversalOfId: asStored("JournalEntry", "reversalOfId", entry._id),
  });

  // ---- a deleted row keeps a name that a live one uses --------------------------------------------
  put("Unit", { ...all("Unit")[0], _id: id(), isDeleted: true });
}

async function main(uri: string | undefined): Promise<void> {
  if (!uri || !/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/\w+/.test(uri))
    throw new Error("give the address of the seeded database on this computer");
  const client = await new MongoClient(uri).connect();
  try {
    const rows: Rows = new Map();
    for (const { name } of await client.db().listCollections().toArray()) {
      const found = await client
        .db()
        .collection(name)
        .find({}, { sort: { _id: 1 } })
        .toArray();
      rows.set(
        name,
        found.map((row) => invented(row) as Document),
      );
    }
    additions(rows);
    const lines = [...rows]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .flatMap(([collection, list]) =>
        list.length ? list.map((row) => [collection, row]) : [[collection]],
      )
      .map((line) => EJSON.stringify(line));
    fs.writeFileSync(FILE, zlib.gzipSync(`${lines.join("\n")}\n`, { level: 9 }));
    const counted = [...rows.values()].reduce((sum, list) => sum + list.length, 0);
    process.stdout.write(
      `${counted} rows in ${rows.size} collections, ${fs.statSync(FILE).size} bytes\n`,
    );
  } finally {
    await client.close();
  }
}

if (require.main === module) void main(process.argv[2]);
