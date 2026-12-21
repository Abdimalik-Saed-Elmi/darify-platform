/*
 * Data import, step 4: is an old id left anywhere in the finished PostgreSQL database?
 *
 * It asks PostgreSQL itself what its tables and columns are, so a column nobody declared is searched
 * too, and it shares no code with the translation in ids.ts. Left out are `legacy_id`, and the columns
 * declared as evidence, by name. It only reads, and answers with names and counts, never with a value.
 */
import type { PrismaSchema } from "../../../src/architecture/prisma-schema";
import { CannotStart } from "../counts/read-only";
import { ID_INSIDE, NO_ROW, type Declaration } from "../declaration";
import { settled } from "./before";
import type { Kept } from "./rows";
import { Target } from "./target";

/** How often it was found in one column. */
export interface Found {
  table: string;
  column: string;
  rows: number;
  ids: number;
  /** How many of them under each declared kind that names no row here, such as SYSTEM_FEE. */
  kinds?: Record<string, number>;
}
/** In each list a column is there once. */
export interface NoneLeftReport {
  /** Old ids of rows that were read, and of deleted records in a column that names one. Each is a failure. */
  left: Found[];
  /**
   * Old ids the load carried on purpose and listed as kept: under a kind that is not declared, where
   * free text may be one, or under a declared kind that names no row here.
   */
  carried: Found[];
  /**
   * Inside text: the old id of a record deleted for good, which history still names. The load listed
   * it as `target-deleted`. No table holds the record, so the load leaves such text as it was.
   */
  deleted: Found[];
  /** Written like an old id, and the id of no record the import knows. */
  unknown: Found[];
  /** The evidence columns, which were not searched: `table.column`. */
  notSearched: string[];
  tables: number;
  columns: number;
  oldIds: number;
  seconds: number;
}

interface Place {
  table: string;
  column: string;
  /** SQL for the text to search. */
  value: string;
  carried: boolean;
  /** The value is an id, not text with one inside: the load gives a deleted record a new id as well. */
  isId: boolean;
  /** Set when the place is one declared kind that names no row here. */
  kind?: string;
}

/** A server may end long statements by itself. Half an answer is none, and these may take minutes. */
const NO_TIME_LIMIT = `SET LOCAL statement_timeout = 0`;

/** Every column that can hold text. Numbers, dates, yes/no and fixed lists of words cannot hold an id. */
const COLUMNS = `
  SELECT c.relname::text AS "table", a.attname::text AS "column"
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_type t ON t.oid = a.atttypid
    LEFT JOIN pg_type e ON e.oid = t.typelem AND t.typcategory = 'A'
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
     AND COALESCE(e.typtype, t.typtype) <> 'e'
     AND COALESCE(e.typcategory, t.typcategory) NOT IN ('B', 'N', 'D', 'T')
   ORDER BY c.relname COLLATE "C", a.attnum`;

/** `Model.column` as PostgreSQL names it. */
function nameOf(postgres: PrismaSchema, label: string): { table: string; column: string } {
  const [model, name] = label.split(".");
  const { collection, fields } = postgres.models.get(model)!;
  const { attributes } = fields.find((f) => f.name === name)!;
  return { table: collection, column: /@map\("(\w+)"\)/.exec(attributes)?.[1] ?? name };
}

const quoted = (words: readonly string[]) =>
  words.map((word) => `'${word.replace(/'/g, "''")}'`).join(", ");

/**
 * The texts to search in one column. Where a column beside it decides what the value is, its rows are
 * split by that column, which PostgreSQL reads itself: the load's own list is never enough to call an
 * old id carried. What fits none of the kinds below is searched as an id, so every row is searched.
 */
