/*
 * Data import, step 4: is an old id left anywhere in the finished PostgreSQL database?
 *
 * It asks PostgreSQL itself what its tables and columns are, so a column nobody declared is searched
 * too, and it shares no code with the translation in ids.ts. Left out are `legacy_id`, and the columns
 * declared as evidence, by name. It only reads, and answers with names and counts, never with a value.
 */
import type { PrismaSchema } from "../../../src/architecture/prisma-schema";
import { CannotStart } from "../counts/read-only";
import type { Declaration } from "../declaration";
import { settled } from "./before";
import { Target } from "./target";

/** How often it was found in one column. */
export interface Found {
  table: string;
  column: string;
  rows: number;
  ids: number;
}
export interface NoneLeftReport {
  /** Old ids of imported rows. Any of these is a failure. */
  left: Found[];
  /** Old ids the load carried on purpose, under a kind of free text, and listed as kept. */
  carried: Found[];
  /** Written like an old id, and the id of no row that was read: a deleted record, or no id at all. */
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
}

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

/** The texts to search in one column: two where the load carried some rows of it on purpose. */
function placesOf(
  d: Declaration,
  postgres: PrismaSchema,
): (table: string, column: string) => Place[] {
  const carriedBy = new Map(
    Object.entries(d.idsBySibling)
      .filter(([, { unknownIsCarried }]) => unknownIsCarried)
      .map(([label]) => {
        const { table, column } = nameOf(postgres, label);
        const [model, name] = label.split(".");
        const isKept = `EXISTS (SELECT 1 FROM data_import.kept k WHERE k.model = '${model}'
          AND k.column_name = '${name}' AND k.kind = 'free-text-kind' AND k.old_id = t.legacy_id)`;
        return [`${table}.${column}`, isKept];
      }),
  );
  return (table, column) => {
    const value = `t."${column}"::text`;
    const isKept = carriedBy.get(`${table}.${column}`);
    if (!isKept) return [{ table, column, value, carried: false }];
    return [true, false].map((carried) => ({
      table,
      column,
      value: `CASE WHEN ${carried ? "" : "NOT "}${isKept} THEN ${value} END`,
      carried,
    }));
  };
}

/**
 * One pass over a table. A run of hex digits longer than an id is tried at every place in it, so an id
 * with other hex digits beside it is found as well.
 */
function searchSql(table: string, places: readonly Place[]): string {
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
    SELECT place, o.id IS NOT NULL AS known, count(DISTINCT line)::int AS rows, count(*)::int AS ids
      FROM found f LEFT JOIN pg_temp.old_id o ON o.id = f.id
     WHERE o.id IS NOT NULL OR f.whole
     GROUP BY 1, 2 ORDER BY 1, 2`;
}

export async function noneLeft(options: {
  targetUrl: string | undefined;
  targetName: string | undefined;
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
    await target.transaction(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE TEMPORARY TABLE old_id (id text COLLATE "C" PRIMARY KEY)`);
      for (const from of [
        `SELECT old_id FROM data_import.source_id`,
        ...withOldId.map((table) => `SELECT legacy_id FROM "${table}" WHERE legacy_id IS NOT NULL`),
      ])
        await tx.$executeRawUnsafe(
          `INSERT INTO pg_temp.old_id SELECT lower(id) FROM (${from}) AS f(id) ON CONFLICT DO NOTHING`,
        );
      await tx.$executeRawUnsafe(`ANALYZE pg_temp.old_id`);
    });

    const searched = all.filter(
      (c) => c.column !== "legacy_id" && !evidence.includes(`${c.table}.${c.column}`),
    );
    const places = placesOf(declaration, postgres);
    const tables = [...new Set(searched.map((c) => c.table))];
    const report = { left: [], carried: [], unknown: [] } as Pick<
      NoneLeftReport,
      "left" | "carried" | "unknown"
    >;
    const oldIds = await target.transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      // PostgreSQL would compile each of these statements first, which takes far longer than running it.
      await tx.$executeRawUnsafe(`SET LOCAL jit = off`);
      for (const table of tables) {
        const here = searched
          .filter((c) => c.table === table)
          .flatMap((c) => places(table, c.column));
        for (const { place, known, rows, ids } of await tx.$queryRawUnsafe<
          { place: number; known: boolean; rows: number; ids: number }[]
        >(searchSql(table, here))) {
          const { column, carried } = here[place];
          report[!known ? "unknown" : carried ? "carried" : "left"].push({
            table,
            column,
            rows,
            ids,
          });
        }
      }
      const [{ n }] = await tx.$queryRawUnsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM pg_temp.old_id`,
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
