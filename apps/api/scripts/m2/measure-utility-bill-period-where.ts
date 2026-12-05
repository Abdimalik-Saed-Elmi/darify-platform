/*
 * TICKET 79 - THE 4-vs-3 FIGURE, MEASURED THROUGH PRISMA RATHER THAN THROUGH THE RAW DRIVER.
 *
 * The claim this ticket's fix rests on is about PRISMA's compilation, not about MongoDB's query
 * language: on MongoDB a Prisma filter `{ billingPeriodStart: null }` compiles to `$eq: null`, which
 * does NOT match a document whose field is ABSENT, and only `{ billingPeriodStart: { isSet: false } }`
 * does. That is why deleting the `isSet` arm before ticket 78's backfill would be wrong.
 *
 * PR #63's review found the figure had been taken with HAND-WRITTEN raw-driver predicates
 * (`$or: [{f: null}, {f: {$exists: false}}]` and `{$eq: null, $type: "null"}`) standing in for the
 * Prisma forms, in plant-utility-actor-and-bills.mjs. Those measure MongoDB's own operators, and the
 * Prisma premise was asserted in a code comment and measured only in ticket 69's evidence FOR A
 * DIFFERENT COLUMN. So it is measured here, on this column, through the application's own client:
 *
 *   A. `utilityBillPeriodWhere(from, to)` EXACTLY AS SHIPPED - the real exported function, imported,
 *      not retyped - counted through `prisma.utilityBill.count`;
 *   B. THE SAME OBJECT with exactly one arm removed: the `{ billingPeriodStart: { isSet: false } }`
 *      element is spliced out of the inner `OR` of the value A returned. A surgical deletion of the
 *      clause, which is precisely the change ticket 79's own text proposed;
 *   C. the two bare premises, through Prisma: `count({ billingPeriodStart: null })` and
 *      `count({ billingPeriodStart: { isSet: false } })`.
 *
 * On MongoDB, A must be 4 and B must be 3 over ticket 79's plant - the row whose KEY IS ABSENT and
 * whose issueDate is in the window falls out of B - and C must be 1 against 2. On PostgreSQL there
 * is no arm to remove (the seam emits one), so only A and the null half of C are asked, and A must
 * equal MongoDB's A: that equality is the fix.
 *
 * Usage (from apps/api), one engine per invocation:
 *   SUKAAN_DB=mongo    DATABASE_URL=<lane mongo url>  npx ts-node -r tsconfig-paths/register \
 *     --transpile-only scripts/m2/measure-utility-bill-period-where.ts --out=<json>
 *   SUKAAN_DB=postgres DATABASE_URL_POSTGRES=<url>    (the same script)
 *
 * Exit: 0 measured and the engine's own expectations held; 1 they did not; 2 could not answer.
 */
import fs from "fs";

const flag = (n: string) => {
  const a = process.argv.find((x) => x.startsWith(`--${n}=`));
  return a ? a.slice(n.length + 3) : null;
};
const OUT = flag("out");
if (!OUT) { console.error("usage: --out=<json>"); process.exit(2); }

// The window the dashboard resolves for the business month 2026-12 in the fixture Company's zone
// (UTC+3), taken from the harness's own failing query in the red control.
const FROM = new Date("2026-11-30T21:00:00.000Z");
const TO = new Date("2026-12-31T20:59:59.999Z");

type Obj = Record<string, unknown>;

/** Remove the `{ billingPeriodStart: { isSet: false } }` element from the value the real function returned. */
function withoutTheIsSetArm(where: Obj): { where: Obj; removed: number } {
  const clone = JSON.parse(JSON.stringify(where, (_k, v) => v)) as Obj;
  let removed = 0;
  const outer = clone.OR as Obj[];
  for (const branch of outer) {
    const and = branch.AND as Obj[] | undefined;
    if (!and) continue;
    for (const a of and) {
      const inner = a.OR as Obj[] | undefined;
      if (!inner) continue;
      const kept = inner.filter((arm) => {
        const v = (arm as Obj).billingPeriodStart;
        const isSetArm = v !== null && typeof v === "object" && "isSet" in (v as Obj);
        if (isSetArm) removed++;
        return !isSetArm;
      });
      a.OR = kept;
    }
  }
  // JSON round-tripping turned the Dates into strings; put the real Dates back by rebuilding them.
  const revive = (o: unknown): unknown => {
    if (typeof o === "string" && /^\d{4}-\d{2}-\d{2}T/.test(o)) return new Date(o);
    if (Array.isArray(o)) return o.map(revive);
    if (o && typeof o === "object") {
      const r: Obj = {};
      for (const [k, v] of Object.entries(o as Obj)) r[k] = revive(v);
      return r;
    }
    return o;
  };
  return { where: revive(clone) as Obj, removed };
}

