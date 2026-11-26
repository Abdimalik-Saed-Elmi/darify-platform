#!/usr/bin/env node
/*
 * M2 (m2-core-admin) — WHICH OF THIS LANE'S READS ORDER BY AN ID, AND WHICH OF THOSE PAGE.
 *
 * THE FINDING THIS EXISTS TO SIZE. A list whose `orderBy` names an id column comes back in a
 * different order after the port, because THE SORT KEY ITSELF IS REPLACED: a 24-character hex
 * ObjectId on MongoDB, a `cuid()` on PostgreSQL. Same members, different sequence. And where the
 * same query takes `skip`/`take`, page 2 is then A DIFFERENT PAGE rather than the same rows
 * rearranged, which is where the defect stops being cosmetic and starts losing records from a
 * screen. m2-core-manager found it on a manager list; this lane found it on `listCompanyUnits`.
 *
 * THE DISTINCTION THIS SCRIPT EXISTS TO MAKE, because a grep cannot make it and the first version
 * of this survey got it wrong - it counted `orderBy: { uploadedAt: "desc" }, select: { id: true }`
 * as an id-ordered read, which it is not:
 *
 *   PRIMARY   the FIRST key is an id      -> the whole list reorders. Severe.
 *   TIEBREAK  an id follows a real key    -> only TIES reorder, and `{ createdAt }, { id }` is the
 *                                            deliberate, correct way to make an order total. The
 *                                            order still differs between the two sides wherever the
 *                                            leading key ties, so it is reported, not dismissed.
 *
 * It parses the `orderBy` VALUE ONLY - balanced to its closing bracket - so nothing from a sibling
 * `select` or `include` can be mistaken for a sort key.
 *
 *   node scripts/m2/find-id-ordered-reads.mjs
 *
 * A survey, not a gate: it exits 0 having printed what it found, and 2 if it cannot read the tree.
 * A survey that exited non-zero on a finding would stop being run.
 */
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '..', '..', 'src');
if (!fs.existsSync(SRC)) {
  console.error('cannot find apps/api/src');
  process.exit(2);
}

/*
 * The handler and service files behind this lane's read routes, NAMED rather than globbed, so a
 * file that moves shows up as a missing line here instead of as a quietly smaller survey.
 */
const DEFAULT_FILES = [
  // The eleven controllers behind the 28 GET routes of `manager/financial`...
  'controller/admin/financial/AccountController.ts',
  'controller/admin/financial/BankDepositController.ts',
  'controller/admin/financial/InvoiceController.ts',
  'controller/admin/financial/OwnerInvoiceController.ts',
  'controller/admin/financial/PaymentController.ts',
  'controller/admin/financial/PaymentMethodController.ts',
  'controller/admin/financial/UtilityChargeController.ts',
  'controller/admin/financial/WaafiPayInvoiceController.ts',
  'controller/admin/owner/OwnerFinanceController.ts',
  'controller/admin/owner/UnitAssignmentController.ts',
  // ...and the services those controllers call that themselves query.
  'services/books/books.service.ts',
  'services/financial/account-ledger.service.ts',
  'services/financial/bulk-invoice-generate.service.ts',
  'services/financial/invoice.service.ts',
  'services/financial/invoice-reminder.service.ts',
  'services/financial/payment-receipt.service.ts',
  'services/owner-invoice/owner-invoice.service.ts',
  'services/owner-invoice/owner-invoice-messaging.service.ts',
  'services/owner-ledger.service.ts',
  'services/report/outstanding.service.ts',
  'services/utility/meter-report.ts',
  'services/utility/utility-charge.service.ts',
];

/*
 * M2 worker `m2-reports-manager`: the file list is a lane's, so a second lane passes ITS OWN list as
 * a JSON file (`{ "files": [...] }`) rather than editing the one above. With no argument the survey
 * is the `m2-financial-manager` survey it has always been.
 */
const FILES = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).files : DEFAULT_FILES;

/*
 * The text of the `orderBy` value starting at `from`, balanced across {} and [].
 *
 * It returns `{ indirect: <name> }` when the value is an IDENTIFIER rather than a literal -
 * `orderBy: ORDER`, a named constant. The first version scanned forward for the next `{` and so
 * read the NEXT STATEMENT'S object as the sort keys, which is how `orderBy: ORDER` came out as
 * `where -> unitId -> id -> startDate -> id`. A survey that mis-parses is worse than one that
 * says it cannot tell, so an indirect orderBy is listed as indirect and left for a person.
 */
function valueAfter(text, from) {
  let i = from;
  while (i < text.length && /\s/.test(text[i])) i += 1;
  if (text[i] !== '{' && text[i] !== '[') {
    const ident = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(text.slice(i));
    return ident ? { indirect: ident[0] } : null;
  }
  const open = text[i];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  for (let j = i; j < text.length; j += 1) {
    if (text[j] === open) depth += 1;
    else if (text[j] === close) {
      depth -= 1;
      if (depth === 0) return text.slice(i, j + 1);
    }
  }
  return null;
}

const isIdKey = (k) => k === 'id' || /Id$/.test(k);
const missing = [];
const primary = [];
const tiebreak = [];
const indirect = [];
const noTieBreak = [];
const pagedFiles = new Map();

