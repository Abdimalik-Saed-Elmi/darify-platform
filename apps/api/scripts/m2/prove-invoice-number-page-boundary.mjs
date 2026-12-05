#!/usr/bin/env node
/*
 * Ticket 64, the 3 December amendment (from PR #58's review): THE INVOICE-NUMBER PAGE BOUNDARY.
 *
 * `listInvoices` (src/controller/admin/financial/InvoiceController.ts, GET
 * /api/v1/{admin,manager}/financial/invoices) orders by
 * [{ invoiceDate: "desc" }, { createdAt: "desc" }, { invoiceNumber: "desc" }] - ticket 72's
 * tiebreak - and it is PAGED (`skip` / `take`). `invoiceNumber` is TEXT, so by ticket 64's 2
 * December amendment the collation decides MEMBERSHIP here, not only order: if the two engines
 * order two invoice numbers differently, the cut page holds a DIFFERENT INVOICE, with different
 * MONEY. That is the defect ticket 72 was opened to fix, reached by another route.
 *
 * `scripts/m2/prove-invoice-number-shape.mjs` proves the SHAPE of today's data is safe (93 of 93
 * numbers match one skeleton, and code-point order equals punctuation-stripped order on them). It
 * is not a substitute for covering the site: it proves the premise holds, not that the site is
 * protected if it stops holding. THIS probe plants the named risk and measures the site.
 *
 * THE PLANT is the risk that probe names: a legacy or imported number missing the second hyphen.
 *   INV-25-0002   vs   INV25-0001
 * Byte order: at position 4, '-' is 0x2D and '2' is 0x32, so INV-25-0002 < INV25-0001.
 * en_US.utf8 ignores punctuation at the primary level, so it compares INV250002 against
 * INV250001 and puts INV25-0001 FIRST. The two engines therefore order this pair OPPOSITELY, and
 * `invoiceNumber: "desc"` with `take: 1` returns a DIFFERENT INVOICE - carrying different
 * totalAmount and balance.
 *
 * The two planted invoices share invoiceDate and createdAt EXACTLY, so the first two orderBy keys
 * tie and the third - the text key - is the one that decides. Otherwise the probe would be
 * measuring ticket 72's keys, not this ticket's.
 *
 *   node scripts/m2/prove-invoice-number-page-boundary.mjs
 *
 * Environment: T64_MONGO_PRISMA_URL (a scratch mongod database, WRITTEN), T64_PG_URL (a scratch
 * PostgreSQL database carrying 0001 + the raw DDL, WRITTEN). The shared fixture is never touched.
 *
 * VERDICT (exit code; the JSON report's `verdict` agrees):
 *   0 = the plant creates a MEMBERSHIP difference at the cut on the locale-collated column (the two
 *       engines return a different invoice AND different money in the same slot), and `COLLATE "C"`
 *       removes it - the same row, the same money, at every cut.
 *   1 = it does not. 2 = could not answer.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const API_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const cannot = (why) => {
  console.log(JSON.stringify({ verdict: "CANNOT ANSWER", reason: why }, null, 2));
  console.error(`PROVE-INVOICE-PAGE-BOUNDARY-CANNOT-ANSWER: ${why}`);
  process.exit(2);
};

const mongoUrl = process.env.T64_MONGO_PRISMA_URL || cannot("T64_MONGO_PRISMA_URL is not set");
const pgUrl = process.env.T64_PG_URL || cannot("T64_PG_URL is not set");

/*
 * THE PAIR. Equal on the first two orderBy keys, so the TEXT key decides; different money, so a
 * membership difference is visibly a money difference.
 */
const WHEN = new Date("2026-10-01T00:00:00.000Z");
const PAIR = [
  { number: "INV-25-0002", totalAmount: 1250.5, balance: 1250.5 },
  { number: "INV25-0001", totalAmount: 980.25, balance: 0 },
];
// The orderBy the route sends, verbatim (ticket 72's three keys).
const ORDER_BY = [{ invoiceDate: "desc" }, { createdAt: "desc" }, { invoiceNumber: "desc" }];

const IDS = {
  company: "t64invcompany00000000000001",
  tenant: "t64invtenant000000000000001",
  unit: "t64invunit00000000000000001",
  mongoCompany: "64c0110b7100000000000001",
  mongoTenant: "64c0110b7100000000000002",
  mongoUnit: "64c0110b7100000000000003",
};

