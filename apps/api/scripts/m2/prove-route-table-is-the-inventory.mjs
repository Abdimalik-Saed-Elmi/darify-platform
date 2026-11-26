#!/usr/bin/env node
/*
 * M2 (worker `m2-accounting`) - THE MOUNTED ROUTE TABLE IS THIS WORKER'S 27 ROUTES, AND NOT A
 * SUBSET OF THEM.
 *
 * THE CLAIM, in one sentence: the GET routes the harness enumerates are exactly the read routes
 * `route-inventory.json` records for admin/accounting, admin/expenses and manager/expenses - no
 * route missing and no route extra.
 *
 * WHY THE COMPARATOR CANNOT MAKE THIS CLAIM ITSELF. run.ts checks that the TWO SIDES agree on their
 * route table and that every route in it has a request plan. Both hold trivially for a lane that
 * mounted nine of its twenty-seven routes: the two sides agree on the nine, the nine are all
 * planned, and the report says "9 read routes, 0 uncompared" - full coverage of a third of the
 * work. Coverage is part of the verdict (the owner, 14:30), so the denominator has to be asserted
 * against something outside the running server. `route-inventory.json` is committed and was
 * produced by the inventory gate at 11:31:35Z, before this lane existed.
 *
 *   node scripts/m2/prove-route-table-is-the-inventory.mjs <route-table.json>
 *
 * exit 0 = exactly the inventory's 27; 1 = it is not; 2 = it could not answer.
 *
 * PLANT: `--plant-drop=<path>` removes one route from the enumeration before comparing, which must
 * redden. That is the side of the claim: the claim is "nothing is missing".
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
// `--groups=a,b` and `--expect=N` (M2 worker `m2-admin-reports`, 26 Nov 2026) name another lane's
// groups and their count. Absent, this is the accounting lane's three groups and 27, unchanged.
const GROUPS_FLAG = (process.argv.slice(2).find((a) => a.startsWith("--groups=")) || "").slice(9);
const EXPECT_FLAG = (process.argv.slice(2).find((a) => a.startsWith("--expect=")) || "").slice(9);
const GROUPS = GROUPS_FLAG ? GROUPS_FLAG.split(",") : ["admin/accounting", "admin/expenses", "manager/expenses"];
const EXPECT = EXPECT_FLAG ? Number(EXPECT_FLAG) : 27;
const HARNESS_ONLY_PREFIX = "/__harness";

const argv = process.argv.slice(2);
const tablePath = argv.find((a) => !a.startsWith("--"));
if (!tablePath) {
  process.stderr.write("ROUTE-TABLE-CANNOT-ANSWER: no route-table JSON named\n");
  process.exit(2);
}

let enumerated;
try {
  const raw = JSON.parse(fs.readFileSync(path.resolve(tablePath), "utf8"));
  enumerated = raw.routes
    .filter((r) => r.method === "GET" && !r.path.startsWith(HARNESS_ONLY_PREFIX))
    .map((r) => `GET ${r.path}`);
} catch (e) {
  process.stderr.write(`ROUTE-TABLE-CANNOT-ANSWER: ${String(e.message)}\n`);
  process.exit(2);
}

const inventory = JSON.parse(fs.readFileSync(path.join(HERE, "route-inventory.json"), "utf8"));
const want = [];
for (const g of Object.values(inventory.groups)) if (GROUPS.includes(g.group)) want.push(...g.paths);
if (want.length !== EXPECT) {
  process.stderr.write(`ROUTE-TABLE-CANNOT-ANSWER: the inventory gives ${want.length} read routes for ${GROUPS.join(", ")}, not ${EXPECT}\n`);
  process.exit(2);
}

const drop = (argv.find((a) => a.startsWith("--plant-drop=")) || "").slice(13);
if (drop) {
  const at = enumerated.indexOf(drop);
  if (at < 0) {
    process.stderr.write(`ROUTE-TABLE-CANNOT-ANSWER: --plant-drop names a route the harness does not serve: ${drop}\n`);
    process.exit(2);
  }
  enumerated.splice(at, 1);
  process.stdout.write(`# PLANT: ${drop} removed from the enumeration before comparing\n`);
}

const got = [...enumerated].sort();
const expected = [...want].sort();
const missing = expected.filter((r) => !got.includes(r));
const extra = got.filter((r) => !expected.includes(r));

process.stdout.write(`# route-inventory.json (${inventory.gate}, taken ${inventory.takenAt}) gives ${expected.length} read routes for ${GROUPS.join(" + ")}\n`);
process.stdout.write(`# the harness enumerates ${got.length} non-harness GET route(s)\n`);
for (const r of missing) process.stdout.write(`#   MISSING (the inventory has it, the harness does not serve it): ${r}\n`);
for (const r of extra) process.stdout.write(`#   EXTRA (the harness serves it, the inventory does not list it): ${r}\n`);

if (missing.length || extra.length) {
  process.stderr.write(`ROUTE-TABLE-FAIL: ${missing.length} missing, ${extra.length} extra\n`);
  process.exit(1);
}
process.stdout.write(`# ROUTE-TABLE-PASS: exactly the inventory's ${EXPECT} read routes, none missing and none extra.\n`);
process.exit(0);
