/*
 * Data import, step 2: reads out of prisma/migrations-postgres what PostgreSQL will refuse.
 * Pure: text in, data out. A statement of a kind read here that does not parse is an error, so a guard
 * cannot be missed quietly.
 */
export interface Index {
  name: string;
  table: string;
  columns: string[];
  unique: boolean;
  /** The text after WHERE, if any. */
  where?: string;
}
export interface ForeignKey {
  table: string;
  columns: string[];
  target: string;
  targetColumns: string[];
}
export interface Check {
  name: string;
  table: string;
  /** The text inside CHECK ( ... ). */
  body: string;
}
export interface Ddl {
  indexes: Index[];
  foreignKeys: ForeignKey[];
  checks: Check[];
  /** The names of the EXCLUDE constraints, each one of `KNOWN_EXCLUSIONS`. */
  exclusions: string[];
}

/** EXCLUDE constraints are not read. Name -> the program that asks its question of the source. */
export const KNOWN_EXCLUSIONS: Readonly<Record<string, string>> = {
  invoice_lease_rent_period_live_excl: "scripts/count-overlapping-rent-invoices.ts",
};

const names = (list: string) => [...list.matchAll(/"(\w+)"/g)].map((m) => m[1]);

/** `files` in the order they are applied: an index a later file drops is gone. */
export function readDdl(files: readonly string[]): Ddl {
  const sql = files.map((f) => f.replace(/--.*$/gm, "")).join("\n");
  const count = (pattern: RegExp) => [...sql.matchAll(pattern)].length;
  const same = (what: string, parsed: number, written: number) => {
    if (parsed !== written) throw new Error(`${written - parsed} ${what} could not be read`);
  };

  const indexes = new Map<string, Index>();
  let made = 0;
  let dropped = 0;
  for (const m of sql.matchAll(
    /CREATE (UNIQUE )?INDEX "(\w+)" ON "(\w+)" ?\(([^()]*)\)(?:\s+WHERE ([^;]+))?;|DROP INDEX "(\w+)";/g,
  )) {
    if (m[6]) {
      if (!indexes.delete(m[6])) throw new Error(`the dropped index ${m[6]} was never created`);
      dropped += 1;
      continue;
    }
    made += 1;
    indexes.set(m[2], {
      name: m[2],
      table: m[3],
      columns: names(m[4]),
      unique: Boolean(m[1]),
      ...(m[5] ? { where: m[5].trim() } : {}),
    });
  }
  same("CREATE INDEX statements", made, count(/CREATE\s+(UNIQUE\s+)?INDEX/g));
  same("DROP INDEX statements", dropped, count(/DROP\s+INDEX/g));

  const foreignKeys = [
    ...sql.matchAll(
      /ALTER TABLE "(\w+)" ADD CONSTRAINT "\w+"\s+FOREIGN KEY \(([^)]*)\) REFERENCES "(\w+)" ?\(([^)]*)\)/g,
    ),
  ].map((m) => ({
    table: m[1],
    columns: names(m[2]),
    target: m[3],
    targetColumns: names(m[4]),
  }));
  same("foreign keys", foreignKeys.length, count(/FOREIGN\s+KEY/g));

  const checks = [
    ...sql.matchAll(/ALTER TABLE "(\w+)" ADD CONSTRAINT "(\w+)" CHECK \(([\s\S]*?)\);/g),
  ].map((m) => ({ table: m[1], name: m[2], body: m[3].trim() }));
  same("CHECK constraints", checks.length, count(/\bCHECK\s*\(/g));

  const exclusions = [...sql.matchAll(/ADD CONSTRAINT "(\w+)"\s+EXCLUDE\b/g)].map((m) => m[1]);
  same("EXCLUDE constraints", exclusions.length, count(/\bEXCLUDE\s*(USING\b|\()/gi));
  const unknown = exclusions.find((name) => !Object.hasOwnProperty.call(KNOWN_EXCLUSIONS, name));
  if (unknown) throw new Error(`nothing asks the source about the EXCLUDE constraint ${unknown}`);
  return { indexes: [...indexes.values()], foreignKeys, checks, exclusions };
}

/** A MongoDB aggregation expression. */
export type Expr = unknown;

/** One SQL condition on one column, as a MongoDB expression that is true for the same rows. */
export function condition(sql: string, field: (column: string) => string): Expr {
  const text = sql.trim();
  const m =
    /^(COALESCE\()?"(\w+)"(, 0\))?\s+(=|<=|>=|<|>|IS NOT NULL|IS NULL)\s*('\w+'|true|false|-?\d+)?$/.exec(
      text,
    );
  if (!m || Boolean(m[1]) !== Boolean(m[3])) throw new Error(`cannot read the condition ${text}`);
  const [, coalesce, column, , op, literal] = m;
  const path = `$${field(column)}`;
  if (op === "IS NULL") return { $eq: [{ $ifNull: [path, null] }, null] };
  if (op === "IS NOT NULL") return { $ne: [{ $ifNull: [path, null] }, null] };
  if (literal === undefined) throw new Error(`cannot read the condition ${text}`);
  // A missing flag counts as false, which is what the column's default makes it.
  if (literal === "false") return { $ne: [path, true] };
  const value =
    literal === "true" ? true : literal.startsWith("'") ? literal.slice(1, -1) : Number(literal);
  const operator = { "=": "$eq", "<=": "$lte", ">=": "$gte", "<": "$lt", ">": "$gt" }[op];
  return { [operator as string]: [coalesce ? { $ifNull: [path, 0] } : path, value] };
}

/** `a AND b`, or `(a AND b) OR (c AND d)`: the only two shapes the migrations use. */
export function conditions(sql: string, field: (column: string) => string): Expr {
  const branches = sql.split(/\)\s*OR\s*\(/).map((branch) => {
    // The split took the brackets between the branches; the outer two go here and below.
    const terms = branch.trim().replace(/^\(/, "");
    return terms.split(/\s+AND\s+/).map((term, i, all) => {
      const last = i === all.length - 1;
      const open = (term.match(/\(/g) ?? []).length;
      const shut = (term.match(/\)/g) ?? []).length;
      return condition(last && shut > open ? term.replace(/\)\s*$/, "") : term, field);
    });
  });
  return { $or: branches.map((terms) => ({ $and: terms })) };
}
