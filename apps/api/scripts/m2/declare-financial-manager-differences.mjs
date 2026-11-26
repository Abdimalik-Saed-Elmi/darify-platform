#!/usr/bin/env node
/*
 * M2 worker `m2-financial-manager` - WRITE THE REASONS INTO THE RECORDED DECLARATION.
 *
 * `run.ts --record` writes every class with `reason: "TO BE WRITTEN BY HAND"`, and nothing is a
 * declaration until a person has replaced that reason. This script does that replacement FROM A
 * LIST OF ROOT CAUSES rather than one string per class, because this lane's 70 classes are FOUR
 * facts repeated - and a reason written once per class would have been seventy copies of four
 * sentences, which reads like more evidence than it is.
 *
 * Every class must match exactly one root cause. A class that matches none, or more than one, is a
 * STOP: it is a difference nobody has explained, and this script refuses rather than leaving
 * "TO BE WRITTEN BY HAND" in a file that then passes a gate.
 *
 *   node scripts/m2/declare-financial-manager-differences.mjs <expected-differences-file>
 *
 * The verdict is the exit code: 0 every class carries a root cause, 1 one or more did not.
 */
import fs from "node:fs";

const file = process.argv[2];
if (!file) {
  process.stderr.write("usage: declare-financial-manager-differences.mjs <expected-differences-file>\n");
  process.exit(2);
}

const F = "GET /api/v1/manager/financial";

/*
 * THE FOUR ROOT CAUSES. Each is a difference a reviewer can disagree with, which is the test the
 * owner set: "Every declared difference with a reason a reviewer can disagree with."
 */
const CAUSES = [
  {
    name: "A. legacy_id leaks into the API response",
    match: (n) => /\/legacyId$/.test(n),
    reason:
      "THE PORT RETURNS AN EXTRA COLUMN. `legacy_id` is the migration's own column - ADR-055: the ObjectId the row had in MongoDB, written once by the import and never looked up by application code - and these handlers pass no `select`, so Prisma returns EVERY column of the row, `legacy_id` among them. The MongoDB side has no such field, so the comparator reports `(absent)` against a 24-character ObjectId. It is a real difference and it is in the API's public response: a client reading these endpoints after the port sees an internal migration id it never saw before. THE REVIEWER'S QUESTION: should this be fixed by a `select`/`omit` on each handler, by `omit: { legacyId: true }` in the Prisma client's global config, or by accepting it? This lane declares it rather than normalising it precisely so that somebody has to answer that.",
  },
  {
    name: "B. the invoice list's order is not a total order, so a paged read returns a different page",
    /*
     * `/legacyId` is cause A wherever it appears, including on this route: the extra column is
     * returned for EVERY row, aligned or not, so it is not evidence of the paging fault. The first
     * version of this script let both causes claim it and REFUSED to write the file, which is the
     * behaviour wanted - a class claimed twice is a class nobody has explained.
     */
    match: (n) => n.startsWith(`${F}/invoices /data`) && !/\/legacyId$/.test(n),
    reason:
      "THE PAGED x NON-TOTAL-ORDER FINDING, measured. `listInvoices` is `orderBy: { invoiceDate: \"desc\" }` (InvoiceController.ts:260) and `invoiceDate` IS A DAY, so 64 invoices over a handful of days leave the order undetermined and the two engines break the ties differently. With `skip`/`take` on top (line 258) the two sides then return DIFFERENT SETS, not the same rows rearranged: measured on this run, with every id resolved through legacy_id, 46 of 50 rows in common on the default page, 2 of 5 on `?page=1&limit=5`, 2 of 5 on `?page=2&limit=5` (hassan) and 3 of 5 (sahra). Where the list is NOT cut by paging the sets agree exactly - 41 of 41 and 28 of 28 - and only the order differs, which is the `/data/(order)` class. Every scalar of a misaligned row is therefore reported: 19 rows misaligned x one fact. THE REVIEWER'S QUESTION: this is a defect in the application, not in the port - an unstable paged list was always unstable, and the port only made it observable. The fix is a tiebreak (`orderBy: [{ invoiceDate: \"desc\" }, { id: \"desc\" }]`) and it belongs to a ticket; 21 further paged reads with no id tiebreak are listed in scripts/m2/find-id-ordered-reads.mjs's survey.",
  },
  {
    name: "C. `isSet: false` is a MongoDB-only Prisma filter, so three reads 500 on PostgreSQL",
    match: (n) =>
      n.startsWith(`${F}/accounts /`) ||
      n.startsWith(`${F}/invoices/bulk-generate/preview /`) ||
      n.startsWith(`${F}/utility-charges/units /`),
    reason:
      "A MONGODB-ONLY FILTER, AND IT IS A 500 ON POSTGRESQL. These three reads answer 200 on MongoDB and 500 on PostgreSQL with `PrismaClientValidationError: Unknown argument \\`isSet\\``. The filter is the documented MongoDB workaround for `null` not matching a field that was never written - `OR: [{ x: null }, { x: { isSet: false } }]`, written as `nullOrUnset()` in utils/mongo-filters.ts and as `COMPANY_BOOK` in services/books/books.service.ts:63 - and PostgreSQL's Prisma client does not have it. Reached here from AccountController.ts:32 (`GET /accounts`), services/financial/invoice.service.ts:34 (`GET /invoices/bulk-generate/preview`) and UtilityChargeController.ts:125 (`GET /utility-charges/units`). It is 25+ sites across apps/api/src, so it is a sweep rather than three edits, and M1c already met one of them on units-of-measure. THE REVIEWER'S QUESTION: `null` and 'never written' are the same state in PostgreSQL, so every one of these clauses collapses to `x IS NULL` - but that is a behaviour change on the MongoDB side if it is made before the switch, and the sweep has to be one change with the oracle proving it.",
  },
  {
    name: "D. a request validator shaped like an ObjectId refuses a cuid",
    match: (n) => n.startsWith(`${F}/owner-invoices/draft /`),
    reason:
      "THE VALIDATOR IS SHAPED LIKE A MONGODB ID. `ownerInvoiceDraftQuerySchema.ownerId` is `z.string().trim().regex(/^[a-f\\d]{24}$/i, \"Invalid id\")` (validation/admin/financial/OwnerInvoiceValidation.ts:9,30). A `cuid()` is 25 characters and begins with `c`, so THE SAME LOGICAL REQUEST is admitted on the MongoDB side and refused `400 {\"ownerId\":[\"Invalid id\"]}` on the PostgreSQL side - before any handler runs. Of the twelve requests, seven would have answered 200 and five would have answered the application's own `403 BUILDING_ACCESS_DENIED`, and all twelve answer 400 on PostgreSQL instead, so the refusal also HIDES a scope refusal that the MongoDB side makes correctly. This is the `expected 400 to be 200` shape the owner asked about at 12:15, and here the answer is unambiguous: it is a REGRESSION the port introduces, not a defect the old client was hiding. THE REVIEWER'S QUESTION: the regex is the only one of its kind reachable from these 28 routes (grep for `{24}` over validation/, the financial controllers and their services finds three, two of them in `assoc`), so the fix is one validator - but whether an id validator should assert a SHAPE at all, rather than let the lookup answer, is the decision worth taking once for the whole migration.",
  },
  {
    name: "E. the translated schema renamed a field and the application still queries the old name",
    match: (n) => n.startsWith(`${F}/utility-charges/report /`),
    reason:
      "A RENAME THE APPLICATION WAS NEVER TOLD ABOUT. 200 on MongoDB, 500 on PostgreSQL with `Invalid prisma.utilityCompany.findFirst(): Unknown argument \\`parentCompanyId\\`. Did you mean \\`parentCompany\\`?` from UtilityChargeController.ts:451-452. MongoDB's `UtilityCompany` calls the column `parentCompanyId`; schema.postgres.prisma renamed it to `companyId` - the name every other model uses, so the rename itself is honest - and NOTHING IN EITHER SCHEMA RECORDS THE PAIR. This lane's own migration had to be told it by hand (`fieldRenames` in model-set-financial-manager.json, and it was found by the migration refusing to run, not by reading); the APPLICATION was not told at all. Reach, measured: `parentCompanyId` appears 208 times across 30 non-test files under apps/api/src. " +
      "AND THIS DIFFERENCE WAS HIDDEN BY THE COMPARISON'S OWN FIRST VERSION, which is the sharper half of the finding: this route's query schema requires `type` and `month`, the first plan sent neither, BOTH SIDES ANSWERED A MATCHED 400, and the route sat in the plan and in the coverage count proving nothing. Giving it the parameters it actually needs is what exposed the 500. " +
      "THE REVIEWER'S QUESTION: rename the column back, or change 208 call sites - and either way, what records the pair so that the next translated rename is found by a gate rather than by a 500 in production?",
  },
];

