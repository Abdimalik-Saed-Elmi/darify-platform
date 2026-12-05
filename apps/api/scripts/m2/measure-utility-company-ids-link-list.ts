/*
 * TICKET 79, A SECOND DEFECT FOUND ON THE WAY (BROKEN-81-CAUSES F15, 5 December 2026).
 *
 * `User.utilityCompanyIds` is a MongoDB `String[] @db.ObjectId`. ADR-055 / ticket 18 replaced it on
 * PostgreSQL with the join table `user_utility_company`, and lib/postgres-translated-fields.ts
 * declares the translation (`LINK_LISTS.User.utilityCompanyIds -> relation utilityCompanyLinks,
 * key utilityCompanyId`), applied to every query by the extension in lib/prisma.ts.
 *
 * NO FIXTURE HAD EVER HELD A ROW THAT USES IT: the m2-utility-billing opaque-ids note records the
 * measurement - "0 Users carry utilityCompanyId or a non-empty utilityCompanyIds ... so the join
 * tables user_utility_company and utility_company_building are EMPTY on both sides by construction,
 * not by omission". Ticket 79's planted UTILITY_ADMIN is the first row in this programme that
 * carries one, and the lane's first run with it reported the array as `length 1` on MongoDB and
 * `length 0` on PostgreSQL.
 *
 * THIS MEASURES WHAT IS ACTUALLY WRONG, through the application's own client, on both engines:
 *
 *   1. the join table's own rows, read with raw SQL - so "the loader did not write it" is ruled in
 *      or out before anything else is concluded;
 *   2. `findMany({ select: { utilityCompanyIds: true } })` - the READ the three admin routes make;
 *   3. `findMany({ select: { utilityCompanyLinks: ... } })` on PostgreSQL - the relation underneath,
 *      so a translation failure is told apart from a missing row;
 *   4. `findFirst({ where: { utilityCompanyIds: { has: <id> } } })` - the WHERE
 *      `usersAssignedToUtilityWhere` uses, and the one that decides whether a UTILITY_ADMIN
 *      assigned ONLY through the array is visible at all;
 *   5. the same four on MongoDB, as the reference answer.
 *
 * Usage (from apps/api):
 *   SUKAAN_DB=postgres DATABASE_URL_POSTGRES=<url> \
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/measure-utility-company-ids-link-list.ts --out=<json>
 *   SUKAAN_DB=mongo DATABASE_URL=<url> ... (the same script; it reports which engine it spoke to)
 */
import fs from "fs";

const flag = (n: string) => {
  const a = process.argv.find((x) => x.startsWith(`--${n}=`));
  return a ? a.slice(n.length + 3) : null;
};
const OUT = flag("out");
const EMAIL = flag("email") ?? "t79-utility-admin@sukaan.invalid";
if (!OUT) { console.error("usage: --out=<json> [--email=...]"); process.exit(2); }

(async () => {
  const prisma = (await import("@/lib/prisma")).default;
  const { usePostgres } = await import("@/lib/db-provider");
  const report: Record<string, unknown> = {
    note: "COMPUTED by scripts/m2/measure-utility-company-ids-link-list.ts through the APPLICATION'S OWN prisma client (lib/prisma.ts, translation extension included). Nothing here is read off the translator's source.",
    engine: usePostgres ? "postgresql" : "mongodb",
    email: EMAIL,
  };
  try {
    const user = await prisma.user.findFirst({
      where: { email: EMAIL },
      select: { id: true, email: true, role: true, utilityCompanyId: true, utilityCompanyIds: true },
    });
    report.theReadTheRoutesMake = user
      ? { id: user.id, role: user.role, utilityCompanyId: user.utilityCompanyId, utilityCompanyIds: user.utilityCompanyIds, utilityCompanyIdsLength: (user.utilityCompanyIds ?? []).length }
      : null;
    if (!user) throw new Error(`no user ${EMAIL} on this engine`);

    if (usePostgres) {
      const raw = await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT l.user_id, l.utility_company_id, c.legacy_id AS utility_company_legacy_id
           FROM user_utility_company l
           JOIN utility_company c ON c.id = l.utility_company_id
          WHERE l.user_id = $1`,
        user.id,
      );
      report.joinTableRowsReadWithRawSql = raw;
      const withRelation = await (prisma as unknown as { user: { findFirst: (a: unknown) => Promise<unknown> } }).user.findFirst({
        where: { email: EMAIL },
        select: { id: true, utilityCompanyLinks: { select: { utilityCompanyId: true } } },
      });
      report.theRelationUnderneath = withRelation;
    } else {
      report.joinTableRowsReadWithRawSql = "n/a on MongoDB: the array IS the storage";
      report.theRelationUnderneath = "n/a on MongoDB";
    }

    // The id the array holds, per engine: on MongoDB the ObjectId, on PostgreSQL the surrogate.
    const assigned = user.utilityCompanyId;
    const probeId = assigned ?? null;
    if (probeId) {
      const byHas = await prisma.user.findFirst({
        where: { email: EMAIL, utilityCompanyIds: { has: probeId } },
        select: { id: true },
      });
      report.theWhereUsersAssignedToUtilityWhereUses = {
        probedWith: probeId,
        hasArmFindsTheUser: byHas !== null,
        note: "usersAssignedToUtilityWhere (utility-company.helpers.ts) is OR: [{ utilityCompanyId }, { utilityCompanyIds: { has } }]. If this arm finds nothing, a UTILITY_ADMIN assigned ONLY through the multi-assign array is invisible to every admin route that lists provider users - and resolveAssignedCompanyIds returns [] for him, which is a 403 on his own portal.",
      };
      // resolveAssignedCompanyIds's own answer, which is what the portal's scope rests on.
      const { resolveAssignedCompanyIds } = await import("@/controller/utility/utility.helpers");
      report.resolveAssignedCompanyIdsAnswer = resolveAssignedCompanyIds({
        utilityCompanyId: user.utilityCompanyId,
        utilityCompanyIds: user.utilityCompanyIds ?? [],
      });
      const arrayOnly = resolveAssignedCompanyIds({ utilityCompanyId: null, utilityCompanyIds: user.utilityCompanyIds ?? [] });
      report.resolveAssignedCompanyIdsIfThePrimaryWereUnset = {
        answer: arrayOnly,
        wouldBe403: arrayOnly.length === 0,
        note: "THE LIVE CONSEQUENCE: with no primary utilityCompanyId, the portal's scope comes from the array alone.",
      };
    }
    report.verdict = "MEASURED";
  } catch (e) {
    report.verdict = "CANNOT-ANSWER";
    report.reason = (e as Error).message;
  }
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.verdict === "MEASURED" ? 0 : 2);
})();
