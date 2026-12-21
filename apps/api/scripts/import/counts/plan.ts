/*
 * Data import, step 2: the list of counts, made from the declaration, the two schemas and the
 * PostgreSQL migrations. Pure: nothing here reads a database.
 *
 * Every count asks one question: how many rows would PostgreSQL, or the import's own rules, refuse?
 */
import type {
  PrismaField,
  PrismaModel,
  PrismaSchema,
} from "../../../src/architecture/prisma-schema";
import type { LiveFields } from "../checks";
import {
  ID_INSIDE,
  NEVER_WRITTEN,
  NO_ROW,
  type Declaration,
  type SiblingTarget,
} from "../declaration";
import { condition, conditions, type Ddl, type Expr, type Index } from "./ddl";

type Doc = Record<string, unknown>;

export interface KindText {
  title: string;
  /** What `n` counts. */
  unit: string;
  /** Already ruled on: the number is reported and is never something to decide. */
  forTheRecord?: true;
}

export const KINDS = {
  collection: { title: "Collections the import does not know", unit: "collections" },
  field: { title: "Fields the import does not know", unit: "fields" },
  missing: { title: "Collections that are copied and are not there", unit: "collections" },
  closed: { title: "Rows in tables that must be empty", unit: "rows" },
  required: { title: "Required values that are empty", unit: "rows" },
  requiredDefault: {
    title: "Required values that are empty, where the new database has a standard value",
    unit: "rows",
  },
  type: { title: "Values of the wrong type", unit: "rows" },
  number: { title: "Numbers that are not usable numbers", unit: "rows" },
  enum: { title: "Values outside a fixed list", unit: "rows" },
  nul: { title: "Text holding a character PostgreSQL cannot store", unit: "rows" },
  length: { title: "Text too long for an index", unit: "rows" },
  rule: { title: "Discounts and fees that do not fit their type", unit: "rows" },
  rent: { title: "Rents and rates above 999,999,999.99", unit: "rows" },
  duplicate: { title: "The same value twice where only one is allowed", unit: "repeated values" },
  loginCase: { title: "Logins whose address is not in lower case or has outer spaces", unit: "logins" },
  loginTwins: {
    title: "Groups of logins whose addresses differ only by capitals or outer spaces",
    unit: "groups",
  },
  owners: { title: "Units with more than one active owner", unit: "units" },
  reversal: { title: "Journal entries reversed more than once", unit: "entries" },
  reference: { title: "Links to a record that is not there", unit: "rows" },
  ambiguous: {
    title: "Links that may name one of several tables and are in none (cannot tell which table)",
    unit: "rows",
  },
  listMember: { title: "List items naming a record that is not there", unit: "list items" },
  listRepeat: { title: "The same item twice in one list", unit: "rows" },
  unknownKind: { title: "Links whose kind the import does not know", unit: "rows" },
  unexpected: { title: "Ids where no code writes one", unit: "rows" },
  history: {
    title: "History naming a deleted record (kept as it is)",
    unit: "rows",
    forTheRecord: true,
  },
  carried: {
    title: "Messages whose link has a free-text kind (carried as it is)",
    unit: "rows",
    forTheRecord: true,
  },
  notAnId: {
    title: "Audit entries holding a word where others hold an id (carried as it is)",
    unit: "rows",
    forTheRecord: true,
  },
  knownMissing: {
    title: "Collections named on the command line as not there",
    unit: "collections",
    forTheRecord: true,
  },
  knownField: {
    title: "Fields named on the command line as already handled",
    unit: "rows",
    forTheRecord: true,
  },
} as const satisfies Record<string, KindText>;
export type Kind = keyof typeof KINDS;

export interface Count {
  id: string;
  kind: Kind;
  collection: string;
  /** What was looked at, in model and column names only. */
  label: string;
}

