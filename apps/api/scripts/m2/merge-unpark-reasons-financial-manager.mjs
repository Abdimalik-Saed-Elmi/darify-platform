// M2 financial-manager unpark (3 Dec 2026): write the REASONS onto the classes run.ts --record just
// recorded, in the lane's own convention (reasons inline per class; this lane has no reasons file).
//
// It REFUSES to run unless every recorded class is ON THE ALLOWLIST: the 43 class names of the
// parked declaration (docs/docs/findings/M2-financial-manager-unpark-1203/parked-declaration.json,
// the committed copy) plus the one class the unpark measured and named,
// `GET /api/v1/manager/financial/invoices /data/[]/utilityCharges/(order)`. A class outside that
// list is a class nobody measured, and it must stop the re-pin - a route-prefix catch-all is NOT a
// refusal (PR #53 review: a planted `/data/[]/PLANTED_unmeasured` class sailed through the first
// version; the refusal control in the findings proves this one stops it, exit 1).
//
// Usage (from apps/api): node scripts/m2/merge-unpark-reasons-financial-manager.mjs [--file=path]
// Default file: scripts/m2/expected-differences-financial-manager.json, rewritten in place.
import fs from "node:fs";

const HERE = new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const ROOT = `${HERE}../../../../`;
const PATH = (process.argv.find((a) => a.startsWith("--file=")) ?? "").slice("--file=".length) || `${HERE}expected-differences-financial-manager.json`;
const PARKED = `${ROOT}docs/docs/findings/M2-financial-manager-unpark-1203/parked-declaration.json`;
const rec = JSON.parse(fs.readFileSync(PATH, "utf8"));
const parked = JSON.parse(fs.readFileSync(PARKED, "utf8"));

const ROUTE = "GET /api/v1/manager/financial/invoices";
const UC_ORDER = `${ROUTE} /data/[]/utilityCharges/(order)`;
const ALLOWLIST = new Set([...Object.keys(parked.classes), UC_ORDER]);

const CAUSE_B =
  "B. the invoice list's order is not a total order, so a paged read returns a different page :: THE PAGED x NON-TOTAL-ORDER FINDING, re-measured at the 3 Dec unpark. `listInvoices` is `orderBy: { invoiceDate: \"desc\" }` (InvoiceController.ts:260) and `invoiceDate` IS A DAY, so 64 invoices over a handful of days leave the order undetermined; with `skip`/`take` on top (line 258) the two engines cut DIFFERENT SETS where a page boundary crosses an invoiceDate tie, and the members here are the facts of the misaligned rows after the resolved-id sort. Rows tied on invoiceDate are compared AS A SET since the ticket-58 tiesBy on the /data rule (rules-financial-manager.ts), so no per-build engine permutation is declared here - only the cut-page set difference, whose membership the 26-Nov control and the follow-up's pass-a and pass-b reproduce byte for byte and this unpark's own runs re-prove. WHY THE OLD PIN MOVED, measured BEFORE re-pinning (scripts/m2/measure-moved-classes-financial-manager.mjs; its report is committed in docs/docs/findings/M2-financial-manager-unpark-1203/): the old pins recompute exactly from the 25-Nov PASS report, 43 of 43; the member content was already at its current value on 26 Nov, BEFORE step 0's #33 backfill, and is byte-identical after it, so THE BACKFILL HYPOTHESIS IS REJECTED - the single cause is one re-deal of PostgreSQL's invoiceDate tie order between the 25-Nov and 26-Nov builds (the M2-financial-manager-retake-0818 control finding: 'the two engines break the ties differently'). THE REVIEWER'S QUESTION is unchanged: an unstable paged list was always unstable and the port only made it observable; the fix is ticket 72's tiebreak (`orderBy: [{ invoiceDate: \"desc\" }, { id: \"desc\" }]`, docs/docs/plans/migration/72-invoice-date-tiebreak.md), and the route is HELD in scripts/held-routes.json and OUT OF COVERED until ticket 72's re-run deletes these classes.";

const CAUSE_ORDER =
  "B(order). What remains of /data/(order) after the ticket-58 tiesBy: rows tied on invoiceDate are compared AS A SET, so the engines' per-build tie permutation - measured UNPINNABLE at the unpark: the follow-up's pass-a and pass-b, two same-day from-nothing builds of byte-identical data, permuted the full lists differently while every list held the same ids (measure-moved-classes-financial-manager.mjs, perMember) - is absorbed as ticket 58 designed, never declared. What IS declared here is only the cut pages: where `skip`/`take` crosses an invoiceDate tie the two sides return different row sets, so the canonical tied-group sequences differ. The same paged x non-total-order finding as every other class of this route (cause B carries the full measurement and the rejected backfill hypothesis). Deleted by ticket 72's tiebreak; the route is HELD and out of COVERED until it.";