(async () => {
  const prisma = (await import("@/lib/prisma")).default;
  const { usePostgres } = await import("@/lib/db-provider");
  const { utilityBillPeriodWhere } = await import("@/controller/utility/UtilityPortalController");

  const report: Obj = {
    note:
      "COMPUTED by scripts/m2/measure-utility-bill-period-where.ts. Every count is prisma.utilityBill.count " +
      "through the APPLICATION'S OWN client (lib/prisma.ts), over the REAL exported utilityBillPeriodWhere - " +
      "not a hand-written stand-in, and not the raw driver.",
    engine: usePostgres ? "postgresql" : "mongodb",
    window: { from: FROM.toISOString(), to: TO.toISOString() },
  };
  try {
    const total = await prisma.utilityBill.count({});
    report.billsInTheDatabase = total;

    const shipped = utilityBillPeriodWhere(FROM, TO) as Obj;
    report.A_shipped = {
      where: JSON.parse(JSON.stringify(shipped)),
      count: await prisma.utilityBill.count({ where: shipped as never }),
    };

    if (usePostgres) {
      report.B_withoutTheIsSetArm = {
        skipped: "there is no isSet arm on PostgreSQL to remove: utils/mongo-filters.ts emits ONE arm here, which is the fix",
      };
      report.C_barePremises = {
        nullFilter: await prisma.utilityBill.count({ where: { billingPeriodStart: null } }),
        isSetFalseFilter: "not asked: `isSet` does not exist on the PostgreSQL client, which is the defect itself",
      };
    } else {
      const { where, removed } = withoutTheIsSetArm(shipped);
      if (removed !== 1) throw new Error(`expected exactly ONE isSet arm to remove and found ${removed}`);
      report.B_withoutTheIsSetArm = {
        armsRemoved: removed,
        where: JSON.parse(JSON.stringify(where)),
        count: await prisma.utilityBill.count({ where: where as never }),
      };
      report.C_barePremises = {
        nullFilter: await prisma.utilityBill.count({ where: { billingPeriodStart: null } }),
        isSetFalseFilter: await prisma.utilityBill.count({ where: { billingPeriodStart: { isSet: false } } as never }),
      };
    }

    // The engine's own expectations, over ticket 79's plant (6 bills: 3 dated, 2 ABSENT, 1 explicit null).
    const checks: Array<{ name: string; got: unknown; want: unknown }> = [
      { name: "bills in the database", got: total, want: 6 },
      { name: "A, the shipped filter over the 2026-12 window", got: (report.A_shipped as Obj).count, want: 4 },
    ];
    if (!usePostgres) {
      checks.push({ name: "B, the same filter with the isSet arm removed", got: (report.B_withoutTheIsSetArm as Obj).count, want: 3 });
      checks.push({ name: "C, Prisma { billingPeriodStart: null } (the EXPLICIT null only)", got: (report.C_barePremises as Obj).nullFilter, want: 1 });
      checks.push({ name: "C, Prisma { billingPeriodStart: { isSet: false } } (the two ABSENT keys)", got: (report.C_barePremises as Obj).isSetFalseFilter, want: 2 });
    } else {
      checks.push({ name: "C, Prisma { billingPeriodStart: null } (absent AND explicit null, all three)", got: (report.C_barePremises as Obj).nullFilter, want: 3 });
    }
    report.checks = checks.map((c) => ({ ...c, ok: c.got === c.want }));
    const ok = checks.every((c) => c.got === c.want);
    report.verdict = ok ? "AS CLAIMED" : "NOT AS CLAIMED";
    report.conclusion = usePostgres
      ? "On PostgreSQL the shipped filter answers 4 - the SAME as MongoDB - and the bare `{ billingPeriodStart: null }` matches all three NULL rows (2 that were ABSENT in MongoDB plus the 1 explicit null), which is why ONE arm is correct here and why the measured translation (ABSENT -> NULL) is what the seam rests on."
      : "On MongoDB, measured THROUGH PRISMA: the shipped filter answers 4 and the same filter with the isSet arm deleted answers 3. The bare premise is measured too and on this column: Prisma's `{ billingPeriodStart: null }` matches 1 document - the EXPLICIT null - and not the 2 whose KEY IS ABSENT, which `{ isSet: false }` matches. So deleting the arm before ticket 78's backfill would silently drop a bill from the dashboard's own figures.";
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    process.exit(ok ? 0 : 1);
  } catch (e) {
    report.verdict = "CANNOT-ANSWER";
    report.reason = (e as Error).message;
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
    console.error("CANNOT-ANSWER: " + (e as Error).message);
    process.exit(2);
  }
})();
