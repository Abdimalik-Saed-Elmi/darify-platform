import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";

/*
 * THE INLINE isSet SWEEP AS A GATE (M2 ticket 59). An `isSet` written outside utils/mongo-filters.ts
 * answers 500 on PostgreSQL, and nothing in the helper can see it. scripts/m2/sweep-inline-isset.mjs
 * finds every such site with three independent search shapes (literal, object form, TypeScript AST)
 * and exits 0 only when all three agree AND the count equals --expect.
 *
 * EXPECTED_SITES is the number of inline sites still open. The 7 at ticket 59 are issue #40's.
 * M2 ticket 79 PORTED ONE of them - controller/utility/UtilityPortalController.ts:162,
 * utilityBillPeriodWhere, which made GET /api/v1/utility/dashboard answer 500 on PostgreSQL for a
 * real UTILITY_ADMIN with periodMode=month - so the count was 6. P2-12 (#110) PORTED ANOTHER -
 * business/sales/inventory-item.service.ts activeInventoryItem, which made POST
 * /api/v1/admin/sales/buildings/:buildingId/attachment/end answer 500 on PostgreSQL. The invitation's
 * "not accepted yet" (platform/onboarding/user-invitation.service.ts) reads through nullOrUnset, so the
 * count was 4. The last four - business/assoc/association.service.ts, building-attachment.service.ts and
 * levy-run.service.ts, and business/sales/title/title-chain.service.ts - made six saves answer 500 on PostgreSQL
 * (business/pm/save-routes/assoc-title-save-routes.postgres.test.ts), and read through nullOrUnsetArms: the count is 0.
 * HOW TO CHANGE IT LEGITIMATELY:
 *   - you PORTED a site through nullOrUnsetArms (its column measured, its row in ABSENT_BECAME_ON_POSTGRES
 *     and NULL_COLUMNS, the call-site pin in mongo-filters.test.ts extended): lower it by one;
 *   - you ADDED an inline isSet: don't. Go through utils/mongo-filters.ts with the model named. Raising
 *     this number lets a new 500-on-PostgreSQL site in, and needs a written reason in the PR.
 */
const EXPECTED_SITES = 0;

describe("inline isSet sites outside utils/mongo-filters.ts", () => {
  it(`exactly ${EXPECTED_SITES}, found identically by all three search shapes`, () => {
    const api = path.resolve(__dirname, "..", "..");
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "inline-isset-")), "sweep.json");
    const run = spawnSync(process.execPath, [path.join(api, "scripts", "m2", "sweep-inline-isset.mjs"), `--expect=${EXPECTED_SITES}`, `--out=${out}`], {
      cwd: api,
      encoding: "utf8",
      timeout: 170_000,
    });
    expect(run.error, String(run.error)).toBeUndefined();
    const report = JSON.parse(fs.readFileSync(out, "utf8")) as {
      verdict: string;
      agree: boolean;
      searches: Record<string, { sites: number; notInAst?: string[]; astNotFound?: string[] }>;
      sites: Array<{ site: string }>;
    };
    const why =
      `sweep exit ${run.status}: S1 ${report.searches.S1_literal.sites}, S2 ${report.searches.S2_object.sites}, ` +
      `S3 ${report.searches.S3_ast.sites}, expected ${EXPECTED_SITES}. Sites: ${report.sites.map((s) => s.site).join(", ")}. ` +
      "A NEW site: port it through utils/mongo-filters.ts instead. A PORTED site: lower EXPECTED_SITES (see this file's header).";
    expect(report.agree, why).toBe(true);
    expect(report.sites.length, why).toBe(EXPECTED_SITES);
    // The reporter and the exit code must agree.
    expect(run.status, why).toBe(0);
    expect(report.verdict).toBe("AGREE");
  }, 180_000);
});