export type Job =
  /** Every question that one row can answer, asked of every row in a single pass. */
  | { do: "scan"; collection: string; checks: { count: Count; bad: Expr }[] }
  /** `pipeline` answers `{ n }`, or nothing for zero. `rows` gives the `_id` of each row counted. */
  | { do: "query"; count: Count; collection: string; pipeline: Doc[]; rows: Doc[]; key?: string[] }
  /** An id whose table is named by a column beside it. `missing` is asked only for values in use. */
  | {
      do: "sibling";
      collection: string;
      values: Doc[];
      missing: { value: string; count: Count; pipeline: Doc[]; rows: Doc[] }[];
      /** Any row under this value is counted. */
      never: { value: string; count: Count; rows: Doc[] }[];
      known: string[];
      unknown: { count: Count; rows: Doc[] };
    }
  | { do: "fields"; count: Count; collection: string; known: string[]; rows: Doc[] }
  | { do: "collections"; count: Count; known: string[] }
  /** Which of these collections does the source not have? */
  | { do: "missing"; count: Count; collections: string[] };

export interface Plan {
  jobs: Job[];
  counts: Count[];
  /** The collections the import copies from the source. */
  collections: string[];
  /** Every field, model and table name of the schemas: what an unknown name may be shown as. */
  schemaNames: { fields: ReadonlySet<string>; collections: ReadonlySet<string> };
  /** What no count here covers, and why. */
  leftOut: { what: string; why: string }[];
}

export interface PlanInput {
  declaration: Declaration;
  postgres: PrismaSchema;
  prepared: PrismaSchema;
  live: LiveFields;
  enums: Record<string, readonly string[]>;
  ddl: Ddl;
  /** `Model.field` names the person running this says are handled; counted, never a decision. */
  knownFields?: readonly string[];
  /** Copied collections the person running this says are rightly not there. */
  knownMissing?: readonly string[];
}

/** An index entry over 2,704 bytes is refused; the rest is room for the other columns and headers. */
const MAX_INDEXED_BYTES = 2000;
/** The application's own limit: AUTO_GENERATE_RENT_MAX. */
const MAX_RENT = 999_999_999.99;
/** Deeper JSON than this is counted as bad, because nothing looked inside it. */
const JSON_DEPTH = 10;

/** The models whose rows the source app deletes for good, so history may name one that is gone. */
const DELETED_FOR_GOOD: readonly string[] = [
  "Invoice",
  "Expense",
  "PayrollLine",
  "User",
  "Company",
];
/** History columns with no foreign key. "Who did it" columns are added by `kindOfLink`. */
const HISTORY: readonly string[] = [
  "AuditLog.entityId",
  "AuditLog.userId",
  "JournalEntry.sourceId",
  "AccountTransaction.referenceId",
  "OwnerLedgerTransaction.referenceId",
];

/** What a column filled before the load will hold, for a guard that reads it. */
const BEFORE_IT_IS_FILLED: Readonly<Record<string, string>> = {
  // utility-bill-index-up.ts: a bill is voided when it is cancelled.
  "UtilityBill.isVoided": "CANCELLED",
};

export const ELSEWHERE = [
  {
    what: "Rent invoices of one lease that bill the same days",
    why: "it has a command of its own, because it must use the application's own clash rule",
  },
] as const;

const present = (value: Expr): Expr => ({ $ne: [{ $ifNull: [value, null] }, null] });
const absent = (value: Expr): Expr => ({ $eq: [{ $ifNull: [value, null] }, null] });
const typeIn = (value: Expr, types: string[]): Expr => ({ $in: [{ $type: value }, types] });
const NOT_FINITE = [NaN, Infinity, -Infinity];
const NUMBER = ["int", "long", "double"];

const hasNul = (value: Expr): Expr => ({
  $cond: [typeIn(value, ["string"]), { $gte: [{ $indexOfBytes: [value, "\u0000"] }, 0] }, false],
});
const bytes = (value: Expr): Expr => ({
  $cond: [typeIn(value, ["string"]), { $strLenBytes: value }, 0],
});