function placesOf(
  d: Declaration,
  postgres: PrismaSchema,
): (table: string, column: string) => Place[] {
  type Part = Pick<Place, "carried" | "isId" | "kind"> & { when: string };
  const partsOf = new Map(
    Object.entries(d.idsBySibling).map(([label, { by, to, unknownIsCarried }]) => {
      const { table, column } = nameOf(postgres, label);
      const [model, name] = label.split(".");
      const beside = nameOf(postgres, `${model}.${by}`).column;
      const isOneOf = (kinds: readonly string[]) =>
        `COALESCE(t."${beside}"::text IN (${quoted(kinds)}), false)`;
      const isListed = (kept: Kept["kind"]) =>
        `EXISTS (SELECT 1 FROM data_import.kept k WHERE k.model = '${model}'
          AND k.column_name = '${name}' AND k.kind = '${kept}' AND k.old_id = t.legacy_id)`;
      const kindsOf = (target: string) => Object.keys(to).filter((kind) => to[kind] === target);
      const inside = kindsOf(ID_INSIDE);
      const parts: Part[] = kindsOf(NO_ROW).map((kind) => ({
        when: `(${isOneOf([kind])} AND ${isListed("no-row-kind")})`,
        carried: true,
        isId: true,
        kind,
      }));
      if (inside.length) parts.push({ when: isOneOf(inside), carried: false, isId: false });
      if (unknownIsCarried)
        parts.push({
          when: `(NOT ${isOneOf(Object.keys(to))} AND ${isListed("free-text-kind")})`,
          carried: true,
          isId: true,
        });
      return [`${table}.${column}`, parts];
    }),
  );
  const idColumns = new Set(
    [...Object.values(d.idsByTarget).flat(), ...Object.keys(d.idsBySibling)].map((label) => {
      const { table, column } = nameOf(postgres, label);
      return `${table}.${column}`;
    }),
  );
  return (table, column) => {
    const value = `t."${column}"::text`;
    const parts = partsOf.get(`${table}.${column}`) ?? [];
    const isId = idColumns.has(`${table}.${column}`);
    const rest = parts.length
      ? `CASE WHEN NOT (${parts.map((p) => p.when).join(" OR ")}) THEN ${value} END`
      : value;
    return [
      { table, column, value: rest, carried: false, isId },
      ...parts.map(({ when, ...part }) => ({
        ...part,
        table,
        column,
        value: `CASE WHEN ${when} THEN ${value} END`,
      })),
    ];
  };
}

/** Adds to the column's line in a list, or begins it. */
function add(list: Found[], { table, column, kind }: Place, rows: number, ids: number): void {
  let found = list.find((f) => f.table === table && f.column === column);
  if (!found) list.push((found = { table, column, rows: 0, ids: 0 }));
  // A row is in one place of a column only, so its rows may be added up.
  found.rows += rows;
  found.ids += ids;
  if (kind) found.kinds = { ...found.kinds, [kind]: (found.kinds?.[kind] ?? 0) + ids };
}

/**
 * One pass over a table. A run of hex digits longer than an id is tried at every place in it, so an id
 * with other hex digits beside it is found as well.
 */
function searchSql(table: string, places: readonly Place[]): string {
  const idPlaces = places.flatMap((p, i) => (p.isId ? [i] : []));
  return `
    WITH runs AS (
      SELECT t.ctid AS line, v.place, m[1] AS run
        FROM "${table}" t
       CROSS JOIN LATERAL (VALUES ${places.map((p, i) => `(${i}, ${p.value})`).join(", ")}) AS v(place, value)
       CROSS JOIN LATERAL regexp_matches(lower(v.value), '[0-9a-f]{24,}', 'g') AS m
       WHERE length(v.value) >= 24
    ), found AS (
      SELECT DISTINCT line, place, substr(run, at, 24) AS id, length(run) = 24 AS whole
        FROM runs CROSS JOIN LATERAL generate_series(1, length(run) - 23) AS at
    )
    SELECT place, CASE WHEN o.id IS NULL THEN 'unknown' WHEN o.deleted AND f.place <> ALL ('{${idPlaces.join(",")}}'::int[])
                       THEN 'deleted' ELSE 'old' END AS kind,
           count(DISTINCT line)::int AS rows, count(*)::int AS ids
      FROM found f LEFT JOIN pg_temp.old_id o ON o.id = f.id
     WHERE o.id IS NOT NULL OR f.whole
     GROUP BY 1, 2 ORDER BY 1, 2`;
}

