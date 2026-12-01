/*
 * Ticket 53 (PR #28 review): probes of lib/postgres-translated-fields.ts against the REAL schemas and
 * a REAL PostgreSQL, through the application's own client (src/lib/prisma.ts, SUKAAN_DB=postgres).
 *
 *   SUKAAN_DB=postgres DATABASE_URL_POSTGRES=<url> \
 *     npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/probe-translated-fields.ts
 *
 *   1. COMPLETENESS on the real DMMFs: the diff lists exactly the six fields, buildTranslator builds
 *      clean, and a planted seventh MongoDB field makes it throw naming the field.
 *   2. PromoCode.companyIds END TO END, in the shapes promo-code.service.ts uses (create with the
 *      array :135, findUnique with no select :20 then `.companyIds.includes` :35, update replacing the
 *      array :153), plus a `has` filter. ALL INSIDE ONE INTERACTIVE TRANSACTION THAT IS ALWAYS ROLLED
 *      BACK (a sentinel error), so the probe writes nothing; the row count is read before and after.
 *
 * Exit 0 = every assertion held; 1 = one failed (named); 2 = the probe could not answer.
 */
import path from "path";

type Dmmf = { name: string; fields: { name: string; kind: string; type: string; isList: boolean }[] }[];
const fail = (m: string): never => {
  console.log("PROBE-FAIL: " + m);
  process.exit(1);
};
const check = (ok: boolean, m: string) => (ok ? console.log("ok    " + m) : fail(m));

