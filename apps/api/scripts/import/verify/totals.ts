/*
 * Data import, step 5: the money added up on each side by that side's own database, per company.
 *
 * Each row is first turned into whole millionths, so the order of adding cannot change a sum. Both
 * databases turn a double into a decimal of 15 digits. They round a half differently, so here both are
 * told to round it away from zero.
 */
import { Decimal128, ObjectId, type Document } from "mongodb";
import { CannotStart, type ReadOnlySource } from "../counts/read-only";
import type { Model, NumberColumn, Shape } from "./models";
import type { Ask, ReadOnlyTarget } from "./postgres";
import { aggregate, COMPANY_OF, standards, withCompany, type Note } from "./rows";

export interface Total {
  name: string;
  model: string;
  /** Number fields to add up. The rows are always counted. */
  values: readonly string[];
  /** Beside the company: a field, and the model it points to when it holds an id. */
  keys?: readonly { field: string; to?: string }[];
  /** Only rows whose field holds one of these. */
  where?: Readonly<Record<string, readonly (string | boolean)[]>>;
}
export interface Difference {
  name: string;
  table: string;
  /** A column, or "(rows)". */
  column: string;
  /** Companies, accounts or owners whose total differs. */
  groups: number;
}
type Groups = Map<string, string[]>;

const OPEN = ["PENDING", "PARTIALLY_PAID", "OVERDUE"];
/** The totals with a name of their own. */
export const NAMED: readonly Total[] = [
  {
    name: "cash and bank accounts, stored balance",
    ...{ model: "Account", keys: [{ field: "id", to: "Account" }] },
    values: ["balance", "openingBalance"],
  },
  {
    name: "cash and bank accounts, sum of transactions",
    ...{
      model: "AccountTransaction",
      keys: [{ field: "accountId", to: "Account" }, { field: "type" }],
    },
    values: ["amount"],
  },
  {
    name: "trial balance, per ledger account",
    model: "JournalLine",
    keys: [
      { field: "ledgerAccountId", to: "LedgerAccount" },
      { field: "bookRef" },
      { field: "fundRef" },
    ],
    values: ["debit", "credit"],
  },
  {
    name: "unpaid invoices",
    ...{ model: "Invoice", keys: [{ field: "status" }], values: ["balance"] },
    where: { status: OPEN, isDeleted: [false] },
  },
  {
    name: "unpaid owner invoices",
    ...{ model: "OwnerInvoice", keys: [{ field: "status" }], values: ["balance"] },
    where: { status: OPEN },
  },
  {
    name: "owner balances, sum of entries",
    ...{
      model: "OwnerLedgerTransaction",
      keys: [{ field: "ownerId", to: "User" }, { field: "type" }],
    },
    ...{ values: ["amount"], where: { isDeleted: [false] } },
  },
];

const decimal = (text: string) => Decimal128.fromString(text);
const keyOf = (...parts: unknown[]) =>
  JSON.stringify(parts.map((p) => (p === null || p === undefined ? null : String(p))));
/** Decimal128 writes a large whole number as 1.2E+20; PostgreSQL writes all of it. */
export function plain(value: unknown): string {
  const text = String(value);
  const [, sign, whole, part = "", power] = /^(-?)(\d+)(?:\.(\d+))?E\+?(\d+)$/.exec(text) ?? [];
  const all = power === undefined ? text : `${sign}${whole}${part.padEnd(Number(power), "0")}`;
  // BigInt takes away the sign of a zero.
  return /^-?\d+$/.test(all) ? String(BigInt(all)) : all;
}

/** Rows the load refused are in the source only, and are left out of its totals. */
async function landedOnly(ask: Ask, model: string): Promise<Document> {
  const rows = await ask<{ id: string }>(
    `SELECT old_id AS id FROM data_import.refusal WHERE model = '${model}'`,
  );
  // All of them are sent with each question, and one message holds 16 MB.
  if (rows.length > 200_000)
    throw new CannotStart(`${model}: too many refused rows to leave out of a total`);
  const ids = rows.filter((r) => ObjectId.isValid(r.id)).map((r) => new ObjectId(r.id));
  // A row whose _id is something else is never loaded.
  return { _id: { $type: "objectId", $nin: ids } };
}