const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
const classes = parsed.classes ?? {};
const counts = new Map(CAUSES.map((c) => [c.name, 0]));
const unexplained = [];
const ambiguous = [];

for (const [name, cls] of Object.entries(classes)) {
  const hits = CAUSES.filter((c) => c.match(name));
  if (hits.length === 0) {
    unexplained.push(name);
    continue;
  }
  if (hits.length > 1) {
    ambiguous.push(`${name} -> ${hits.map((h) => h.name).join(" AND ")}`);
    continue;
  }
  cls.reason = `${hits[0].name} :: ${hits[0].reason}`;
  counts.set(hits[0].name, counts.get(hits[0].name) + cls.members);
}

parsed.note =
  "DECLARED. Recorded by run.ts --record and given its reasons by scripts/m2/declare-financial-manager-differences.mjs, " +
  "which refuses to run unless EVERY class matches exactly one of four named root causes. A declared difference is NOT " +
  "a pass: every one of these goes to a reviewer, as the owner ruled at 14:30. The four causes, with the reviewer's " +
  "question written into each, are in that script.";

if (unexplained.length || ambiguous.length) {
  for (const n of unexplained) process.stderr.write(`UNEXPLAINED CLASS (no root cause claims it): ${n}\n`);
  for (const n of ambiguous) process.stderr.write(`AMBIGUOUS CLASS (more than one root cause claims it): ${n}\n`);
  process.stderr.write(`REFUSING to write: ${unexplained.length} unexplained and ${ambiguous.length} ambiguous class(es)\n`);
  process.exit(1);
}

fs.writeFileSync(file, `${JSON.stringify(parsed, null, 2)}\n`);
process.stdout.write(`${Object.keys(classes).length} class(es) declared, by root cause:\n`);
for (const [name, members] of counts) process.stdout.write(`  ${String(members).padStart(5)} member(s)  ${name}\n`);
process.stdout.write(`  ${[...counts.values()].reduce((a, b) => a + b, 0)} member(s) total\n`);