const CAUSE_UC_ORDER =
  "B(utilityCharges). NOT TICKET 57'S ENUM-ORDER CLASS, though the follow-up's wall note first called it that: measured on the members themselves, the two sides' value-sorted type lists differ in LENGTH (left [ELECTRICITY, WASTE, WATER] against right [ELECTRICITY, WASTE]), which an enum-against-string ordering of the SAME charges cannot do; and no ALIGNED row reports an (order) member at all, so the PostgreSQL arm already returns UtilityType in code-unit order - ticket 57's declaration is on main and holds here. These members are the utilityCharges arrays of MISALIGNED rows on cut pages: cause B, the same paged x non-total-order finding, one level down. They are deleted by ticket 72's tiebreak, not by ticket 57's; the route is HELD (scripts/held-routes.json, repointed at ticket 72) and out of COVERED either way. NEEDS A REVIEWER.";

const classify = (name) => {
  if (!ALLOWLIST.has(name)) return null;
  if (name === `${ROUTE} /data/(order)`) return CAUSE_ORDER;
  if (name === UC_ORDER) return CAUSE_UC_ORDER;
  return CAUSE_B;
};

const unclaimed = Object.keys(rec.classes).filter((n) => classify(n) === null);
if (unclaimed.length) {
  console.error(`REFUSING: ${unclaimed.length} recorded class(es) are not on the allowlist (43 parked names + the measured utilityCharges/(order) class):\n  ${unclaimed.join("\n  ")}`);
  process.exit(1);
}
const toBeWritten = Object.values(rec.classes).filter((c) => c.reason !== "TO BE WRITTEN BY HAND").length;
if (toBeWritten) {
  console.error(`REFUSING: the file does not look like a fresh --record output (${toBeWritten} class(es) already carry a reason)`);
  process.exit(1);
}

for (const [name, cls] of Object.entries(rec.classes)) cls.reason = classify(name);
rec.note =
  "DECLARED. RE-RECORDED 3 Dec 2026 by run.ts --record on the unpark lane copy (branch rerun/financial-manager-unpark: lane mongod 27381 replica set fmunpark, PostgreSQL fm_unpark_financial_manager_pg, both loaded from the lane's own copy of sukaan_b23_test, post-#33-backfill), reasons written by scripts/m2/merge-unpark-reasons-financial-manager.mjs, which refuses any class not on its allowlist - the 43 parked class names plus the one measured utilityCharges/(order) class; the refusal control (a planted class, exit 1) is committed as docs/docs/findings/M2-financial-manager-unpark-1203/merge-allowlist-control.txt. HISTORY: first recorded for the 25-Nov PASS (M2-coverage-artifacts-0018; every old pin recomputes from that report, 43 of 43, proved by scripts/m2/measure-moved-classes-financial-manager.mjs); 31 classes RETIRED 2 Dec on the follow-up pass-a's own classesStale naming; the follow-up parked the lane on '39 classes moved, re-pinning is a reviewer's verdict'. THE MOVE WAS MEASURED BEFORE THIS RE-PIN: the backfill hypothesis is REJECTED (member content byte-identical before and after step 0's backfill); the single cause is one re-deal of PostgreSQL's invoiceDate tie order between the 25-Nov and 26-Nov builds. The cut pages' SET MEMBERSHIP has been stable across every from-nothing build since; the FULL-LIST permutation is per-build and is absorbed by the ticket-58 tiesBy on the /data rule rather than declared. EVERY class here is the paged x non-total-order finding (cause B) on ONE route, GET /api/v1/manager/financial/invoices, which is HELD in scripts/held-routes.json and OUT OF COVERED until ticket 72's tiebreak re-run deletes these classes. A declared difference is NOT a pass: every one of these goes to a reviewer, as the owner ruled at 14:30.";

fs.writeFileSync(PATH, `${JSON.stringify(rec, null, 2)}\n`);
const names = Object.keys(rec.classes);
const dropped = Object.keys(parked.classes).filter((n) => !rec.classes[n]);
const added = names.filter((n) => !parked.classes[n]);
console.log(`${names.length} class(es) declared: ${names.filter((n) => classify(n) === CAUSE_B).length} cause B, /data/(order) present: ${names.includes(`${ROUTE} /data/(order)`)}, utilityCharges/(order) present: ${names.includes(UC_ORDER)}`);
console.log(`vs the parked declaration: ${added.length} new (${added.join(", ") || "-"}), ${dropped.length} no longer differ (${dropped.join(", ") || "-"})`);