async function inSource(
  source: ReadOnlySource,
  m: Model,
  total: Total,
  values: readonly NumberColumn[],
  standard: ReadonlyMap<string, string | null>,
  landed: Document,
): Promise<Groups> {
  const keys = (total.keys ?? []).map(({ field }) => (field === "id" ? "_id" : field));
  const amounts = values.map(({ field }) => {
    const wanted = standard.get(`${m.model}.${field}`) ?? null;
    return wanted === null ? `$${field}` : { $ifNull: [`$${field}`, Number(wanted)] };
  });
  const millionths = (amount: unknown) => {
    const exact = { $toDecimal: amount };
    const half = { $cond: [{ $lt: [exact, 0] }, decimal("-0.5"), decimal("0.5")] };
    const whole = { $trunc: [{ $add: [{ $multiply: [exact, decimal("1000000")] }, half] }, 0] };
    return { $cond: [{ $isNumber: amount }, whole, null] };
  };
  const text = (value: string) => ({ $toString: value });
  const groups: Groups = new Map();
  for await (const { _id, n, ...sums } of aggregate(source, m.collection, [
    {
      $match: {
        ...landed,
        ...Object.fromEntries(
          Object.entries(total.where ?? {}).map(([field, list]) => [field, { $in: list }]),
        ),
      },
    },
    ...withCompany(m),
    {
      $group: {
        _id: {
          ...(m.company ? { company: text("$company") } : {}),
          ...Object.fromEntries(keys.map((field, i) => [`k${i}`, text(`$${field}`)])),
        },
        n: { $sum: 1 },
        ...Object.fromEntries(
          amounts.flatMap((amount, i): [string, Document][] => [
            [`s${i}`, { $sum: millionths(amount) }],
            [`c${i}`, { $sum: { $cond: [{ $isNumber: amount }, 1, 0] } }],
          ]),
        ),
      },
    },
  ]))
    groups.set(keyOf(_id.company, ...keys.map((_k, i) => _id[`k${i}`])), [
      String(n),
      ...values.map((_v, i) => `${plain(sums[`s${i}`])} of ${sums[`c${i}`]}`),
    ]);
  return groups;
}

async function inTarget(
  ask: Ask,
  shape: Shape,
  m: Model,
  total: Total,
  values: readonly NumberColumn[],
): Promise<Groups> {
  const { from, company } = COMPANY_OF(m);
  const links: string[] = [];
  const keys = (total.keys ?? []).map(({ field, to }, i) => {
    const column = `t."${m.fields.get(field)}"`;
    if (!to) return `${column}::text`;
    links.push(`LEFT JOIN "${shape.models.get(to)!.table}" l${i} ON l${i}.id = ${column}`);
    return `l${i}.legacy_id`;
  });
  const where = Object.entries(total.where ?? {}).map(
    ([field, list]) =>
      `t."${m.fields.get(field)}"::text IN (${list.map((v) => `'${v}'`).join(", ")})`,
  );
  const names = [company, ...keys];
  const rows = await ask<{ key: (string | null)[]; n: string; sums: string[] }>(
    `SELECT json_build_array(${names.join(", ")}) AS key, count(*)::text AS n,
            json_build_array(${values
              .map(
                ({ column }) =>
                  `COALESCE(sum(round(t."${column}"::numeric * 1000000)), 0)::text || ' of ' || count(t."${column}")`,
              )
              .join(", ")}) AS sums
       FROM "${m.table}" t ${from} ${links.join(" ")}
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      GROUP BY ${names.map((name) => `(${name})`).join(", ")}`,
  );
  return new Map(rows.map(({ key, n, sums }) => [keyOf(...key), [n, ...sums]]));
}

