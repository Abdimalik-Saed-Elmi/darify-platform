#!/usr/bin/env node
/*
 * Reports-tie rerun (PR #51) - THE POLYMORPHIC itemId MEASUREMENT behind the stock-valuation
 * resolve-id rule (model: [InventoryItem, SaleProduct]) on both report lanes.
 *
 * derive-resolve-id-rules.mjs refuses a pointer whose values resolve to two models BY DESIGN, so
 * this probe is the measurement that stands in for it, committed so the rule is reproducible:
 * it takes a comparator report, collects every difference at .../data/items/[]/itemId, looks each
 * PostgreSQL value up as InventoryItem then SaleProduct, and compares that row's legacy_id to the
 * MongoDB value. The rule is justified ONLY if unresolved and mismatched are both 0.
 *
 *   AB_POSTGRES_URL=... node scripts/m2/probe-itemid-models.mjs <comparator-report.json>
 *
 * Output: per-model match counts, and `unresolved:` / `mismatched:` printed EXPLICITLY, 0 or not.
 * Exit 0 = measured (whatever the counts say - this is a measurement, not a gate);
 * 2 = could not answer.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "..", "..");
const require = createRequire(path.join(API, "package.json"));
const { PrismaClient } = require(path.join(API, "node_modules", ".prisma", "client-postgres"));

const reportPath = process.argv[2];
if (!reportPath || !process.env.AB_POSTGRES_URL) {
  console.error("CANNOT ANSWER: usage AB_POSTGRES_URL=... node probe-itemid-models.mjs <comparator-report.json>");
  process.exit(2);
}
let report;
try {
  report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
} catch (e) {
  console.error(`CANNOT ANSWER: ${e.message}`);
  process.exit(2);
}
const diffs = (report.differences ?? []).filter((d) => d.pointer.includes("/data/items/") && d.pointer.endsWith("/itemId"));
console.log(`Input: ${path.basename(reportPath)} - ${diffs.length} difference(s) at .../data/items/[]/itemId.`);
console.log("Each PostgreSQL value looked up as InventoryItem then SaleProduct; that row's legacy_id compared to the MongoDB value.");

const pg = new PrismaClient({ datasources: { db: { url: process.env.AB_POSTGRES_URL } } });
const counts = { InventoryItem: 0, SaleProduct: 0 };
let unresolved = 0;
let mismatched = 0;
try {
  for (const d of diffs) {
    let found = null;
    for (const [model, client] of [["InventoryItem", pg.inventoryItem], ["SaleProduct", pg.saleProduct]]) {
      const row = await client.findUnique({ where: { id: String(d.right) }, select: { legacyId: true } }).catch(() => null);
      if (row) {
        found = { model, legacyId: row.legacyId };
        break;
      }
    }
    if (!found) {
      unresolved += 1;
      console.log(`  UNRESOLVED: ${String(d.right)} is no InventoryItem and no SaleProduct (${d.key})`);
    } else if (found.legacyId !== String(d.left)) {
      mismatched += 1;
      console.log(`  MISMATCHED: ${String(d.right)} is a ${found.model} with legacy_id ${found.legacyId}, not ${String(d.left)} (${d.key})`);
    } else {
      counts[found.model] += 1;
    }
  }
} finally {
  await pg.$disconnect();
}
console.log(`InventoryItem (legacy_id matches): ${counts.InventoryItem}`);
console.log(`SaleProduct   (legacy_id matches): ${counts.SaleProduct}`);
console.log(`unresolved: ${unresolved}`);
console.log(`mismatched: ${mismatched}`);
