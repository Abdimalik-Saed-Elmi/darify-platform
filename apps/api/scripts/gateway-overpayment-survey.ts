/**
 * Pre-release survey: gateway-paid Invoices paid over what they billed, per
 * Company (ledger review "C5 and A-3", release condition 4; round 5 R5-A2-2).
 * The rules are in src/services/financial/gateway-overpayment-survey.ts (pm).
 *
 *   DATABASE_URL=<url> npx ts-node -r tsconfig-paths/register scripts/gateway-overpayment-survey.ts \
 *     --confirm-database <db name>
 *
 * For each Company it prints how many gateway-paid Invoices the split report
 * selects, and two counts that are reported apart, never added:
 *  OVER_TOTAL              total paid > total billed (a gateway overpayment);
 *  RENT_OVER_WITHIN_TOTAL  rent paid > rent billed while the total is within
 *                          billed (the pre-C5 rent double count).
 * And R5-A2-2's own count, both groups together: rentOverGateway, the Invoices
 * whose splits put rent over what was billed (rentOverGatewayExcess: the rent
 * paid over), and overTotalWithinOver, the OVER_TOTAL Invoices with a charge
 * also over inside the total. The grouping is the split report's own
 * (charges.ts classifySplitProblem).
 * Then one line per such Invoice (its number and amounts; no tenant data).
 *
 * Exit codes:
 *  0  the survey ran (whatever it found: it is a count for the release record,
 *     not a gate);
 *  2  refused, nothing read: DATABASE_URL not set explicitly (.env is NOT
 *     read), or --confirm-database not naming the database in it;
 *  1  an error.
 *
 * Read-only: find, nothing else.
 */
import { MongoClient } from "mongodb";
import { collectGatewayOverpayments, SURVEY_TOLERANCE } from "../src/services/financial/gateway-overpayment-survey";

const argValue = (flag: string) => {
  const i = process.argv.indexOf(flag);
  return i > 0 ? process.argv[i + 1] : undefined;
};

function refuse(message: string): never {
  console.error(`gateway-overpayment-survey: REFUSED: ${message}`);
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

  console.log(`gateway-overpayment-survey (read-only): database ${dbName} at ${redact(url)}`);
  console.log(`  selection: the split report's (Invoices not deleted or CANCELLED; Payments not deleted or REFUNDED), with a gateway Payment`);
  console.log(`  OVER_TOTAL: total paid > total billed + ${SURVEY_TOLERANCE}; RENT_OVER_WITHIN_TOTAL: otherwise, rent paid > rent billed + ${SURVEY_TOLERANCE}`);
  const client = new MongoClient(url);
  try {
    await client.connect();
    const out = await collectGatewayOverpayments(client.db(dbName));
    console.log(
      [
        "company", "companyId", "gatewayInvoices", "overTotal", "overTotalExcess", "rentOverWithinTotal", "rentOverWithinTotalExcess",
        "rentOverGateway", "rentOverGatewayExcess", "overTotalWithinOver",
      ].join("\t"),
    );
    for (const c of out.companies) {
      console.log(
        [
          "COMPANY", c.companyId, c.gatewayInvoices, c.overTotal, c.overTotalExcess.toFixed(2), c.rentOverWithinTotal, c.rentOverWithinTotalExcess.toFixed(2),
          c.rentOverGateway, c.rentOverGatewayExcess.toFixed(2), c.overTotalWithinOver,
        ].join("\t"),
      );
    }
    console.log(
      ["group", "companyId", "invoiceNumber", "billedTotal", "paidTotal", "billedRent", "paidRent", "gatewayPayments", "payments", "rentOver", "overWithinTotal"].join("\t"),
    );
    for (const h of out.hits) {
      console.log(
        [
          h.group, h.companyId, h.invoiceNumber, h.billedTotal.toFixed(2), h.paidTotal.toFixed(2), h.billedRent.toFixed(2), h.paidRent.toFixed(2), h.gatewayPayments, h.payments,
          h.rentOver.toFixed(2), h.overWithinTotal.toFixed(2),
        ].join("\t"),
      );
    }
    type Count = "overTotal" | "rentOverWithinTotal" | "gatewayInvoices" | "rentOverGateway" | "overTotalWithinOver";
    const sum = (k: Count) => out.companies.reduce((s, c) => s + c[k], 0);
    const rentPaidOver = out.companies.reduce((s, c) => Math.round((s + c.rentOverGatewayExcess) * 100) / 100, 0);
    console.log(
      `  ${out.companies.length} Company(ies); ${sum("gatewayInvoices")} gateway-paid Invoice(s); ` +
        `OVER_TOTAL ${sum("overTotal")}; RENT_OVER_WITHIN_TOTAL ${sum("rentOverWithinTotal")}.`,
    );
    console.log(
      `  R5-A2-2: ${sum("rentOverGateway")} gateway-paid Invoice(s) with rent paid over what was billed, ${rentPaidOver.toFixed(2)} of rent over in all; ` +
        `${sum("overTotalWithinOver")} OVER_TOTAL Invoice(s) also have a charge over inside the total.`,
    );
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("gateway-overpayment-survey: error:", err);
    process.exit(1);
  });
}
