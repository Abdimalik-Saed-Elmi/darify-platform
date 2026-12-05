/*
 * TICKET 78, THE REVIEW'S FINDING 4: measure the HELPER, not a restatement of it.
 *
 * `probe-filter-arms-under-backfill.mjs` hard-codes the arm shapes as MongoDB queries. That was
 * the right tool for finding F16 - it models the arms as they were BEFORE the fix, and it is kept
 * as that historical red control - but it means no committed artifact measured the FIXED helper
 * under the backfill, and the judge went on reporting `filterArmsTheBackfillBROKE` forever while
 * exiting 0.
 *
 * This probe restates nothing. It imports `notTrue`, `nullOrUnset` and `nullOrUnsetArms` from
 * `@/utils/mongo-filters` and hands the where-clause they build to the real generated MongoDB
 * Prisma client, against the database named. What it counts is therefore what a route counts: the
 * helper, compiled by Prisma, run by MongoDB. If the helper changes, this moves with it; a
 * restatement cannot.
 *
 * MongoDB only, and on purpose. F16 is a MongoDB-side defect (an explicit null matching neither
 * arm), and the two engines AGREEING is already proven where it has to be - the m2-admin-reports
 * comparator, 0 differences across 224 comparisons with both sides answering. A second-hand model
 * of the PostgreSQL arm here would be the very thing this file exists to stop.
 *
 *   SUKAAN_DB= DATABASE_URL=mongodb://127.0.0.1:27451/t78_copy \
 *     npx ts-node -r tsconfig-paths/register --transpile-only \
 *     scripts/m2/probe-helper-arms-live.ts <label> [out.json]
 *
 * Reads only. Verdict is the exit code: 0 measured, 2 could not answer.
 */
import fs from "fs";
import { notTrue, nullOrUnset, nullOrUnsetArms } from "@/utils/mongo-filters";
import { usePostgres } from "@/lib/db-provider";

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require("@prisma/client");

type Site = {
  site: string;
  model: string;
  field: string;
  helper: "notTrue" | "nullOrUnset" | "nullOrUnsetArms";
  callers: string;
};

/* Every field the helpers filter that ticket 78's backfill can reach on this fixture, plus the two
 * `notTrue` columns it cannot (fully present today) - because the backfill is a RE-RUNNABLE step
 * and their first absent row arrives with the same question. */
const SITES: Site[] = [
  { site: "FinancialPayment.fromHoldingDeposit", model: "financialPayment", field: "fromHoldingDeposit", helper: "notTrue", callers: "collected-income.service.ts:33, platform-report.service.ts:43/67/148" },
  { site: "FinancialPayment.fromSecurityDeposit", model: "financialPayment", field: "fromSecurityDeposit", helper: "notTrue", callers: "deposit-settlement.service.ts:166, collected-income.service.ts:33, platform-report.service.ts:43/67/148" },
  { site: "Invoice.isUtilityOnly", model: "invoice", field: "isUtilityOnly", helper: "notTrue", callers: "invoice.service.ts:40, rent-schedule.service.ts:251/319, utility-charge.service.ts:508" },
  { site: "Expense.cancelledAt", model: "expense", field: "cancelledAt", helper: "nullOrUnset", callers: "notCancelled(), the expense money paths" },
  { site: "Account.bookRef", model: "account", field: "bookRef", helper: "nullOrUnsetArms", callers: "books.service.ts:62" },
  { site: "JournalLine.bookRef", model: "journalLine", field: "bookRef", helper: "nullOrUnsetArms", callers: "books.service.ts:62" },
  { site: "AuditLog.companyId", model: "auditLog", field: "companyId", helper: "nullOrUnsetArms", callers: "alarm-feed.service.ts (platform alarms)" },
  { site: "User.utilityCompanyId", model: "user", field: "utilityCompanyId", helper: "nullOrUnsetArms", callers: "CompanyUsers.Controller.ts:103" },
];

const [label, outJson] = process.argv.slice(2);

async function main() {
  if (!label) throw new Error("usage: <label> [out.json]");
  if (usePostgres) throw new Error("this probe is the MongoDB arm; it refuses to run with SUKAAN_DB=postgres");

  const prisma = new PrismaClient();
  try {
    const rows = [];
    for (const s of SITES) {
      const delegate = (prisma as Record<string, { count: (a: unknown) => Promise<number> }>)[s.model];
      if (!delegate) throw new Error(`no Prisma delegate ${s.model}`);
      const total = await delegate.count({});
      /* The where clause the HELPER builds, not one written here. */
      const where =
        s.helper === "notTrue"
          ? { AND: [notTrue(s.field, s.site.split(".")[0])] }
          : s.helper === "nullOrUnset"
            ? { AND: [nullOrUnset(s.field, s.site.split(".")[0])] }
            : { OR: nullOrUnsetArms(s.field, s.site.split(".")[0]) };
      const matched = await delegate.count({ where });
      rows.push({ site: s.site, helper: s.helper, callers: s.callers, total, matched, where: JSON.stringify(where) });
    }
    const report = { verdict: "HELPER ARMS MEASURED", label, engine: "mongodb", sites: rows };
    const text = JSON.stringify(report, null, 1);
    if (outJson) fs.writeFileSync(outJson, text);
    else console.log(text);
    console.error(`HELPER ARMS MEASURED (${label}), via @/utils/mongo-filters and the real Prisma client:`);
    for (const r of rows) console.error(`  ${r.site.padEnd(38)} ${r.helper.padEnd(16)} matched ${r.matched} of ${r.total}`);
    process.exit(0);
  } finally {
    await prisma.$disconnect().catch(() => undefined);
  }
}

main().catch((e: unknown) => {
  console.error("HELPER PROBE CANNOT ANSWER: " + String((e as Error)?.message ?? e).split(String.fromCharCode(10))[0]);
  process.exit(2);
});
