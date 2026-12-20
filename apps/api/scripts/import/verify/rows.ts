/*
 * Data import, step 5: both sides read row by row in the order of the old id, and laid side by side.
 * Every row of the source is in PostgreSQL once or in the refused list, with its numbers and company.
 */
import type { Document } from "mongodb";
import type { ReadOnlySource } from "../counts/read-only";
import type { Model, Shape } from "./models";
import { cellDiffers } from "./numbers";
import type { Ask, ReadOnlyTarget } from "./postgres";

/** Values as they are stored. */
export const RAW = { promoteValues: false, promoteLongs: false, bsonRegExp: true } as const;

export interface Pair {
  model: string;
  table: string;
  read: number;
  landed: number;
  /** Lines in the refused list. */
  refused: number;
  /** In the source, not in PostgreSQL and not listed. */
  missing: number;
  /** In PostgreSQL, and not in the source or listed as refused. */
  extra: number;
  duplicated: number;
  /** Listed as refused, and not in the source. */
  refusedUnknown: number;
  /** Column -> rows whose number is not the source's. */
  wrong: Record<string, number>;
  otherCompany: number;
}
export type Note = (file: string, line: object) => void;

const PAGE = { cursor: { batchSize: 1000 }, allowDiskUse: true } as const;

/** Reads the company of a row into `company`, as the source names it. */
export function withCompany(m: Model): Document[] {
  if (!m.company) return [];
  const { field, via } = m.company;
  if (!via) return [{ $addFields: { company: `$${field}` } }];
  return [
    { $lookup: { from: via.collection, localField: via.field, foreignField: "_id", as: "up" } },
    { $addFields: { company: { $arrayElemAt: [`$up.${field}`, 0] } } },
  ];
}
export const aggregate = (
  source: ReadOnlySource,
  collection: string,
  pipeline: Document[],
  raw = false,
) => source.rows({ aggregate: collection, pipeline, ...PAGE }, raw ? RAW : {});

/** The old id of the company of row `t`: of one deleted for good, from the list of kept rows. */
export const COMPANY_OF = (m: Model): { from: string; company: string } => {
  if (!m.company) return { from: "", company: "NULL::text" };
  if (m.model === "Company") return { from: "", company: "t.legacy_id" };
  return {
    from: `LEFT JOIN company c ON c.id = t.company_id
           LEFT JOIN data_import.kept k ON c.id IS NULL AND k.model = '${m.model}'
                 AND k.old_id = t.legacy_id AND k.column_name = 'companyId'`,
    company: "COALESCE(c.legacy_id, k.target_old_id)",
  };
};

/** `Model.field` -> the standard value, for columns that the import may fill in. */
export async function standards(
  ask: Ask,
  shape: Shape,
  known: readonly string[],
): Promise<Map<string, string | null>> {
  const ruled = await ask<{ label: string }>(
    `SELECT DISTINCT model || '.' || column_name AS label FROM data_import.kept WHERE kind = 'take-default'`,
  );
  const out = new Map<string, string | null>();
  for (const label of new Set([...known, ...ruled.map((r) => r.label)])) {
    const [model, field] = label.split(".");
    const m = shape.models.get(model);
    const number = m?.numbers.find((n) => n.field === field);
    if (!m || !number) continue;
    const [{ text }] = await ask<{ text: string | null }>(
      `SELECT pg_get_expr(d.adbin, d.adrelid) AS text FROM pg_attribute a
         LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE a.attrelid = 'public."${m.table}"'::regclass AND a.attname = '${number.column}'`,
    );
    const [{ value }] = await ask<{ value: string | null }>(
      `SELECT (${text ?? "NULL"})::text AS value`,
    );
    out.set(label, value);
  }
  return out;
}

const textOf = (id: unknown) => (id === undefined || id === null ? null : String(id).toLowerCase());

