/*
 * Data import, step 1: the checks on declaration.ts that need no database.
 *
 * Pure: the schemas, the live field list and the values the app writes are passed in, so a test can
 * plant a fault in any of them. Each problem is one sentence that names the model or column at fault.
 */
import type { PrismaField, PrismaSchema } from "../../src/architecture/prisma-schema";
import {
  ID_INSIDE,
  NEVER_WRITTEN,
  NO_ROW,
  type Declaration,
  type SiblingTarget,
} from "./declaration";

export interface LiveFields {
  sourceSha: string;
  /** Live names this public repository does not hold; see generate-live-fields.ts. */
  withheld: number;
  models: Record<string, Record<string, string>>;
}

export interface CheckInput {
  declaration: Declaration;
  postgres: PrismaSchema;
  /** schema.prisma: the shape of the prepared copy. */
  prepared: PrismaSchema;
  live: LiveFields;
  /** Enum name -> its values, from schema.postgres.prisma. */
  enums: Record<string, readonly string[]>;
  /** Id column -> every value the app writes into its sibling column. */
  siblingValues: Record<string, readonly string[]>;
  /** Every `Model.column` with a money verdict (docs/scripts/money-verdicts/verdicts.json). */
  verdicts: ReadonlySet<string>;
}

interface Edge {
  column: string;
  from: string;
  to: string;
}

const NOT_MODELS: readonly string[] = [ID_INSIDE, NO_ROW, NEVER_WRITTEN];
const SECRET_NAME = /(Encrypted|Secret|VerifyToken|[pP]assword|tokenHash)$/;
const split = (column: string) => column.split(".") as [string, string];
const modelsOf = (target: SiblingTarget): string[] =>
  (Array.isArray(target) ? [...target] : [target as string]).filter((t) => !NOT_MODELS.includes(t));

/** The models the loader writes, the three join tables included. */
export function loadedModels(d: Declaration): string[] {
  return [...d.tables.live, ...Object.keys(d.tables.prepared), ...Object.keys(d.tables.join)];
}

/** Every column of `schema` that stores a value: relation fields do not. */
function columnsOf(schema: PrismaSchema): Map<string, PrismaField> {
  const out = new Map<string, PrismaField>();
  for (const model of schema.models.values())
    for (const field of model.fields)
      if (!schema.models.has(field.type)) out.set(`${model.name}.${field.name}`, field);
  return out;
}

/** Column -> the model its relation names, for every relation that stores a link. */
function relations(schema: PrismaSchema): Map<string, string> {
  const out = new Map<string, string>();
  for (const model of schema.models.values())
    for (const field of model.fields)
      for (const column of field.relationFields ?? [])
        out.set(`${model.name}.${column}`, field.type);
  return out;
}

/** "This row needs that one first": relations, then the declared id columns. Loaded tables only. */
export function loadEdges(d: Declaration, postgres: PrismaSchema): Edge[] {
  const targets: [string, string][] = [...relations(postgres)];
  for (const [model, columns] of Object.entries(d.idsByTarget))
    for (const c of columns) targets.push([c, model]);
  for (const [column, { to }] of Object.entries(d.idsBySibling))
    for (const model of new Set(Object.values(to).flatMap(modelsOf))) targets.push([column, model]);
  const loaded = new Set(loadedModels(d));
  return targets
    .map(([column, to]) => ({ column, from: split(column)[0], to }))
    .filter((e) => e.from !== e.to && loaded.has(e.from) && loaded.has(e.to));
}

/** Parents first. `stuck` holds the edges no order satisfies; it is empty when the order is complete. */
export function loadOrder(
  d: Declaration,
  postgres: PrismaSchema,
): { order: string[]; stuck: Edge[] } {
  const edges = loadEdges(d, postgres).filter((e) => !(e.column in d.deferred));
  const order: string[] = [];
  let left = [...new Set(loadedModels(d))].sort();
  for (;;) {
    const waiting = new Set(left);
    const ready = left.filter((m) => !edges.some((e) => e.from === m && waiting.has(e.to)));
    if (!ready.length) break;
    order.push(...ready);
    left = left.filter((m) => !ready.includes(m));
  }
  // What is left is the cycles and everything that needs them; drop the models nothing left needs.
  for (;;) {
    const kept = left.filter((m) => edges.some((e) => e.to === m && left.includes(e.from)));
    if (kept.length === left.length) break;
    left = kept;
  }
  return { order, stuck: edges.filter((e) => left.includes(e.from) && left.includes(e.to)) };
}