for (const rel of FILES) {
  const file = path.join(SRC, rel);
  if (!fs.existsSync(file)) {
    missing.push(rel);
    continue;
  }
  const text = fs.readFileSync(file, 'utf8');
  const lineOf = (index) => text.slice(0, index).split('\n').length;

  for (const m of text.matchAll(/orderBy\s*:/g)) {
    const value = valueAfter(text, m.index + m[0].length);
    if (!value) continue;
    if (typeof value === 'object') {
      indirect.push({ where: `${rel}:${lineOf(m.index)}`, name: value.indirect });
      continue;
    }
    // The sort keys, in order: the first identifier of each `{ ... }` term of the orderBy value.
    const keys = [...value.matchAll(/\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/g)].map((k) => k[1]);
    if (!keys.length) continue;
    const at = keys.findIndex(isIdKey);
    if (at < 0) {
      /*
       * M2 worker `m2-financial-manager` added this third class, because it is the one that
       * actually bit on the money lane and the first two do not name it. An `orderBy` with NO id
       * anywhere is not a total order unless its keys happen to be unique - and
       * `orderBy: { invoiceDate: "desc" }` on a DAY column is the opposite of unique. The two
       * engines then break the ties differently, and with `skip`/`take` on top the two sides
       * return DIFFERENT SETS of rows rather than the same rows rearranged. Measured on this
       * lane's own run: 46 of 50 rows in common on the default page, 2 of 5 on `?page=2&limit=5`.
       */
      noTieBreak.push({ where: `${rel}:${lineOf(m.index)}`, keys: keys.join(' -> ') });
      continue;
    }
    const row = { where: `${rel}:${lineOf(m.index)}`, keys: keys.join(' -> '), value: value.replace(/\s+/g, ' ').slice(0, 120) };
    if (at === 0) primary.push(row);
    else tiebreak.push(row);
  }

  for (const m of text.matchAll(/^[ \t]*skip[,:]/gm)) {
    pagedFiles.set(rel, [...(pagedFiles.get(rel) ?? []), lineOf(m.index)]);
  }
}

console.log(`# apps/api/src — the ${FILES.length - missing.length} handler/service file(s) behind this lane's read routes`);
for (const m of missing) console.log(`# MISSING (named here, not in the tree): ${m}`);

console.log('#');
console.log('# PRIMARY — the FIRST orderBy key is an id, so THE WHOLE LIST REORDERS under cuid():');
for (const r of primary) console.log(`#   ${r.where}  keys: ${r.keys}\n#       ${r.value}`);
console.log(`# ${primary.length} primary-id-ordered read(s)`);

console.log('#');
console.log('# TIEBREAK — an id follows a real key, so only TIES reorder (the right way to make an');
console.log('# order total, and still a difference wherever the leading key ties):');
for (const r of tiebreak) console.log(`#   ${r.where}  keys: ${r.keys}`);
console.log(`# ${tiebreak.length} id-tie-broken read(s)`);

console.log('#');
console.log('# INDIRECT - the orderBy is a named constant, so this survey does not guess its keys:');
for (const r of indirect) console.log(`#   ${r.where}  orderBy: ${r.name}`);
console.log(`# ${indirect.length} indirect orderBy clause(s) - each needs the constant read by hand`);

console.log('#');
console.log('# PAGED — files that also take skip:, where a changed order means a CHANGED PAGE:');
for (const [rel, lines] of [...pagedFiles.entries()].sort()) console.log(`#   ${rel}: skip at line(s) ${lines.join(', ')}`);
console.log(`# ${pagedFiles.size} file(s) with skip:`);

console.log('#');
console.log('# NO TIEBREAK - the orderBy names no id at all, so it is a total order only if its keys');
console.log('# happen to be unique. A DAY column is the opposite of unique, and the two engines then');
console.log('# break the ties differently:');
for (const r of noTieBreak) console.log(`#   ${r.where}  keys: ${r.keys}`);
console.log(`# ${noTieBreak.length} read(s) with no id tiebreak`);

const bothFiles = [...new Set(primary.map((r) => r.where.split(':')[0]))].filter((f) => pagedFiles.has(f));
console.log('#');
console.log('# THE SEVERE INTERSECTION — primary-id-ordered AND paged, i.e. a different PAGE:');
for (const f of bothFiles) console.log(`#   ${f}`);
console.log(`# ${bothFiles.length} file(s) in the intersection`);

/*
 * AND THE INTERSECTION THAT ACTUALLY BIT: paged AND no id tiebreak. Same consequence as the severe
 * one above - page 2 is a different page - reached by a different route, so counted separately.
 */
const untotalPaged = noTieBreak.filter((r) => pagedFiles.has(r.where.split(':')[0]));
console.log('#');
console.log('# THE INTERSECTION THAT BIT - paged AND no id tiebreak, i.e. ALSO a different PAGE:');
for (const r of untotalPaged) console.log(`#   ${r.where}  keys: ${r.keys}`);
console.log(`# ${untotalPaged.length} paged read(s) with no id tiebreak`);