/** Any text in the JSON with a NUL character, any number JSON has no form for, or nested too deep. */
function badJson(value: Expr, depth: number): Expr {
  const children: Expr = {
    $cond: [
      { $isArray: [value] },
      value,
      {
        $cond: [
          typeIn(value, ["object"]),
          { $map: { input: { $objectToArray: value }, as: "e", in: "$$e.v" } },
          [],
        ],
      },
    ],
  };
  if (depth === 0) return { $or: [hasNul(value), { $gt: [{ $size: children }, 0] }] };
  const name = `d${depth}`;
  return {
    $or: [
      hasNul(value),
      { $in: [value, NOT_FINITE] },
      {
        $anyElementTrue: [
          { $map: { input: children, as: name, in: badJson(`$$${name}`, depth - 1) } },
        ],
      },
    ],
  };
}

const FIELD_NAMES: Expr = {
  $map: { input: { $objectToArray: "$$ROOT" }, as: "f", in: "$$f.k" },
};
const where = (expr: Expr): Doc => ({ $match: { $expr: expr } });
const JUST_ID: Doc = { $project: { _id: 1 } };
const modelsOf = (target: SiblingTarget): string[] =>
  (Array.isArray(target) ? [...target] : [target as string]).filter(
    (t) => ![ID_INSIDE, NO_ROW, NEVER_WRITTEN].includes(t),
  );

/** What it means when an id in this column is in none of the tables it may name. */
export function kindOfLink(column: string, targets: readonly string[]): Kind {
  const deletable = targets.filter((t) => DELETED_FOR_GOOD.includes(t));
  // A row that is never deleted may be the one that is gone, and nothing says which it was.
  if (targets.length > 1 && deletable.length < targets.length) return "ambiguous";
  if (!deletable.length) return "reference";
  // Only the audit log outlives its company; any other row needs the company it belongs to.
  if (targets.includes("Company") && column !== "AuditLog.entityId") return "reference";
  // "Who did it": a column without a foreign key that names the user who acted.
  const whoDidIt = targets[0] === "User" && /By(User)?Id$/.test(column);
  return HISTORY.includes(column) || whoDidIt ? "history" : "reference";
}

