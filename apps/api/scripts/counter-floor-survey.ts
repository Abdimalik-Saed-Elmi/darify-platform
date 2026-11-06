/**
 * Cutover survey: the M2/M3 counter floors and their sanity bound (round 4
 * Q4-3; BASELINE-CUTOVER-plan.md §2 A3/A4 and §4, "(brief 6)").
 * The rules and the bound are in src/lib/counter-floor-survey.ts.
 *
 *   DATABASE_URL=<url> npx ts-node -r tsconfig-paths/register scripts/counter-floor-survey.ts \
 *     --confirm-database <db name> [--explanations <file.json>]
 *
 * For each Company and year it prints the floor M2 (receipts) and M3 (invoices)
 * would derive, the counts, the bound, and the counter if it already exists.
 *
 * Exit codes:
 *  0  every floor is within the bound, or flagged and explained;
 *  1  at least one flagged floor has no explanation: the release waits;
 *  2  refused, nothing read: DATABASE_URL not set explicitly (.env is NOT
 *     read), --confirm-database not naming the database in it, or an
 *     explanations file that is missing or malformed.
 *
 * Read-only: find and countDocuments, nothing else.
 *
 * The explanations file (filled in by the operator, reviewed, no secrets):
 *   { "explanations": [ { "companyId": "<24 hex>", "kind": "RECEIPT", "period": "2025",
 *       "floor": 40000, "reason": "<why this floor is right, or what was done>", "reviewedBy": "<name>" } ] }
 * An entry explains exactly one floor value; if the floor moves, it is flagged again.
 */
import { readFileSync } from "fs";
import { MongoClient } from "mongodb";
import {
  collectFloorRows,
  ExplanationsFileError,
  FLOOR_FACTOR,
  FLOOR_SLACK,
  judgeFloors,
  parseFloorExplanations,
  type FloorExplanation,
} from "../src/lib/counter-floor-survey";

const argValue = (flag: string) => {
  const i = process.argv.indexOf(flag);
  return i > 0 ? process.argv[i + 1] : undefined;
};

function refuse(message: string): never {
  console.error(`counter-floor-survey: REFUSED: ${message}`);
  process.exit(2);
}

export function databaseNameOf(url: string): string | null {
  const m = /^mongodb(\+srv)?:\/\/[^/]+\/([^?]+)/.exec(url);
  return m ? decodeURIComponent(m[2]) : null;
}

const redact = (url: string) => url.replace(/\/\/[^@/]*@/, "//***@");

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) refuse("DATABASE_URL is not set. Set it explicitly for this command; .env is not read.");
  const dbName = databaseNameOf(url);
  if (!dbName) refuse(`DATABASE_URL names no database: ${redact(url)}`);
  const confirm = argValue("--confirm-database");
  if (confirm !== dbName) refuse(`--confirm-database must be "${dbName}" (the database in DATABASE_URL ${redact(url)}); got ${confirm ? `"${confirm}"` : "nothing"}.`);

  let explanations: FloorExplanation[] = [];
  const file = argValue("--explanations");
  if (process.argv.includes("--explanations") && !file) refuse("--explanations needs a file path.");
  if (file) {
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch (err) {
      refuse(`cannot read the explanations file ${file}: ${(err as Error).message}`);
    }
    try {
      explanations = parseFloorExplanations(text);
    } catch (err) {
      if (err instanceof ExplanationsFileError) refuse(`explanations file ${file}: ${err.message}`);
      throw err;
    }
  }

  console.log(`counter-floor-survey (read-only): database ${dbName} at ${redact(url)}`);
  console.log(`  bound: flag when floor > ${FLOOR_FACTOR} x count + ${FLOOR_SLACK}`);
  console.log(`  RECEIPT count = all FinancialPayment rows of the Company (the pre-M2 count+1 base); INVOICE count = the Company's INV-YY- invoices`);
  const client = new MongoClient(url);
  try {
    await client.connect();
    const out = judgeFloors(await collectFloorRows(client.db(dbName)), explanations);
    console.log(["verdict", "companyId", "kind", "period", "floor", "periodCount", "boundCount", "limit", "counter"].join("\t"));
    for (const r of out.rows) {
      console.log(
        [r.verdict, r.companyId, r.kind, r.period, r.floor, r.periodCount, r.boundCount, r.limit, r.counterLastNumber ?? "-"].join("\t"),
      );
      if (r.explanation) console.log(`\t  explained by ${r.explanation.reviewedBy}: ${r.explanation.reason}`);
    }
    for (const e of out.unused) {
      console.log(`  NOTE: explanation for ${e.companyId} ${e.kind} ${e.period} floor ${e.floor} matches no flagged floor (stale, or never flagged).`);
    }
    const flagged = out.rows.filter((r) => r.verdict !== "OK").length;
    console.log(`  ${out.rows.length} floor(s); ${flagged} flagged; ${out.unexplained.length} unexplained.`);
    if (!out.ok) {
      console.error(
        `counter-floor-survey: BLOCKED: ${out.unexplained.length} flagged floor(s) have no explanation. ` +
          `Investigate each, then add a reviewed entry to the explanations file (or fix the cause) and run again.`,
      );
      process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("counter-floor-survey: error:", err);
    process.exit(1);
  });
}