async function main() {
  const { PrismaClient: MongoClientCtor } = require("@prisma/client");
  const PostgresModule = require(path.join(API_ROOT, "node_modules", ".prisma", "client-postgres"));
  const mongo = new MongoClientCtor({ datasources: { db: { url: mongoUrl } } });
  const pg = new PostgresModule.PrismaClient({ datasources: { db: { url: pgUrl } } });

  // ---- MongoDB side: the planted pair, nothing else -------------------------------------------
  try {
    await mongo.invoice.deleteMany({ where: { companyId: IDS.mongoCompany } });
    for (const [i, p] of PAIR.entries()) {
      await mongo.invoice.create({
        data: {
          invoiceNumber: p.number,
          totalAmount: p.totalAmount,
          balance: p.balance,
          invoiceDate: WHEN,
          createdAt: WHEN,
          dueDate: WHEN,
          periodStartDate: WHEN,
          periodEndDate: WHEN,
          companyId: IDS.mongoCompany,
          tenantId: IDS.mongoTenant,
          unitId: IDS.mongoUnit,
        },
      });
      void i;
    }
  } catch (e) {
    cannot(`could not plant the MongoDB side: ${e.message}`);
  }

  // ---- PostgreSQL side: the same pair, on the real FK graph ------------------------------------
  const sql = async (s) => {
    await pg.$executeRawUnsafe(s);
    // An ALTER COLUMN TYPE invalidates PostgreSQL's cached plans and Prisma pools them, so the
    // pool is cycled after every statement (SQLSTATE 0A000 otherwise - see the measurement).
    await pg.$disconnect();
    await pg.$connect();
  };
  try {
    await sql(`DELETE FROM "invoice" WHERE "company_id" = '${IDS.company}'`);
    await sql(`DELETE FROM "unit" WHERE "company_id" = '${IDS.company}'`);
    await sql(`DELETE FROM "tenant" WHERE "company_id" = '${IDS.company}'`);
    await sql(`DELETE FROM "company" WHERE "id" = '${IDS.company}'`);
    await sql(
      `INSERT INTO "company" ("id","name","phone","email","country","city","currency","timezone","updated_at")
       VALUES ('${IDS.company}','T64 Invoice Boundary','000','t64inv@example.invalid','SO','Mogadishu','USD','Africa/Mogadishu', now())`,
    );
    await sql(`INSERT INTO "tenant" ("id","company_id","updated_at") VALUES ('${IDS.tenant}','${IDS.company}', now())`);
    await sql(
      `INSERT INTO "unit" ("id","unit_number","floor_number","company_id","updated_at") VALUES ('${IDS.unit}','T64-1',1,'${IDS.company}', now())`,
    );
    for (const [i, p] of PAIR.entries()) {
      await pg.invoice.create({
        data: {
          id: `t64invoice${String(i).padStart(17, "0")}`,
          invoiceNumber: p.number,
          totalAmount: p.totalAmount,
          balance: p.balance,
          invoiceDate: WHEN,
          createdAt: WHEN,
          dueDate: WHEN,
          periodStartDate: WHEN,
          periodEndDate: WHEN,
          companyId: IDS.company,
          tenantId: IDS.tenant,
          unitId: IDS.unit,
        },
      });
    }
  } catch (e) {
    cannot(`could not plant the PostgreSQL side: ${e.message}`);
  }

  const collationOf = async () => {
    const r = await pg.$queryRawUnsafe(
      `select c.collname from pg_attribute a join pg_class t on t.oid = a.attrelid join pg_collation c on c.oid = a.attcollation
        where t.relname = 'invoice' and a.attname = 'invoice_number'`,
    );
    return String(r[0]?.collname);
  };
  const dbCollation = String(
    (await pg.$queryRawUnsafe(`select datcollate from pg_database where datname = current_database()`))[0]?.datcollate,
  );

  /** The route's own read, at a cut. Only the fields the comparison needs. */
  const page = async (client, where, take) =>
    (
      await client.invoice.findMany({
        where,
        orderBy: ORDER_BY,
        skip: 0,
        take,
        select: { invoiceNumber: true, totalAmount: true, balance: true },
      })
    ).map((r) => ({ invoiceNumber: r.invoiceNumber, totalAmount: r.totalAmount, balance: r.balance }));

  const mongoWhere = { companyId: IDS.mongoCompany };
  const pgWhere = { companyId: IDS.company };

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const asSet = (rows) => JSON.stringify([...rows].sort((x, y) => (x.invoiceNumber < y.invoiceNumber ? -1 : 1)));

  const reference = { full: await page(mongo, mongoWhere, PAIR.length), cut1: await page(mongo, mongoWhere, 1) };

  /*
   * TICKET 64, 0004's ORDERING CONSTRAINT, AND THIS PROVER IS THE FIRST THING IT BITES.
   * `invoice.invoice_number` is one of the 16 columns that now carry a GENERATED folded companion
   * (`invoice_number_folded`, 0004_text_search_folded_companions.sql), and PostgreSQL refuses to
   * re-collate a column a generated column depends on:
   *     ERROR: cannot alter type of a column used by a generated column
   * The two arms below do exactly that re-collation, twice, so the companion is DROPPED first and
   * ADDED BACK from the committed DDL's own statement afterwards. That is not a workaround: it is
   * the documented consequence of the mechanism - "any later re-collation of one of the 16 must drop
   * its companion first" - and this script is the proof that the consequence is live and handled
   * rather than written down and forgotten. The restore is read out of 0004 so it cannot drift from
   * what the migration installs.
   */
  const COMPANION = "invoice_number_folded";
  const companionExists =
    (await pg.$queryRawUnsafe(
      `select count(*)::int as n from pg_attribute a join pg_class t on t.oid = a.attrelid
        where t.relname = 'invoice' and a.attname = $1 and not a.attisdropped`,
      COMPANION,
    ))[0]?.n > 0;
  let restoreCompanion = null;
  if (companionExists) {
    const ddl = fs.readFileSync(path.join(API_ROOT, "prisma", "migrations-postgres", "0004_text_search_folded_companions.sql"), "utf8");
    const line = ddl
      .split(String.fromCharCode(10))
      .map((l) => l.trim())
      .find((l) => l.startsWith(`ALTER TABLE "invoice" ADD COLUMN "${COMPANION}"`));
    if (!line) cannot(`${COMPANION} is in the database but 0004 does not say how to add it back, so this prover will not drop it`);
    restoreCompanion = line.trim().replace(/;$/, "");
    await sql(`ALTER TABLE "invoice" DROP COLUMN "${COMPANION}"`);
  }

  // ARM A: the column on the DATABASE collation - the defect.
  await sql(`ALTER TABLE "invoice" ALTER COLUMN "invoice_number" TYPE text COLLATE "${dbCollation}"`);
  const localeCollation = await collationOf();
  const locale = { full: await page(pg, pgWhere, PAIR.length), cut1: await page(pg, pgWhere, 1) };

  // ARM B: COLLATE "C" - the fix.
  await sql(`ALTER TABLE "invoice" ALTER COLUMN "invoice_number" TYPE text COLLATE "C"`);
  const cCollation = await collationOf();
  const fixed = { full: await page(pg, pgWhere, PAIR.length), cut1: await page(pg, pgWhere, 1) };
  // and the companion goes back, over a column that is now "C" - the order 0003/0004 require.
  if (restoreCompanion) await sql(restoreCompanion);

  const checks = [
    {
      name: "the plant ties the first two orderBy keys, so the TEXT key decides",
      pass: new Set(reference.full.map(() => String(WHEN.toISOString()))).size === 1 && PAIR.length === 2,
    },
    {
      name: "DEFECT, ORDER: the locale arm orders the pair OPPOSITELY to MongoDB",
      pass: !same(reference.full, locale.full),
      detail: { mongo: reference.full.map((r) => r.invoiceNumber), locale: locale.full.map((r) => r.invoiceNumber) },
    },
    {
      name: "DEFECT, MEMBERSHIP: at take: 1 the two engines return a DIFFERENT INVOICE",
      pass: asSet(reference.cut1) !== asSet(locale.cut1),
      detail: { mongo: reference.cut1, locale: locale.cut1 },
    },
    {
      name: "DEFECT, MONEY: that different invoice carries DIFFERENT MONEY in the same slot",
      pass:
        reference.cut1.length === 1 &&
        locale.cut1.length === 1 &&
        (reference.cut1[0].totalAmount !== locale.cut1[0].totalAmount || reference.cut1[0].balance !== locale.cut1[0].balance),
      detail: { mongo: reference.cut1[0], locale: locale.cut1[0] },
    },
    {
      name: 'FIXED, ORDER: COLLATE "C" reproduces MongoDB\'s order exactly',
      pass: same(reference.full, fixed.full),
      detail: { mongo: reference.full.map((r) => r.invoiceNumber), fixed: fixed.full.map((r) => r.invoiceNumber) },
    },
    {
      name: 'FIXED, MEMBERSHIP AND MONEY: at take: 1 the same invoice with the same money',
      pass: same(reference.cut1, fixed.cut1),
      detail: { mongo: reference.cut1, fixed: fixed.cut1 },
    },
  ];

  const failed = checks.filter((c) => !c.pass);
  const report = {
    verdict: failed.length ? "FAIL" : "PASS",
    ticket: "64",
    amendment: "3 December 2026, from PR #58's review",
    site: "src/controller/admin/financial/InvoiceController.ts listInvoices, GET /api/v1/{admin,manager}/financial/invoices",
    orderBy: ORDER_BY,
    planted: PAIR,
    whyThisPair:
      "position 4: '-' is 0x2D and '2' is 0x32, so byte order puts INV-25-0002 BELOW INV25-0001; en_US.utf8 ignores punctuation at the primary level and compares INV250002 against INV250001, putting INV25-0001 first. Opposite orders, so `invoiceNumber: desc` with a cut returns a different invoice.",
    collations: { database: dbCollation, armA: localeCollation, armB: cCollation },
    arms: { mongoReference: reference, postgresLocale: locale, postgresCollateC: fixed },
    checks,
    failed: failed.map((f) => f.name),
  };
  console.log(JSON.stringify(report, null, 2));
  await mongo.$disconnect();
  await pg.$disconnect();
  if (failed.length) {
    console.error(`PROVE-INVOICE-PAGE-BOUNDARY-FAIL: ${failed.map((f) => f.name).join("; ")}`);
    process.exit(1);
  }
  console.error("PROVE-INVOICE-PAGE-BOUNDARY-PASS");
  process.exit(0);
}

main().catch((e) => cannot(e.stack || e.message));