async function main() {
  if (process.env.SUKAAN_DB !== "postgres") {
    console.log("CANNOT-ANSWER: SUKAAN_DB must be postgres");
    process.exit(2);
  }
  const { buildTranslator, missingOnPostgres } = await import("../../src/lib/postgres-translated-fields");
  const pg: Dmmf = require(path.join(__dirname, "..", "..", "node_modules", ".prisma", "client-postgres")).Prisma.dmmf.datamodel.models;
  const mongo: Dmmf = require("@prisma/client").Prisma.dmmf.datamodel.models;

  console.log("== 1. completeness on the real DMMFs (" + pg.length + " PostgreSQL models, " + mongo.length + " MongoDB models)");
  const missing = missingOnPostgres(pg, mongo);
  console.log("      missing on PostgreSQL: " + missing.join(", "));
  check(
    JSON.stringify(missing) ===
      JSON.stringify(["PromoCode.companyIds", "User.utilityCompanyIds", "UtilityBill.parentCompanyId", "UtilityCompany.assignedBuildingIds", "UtilityCompany.parentCompanyId", "UtilityCustomer.parentCompanyId"]),
    "the diff is exactly the six translated fields",
  );
  let clean: unknown = null;
  try {
    buildTranslator(pg, mongo);
  } catch (e) {
    clean = e;
  }
  check(clean === null, "buildTranslator(real pg, real mongo) builds clean");
  const planted = mongo.map((m) => (m.name === "Tenant" ? { ...m, fields: [...m.fields, { name: "plantedDroppedField", kind: "scalar", type: "String", isList: false }] } : m));
  check(missingOnPostgres(pg, planted).includes("Tenant.plantedDroppedField"), "PLANT landed: Tenant.plantedDroppedField is in the diff");
  let thrown = "";
  try {
    buildTranslator(pg, planted);
  } catch (e) {
    thrown = String((e as Error).message);
  }
  console.log("      plant -> " + (thrown || "(no throw)"));
  check(/Tenant\.plantedDroppedField/.test(thrown), "PLANT: buildTranslator throws, naming Tenant.plantedDroppedField");

  console.log("== 2. PromoCode.companyIds through src/lib/prisma.ts on PostgreSQL, rolled back");
  const prisma = (await import("../../src/lib/prisma")).default as any;
  const companies: { id: string }[] = await prisma.company.findMany({ select: { id: true }, take: 2, orderBy: { id: "asc" } });
  if (companies.length < 1) {
    console.log("CANNOT-ANSWER: no Company row to link a promo code to");
    process.exit(2);
  }
  const [c1, c2] = [companies[0].id, (companies[1] ?? companies[0]).id];
  const before = await prisma.promoCode.count();
  const ROLLBACK = new Error("probe-rollback");
  try {
    await prisma.$transaction(async (tx: any) => {
      const code = "PROBE53-" + Date.now();
      const created = await tx.promoCode.create({
        data: { code, discountType: "PERCENTAGE", discountValue: 10, scope: "COMPANY_LIST", companyIds: [c1, c1], maxRedemptions: null, expiresAt: null, isActive: true },
      });
      check(JSON.stringify(created.companyIds) === JSON.stringify([c1]), "create (service :135) returns companyIds = [c1], de-duplicated");
      check(!("companyLinks" in created), "create's row carries no companyLinks key (the frozen shape)");
      const read = await tx.promoCode.findUnique({ where: { code } });
      check(Array.isArray(read.companyIds) && read.companyIds.includes(c1), "findUnique with no select (service :20) -> .companyIds.includes(c1) is true (service :35)");
      check(!read.companyIds.includes("not-a-company"), ".companyIds.includes(other) is false");
      const updated = await tx.promoCode.update({ where: { id: created.id }, data: { companyIds: [c2] } });
      check(JSON.stringify(updated.companyIds) === JSON.stringify([c2]), "update (service :153) replaces the array: [c2]");
      const links = await tx.promoCodeCompany.count({ where: { promoCodeId: created.id } });
      check(links === 1, "the join table holds exactly 1 row after the replace");
      const n = await tx.promoCode.count({ where: { code, companyIds: { has: c2 } } });
      check(n === 1, "a `has` filter on companyIds finds it");
      const m = await tx.promoCode.count({ where: { code, companyIds: { isEmpty: true } } });
      check(m === 0, "an `isEmpty: true` filter does not");
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }
  const after = await prisma.promoCode.count();
  check(before === after, `rolled back: promo_code rows ${before} before, ${after} after`);

  /*
   * 3. MERGED STATE (ticket 55's omit + this translator), live: findFirst() with NO select on each of
   * the three renamed models returns parentCompanyId, no companyId, and no legacyId. UtilityCompany
   * is read from the lane's real rows; the source holds 0 UtilityCustomer and 0 UtilityBill, so one of
   * each is created and read back inside a transaction that is always rolled back.
   */
  console.log("== 3. merged state: findFirst() with no select on the three renamed models, through src/lib/prisma.ts");
  const shape = (name: string, row: any, company: string) => {
    check(row?.parentCompanyId === company, `${name}.findFirst() -> parentCompanyId = the Company id (${company})`);
    check(!("companyId" in row), `${name}: no companyId key on the row`);
    check(!("legacyId" in row), `${name}: legacyId hidden by ticket 55's omit`);
  };
  const uc = await prisma.utilityCompany.findFirst({ where: { name: "Hamar Homes Water" } });
  const ucCompany = (await prisma.utilityCompany.findFirst({ where: { id: uc.id }, select: { parentCompanyId: true } })).parentCompanyId;
  shape("UtilityCompany", uc, ucCompany);
  check(Array.isArray(uc.assignedBuildingIds), "UtilityCompany row carries assignedBuildingIds (array) with no select");
  const counts0 = [await prisma.utilityCustomer.count(), await prisma.utilityBill.count()];
  try {
    await prisma.$transaction(async (tx: any) => {
      const cust = await tx.utilityCustomer.create({ data: { houseNo: "P53", customerName: "probe", utilityCompanyId: uc.id, parentCompanyId: ucCompany } });
      shape("UtilityCustomer", await tx.utilityCustomer.findFirst({ where: { id: cust.id } }), ucCompany);
      const bill = await tx.utilityBill.create({
        data: {
          billNumber: "P53-1", previousReading: 0, currentReading: 1, unitsUsed: 1, ratePerUnit: 1, unitLabel: "m3",
          usageCost: 1, totalAmount: 1, utilityCompanyId: uc.id, utilityCustomerId: cust.id, parentCompanyId: ucCompany,
        },
      });
      shape("UtilityBill", await tx.utilityBill.findFirst({ where: { id: bill.id } }), ucCompany);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }
  const counts1 = [await prisma.utilityCustomer.count(), await prisma.utilityBill.count()];
  check(JSON.stringify(counts0) === JSON.stringify(counts1), `rolled back: utility_customer/utility_bill rows ${counts0} before, ${counts1} after`);
  await prisma.$disconnect();
  console.log("PROBE-PASS");
  process.exit(0);
}
main().catch((e) => {
  console.log("CANNOT-ANSWER: " + (e?.stack ?? e));
  process.exit(2);
});