/** What each owner's balance is in the application: the newest entry, and of two at one moment the last id. */
async function lastBalances(source: ReadOnlySource, ask: Ask, shape: Shape, landed: Document) {
  const m = shape.models.get("OwnerLedgerTransaction")!;
  const here: Groups = new Map();
  for await (const row of aggregate(source, m.collection, [
    { $match: { ...landed, isDeleted: false } },
    { $sort: { createdAt: 1, _id: 1 } },
    {
      $group: {
        _id: { company: { $toString: "$companyId" }, owner: { $toString: "$ownerId" } },
        last: { $last: "$runningBalance" },
      },
    },
  ]))
    here.set(keyOf(row._id.company, row._id.owner), [String(row.last)]);
  const rows = await ask<{ company: string; owner: string; last: string }>(
    `SELECT DISTINCT ON (t.company_id, t.owner_id) c.legacy_id AS company, u.legacy_id AS owner,
            t.running_balance::text AS last
       FROM "${m.table}" t LEFT JOIN company c ON c.id = t.company_id
       LEFT JOIN "${shape.models.get("User")!.table}" u ON u.id = t.owner_id
      WHERE NOT t.is_deleted
      ORDER BY t.company_id, t.owner_id, t.created_at DESC, t.id COLLATE "C" DESC`,
  );
  const there: Groups = new Map(
    rows.map((r) => [keyOf(r.company, r.owner), [String(Number(r.last))]]),
  );
  return { here, there };
}

function compare(
  here: Groups,
  there: Groups,
  columns: readonly string[],
  seen: (line: object) => void,
) {
  const wrong = new Map<string, number>();
  for (const key of new Set([...here.keys(), ...there.keys()])) {
    const [a, b] = [here.get(key), there.get(key)];
    columns.forEach((column, i) => {
      if (a?.[i] === b?.[i]) return;
      wrong.set(column, (wrong.get(column) ?? 0) + 1);
      seen({ group: JSON.parse(key), column, source: a?.[i] ?? null, target: b?.[i] ?? null });
    });
  }
  return wrong;
}

export interface Totals {
  differences: Difference[];
  /** Books whose debits and credits are not equal, in PostgreSQL. */
  unbalanced: number;
  currencyColumns: number;
  companies: number;
  compared: number;
}

export async function compareTotals(
  source: ReadOnlySource,
  target: ReadOnlyTarget,
  shape: Shape,
  known: readonly string[],
  note: Note,
): Promise<Totals> {
  const every = [...shape.models.values()]
    .filter((m) => m.company || m.currency.length)
    .map((m): Total => ({
      name: "per company",
      model: m.model,
      values: m.currency.map((c) => c.field),
    }));
  return target.view(async (ask) => {
    const standard = await standards(ask, shape, known);
    const out: Totals = {
      ...{ differences: [], unbalanced: 0, companies: 0, compared: 0 },
      currencyColumns: every.reduce((sum, t) => sum + t.values.length, 0),
    };
    const add = (name: string, table: string, columns: string[], here: Groups, there: Groups) => {
      out.compared += new Set([...here.keys(), ...there.keys()]).size * columns.length;
      const wrong = compare(here, there, columns, (line) =>
        note("totals.ndjson", { name, table, ...line }),
      );
      for (const [column, groups] of wrong) out.differences.push({ name, table, column, groups });
    };
    for (const total of [...NAMED, ...every]) {
      const m = shape.models.get(total.model)!;
      const values = total.values.map((field) => m.numbers.find((n) => n.field === field)!);
      const landed = await landedOnly(ask, m.model);
      const here = await inSource(source, m, total, values, standard, landed);
      const there = await inTarget(ask, shape, m, total, values);
      if (m.model === "Company") out.companies = here.size;
      add(total.name, m.table, ["(rows)", ...values.map((v) => v.column)], here, there);
    }
    const owners = await lastBalances(
      source,
      ask,
      shape,
      await landedOnly(ask, "OwnerLedgerTransaction"),
    );
    const ledger = shape.models.get("OwnerLedgerTransaction")!.table;
    const shownAs = "owner balances, as the application shows them";
    add(shownAs, ledger, ["running_balance"], owners.here, owners.there);
    const books = await ask<{ company: string | null; debit: string; credit: string }>(
      `SELECT c.legacy_id AS company, sum(round(t.debit::numeric * 100))::text AS debit,
              sum(round(t.credit::numeric * 100))::text AS credit
         FROM "${shape.models.get("JournalLine")!.table}" t LEFT JOIN company c ON c.id = t.company_id
        GROUP BY c.legacy_id, t.book_ref, t.fund_ref`,
    );
    for (const book of books.filter((b) => b.debit !== b.credit)) {
      out.unbalanced += 1;
      note("totals.ndjson", { name: "trial balance, debits and credits in cents", ...book });
    }
    return out;
  });
}
