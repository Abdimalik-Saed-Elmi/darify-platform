/*
 * Data import, step 5: is the structure of the database exactly what the migrations make?
 *
 * guards.json holds a short hash of each table's columns, and of every index, constraint, trigger,
 * function and list of words, as PostgreSQL itself describes them after all migrations. Names alone
 * would not do: an index can keep its name and lose its condition. verify.postgres.test.ts makes the
 * file from an empty database and fails when it is old.
 */
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { CannotStart } from "../counts/read-only";
import type { Ask } from "./postgres";

export const FILE = path.join(__dirname, "guards.json");
const MIGRATIONS = path.join(__dirname, "..", "..", "..", "prisma", "migrations-postgres");

export interface Guards {
  postgres: number;
  migrations: string;
  /** `table: kind name` -> hash of its definition. */
  objects: Record<string, string>;
}

/** The migrations the code holds now, whatever the line ends of this checkout. */
export function migrationsHash(): string {
  const hash = createHash("sha256");
  for (const file of fs
    .readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort())
    hash.update(
      `${file}\n${fs.readFileSync(path.join(MIGRATIONS, file), "utf8").replace(/\r/g, "")}`,
    );
  return hash.digest("hex");
}

const HERE = `relnamespace = 'public'::regnamespace`;
const OBJECTS = `
  SELECT c.relname || ': columns' AS name, string_agg(concat_ws(' ', a.attname, format_type(a.atttypid, a.atttypmod),
           a.attnotnull, a.attgenerated, pg_get_expr(d.adbin, d.adrelid), l.collname), ', ' ORDER BY a.attname COLLATE "C") AS text
    FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
    LEFT JOIN pg_collation l ON l.oid = a.attcollation
   WHERE c.${HERE} AND c.relkind IN ('r', 'p') GROUP BY c.relname
  UNION ALL
  SELECT t.relname || ': index ' || c.relname, pg_get_indexdef(c.oid)
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_class t ON t.oid = i.indrelid WHERE c.${HERE}
  UNION ALL
  SELECT COALESCE(t.relname, '(database)') || ': constraint ' || conname, pg_get_constraintdef(x.oid)
    FROM pg_constraint x LEFT JOIN pg_class t ON t.oid = x.conrelid WHERE connamespace = 'public'::regnamespace
  UNION ALL
  SELECT t.relname || ': trigger ' || tgname, pg_get_triggerdef(x.oid)
    FROM pg_trigger x JOIN pg_class t ON t.oid = x.tgrelid WHERE t.${HERE} AND NOT tgisinternal
  UNION ALL
  SELECT '(database): function ' || p.oid::regprocedure, pg_get_functiondef(p.oid)
    FROM pg_proc p WHERE pronamespace = 'public'::regnamespace AND prokind IN ('f', 'p')
     AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.objid = p.oid AND e.deptype = 'e')
  UNION ALL
  SELECT '(database): words of ' || t.typname, string_agg(e.enumlabel, ', ' ORDER BY e.enumlabel COLLATE "C")
    FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typnamespace = 'public'::regnamespace GROUP BY t.typname`;

export async function guardsOf(ask: Ask): Promise<Guards> {
  const [{ version }] = await ask<{ version: string }>(
    `SELECT current_setting('server_version_num') AS version`,
  );
  const rows = await ask<{ name: string; hash: string }>(
    `SELECT name, left(md5(replace(text, E'\\r', '')), 12) AS hash FROM (${OBJECTS}) AS o ORDER BY name COLLATE "C"`,
  );
  return {
    postgres: Math.floor(Number(version) / 10_000),
    migrations: migrationsHash(),
    objects: Object.fromEntries(rows.map((r) => [r.name, r.hash])),
  };
}

/** What differs from the migrations, by name; and how many objects were compared. */
export async function checkGuards(ask: Ask): Promise<{ wrong: string[]; compared: number }> {
  const wanted = JSON.parse(fs.readFileSync(FILE, "utf8")) as Guards;
  const found = await guardsOf(ask);
  if (wanted.migrations !== found.migrations)
    throw new CannotStart(
      "guards.json is older than the migrations; verify.postgres.test.ts says how to renew it",
    );
  if (wanted.postgres !== found.postgres)
    throw new CannotStart(
      `guards.json describes PostgreSQL ${wanted.postgres}, and this is ${found.postgres}`,
    );
  const names = new Set([...Object.keys(wanted.objects), ...Object.keys(found.objects)]);
  const wrong = [...names].flatMap((name) => {
    const [a, b] = [wanted.objects[name], found.objects[name]];
    if (a === b) return [];
    return `${name}: ${!b ? "missing" : !a ? "not in the migrations" : "not as the migrations make it"}`;
  });
  const off = await ask<{ name: string }>(
    `SELECT t.relname || ': index ' || c.relname || ': not valid' AS name
       FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_class t ON t.oid = i.indrelid
      WHERE c.${HERE} AND NOT (i.indisvalid AND i.indisready AND i.indislive)
     UNION ALL
     SELECT COALESCE(t.relname, '(database)') || ': constraint ' || conname || ': not validated'
       FROM pg_constraint x LEFT JOIN pg_class t ON t.oid = x.conrelid
      WHERE connamespace = 'public'::regnamespace AND NOT convalidated
     UNION ALL
     SELECT DISTINCT t.relname || ': a trigger or foreign key is switched off'
       FROM pg_trigger x JOIN pg_class t ON t.oid = x.tgrelid WHERE t.${HERE} AND x.tgenabled <> 'O'`,
  );
  // PostgreSQL itself calls a constraint NOT VALID in its definition, so one fault can be found twice.
  const twice = new Set(off.map((o) => o.name.replace(/: not validated$/, "")));
  return {
    wrong: [
      ...wrong.filter((w) => !twice.has(w.replace(/: not as the migrations make it$/, ""))),
      ...off.map((o) => o.name),
    ].sort(),
    compared: names.size,
  };
}