export async function noneLeft(options: {
  targetUrl: string | undefined;
  targetName: string | undefined;
  progress?: (line: string) => void;
}): Promise<NoneLeftReport> {
  const started = Date.now();
  const { declaration, postgres } = settled().input;
  const target = await Target.open(options.targetUrl, options.targetName);
  try {
    const [{ notes }] = await target.query<{ notes: boolean }>(
      `SELECT to_regclass('data_import.run') IS NOT NULL AS notes`,
    );
    const [run] = notes
      ? await target.query<{ status: string }>(`SELECT status FROM data_import.run`)
      : [];
    if (run?.status !== "finished")
      throw new CannotStart("the target does not hold a finished import");

    const all = await target.query<{ table: string; column: string }>(COLUMNS);
    const there = new Set(all.map((c) => `${c.table}.${c.column}`));
    const evidence = Object.keys(declaration.evidence).map((label) => {
      const { table, column } = nameOf(postgres, label);
      return `${table}.${column}`;
    });
    const gone = evidence.find((name) => !there.has(name));
    if (gone)
      throw new CannotStart(`the target has no column ${gone}, which is declared as evidence`);

    // Every old id there is: of the rows that landed, and of those that were read and refused.
    const withOldId = all.filter((c) => c.column === "legacy_id").map((c) => c.table);
    options.progress?.("listing the old ids");
    await target.transaction(async (tx) => {
      await tx.$executeRawUnsafe(NO_TIME_LIMIT);
      await tx.$executeRawUnsafe(
        `CREATE TEMPORARY TABLE old_id (id text COLLATE "C" PRIMARY KEY, deleted boolean NOT NULL)`,
      );
      // Last, so that an id which a row has as well counts as that row's.
      const named = `SELECT target_old_id FROM data_import.kept WHERE kind = 'target-deleted'`;
      for (const from of [
        `SELECT old_id FROM data_import.source_id`,
        ...withOldId.map((table) => `SELECT legacy_id FROM "${table}" WHERE legacy_id IS NOT NULL`),
        named,
      ])
        await tx.$executeRawUnsafe(
          `INSERT INTO pg_temp.old_id SELECT lower(id), ${from === named} FROM (${from}) AS f(id) ON CONFLICT DO NOTHING`,
        );
      await tx.$executeRawUnsafe(`ANALYZE pg_temp.old_id`);
    });

    const searched = all.filter(
      (c) => c.column !== "legacy_id" && !evidence.includes(`${c.table}.${c.column}`),
    );
    const places = placesOf(declaration, postgres);
    const tables = [...new Set(searched.map((c) => c.table))];
    const report = { left: [], carried: [], deleted: [], unknown: [] } as Pick<
      NoneLeftReport,
      "left" | "carried" | "deleted" | "unknown"
    >;
    const oldIds = await target.transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.$executeRawUnsafe(NO_TIME_LIMIT);
      // PostgreSQL would compile each of these statements first, which takes far longer than running it.
      await tx.$executeRawUnsafe(`SET LOCAL jit = off`);
      for (const [i, table] of tables.entries()) {
        options.progress?.(`searching ${table} (table ${i + 1} of ${tables.length})`);
        const here = searched
          .filter((c) => c.table === table)
          .flatMap((c) => places(table, c.column));
        for (const { place, kind, rows, ids } of await tx.$queryRawUnsafe<
          { place: number; kind: "old" | "deleted" | "unknown"; rows: number; ids: number }[]
        >(searchSql(table, here))) {
          const list =
            kind === "unknown"
              ? report.unknown
              : here[place].carried
                ? report.carried
                : kind === "deleted"
                  ? report.deleted
                  : report.left;
          add(list, here[place], rows, ids);
        }
      }
      const [{ n }] = await tx.$queryRawUnsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM pg_temp.old_id WHERE NOT deleted`,
      );
      return n;
    });
    if (!oldIds) throw new CannotStart("the target holds no old id to look for");
    return {
      ...report,
      notSearched: evidence.sort(),
      tables: tables.length,
      columns: searched.length,
      oldIds,
      seconds: (Date.now() - started) / 1000,
    };
  } finally {
    await target.close();
  }
}
