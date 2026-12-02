/*
 * TICKET 54 — AccountingController.ts:299 ON THE LANE COPY, BEFORE AND AFTER.
 *
 * GET /admin/accounting/reports/expenses?buildingId= tested the id with a hand-written ObjectId regex
 * and, on a miss, did not refuse: it set buildingId to null and answered the WHOLE company's expenses
 * under one building's name (BROKEN-81-CAUSES cause B; M2-accounting-isset-payoff-1126: /data/total
 * 12332.1 on PostgreSQL for every building, against 0 / 2406.5 / 2941.2 / 1957.3 on MongoDB).
 *
 * The accounting lane is not mounted by lane-mounts.ts on main, so this drives the REAL exported
 * handler (getExpensesBreakdown, through its own handle() wrapper) with the lane's own four requests,
 * against a clone of the lane's run-1 PostgreSQL database. MongoDB's answers are the oracle, copied
 * from m2-accounting-isset-run1-comparator-report.json (left side, /data/total).
 *
 *   SUKAAN_DB=postgres DATABASE_URL_POSTGRES=<clone> \
 *     ts-node -r tsconfig-paths/register --transpile-only scripts/objectid-sweep/probe-expenses-299.ts \
 *     --expect broken|fixed [--out <file>]
 *
 * Verdict = exit code: 0 the expectation holds, 1 it does not, 2 cannot answer.
 *   broken: every building request answers the company total with data.buildingId null (the defect).
 *   fixed:  every building request answers MongoDB's own total with data.buildingId = the id asked for,
 *           and a malformed id still answers as on MongoDB (filter dropped - the frozen behaviour).
 */
import fs from "fs";
import { execFileSync } from "child_process";
import type { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { usePostgres } from "@/lib/db-provider";
import { getExpensesBreakdown } from "@/controller/admin/accounting/AccountingController";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

const FROM = "2026-08-01";
const TO = "2026-11-30";
const COMPANY_TOTAL_ON_MONGO = 12332.1; // the unfiltered request agreed on both sides (no /data/total difference)
const CASES = [
  { name: "Afgooye Homes", buildingId: "cetgmdvv6s2hi923ngz6oefky", mongoTotal: 0 },
  { name: "Bakara Plaza", buildingId: "cjbg3ueo1apou4hhq0fx7y4ip", mongoTotal: 2406.5 },
  { name: "Hodan Towers", buildingId: "ccsdk4irfywguvtb4sv7rt9ro", mongoTotal: 2941.2 },
  { name: "Waberi Heights", buildingId: "c0sr0zdwihfk8kfe9u4a5f9al", mongoTotal: 1957.3 },
];

type Answer = { status: number; body: { success?: boolean; data?: { total?: number; buildingId?: string | null }; error?: string } };

async function call(companyId: string, query: Record<string, string>): Promise<Answer> {
  let status = 200;
  let body: Answer["body"] = {};
  const res = {
    status(code: number) {
      status = code;
      return this;
    },
    json(payload: Answer["body"]) {
      body = payload;
      return this;
    },
  } as unknown as Response;
  const req = { query, user: { id: "t54-probe", role: "ADMIN", companyId } } as unknown as Request;
  await getExpensesBreakdown(req, res);
  return { status, body };
}

async function main() {
  registerBooksModulePorts(); // as src/index.ts does at boot: the report reads the pm subledger through it
  const argv = process.argv.slice(2);
  const expect = argv[argv.indexOf("--expect") + 1];
  if (!usePostgres || (expect !== "broken" && expect !== "fixed")) {
    console.log(JSON.stringify({ verdict: "CANNOT_ANSWER", reason: "needs SUKAAN_DB=postgres and --expect broken|fixed" }));
    process.exit(2);
  }
  const [{ db }] = await prisma.$queryRawUnsafe<{ db: string }[]>("select current_database() as db");
  const building = await prisma.building.findFirst({ where: { id: CASES[0].buildingId }, select: { companyId: true } });
  if (!building) {
    console.log(JSON.stringify({ verdict: "CANNOT_ANSWER", reason: `building ${CASES[0].buildingId} not in ${db}` }));
    process.exit(2);
  }
  const companyId = building.companyId;
  const controller = "src/controller/admin/accounting/AccountingController.ts";
  const controllerBlob = execFileSync("git", ["hash-object", controller], { encoding: "utf8" }).trim();

  const unfiltered = await call(companyId, { from: FROM, to: TO });
  const malformed = await call(companyId, { from: FROM, to: TO, buildingId: "not-an-id" });
  const cases = [];
  for (const c of CASES) {
    const a = await call(companyId, { from: FROM, to: TO, buildingId: c.buildingId });
    const total = a.body.data?.total;
    cases.push({
      ...c,
      status: a.status,
      total,
      answeredBuildingId: a.body.data?.buildingId ?? null,
      matchesMongo: a.status === 200 && total === c.mongoTotal && a.body.data?.buildingId === c.buildingId,
      widenedToCompany: a.status === 200 && total === unfiltered.body.data?.total && (a.body.data?.buildingId ?? null) === null,
    });
  }
  const holds =
    unfiltered.status === 200 &&
    unfiltered.body.data?.total === COMPANY_TOTAL_ON_MONGO &&
    (expect === "broken"
      ? cases.every((c) => c.widenedToCompany)
      : cases.every((c) => c.matchesMongo) && malformed.status === 200 && (malformed.body.data?.buildingId ?? null) === null);
  const out = {
    ticket: 54,
    site: "AccountingController.ts getExpensesBreakdown (was :299)",
    database: db,
    companyId,
    controllerBlob,
    expect,
    unfiltered: { status: unfiltered.status, total: unfiltered.body.data?.total, companyTotalOnMongo: COMPANY_TOTAL_ON_MONGO },
    malformedId: { status: malformed.status, total: malformed.body.data?.total, answeredBuildingId: malformed.body.data?.buildingId ?? null },
    cases,
    verdict: holds ? "HOLDS" : "DOES_NOT_HOLD",
  };
  const json = JSON.stringify(out, null, 2);
  const at = argv.indexOf("--out");
  if (at >= 0) fs.writeFileSync(argv[at + 1], `${json}\n`);
  else console.log(json);
  await prisma.$disconnect();
  process.exit(holds ? 0 : 1);
}

main().catch(async (err) => {
  console.log(JSON.stringify({ verdict: "CANNOT_ANSWER", reason: String(err && (err as Error).message) }));
  await prisma.$disconnect().catch(() => undefined);
  process.exit(2);
});
