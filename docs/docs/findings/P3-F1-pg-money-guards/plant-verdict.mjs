// P3 F1: the plant verdict, from the vitest JSON reports only (never from human output).
//   node plant-verdict.mjs <plants dir>   -> writes <dir>/summary.json; exit 0 PASS, 1 FAIL, 2 cannot answer.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
// Each removed index -> the title fragment of its own test, and the recogniser test that reads its error (if any).
const PLANTS = {
  financial_payment_company_id_gateway_reference_live_key: { own: "FinancialPayment (companyId, gatewayReference)", alsoMay: [] },
  financial_payment_company_id_receipt_number_live_key: { own: "FinancialPayment (companyId, receiptNumber)", alsoMay: ["isReceiptNumberTaken", "isUtilityChargePeriodTaken"] },
  utility_charge_company_id_unit_id_type_period_start_live_key: { own: "UtilityCharge (companyId, unitId, type, periodStart)", alsoMay: ["isUtilityChargePeriodTaken"] },
  pm_reservations_company_id_unit_id_held_key: { own: "pm_reservations (companyId, unitId) where HELD", alsoMay: [] },
  one_active_mandate_per_unit: { own: "one_active_mandate_per_unit", alsoMay: [] },
  one_live_bill_per_unit_period: { own: "one_live_bill_per_unit_period", alsoMay: [] },
};

const rows = [];
let cannot = null;
for (const [index, want] of Object.entries(PLANTS)) {
  const file = join(dir, `${index}.json`);
  if (!existsSync(file)) { cannot = `no report for ${index}`; break; }
  const report = JSON.parse(readFileSync(file, "utf8"));
  const tests = report.testResults.flatMap((f) => f.assertionResults.map((a) => ({ title: a.title, status: a.status })));
  if (tests.length !== 9) { cannot = `${index}: ${tests.length} tests reported, expected 9 (skipped or not collected?)`; break; }
  const own = tests.filter((t) => t.title.includes(want.own));
  const failed = tests.filter((t) => t.status === "failed").map((t) => t.title);
  const unexpected = failed.filter((t) => !t.includes(want.own) && !want.alsoMay.some((m) => t.includes(m)));
  const ownRed = own.length === 1 && own[0].status === "failed";
  rows.push({ removed: index, ownTest: own[0]?.title ?? null, ownTestStatus: own[0]?.status ?? null, failed, unexpectedFailures: unexpected, verdict: ownRed && unexpected.length === 0 ? "RED AS REQUIRED" : "NOT PROVEN" });
}
const summary = cannot
  ? { verdict: "CANNOT ANSWER", reason: cannot }
  : { verdict: rows.every((r) => r.verdict === "RED AS REQUIRED") ? "PASS" : "FAIL", plants: rows };
writeFileSync(join(dir, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
process.exit(summary.verdict === "PASS" ? 0 : summary.verdict === "FAIL" ? 1 : 2);
