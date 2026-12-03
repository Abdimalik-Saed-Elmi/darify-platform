#!/usr/bin/env node
/*
 * TICKET 72, PR #58 REVIEW FIX 2: IS `invoiceNumber` SAFE AS A SORT KEY ON A PAGED READ WHILE
 * TICKET 64 (TEXT COLLATION) IS STILL OPEN?
 *
 * `listInvoices` now orders by [invoiceDate desc, createdAt desc, invoiceNumber desc]. The third key
 * is TEXT, and PostgreSQL sorts text by the database collation (`en_US.utf8`) while MongoDB sorts by
 * code unit - ticket 64's whole subject, whose 2 Dec amendment adds that PAGINATION MAKES COLLATION A
 * MEMBERSHIP QUESTION: on a paged read the two arms would not merely order differently, they would
 * return different ROWS at the cut. That is the bug ticket 72 exists to fix, so it must not come back
 * through the key that fixes it.
 *
 * The standalone portability probe measured agreement on this snapshot's 93 numbers
 * (measure-tiebreak-portability.mjs, `invoiceNumber_desc.bothArmsIdentical: true`). THAT AGREEMENT
 * RESTS ON A PREMISE ABOUT THE DATA - that every number is the generated `INV-YY-NNNN...` shape -
 * and a premise is not evidence. This probe measures the premise, and measures the one property that
 * makes it sufficient.
 *
 * TWO CHECKS, both over every Invoice document of the snapshot (not only the live ones: a
 * soft-deleted or cancelled invoice can become visible again, and a sort key must be well formed for
 * every row the read can ever return):
 *
 *   1. SHAPE. Every `invoiceNumber` matches /^INV-\d{2}-\d{4,6}$/. The failure the review named is a
 *      legacy or imported number missing the second hyphen - `INV25-0001` against `INV-25-0002` -
 *      which sorts one way by code unit ('2' > '-') and the other under a locale that ignores
 *      punctuation at the primary level.
 *   2. PUNCTUATION-INSENSITIVITY. For these values, does ignoring the hyphens CHANGE the order? The
 *      probe sorts the distinct numbers by code unit and again with every non-alphanumeric character
 *      stripped (which is what a primary-level locale comparison effectively does to them) and
 *      compares the two sequences. If they agree, no punctuation-level collation difference is
 *      expressible on this data, whatever PostgreSQL's locale does with hyphens - which is WHY the
 *      measured agreement holds, rather than a coincidence of one run.
 *
 * READ-ONLY: one `find` over the Invoice collection and nothing else, so it is safe against the
 * read-only fixture source.
 *
 * EXIT CODE IS THE VERDICT: 0 = every number is well formed AND the two orders agree; 1 = measured,
 * and one of those is false (the JSON names the offending values); 2 = could not answer.
 * Usage: node scripts/m2/prove-invoice-number-shape.mjs <mongoUrl> <db>
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { MongoClient } = require("mongodb");

const [url, dbName] = process.argv.slice(2);
if (!url || !dbName) { console.error("usage: <mongoUrl> <db>"); process.exit(2); }

const SHAPE = /^INV-\d{2}-\d{4,6}$/;
const client = new MongoClient(url, { directConnection: true });
let exitCode = 2;
try {
  await client.connect();
  const rows = await client
    .db(dbName)
    .collection("Invoice")
    .find({}, { projection: { invoiceNumber: 1, companyId: 1, isDeleted: 1, status: 1 } })
    .toArray();

  const offenders = rows
    .filter((r) => typeof r.invoiceNumber !== "string" || !SHAPE.test(r.invoiceNumber))
    .map((r) => ({ id: String(r._id), invoiceNumber: r.invoiceNumber ?? null, isDeleted: r.isDeleted ?? null, status: r.status ?? null }));

  // the alphabet actually present, so a reader can see what was measured rather than trust the regex
  const skeletons = [...new Set(rows.map((r) => String(r.invoiceNumber).replace(/\d/g, "N")))].sort();
  const lengths = [...new Set(rows.map((r) => String(r.invoiceNumber).length))].sort((a, b) => a - b);
  const nonAscii = rows.filter((r) => /[^\x20-\x7e]/.test(String(r.invoiceNumber))).map((r) => String(r.invoiceNumber));
  const withCase = rows.filter((r) => /[a-z]/.test(String(r.invoiceNumber))).map((r) => String(r.invoiceNumber));

  const distinct = [...new Set(rows.map((r) => String(r.invoiceNumber)))];
  const byCodeUnit = [...distinct].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const strip = (s) => s.replace(/[^0-9a-zA-Z]/g, "");
  const byStripped = [...distinct].sort((a, b) => {
    const [x, y] = [strip(a), strip(b)];
    return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0;
  });
  const ordersAgree = JSON.stringify(byCodeUnit) === JSON.stringify(byStripped);
  const firstOrderDivergence = ordersAgree ? null : byCodeUnit.findIndex((v, i) => v !== byStripped[i]);

  // per company, because the key is only claimed to be a total order WITHIN a company
  const perCompany = Object.entries(
    rows.reduce((acc, r) => {
      const k = String(r.companyId);
      (acc[k] ??= []).push(String(r.invoiceNumber));
      return acc;
    }, {}),
  ).map(([companyId, numbers]) => ({ companyId, rows: numbers.length, distinct: new Set(numbers).size }));

  const verdict = offenders.length === 0 && ordersAgree && nonAscii.length === 0 ? "PASS" : "FAIL";
  process.stdout.write(
    JSON.stringify(
      {
        ticket: 72,
        probe: "every Invoice.invoiceNumber is the generated INV-YY-NNNN shape, and ignoring its punctuation does not change the order",
        mongoUrl: String(url).replace(/:\/\/[^/@:]+:[^/@]*@/, "://***:***@"),
        db: dbName,
        shape: String(SHAPE),
        invoicesScanned: rows.length,
        offenders: offenders.length,
        offendingValues: offenders,
        distinctSkeletons: skeletons,
        distinctLengths: lengths,
        nonAsciiValues: nonAscii,
        valuesContainingLowerCase: withCase,
        distinctNumbers: distinct.length,
        codeUnitOrderEqualsPunctuationStrippedOrder: ordersAgree,
        firstOrderDivergence,
        perCompany,
        uniquePerCompany: perCompany.every((c) => c.rows === c.distinct),
        verdict,
      },
      null,
      2,
    ) + "\n",
  );
  exitCode = verdict === "PASS" ? 0 : 1;
} catch (e) {
  console.error(String(e?.stack ?? e));
  exitCode = 2;
}
await client.close().catch(() => {});
process.exit(exitCode);
