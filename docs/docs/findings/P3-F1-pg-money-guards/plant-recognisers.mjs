// P3 F1: each recogniser test goes RED with that recogniser put back to its logic on main
// (ae2bc580), which is what Finding D says PostgreSQL defeats.
//   node plant-recognisers.mjs <postgres url of a scratch database>
// For each of the three: swap the fixed body for main's body, run pg-money-guards.postgres.test.ts
// with the JSON reporter into recogniser-plants/<name>.json, restore the file and REQUIRE its sha256
// to equal the one taken before (exit 2 if not). Verdict from the JSON reports only:
// recogniser-plants/summary.json. Exit 0 PASS, 1 FAIL, 2 cannot answer.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const URL_ = process.argv[2];
const HERE = dirname(fileURLToPath(import.meta.url));
const API = join(HERE, "..", "..", "..", "..", "apps", "api");
const OUT = join(HERE, "recogniser-plants");
mkdirSync(OUT, { recursive: true });
const sha = (s) => createHash("sha256").update(s).digest("hex");

const PLANTS = [
  {
    name: "isReceiptNumberTaken",
    file: "src/services/financial/account-ledger.service.ts",
    fixed: 'return uniqueViolationNamesField(err, "receiptNumber");',
    main:
      'if (!err || typeof err !== "object" || (err as { code?: unknown }).code !== "P2002") return false;\n' +
      "  const target = (err as { meta?: { target?: unknown } }).meta?.target;\n" +
      '  const text = Array.isArray(target) ? target.join(",") : String(target ?? (err as Error).message ?? "");\n' +
      "  return /receiptNumber/.test(text);",
    test: "isReceiptNumberTaken",
  },
  {
    name: "isUtilityChargePeriodTaken",
    file: "src/services/utility/utility-charge.service.ts",
    fixed: 'return uniqueViolationIsIndex(err, UTILITY_CHARGE_PERIOD_INDEX, ["companyId", "unitId", "type", "periodStart"]);',
    main:
      'if (!err || typeof err !== "object" || (err as { code?: unknown }).code !== "P2002") return false;\n' +
      "  const target = (err as { meta?: { target?: unknown } }).meta?.target;\n" +
      '  const text = Array.isArray(target) ? target.join(",") : String(target ?? (err as Error).message ?? "");\n' +
      "  return text.includes(UTILITY_CHARGE_PERIOD_INDEX);",
    test: "isUtilityChargePeriodTaken",
  },
  {
    name: "owner-invoice isUniqueViolation",
    file: "src/services/owner-invoice/owner-invoice.service.ts",
    fixed: "return uniqueViolationNamesField(err, field);",
    main:
      "const e = err as { code?: string; meta?: { target?: unknown } };\n" +
      '  if (e?.code !== "P2002") return false;\n' +
      "  const target = e.meta?.target;\n" +
      '  const text = Array.isArray(target) ? target.join(",") : String(target ?? "");\n' +
      "  return text.includes(field);",
    test: "owner-invoice isUniqueViolation",
  },
];

const rows = [];
for (const p of PLANTS) {
  const path = join(API, p.file);
  const original = readFileSync(path, "utf8");
  const before = sha(original);
  if (original.split(p.fixed).length !== 2) { console.error(`${p.name}: fixed body not found exactly once`); process.exit(2); }
  const report = join(OUT, `${p.name.replace(/\W+/g, "-")}.json`);
  try {
    writeFileSync(path, original.replace(p.fixed, p.main));
    spawnSync("pnpm", ["exec", "vitest", "run", "src/lib/pg-money-guards.postgres.test.ts", "--reporter=json", `--outputFile=${report}`], {
      cwd: API, env: { ...process.env, LEDGER_TOTALS_PG_URL: URL_ }, shell: true, stdio: "ignore",
    });
  } finally {
    writeFileSync(path, original);
    if (sha(readFileSync(path, "utf8")) !== before) { console.error(`RESTORE FAILED for ${p.file}`); process.exit(2); }
  }
  const json = JSON.parse(readFileSync(report, "utf8"));
  const tests = json.testResults.flatMap((f) => f.assertionResults.map((a) => ({ title: a.title, status: a.status })));
  const own = tests.filter((t) => t.title.includes(p.test));
  const failed = tests.filter((t) => t.status === "failed").map((t) => t.title);
  const others = failed.filter((t) => !t.includes(p.test));
  rows.push({
    planted: p.name, file: p.file, sha256Restored: before, testsReported: tests.length,
    ownTest: own[0]?.title ?? null, ownTestStatus: own[0]?.status ?? null, failed, otherFailures: others,
    verdict: tests.length === 9 && own.length === 1 && own[0].status === "failed" && others.length === 0 ? "RED AS REQUIRED" : "NOT PROVEN",
  });
}
const summary = { verdict: rows.every((r) => r.verdict === "RED AS REQUIRED") ? "PASS" : "FAIL", plants: rows };
writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
process.exit(summary.verdict === "PASS" ? 0 : 1);