export async function pairRows(
  source: ReadOnlySource,
  target: ReadOnlyTarget,
  m: Model,
  known: readonly string[],
  shape: Shape,
  note: Note,
): Promise<Pair> {
  return target.view(async (ask, rows) => {
    const { model, table, numbers } = m;
    const standard = await standards(ask, shape, known);
    const listed = await ask<{ id: string }>(
      `SELECT old_id AS id FROM data_import.refusal WHERE model = '${model}'`,
    );
    const refused = new Set(listed.map((r) => r.id));
    const pair: Pair = {
      ...{ model, table, read: 0, landed: 0, refused: refused.size, missing: 0, extra: 0 },
      ...{ duplicated: 0, refusedUnknown: 0, wrong: {}, otherCompany: 0 },
    };
    const { from, company } = COMPANY_OF(m);
    const cells = numbers.map(({ column, kind }) =>
      kind === "inside" ? `t."${column}"` : `t."${column}"::text`,
    );
    const there = rows<{ id: string | null; company: string | null; cells: string }>(
      `SELECT t.legacy_id AS id, ${company} AS company, json_build_array(${cells.join(", ")})::text AS cells
         FROM "${table}" t ${from} ORDER BY t.legacy_id COLLATE "C" NULLS LAST`,
    );
    const project = Object.fromEntries(numbers.map((n) => [n.field, 1]));
    const here = aggregate(
      source,
      m.collection,
      [
        { $sort: { _id: 1 } },
        ...withCompany(m),
        { $project: { _id: 1, ...project, ...(m.company ? { company: 1 } : {}) } },
      ],
      true,
    );

    let last: string | null | undefined;
    let found = 0;
    const next = async () => {
      const { value } = await there.next();
      if (value) pair.landed += 1;
      return value;
    };
    const unexpected = (id: string | null) => {
      const kind = id !== null && id === last ? "duplicated" : "extra";
      pair[kind] += 1;
      note("rows.ndjson", { table, id, why: kind });
    };
    let row = await next();
    for await (const doc of here) {
      pair.read += 1;
      const isId = doc._id?._bsontype === "ObjectId";
      const id = isId ? String(doc._id) : null;
      if (id === null) {
        // The list names such a row by its place, because its _id could be anything.
        if (refused.has(`(not an ObjectId, row ${pair.read})`)) found += 1;
        else {
          pair.missing += 1;
          note("rows.ndjson", { table, place: pair.read, why: "missing" });
        }
        continue;
      }
      while (row && row.id !== null && row.id < id) {
        unexpected(row.id);
        row = await next();
      }
      if (refused.has(id)) found += 1;
      if (!row || row.id !== id) {
        if (refused.has(id)) continue;
        pair.missing += 1;
        note("rows.ndjson", { table, id, why: "missing" });
        continue;
      }
      last = id;
      if (refused.has(id)) {
        pair.extra += 1;
        note("rows.ndjson", { table, id, why: "in PostgreSQL, and listed as refused" });
      }
      const values = JSON.parse(row.cells) as unknown[];
      numbers.forEach((n, i) => {
        const why = cellDiffers(n, doc[n.field], values[i], standard.get(`${model}.${n.field}`));
        if (!why) return;
        pair.wrong[n.column] = (pair.wrong[n.column] ?? 0) + 1;
        note("rows.ndjson", {
          table,
          id,
          column: n.column,
          why,
          source: doc[n.field],
          target: values[i],
        });
      });
      if (m.company && textOf(doc.company) !== textOf(row.company)) {
        pair.otherCompany += 1;
        const companies = { source: textOf(doc.company), target: textOf(row.company) };
        note("rows.ndjson", { table, id, why: "another company", ...companies });
      }
      row = await next();
    }
    for (; row; row = await next()) unexpected(row.id);
    pair.refusedUnknown = refused.size - found;
    return pair;
  });
}

/** A table made from a list: each member of each list is there once, or listed as refused. */
export async function pairMembers(
  source: ReadOnlySource,
  target: ReadOnlyTarget,
  join: JoinOf,
): Promise<Pair> {
  const { model, table, list, ends } = join;
  const members = new Map<string, number>();
  let read = 0;
  for await (const row of aggregate(source, join.collection, [
    { $match: { [list]: { $type: "array" } } },
    { $project: { [list]: 1 } },
    { $unwind: `$${list}` },
  ])) {
    read += 1;
    const key = `${row._id} ${row[list]}`.toLowerCase();
    members.set(key, (members.get(key) ?? 0) + 1);
  }
  return target.view(async (ask) => {
    const [owner, member] = ends;
    const pairs = await ask<{ key: string | null }>(
      `SELECT o.legacy_id || ' ' || m.legacy_id AS key FROM "${table}" t
         LEFT JOIN "${owner.table}" o ON o.id = t."${owner.column}"
         LEFT JOIN "${member.table}" m ON m.id = t."${member.column}"`,
    );
    const [{ refused }] = await ask<{ refused: number }>(
      `SELECT count(*)::int AS refused FROM data_import.refusal WHERE model = '${model}'`,
    );
    const landed = pairs.length;
    const extra = pairs.filter(({ key }) => !key || !members.has(key)).length;
    const duplicated = landed - new Set(pairs.map((p) => p.key)).size;
    const missing = Math.max(0, read - refused - (landed - extra - duplicated));
    return {
      ...{ model, table, read, landed, refused, missing, extra, duplicated },
      ...{ refusedUnknown: 0, wrong: {}, otherCompany: 0 },
    };
  });
}
type JoinOf = Shape["joins"][number];
