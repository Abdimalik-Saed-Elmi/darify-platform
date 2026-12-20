/*
 * Data import, step 5: the next number the application gives is not one that is taken already.
 *
 * The highest number is read on each side by that side's database. Two kinds of number have a stored
 * counter that is imported. Receipts and invoices have one that the application makes at the first use,
 * from the highest number there is, so its table must be empty. The rest are worked out each time from
 * the highest number: there both sides must have the same one.
 */
import type { ReadOnlySource } from "../counts/read-only";
import type { Shape } from "./models";
import type { Ask } from "./postgres";
import { aggregate } from "./rows";

interface Series {
  name: string;
  model: string;
  field: string;
  /** What comes before the number, with the period in it. */
  head: string;
  digits: string;
  /** A yes/no field that must be yes: the other rows take no number. */
  only?: string;
  /** The counter, and whether the application starts a missing one at the number of rows. */
  counter?: { model: string; field: string; fromRows: boolean };
}
export const SERIES: readonly Series[] = [
  {
    name: "receipts",
    model: "FinancialPayment",
    field: "receiptNumber",
    head: "RCP-\\d{4}-",
    digits: "\\d+",
  },
  {
    name: "invoices",
    model: "Invoice",
    field: "invoiceNumber",
    head: "INV-\\d{2}-",
    digits: "\\d{6}",
  },
  {
    name: "owner invoices",
    model: "OwnerInvoice",
    field: "invoiceNumber",
    head: "OSC-\\d{4}-",
    digits: "\\d+",
  },
  {
    name: "owner receipts",
    model: "OwnerInvoicePayment",
    field: "receiptNumber",
    head: "OSR-\\d{4}-",
    digits: "\\d+",
  },
  {
    name: "supplier bills",
    model: "SupplierBill",
    field: "billNumber",
    head: "SB-",
    digits: "\\d+",
  },
  {
    ...{ name: "shop sales", model: "PosSale", field: "saleNumber", head: "POS-", digits: "\\d+" },
    counter: { model: "PosSaleCounter", field: "lastNumber", fromRows: true },
  },
  {
    ...{
      name: "manual journals",
      model: "JournalEntry",
      field: "number",
      head: "",
      digits: "\\d+",
      only: "isManual",
    },
    counter: { model: "BooksSettings", field: "lastManualJournalNumber", fromRows: false },
  },
];

/** Answers what is wrong, and how many series of a company were looked at. */
export async function checkCounters(source: ReadOnlySource, ask: Ask, shape: Shape) {
  const wrong: string[] = [];
  let series = 0;
  for (const { name, model, field, head, digits, only, counter } of SERIES) {
    const m = shape.models.get(model)!;
    const pattern = `^(${head})(${digits})$`;
    const here = new Map<string, number>();
    const text = { $toString: `$${field}` };
    for await (const { _id, top } of aggregate(source, m.collection, [
      { $match: { [field]: { $ne: null }, ...(only ? { [only]: true } : {}) } },
      {
        $project: {
          companyId: 1,
          found: { $regexFind: { input: text, regex: pattern } },
        },
      },
      { $match: { found: { $ne: null } } },
      {
        $group: {
          _id: {
            company: { $toString: "$companyId" },
            head: { $arrayElemAt: ["$found.captures", 0] },
          },
          top: { $max: { $toDecimal: { $arrayElemAt: ["$found.captures", 1] } } },
        },
      },
    ]))
      here.set(`${_id.company} ${_id.head}`, Number(String(top)));
    const column = `t."${m.fields.get(field)}"::text`;
    const rows = await ask<{ company: string; head: string; top: string; all: number }>(
      `SELECT c.legacy_id AS company, f.part[1] AS head, max(f.part[2]::numeric)::text AS top,
              (SELECT count(*)::int FROM "${m.table}" a WHERE a.company_id = t.company_id) AS all
         FROM "${m.table}" t LEFT JOIN company c ON c.id = t.company_id
        CROSS JOIN LATERAL (SELECT regexp_match(${column}, '${pattern}') AS part) f
        WHERE f.part IS NOT NULL ${only ? `AND t."${m.fields.get(only)}"` : ""} GROUP BY t.company_id, c.legacy_id, f.part[1]`,
    );
    const there = new Map(rows.map((r) => [`${r.company} ${r.head}`, r]));
    const keys = new Set([...here.keys(), ...there.keys()]);
    series += keys.size;
    const other = [...keys].filter((k) => here.get(k) !== Number(there.get(k)?.top ?? NaN)).length;
    if (other)
      wrong.push(
        `${name}: the highest number is not the source's, for ${other} of ${keys.size} series`,
      );
    if (!counter) continue;
    const c = shape.models.get(counter.model)!;
    const counters = new Map(
      (
        await ask<{ company: string; n: number }>(
          `SELECT c.legacy_id AS company, t."${c.fields.get(counter.field)}" AS n
             FROM "${c.table}" t JOIN company c ON c.id = t.company_id`,
        )
      ).map((r) => [r.company, r.n]),
    );
    const below = [...there.values()].filter((r) => {
      const start = counters.get(r.company) ?? (counter.fromRows ? r.all : 0);
      const top = Math.max(Number(r.top), here.get(`${r.company} ${r.head}`) ?? 0);
      return start < top;
    }).length;
    if (below)
      wrong.push(
        `${c.table}.${c.fields.get(counter.field)}: below the highest number of ${name}, for ${below === 1 ? "1 company" : `${below} companies`}`,
      );
  }
  return { wrong, series };
}