export function buildPlan(input: PlanInput): Plan {
  const { declaration: d, postgres, prepared, live, enums, ddl } = input;
  const handled = input.knownFields ?? [];
  const knownMissing = input.knownMissing ?? [];
  const jobs: Job[] = [];
  const leftOut: Plan["leftOut"] = [...ELSEWHERE];

  const collectionOf = (model: string) =>
    (prepared.models.get(model) ?? postgres.models.get(model))!.collection;
  const count = (kind: Kind, model: string, label: string): Count => ({
    id: `${kind}:${label}`,
    kind,
    collection: collectionOf(model),
    label,
  });

  const whole = (kind: Kind): Count => ({
    id: `${kind}:all`,
    kind,
    collection: "",
    label: "the whole database",
  });

  // ---- which source field each PostgreSQL column of a copied table comes from ---------------------
  interface Column {
    model: string;
    field: PrismaField;
    /** The name in the database. */
    name: string;
    path: string;
    /** Holds an ObjectId. */
    isId: boolean;
  }
  const byColumn = new Map<string, Column>();
  for (const model of d.tables.live) {
    const source = new Map(prepared.models.get(model)!.fields.map((f) => [f.name, f]));
    for (const field of postgres.models.get(model)!.fields) {
      if (postgres.models.has(field.type) || field.name === "legacyId") continue;
      const name = d.renames[`${model}.${field.name}`] ?? field.name;
      // Filled, derived and defaulted columns have no source value to look at.
      if (!(name in live.models[model])) continue;
      const stored = name === "id" ? "_id" : name;
      byColumn.set(`${model}.${field.name}`, {
        model,
        field,
        name: stored,
        path: `$${stored}`,
        isId: source.get(name)!.attributes.includes("@db.ObjectId"),
      });
    }
  }
  const tables = new Map<string, PrismaModel>();
  const columnField = new Map<string, string>();
  for (const model of postgres.models.values()) {
    tables.set(model.collection, model);
    for (const f of model.fields)
      columnField.set(
        `${model.collection}.${/@map\("(\w+)"\)/.exec(f.attributes)?.[1] ?? f.name}`,
        f.name,
      );
  }
  /** A table column of a migration, as `Model.field`. */
  const declaredName = (table: string, column: string): string => {
    const field = columnField.get(`${table}.${column}`);
    if (!field) throw new Error(`the migrations name ${table}.${column}, which no model has`);
    return `${tables.get(table)!.name}.${field}`;
  };
  const isCopied = (table: string) => {
    const model = tables.get(table);
    if (!model) throw new Error(`the migrations name the table ${table}, which no model has`);
    return d.tables.live.includes(model.name);
  };

  // ---- one pass over each collection --------------------------------------------------------------
  const scans = new Map<string, { count: Count; bad: Expr }[]>(
    d.tables.live.map((model) => [model, []]),
  );
  const ask = (kind: Kind, model: string, label: string, bad: Expr) =>
    scans.get(model)!.push({ count: count(kind, model, label), bad });

  /** Is this one value, which is present, not what the column can hold? */
  const badValue = (value: Expr, type: string, isId: boolean): [Kind, Expr] | undefined => {
    if (type in enums) return ["enum", { $not: [{ $in: [value, [...enums[type]]] }] }];
    switch (type) {
      case "String":
        return ["type", { $not: [typeIn(value, [isId ? "objectId" : "string"])] }];
      case "Boolean":
        return ["type", { $not: [typeIn(value, ["bool"])] }];
      case "DateTime":
        return [
          "type",
          {
            $or: [
              { $not: [typeIn(value, ["date"])] },
              { $lt: [value, new Date("0001-01-01T00:00:00Z")] },
              { $gt: [value, new Date("9999-12-31T23:59:59.999Z")] },
            ],
          },
        ];
      case "Float":
        return [
          "number",
          { $or: [{ $not: [typeIn(value, NUMBER)] }, { $in: [value, NOT_FINITE] }] },
        ];
      case "Int":
        return [
          "number",
          {
            $cond: [
              typeIn(value, NUMBER),
              {
                $or: [
                  { $in: [value, NOT_FINITE] },
                  { $ne: [{ $trunc: value }, value] },
                  { $lt: [value, -2147483648] },
                  { $gt: [value, 2147483647] },
                ],
              },
              true,
            ],
          },
        ];
      case "Json":
        return undefined;
      default:
        throw new Error(`no check is written for the type ${type}`);
    }
  };

  for (const [label, { model, field, path, isId }] of byColumn) {
    const { type, isList, isOptional, attributes } = field;
    if (!isOptional && !isList && path !== "$_id")
      ask(
        /@default\(/.test(attributes) ? "requiredDefault" : "required",
        model,
        label,
        absent(path),
      );
    const bad = badValue(isList ? "$$item" : path, type, isId);
    if (bad && isList)
      ask(bad[0], model, label, {
        $cond: [
          { $isArray: [path] },
          { $anyElementTrue: [{ $map: { input: path, as: "item", in: bad[1] } }] },
          present(path),
        ],
      });
    else if (bad) ask(bad[0], model, label, { $and: [present(path), bad[1]] });
    if (type === "Json" || (type === "String" && isList && !isId))
      ask("nul", model, label, badJson(path, type === "Json" ? JSON_DEPTH : 1));
    else if (type === "String" && !isId) ask("nul", model, label, hasNul(path));
    const isRent =
      label === "Lease.rentAmount" ||
      (["Unit", "UnitType"].includes(model) && /Rent$|^serviceCharge/.test(field.name));
    if (isRent)
      ask("rent", model, label, { $and: [typeIn(path, NUMBER), { $gt: [path, MAX_RENT] }] });
    if (label in d.unsettled) ask("unexpected", model, label, present(path));
  }

  const textSets = new Set<string>();
  for (const index of ddl.indexes) {
    if (!isCopied(index.table)) continue;
    const text = index.columns
      .map((c) => byColumn.get(declaredName(index.table, c)))
      .filter((c): c is Column => c?.field.type === "String" && !c.isId);
    if (!text.length) continue;
    const label = `${text[0].model}.${text
      .map((c) => c.field.name)
      .sort()
      .join("+")}`;
    if (textSets.has(label)) continue;
    textSets.add(label);
    ask("length", text[0].model, label, {
      $gt: [{ $add: text.map((c) => bytes(c.path)) }, MAX_INDEXED_BYTES],
    });
  }

  // Two checks on the same columns of a table are one rule, asked once.
  const rules = new Map<string, { kind: Column; holds: Expr[] }>();
  for (const check of ddl.checks) {
    if (!isCopied(check.table)) continue;
    const used = [...new Set([...check.body.matchAll(/"(\w+)"/g)].map((m) => m[1]))].map(
      (c) => [c, byColumn.get(declaredName(check.table, c))] as const,
    );
    const field = (column: string) => {
      const found = used.find(([c]) => c === column)?.[1];
      if (!found) throw new Error(`${check.name} reads ${column}, which has no source field`);
      return found.name;
    };
    const kind = used.map(([, c]) => c!).find((c) => c.field.type in enums)!;
    const value = used.map(([, c]) => c!).find((c) => c !== kind)!;
    const label = `${kind.model}.${value.field.name}`;
    const rule = rules.get(label) ?? { kind, holds: [] };
    rule.holds.push(conditions(check.body, field));
    rules.set(label, rule);
  }
  for (const [label, { kind, holds }] of rules) {
    ask("rule", kind.model, label, {
      $and: [
        { $not: [{ $and: holds }] },
        // A type outside the list, or an empty one, is counted under its own heading.
        {
          $or: [
            { $in: [kind.path, [...enums[kind.field.type]]] },
            kind.field.isOptional ? absent(kind.path) : false,
          ],
        },
      ],
    });
  }

  // Sign-in looks an address up in lower case: a login stored in any other form cannot sign in.
  const address = { $trim: { input: { $toLower: "$email" } } };
  const isText = typeIn("$email", ["string"]);
  ask("loginCase", "User", "User.email", {
    $cond: [isText, { $ne: ["$email", address] }, false],
  });

  for (const [model, checks] of scans)
    jobs.push({ do: "scan", collection: collectionOf(model), checks });

  // ---- the same value twice -----------------------------------------------------------------------
  const repeated = (
    model: string,
    counted: Count,
    filter: Expr[],
    keys: string[],
    key?: string[],
  ) => {
    const id = Object.fromEntries(keys.map((k, i) => [`k${i}`, `$${k}`]));
    // PostgreSQL never calls two empty values equal.
    const match = where({ $and: [...keys.map((k) => present(`$${k}`)), ...filter] });
    jobs.push({
      do: "query",
      count: counted,
      collection: collectionOf(model),
      pipeline: [
        match,
        { $group: { _id: id, n: { $sum: 1 } } },
        { $match: { n: { $gt: 1 } } },
        { $count: "n" },
      ],
      rows: [
        match,
        { $group: { _id: id, n: { $sum: 1 }, ids: { $push: "$_id" } } },
        { $match: { n: { $gt: 1 } } },
        { $unwind: "$ids" },
        { $project: { _id: "$ids" } },
      ],
      ...(key ? { key } : {}),
    });
  };
  const uniqueCount = (index: Index) => {
    const model = tables.get(index.table)!.name;
    const columns = index.columns.map((c) => declaredName(index.table, c));
    const sources = columns.map((c) => byColumn.get(c));
    if (sources.some((s) => !s)) {
      leftOut.push({
        what: `${model} (${index.columns.join(", ")}) must be unique`,
        why: "a column of it is filled before the load and the source does not hold it",
      });
      return;
    }
    const field = (c: string) => {
      const source = byColumn.get(declaredName(index.table, c));
      if (!source) throw new Error(`${index.name} reads ${c}, which has no source field`);
      return source.name;
    };
    const alternatives = /\)\s*OR\s*\(/.test(index.where ?? "");
    const filter = alternatives
      ? [conditions(index.where!, field)]
      : (index.where ?? "")
          .split(/\s+AND\s+/)
          .filter(Boolean)
          .map((term) => {
            const column = declaredName(index.table, /"(\w+)"/.exec(term)![1]);
            const voidedWhen = BEFORE_IT_IS_FILLED[column];
            if (voidedWhen && /= false$/.test(term.trim())) return { $ne: ["$status", voidedWhen] };
            return condition(term, field);
          });
    const label = `${model}.${columns.map((c) => c.split(".")[1]).join("+")}`;
    const keys = sources.map((s) => s!.name);
    repeated(model, count("duplicate", model, label), filter, keys, keys);
  };
  for (const index of ddl.indexes)
    if (index.unique && isCopied(index.table) && index.columns[0] !== "legacy_id")
      uniqueCount(index);

  // PostgreSQL takes both of these; the same address twice is counted above. Deleted logins are in it.
  const twins: Doc[] = [
    where(isText),
    { $group: { _id: address, forms: { $addToSet: "$email" }, ids: { $push: "$_id" } } },
    where({ $gt: [{ $size: "$forms" }, 1] }),
  ];
  jobs.push({
    do: "query",
    count: count("loginTwins", "User", "User.email"),
    collection: collectionOf("User"),
    pipeline: [...twins, { $count: "n" }],
    rows: [...twins, { $unwind: "$ids" }, { $project: { _id: "$ids" } }],
  });

  // A Mandate is made from each active Ownership, and a unit may have one active Mandate.
  repeated(
    "Ownership",
    count("owners", "Ownership", "Ownership.unitId"),
    [{ $eq: ["$isActive", true] }, { $ne: ["$isDeleted", true] }],
    ["unitId"],
  );
  repeated(
    "JournalEntry",
    count("reversal", "JournalEntry", "JournalEntry.reversalOfId"),
    [],
    ["reversalOfId"],
  );

  // ---- links to a row that is not there -----------------------------------------------------------
  /** `$lookup`s one target after another; what is left names none of them. */
  const notFound = (path: string, targets: [collection: string, field: string][]): Doc[] => [
    {
      $addFields: {
        // Some links are stored as text; text that is no id stays as it is and finds nothing.
        ref: targets.every(([, f]) => f === "_id")
          ? { $convert: { input: path, to: "objectId", onError: path, onNull: null } }
          : path,
      },
    },
    ...targets.flatMap(([from, foreignField], i) => [
      { $lookup: { from, localField: "ref", foreignField, as: `t${i}` } },
      { $match: { [`t${i}`]: { $size: 0 } } },
      { $project: { [`t${i}`]: 0 } },
    ]),
  ];
  const link = (
    column: Column,
    targets: [string, string][],
    filter: Expr[] = [],
    onlyIds = false,
  ): { pipeline: Doc[]; rows: Doc[] } => {
    const match = where({ $and: [present(column.path), ...filter] });
    const ids = onlyIds ? [{ $match: { ref: { $type: "objectId" } } }] : [];
    return {
      pipeline: [
        match,
        // Each different id is looked up once.
        { $group: { _id: column.path, n: { $sum: 1 } } },
        ...notFound("$_id", targets),
        ...ids,
        { $group: { _id: null, n: { $sum: "$n" } } },
      ],
      rows: [match, ...notFound(column.path, targets), ...ids, JUST_ID],
    };
  };
  const toId = (models: readonly string[]) =>
    models.map((m): [string, string] => [collectionOf(m), "_id"]);

  /** The source has no such field, so there is nothing to count; the report says so. */
  const notInSource = (label: string, target: string) => {
    const why =
      label in d.derived
        ? "taken from the parent row, whose own link is counted"
        : label in d.filled
          ? "the source has no such field; a script fills it before the load"
          : "the source has no such field; it starts empty or with its standard value";
    leftOut.push({ what: `${label} -> ${target}`, why });
  };
  for (const key of ddl.foreignKeys) {
    if (!isCopied(key.table)) continue;
    const label = declaredName(key.table, key.columns[0]);
    const target = tables.get(key.target)!.name;
    if (key.columns.length > 1) {
      const pair = key.columns.map((c) => declaredName(key.table, c).split(".")[1]).join("+");
      leftOut.push({
        what: `${label.split(".")[0]}.${pair} -> ${target}`,
        why: "two columns that must agree; the second is taken from the parent row, so they do",
      });
      continue;
    }
    const column = byColumn.get(label);
    if (!column) {
      notInSource(label, target);
      continue;
    }
    const targetField = declaredName(key.target, key.targetColumns[0]).split(".")[1];
    const to: [string, string][] = [
      [collectionOf(target), targetField === "id" ? "_id" : targetField],
    ];
    jobs.push({
      do: "query",
      count: count("reference", column.model, `${label} -> ${target}`),
      collection: collectionOf(column.model),
      ...link(column, to),
    });
  }
  for (const [target, columns] of Object.entries(d.idsByTarget))
    for (const label of columns) {
      if (!d.tables.live.includes(label.split(".")[0])) continue;
      const column = byColumn.get(label);
      if (!column) {
        notInSource(label, target);
        continue;
      }
      jobs.push({
        do: "query",
        count: count(kindOfLink(label, [target]), column.model, `${label} -> ${target}`),
        collection: collectionOf(column.model),
        ...link(column, toId([target])),
      });
    }

  for (const [label, { by, to, unknownIsCarried }] of Object.entries(d.idsBySibling)) {
    if (!d.tables.live.includes(label.split(".")[0])) continue;
    const column = byColumn.get(label)!;
    const sibling = byColumn.get(`${column.model}.${by}`)!;
    const is = (value: string): Expr => ({ $eq: [sibling.path, value] });
    const named = (value: string) => `${label} where ${by} is ${value}`;
    const known = Object.keys(to);
    for (const [special, why] of [
      [NO_ROW, "names no row; carried as it is"],
      [ID_INSIDE, "text with an id inside it; the load translates it"],
    ]) {
      const values = known.filter((value) => to[value] === special);
      if (values.length) leftOut.push({ what: named(values.join(" or ")), why });
    }
    // The audit log also holds words here ("unknown"); those are carried as they are, and counted.
    const holdsWords = label === "AuditLog.entityId";
    if (holdsWords) {
      const aWord = where({
        $and: [
          present(column.path),
          { $in: [sibling.path, known.filter((value) => modelsOf(to[value]).length)] },
          {
            $eq: [
              { $convert: { input: column.path, to: "objectId", onError: null, onNull: null } },
              null,
            ],
          },
        ],
      });
      jobs.push({
        do: "query",
        count: count("notAnId", column.model, label),
        collection: collectionOf(column.model),
        pipeline: [aWord, { $count: "n" }],
        rows: [aWord, JUST_ID],
      });
    }
    jobs.push({
      do: "sibling",
      collection: collectionOf(column.model),
      values: [where(present(column.path)), { $group: { _id: sibling.path, n: { $sum: 1 } } }],
      known,
      missing: Object.entries(to)
        .filter(([, target]) => modelsOf(target).length)
        .map(([value, target]) => {
          const models = modelsOf(target);
          return {
            value,
            count: count(
              kindOfLink(label, models),
              column.model,
              `${named(value)} -> ${models.join(" or ")}`,
            ),
            ...link(column, toId(models), [is(value)], holdsWords),
          };
        }),
      never: known
        .filter((value) => to[value] === NEVER_WRITTEN)
        .map((value) => ({
          value,
          count: count("unexpected", column.model, named(value)),
          rows: [where({ $and: [present(column.path), is(value)] }), JUST_ID],
        })),
      unknown: {
        count: count(
          unknownIsCarried ? "carried" : "unknownKind",
          column.model,
          `${label} by ${by}`,
        ),
        rows: [
          where({ $and: [present(column.path), { $not: [{ $in: [sibling.path, known] }] }] }),
          JUST_ID,
        ],
      },
    });
  }

  // ---- the lists that become join tables ----------------------------------------------------------
  for (const [join, { from, member }] of Object.entries(d.tables.join)) {
    const [model, name] = from.split(".");
    const target = postgres.models
      .get(join)!
      .fields.find((f) => f.relationFields?.includes(member))!.type;
    const path = `$${name}`;
    const open: Doc[] = [
      where({ $isArray: [path] }),
      { $project: { item: path } },
      { $unwind: "$item" },
    ];
    const lost = notFound("$item", toId([target]));
    jobs.push({
      do: "query",
      count: count("listMember", model, `${from} -> ${target}`),
      collection: collectionOf(model),
      pipeline: [...open, ...lost, { $count: "n" }],
      rows: [...open, ...lost, { $group: { _id: "$_id" } }],
    });
    const twice = where({
      $and: [
        { $isArray: [path] },
        {
          $ne: [
            { $size: { $cond: [{ $isArray: [path] }, path, []] } },
            { $size: { $setUnion: [{ $cond: [{ $isArray: [path] }, path, []] }, []] } },
          ],
        },
      ],
    });
    jobs.push({
      do: "query",
      count: count("listRepeat", model, from),
      collection: collectionOf(model),
      pipeline: [twice, { $count: "n" }],
      rows: [twice, JUST_ID],
    });
  }

  // ---- what the import does not know, and what must be empty ---------------------------------------
  for (const model of d.tables.live) {
    const name = (field: string) => (field === "id" ? "_id" : field);
    const mine = handled.filter((h) => h.startsWith(`${model}.`)).map((h) => h.split(".")[1]);
    const known = [
      ...Object.keys(live.models[model]),
      ...prepared.models
        .get(model)!
        .fields.filter((f) => !prepared.models.has(f.type))
        .map((f) => f.name),
      ...mine,
    ].map(name);
    const collection = collectionOf(model);
    jobs.push({
      do: "fields",
      count: count("field", model, model),
      collection,
      known: [...new Set(known)],
      rows: [
        where({ $gt: [{ $size: { $setDifference: [FIELD_NAMES, { $literal: known }] } }, 0] }),
        JUST_ID,
      ],
    });
    for (const field of mine)
      scans.get(model)!.push({
        count: count("knownField", model, `${model}.${field}`),
        bad: present(`$${field}`),
      });
  }
  for (const model of Object.values(d.tables.empty).flat())
    jobs.push({
      do: "query",
      count: count("closed", model, model),
      collection: collectionOf(model),
      pipeline: [{ $count: "n" }],
      rows: [JUST_ID],
    });
  jobs.push({
    do: "collections",
    count: whole("collection"),
    known: [...postgres.models.keys()].map(collectionOf),
  });
  const copied = d.tables.live.map(collectionOf);
  jobs.push({
    do: "missing",
    count: whole("missing"),
    collections: copied.filter((c) => !knownMissing.includes(c)),
  });
  if (knownMissing.length)
    jobs.push({ do: "missing", count: whole("knownMissing"), collections: [...knownMissing] });

  const schemaModels = [postgres, prepared].flatMap((schema) => [...schema.models.values()]);
  return {
    jobs,
    counts: jobs.flatMap(countsOf),
    collections: copied,
    schemaNames: {
      fields: new Set([
        ...schemaModels.flatMap((m) => m.fields.map((f) => f.name)),
        ...Object.values(live.models).flatMap((fields) => Object.keys(fields)),
        ...handled.map((h) => h.split(".")[1]),
      ]),
      collections: new Set(schemaModels.flatMap((m) => [m.name, m.collection])),
    },
    leftOut,
  };
}

export function countsOf(job: Job): Count[] {
  if (job.do === "scan") return job.checks.map((c) => c.count);
  if (job.do === "sibling")
    return [...job.missing, ...job.never, job.unknown].map((part) => part.count);
  return [job.count];
}

export { FIELD_NAMES };