/** The judge of an order, apart from the code that builds it: edges whose parent comes later. */
export function outOfOrder(
  order: readonly string[],
  d: Declaration,
  postgres: PrismaSchema,
): Edge[] {
  const at = new Map(order.map((m, i) => [m, i]));
  return loadEdges(d, postgres).filter(
    (e) => !(e.column in d.deferred) && !((at.get(e.to) ?? Infinity) < (at.get(e.from) ?? -1)),
  );
}

export function checkDeclaration(input: CheckInput): string[] {
  const { declaration: d, postgres, prepared, live, enums, siblingValues, verdicts } = input;
  const problems: string[] = [];
  const columns = columnsOf(postgres);
  const preparedColumns = columnsOf(prepared);
  const linked = relations(postgres);

  // ---- tables -----------------------------------------------------------------------------------
  const declared = [
    ...loadedModels(d),
    ...Object.values(d.tables.empty).flat(),
    ...Object.keys(d.tables.notImported),
  ];
  for (const model of postgres.models.keys()) {
    const times = declared.filter((m) => m === model).length;
    if (times === 0) problems.push(`${model} is a PostgreSQL model and is not declared`);
    if (times > 1) problems.push(`${model} is declared ${times} times`);
  }
  for (const model of declared)
    if (!postgres.models.has(model))
      problems.push(`${model} is declared and is not a PostgreSQL model`);
  for (const model of Object.keys(live.models))
    if (!d.tables.live.includes(model))
      problems.push(`${model} is a live collection and is not declared as live`);
  for (const model of d.tables.live)
    if (!live.models[model])
      problems.push(`${model} is declared as live and is not a live collection`);
  for (const model of Object.keys(d.tables.prepared))
    if (!prepared.models.has(model))
      problems.push(`${model} is declared as prepared and is not in schema.prisma`);
  for (const [model, join] of Object.entries(d.tables.join)) {
    if (!preparedColumns.get(join.from)?.isList)
      problems.push(`${model} is built from ${join.from}, which is not a source list`);
    for (const column of [join.owner, join.member])
      if (!linked.has(`${model}.${column}`))
        problems.push(`${model}.${column} is declared as a join column and has no relation`);
  }

  // ---- every source field has a destination, and every column a source ---------------------------
  const joined = Object.values(d.tables.join).map((j) => j.from);
  const moved = Object.entries(d.renames).map(([column, from]) => `${split(column)[0]}.${from}`);
  const liveColumns = Object.entries(live.models).flatMap(([m, fields]) =>
    Object.keys(fields).map((f) => `${m}.${f}`),
  );
  const copied = [...d.tables.live, ...Object.keys(d.tables.prepared)];
  for (const field of liveColumns)
    if (!columns.has(field) && !joined.includes(field) && !moved.includes(field))
      problems.push(`${field} is a live field and has no declared destination`);
  for (const field of moved)
    if (!preparedColumns.has(field))
      problems.push(`${field} is declared as renamed and is not a source field`);

  for (const [column, field] of columns) {
    const [model, name] = split(column);
    if (!copied.includes(model) || name === "legacyId") continue;
    const ways = [
      preparedColumns.has(column),
      column in d.renames,
      column in d.derived,
      d.generated.includes(column),
    ];
    const count = ways.filter(Boolean).length;
    if (count === 0) problems.push(`${column} is a PostgreSQL column and has no declared source`);
    if (count > 1) problems.push(`${column} has ${count} sources`);
    const source = preparedColumns.get(
      d.renames[column] ? `${model}.${d.renames[column]}` : column,
    );
    const same = !source || (source.type === field.type && source.isList === field.isList);
    if (!same && !(column in d.typeChanges))
      problems.push(
        `${column} changes type from ${source.type} to ${field.type} and is not declared`,
      );
    if (same && column in d.typeChanges)
      problems.push(`${column} is declared as a type change and its type is the same`);
  }
  for (const [column, { via, take }] of Object.entries(d.derived)) {
    const parent = linked.get(`${split(column)[0]}.${via}`);
    if (!parent || !columns.has(`${parent}.${take}`))
      problems.push(`${column} is derived through ${via}.${take}, which does not exist`);
  }

  // ---- one declared kind for every id, JSON and list column --------------------------------------
  const kinds = [
    ...Object.values(d.idsByTarget).flat(),
    ...[d.idsBySibling, d.notIds, d.unsettled, d.idsInside, d.noIdsInside, d.evidence].flatMap(
      (group) => Object.keys(group),
    ),
  ];
  const kindSet = new Set(kinds);
  for (const column of kindSet) {
    if (kinds.filter((k) => k === column).length > 1)
      problems.push(`${column} has more than one declared kind`);
    if (linked.has(column)) problems.push(`${column} has a declared kind and a relation`);
  }
  for (const [column, field] of columns) {
    if (column.endsWith(".legacyId") || linked.has(column) || kindSet.has(column)) continue;
    if (field.type === "String" && /Ids?$/.test(field.name))
      problems.push(`${column} is named like an id, has no relation and is not declared`);
    else if (field.type === "Json") problems.push(`${column} is a JSON column and is not declared`);
    else if (field.type === "String" && field.isList)
      problems.push(`${column} is a text list and is not declared`);
  }
  for (const model of Object.keys(d.idsByTarget))
    if (!postgres.models.has(model))
      problems.push(`${model} is named by id columns and is not a PostgreSQL model`);

  for (const [column, { by, to }] of Object.entries(d.idsBySibling)) {
    const sibling = columns.get(`${split(column)[0]}.${by}`);
    if (!sibling) problems.push(`${column} is decided by ${by}, which does not exist`);
    const values = siblingValues[column] ?? enums[sibling?.type ?? ""] ?? [];
    if (!values.length) problems.push(`${column} has no known values of ${by} to check against`);
    for (const value of new Set(values))
      if (!(value in to)) problems.push(`${column} does not declare the value ${value} of ${by}`);
    for (const value of Object.keys(to))
      if (!values.includes(value))
        problems.push(`${column} declares the value ${value} of ${by}, which nothing writes`);
    for (const model of Object.values(to).flatMap(modelsOf))
      if (!postgres.models.has(model))
        problems.push(`${column} names ${model}, which is not a PostgreSQL model`);
  }

  // ---- secrets, numbers, and names that do not exist ---------------------------------------------
  for (const [column, field] of columns) {
    if (field.type === "String" && SECRET_NAME.test(field.name) && !d.secrets.includes(column))
      problems.push(`${column} is named like a secret and is not declared`);
    if (field.type === "Float" && !verdicts.has(column))
      problems.push(`${column} is a Float and has no money verdict`);
  }
  const named = [
    ...kindSet,
    ...d.secrets,
    ...d.generated,
    ...[d.renames, d.derived, d.typeChanges, d.deferred].flatMap((g) => Object.keys(g)),
  ];
  for (const column of new Set(named))
    if (!columns.has(column)) problems.push(`${column} is declared and is not a PostgreSQL column`);

  // ---- load order --------------------------------------------------------------------------------
  const { order, stuck } = loadOrder(d, postgres);
  for (const e of stuck)
    problems.push(
      `${e.column} needs ${e.to} loaded first, which is a cycle that no deferred column breaks`,
    );
  if (!stuck.length)
    for (const e of outOfOrder(order, d, postgres))
      problems.push(`${e.column} needs ${e.to}, which loads later`);
  for (const column of Object.keys(d.deferred)) {
    const { [column]: _removed, ...deferred } = d.deferred;
    if (columns.get(column) && !columns.get(column)!.isOptional)
      problems.push(`${column} is deferred and is required, so it cannot be written empty first`);
    if (!loadOrder({ ...d, deferred }, postgres).stuck.some((e) => e.column === column))
      problems.push(`${column} is deferred and is not part of a cycle`);
  }
  return problems;
}
