#!/usr/bin/env node
/*
 * TICKET 64, option C, CONDITION (b) OF THE COORDINATOR'S APPROVAL: PROVE THE WRITE REFUSAL, DO NOT
 * DESCRIBE IT.
 *
 * 0004_text_search_folded_companions.sql adds each of the 16 ordered-AND-searched columns a
 * PostgreSQL-GENERATED companion (`<col>_folded`, STORED). That is what makes the mechanism cost
 * zero write paths: the database maintains the column, so no create, no update, no loader and no
 * backfill touches it. The price is that the column is READ-ONLY, and the whole safety of the
 * design rests on that being a HARD DATABASE ERROR rather than a convention somebody remembers.
 *
 * `translation-added-omit.ts` cannot be the guard: a Prisma global `omit` removes a field from
 * RESULTS; it does not strip it from a write, and its own header says so. Nor is stripping it what
 * we WANT - a translator that silently dropped the field from a Phase 2 write payload would turn a
 * loud error into a wrong answer nobody sees. So the guard is PostgreSQL itself, and this script is
 * the demonstration that it holds, in all four shapes a writer could reach it by:
 *
 *   1  raw INSERT naming the column          -> cannot insert a non-DEFAULT value into column ...
 *   2  raw UPDATE setting the column          -> column ... can only be updated to DEFAULT
 *   3  prisma.supplier.create({ nameFolded }) -> the SAME PostgreSQL error, through Prisma
 *   4  prisma.supplier.update({ nameFolded }) -> the SAME PostgreSQL error, through Prisma
 *
 * AND THE CONVERSE, WITHOUT WHICH THE FOUR REFUSALS PROVE NOTHING (a database that refused every
 * statement would pass arms 1-4): a write that does NOT name the column SUCCEEDS, and the companion
 * it did not write holds the fold of the value it did - read back BY PRISMA, which is the other
 * half of "Prisma may SELECT but must never INSERT".
 *
 *   DATABASE_URL_POSTGRES=... node scripts/m2/prove-folded-companion-refuses-writes.mjs [--json=<path>]
 *
 * Exit 0 = every refusal happened with the expected PostgreSQL error AND the converse succeeded;
 * 1 = a write this must refuse was ACCEPTED, or refused for the wrong reason, or the converse
 * failed (both are findings); 2 = the premise could not be established.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(HERE, "..", "..");
const jsonArg = (process.argv.find((a) => a.startsWith("--json=")) || "").slice("--json=".length) || null;

const cannot = (why) => {
  const out = { verdict: "CANNOT ANSWER", ticket: "64", reason: why };
  console.log(JSON.stringify(out, null, 2));
  if (jsonArg) fs.writeFileSync(jsonArg, JSON.stringify(out, null, 2) + "\n");
  console.error(`PROVE-WRITE-REFUSAL-CANNOT-ANSWER: ${why}`);
  process.exit(2);
};

const url = process.env.DATABASE_URL_POSTGRES;
if (!url) cannot("DATABASE_URL_POSTGRES is not set");

const TABLE = "supplier";
const SOURCE = "name";
const COMPANION = "name_folded";
/* The accented pair is the point: these are the values on which `C`'s ASCII-only ctype and MongoDB
 * disagree, so the fold the companion holds is the thing being read back, not an ASCII no-op. */
const PLANTED_NAME = "Ömer Supplies";
const EXPECTED_FOLD = "ömer supplies";
const ATTEMPTED_FOLD = "whatever-the-writer-thinks";

const errorOf = (e) =>
  (e && e.message ? e.message : String(e))
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((l) => /^(ERROR|DETAIL|HINT)|cannot insert|can only be updated|Invalid|invalid/i.test(l))
    .slice(0, 3)
    .join(" | ") || (e && e.message ? e.message.split("\n").filter(Boolean).slice(-2).join(" | ") : String(e));

async function main() {
  let PrismaClient;
  try {
    ({ PrismaClient } = require(path.join(API_ROOT, "node_modules", ".prisma", "client-postgres")));
  } catch (e) {
    cannot(`the PostgreSQL client is not generated: ${e.message}`);
  }
  const db = new PrismaClient({ datasources: { db: { url } } });

  // ---- THE PREMISE: the column is there AND it is STORED-generated. Without this the refusals
  // below could be a missing column, a typo or a broken database rather than the mechanism.
  const premise = await db.$queryRawUnsafe(
    `select a.attgenerated as generated, a.atttypid = 'text'::regtype as is_text, c.collname as collation
       from pg_attribute a join pg_class t on t.oid = a.attrelid
       join pg_namespace n on n.oid = t.relnamespace
       left join pg_collation c on c.oid = a.attcollation
      where n.nspname = current_schema() and t.relname = $1 and a.attname = $2 and not a.attisdropped`,
    TABLE,
    COMPANION,
  );
  if (premise.length !== 1) {
    await db.$disconnect();
    cannot(`${TABLE}.${COMPANION} does not exist in this database: apply 0003 and 0004 first`);
  }
  if (premise[0].generated !== "s") {
    await db.$disconnect();
    cannot(`${TABLE}.${COMPANION} exists but attgenerated is ${JSON.stringify(premise[0].generated)}, not "s": it is not a STORED generated column, so there is no refusal to prove`);
  }

  const companyId = `t64c-wr-${Date.now()}`;
  const okId = `t64c-ok-${Date.now()}`;
  const badId = `t64c-bad-${Date.now()}`;
  try {
    await db.$executeRawUnsafe(
      `insert into "company" ("id","name","phone","email","country","city","currency","timezone","updated_at")
       values ($1,'Write Refusal Co','0','wr@x.invalid','SO','M','USD','Africa/Mogadishu', now())`,
      companyId,
    );
  } catch (e) {
    await db.$disconnect();
    cannot(`the premise row could not be written, so nothing below would mean anything: ${errorOf(e)}`);
  }

  const arms = [];
  const attempt = async (name, statement, how, run, expect) => {
    let accepted = false;
    let error = null;
    try {
      await run();
      accepted = true;
    } catch (e) {
      error = errorOf(e);
    }
    const refusedForTheRightReason = !accepted && expect.test(error ?? "");
    arms.push({
      name,
      statement: how,
      mustBeRefused: true,
      accepted,
      postgresError: error,
      expectedErrorPattern: String(expect),
      pass: refusedForTheRightReason,
      ...(accepted ? { finding: `PostgreSQL ACCEPTED a write to the generated column ${TABLE}.${COMPANION}: the mechanism's only guard is gone` } : {}),
      ...(!accepted && !refusedForTheRightReason ? { finding: "refused, but not for the reason the mechanism relies on" } : {}),
    });
    void statement;
  };

  // ---- 1. a raw INSERT that names the generated column -----------------------------------------
  await attempt(
    "raw INSERT names the generated column",
    null,
    `INSERT INTO "${TABLE}" ("id","${SOURCE}","${COMPANION}","company_id","updated_at") VALUES (..., '${ATTEMPTED_FOLD}', ...)`,
    () =>
      db.$executeRawUnsafe(
        `insert into "${TABLE}" ("id","${SOURCE}","${COMPANION}","company_id","updated_at") values ($1,$2,$3,$4, now())`,
        badId,
        PLANTED_NAME,
        ATTEMPTED_FOLD,
        companyId,
      ),
    /cannot insert a non-DEFAULT value into column/i,
  );

  // ---- the row the UPDATE arms need, written WITHOUT the companion (which is arm 5's converse) --
  let converseError = null;
  try {
    await db.$executeRawUnsafe(
      `insert into "${TABLE}" ("id","${SOURCE}","company_id","updated_at") values ($1,$2,$3, now())`,
      okId,
      PLANTED_NAME,
      companyId,
    );
  } catch (e) {
    converseError = errorOf(e);
  }

  // ---- 2. a raw UPDATE that sets the generated column -------------------------------------------
  await attempt(
    "raw UPDATE sets the generated column",
    null,
    `UPDATE "${TABLE}" SET "${COMPANION}" = '${ATTEMPTED_FOLD}' WHERE "id" = ...`,
    () => db.$executeRawUnsafe(`update "${TABLE}" set "${COMPANION}" = $1 where "id" = $2`, ATTEMPTED_FOLD, okId),
    /can only be updated to DEFAULT/i,
  );

  // ---- 3. and 4. THE SAME TWO, THROUGH PRISMA, which is the claim that matters -------------------
  await attempt(
    "prisma.supplier.create() carrying nameFolded",
    null,
    `prisma.supplier.create({ data: { name: ..., nameFolded: "${ATTEMPTED_FOLD}", ... } })`,
    () =>
      db.supplier.create({
        data: { id: `${badId}-p`, name: PLANTED_NAME, nameFolded: ATTEMPTED_FOLD, company: { connect: { id: companyId } } },
      }),
    /cannot insert a non-DEFAULT value into column|can only be updated to DEFAULT/i,
  );
  await attempt(
    "prisma.supplier.update() carrying nameFolded",
    null,
    `prisma.supplier.update({ where: { id: ... }, data: { nameFolded: "${ATTEMPTED_FOLD}" } })`,
    () => db.supplier.update({ where: { id: okId }, data: { nameFolded: ATTEMPTED_FOLD } }),
    /can only be updated to DEFAULT|cannot insert a non-DEFAULT value into column/i,
  );

  // ---- 5. THE CONVERSE: the write that does NOT name it succeeds, and PRISMA READS THE FOLD ------
  let read = null;
  let readError = null;
  try {
    const row = await db.supplier.findUnique({ where: { id: okId }, select: { name: true, nameFolded: true } });
    read = row;
  } catch (e) {
    readError = errorOf(e);
  }
  const converse = {
    name: "THE CONVERSE: a write that does not name the column is ACCEPTED, and Prisma SELECTs the fold the database computed",
    insertWithoutTheCompanion: converseError === null ? "accepted" : `REFUSED: ${converseError}`,
    prismaRead: read,
    prismaReadError: readError,
    expectedFold: EXPECTED_FOLD,
    pass: converseError === null && readError === null && read !== null && read.name === PLANTED_NAME && read.nameFolded === EXPECTED_FOLD,
  };

  await db.$executeRawUnsafe(`delete from "${TABLE}" where "company_id" = $1`, companyId).catch(() => {});
  await db.$executeRawUnsafe(`delete from "company" where "id" = $1`, companyId).catch(() => {});
  await db.$disconnect();

  const failures = [...arms.filter((a) => !a.pass).map((a) => a.name), ...(converse.pass ? [] : [converse.name])];
  const report = {
    verdict: failures.length === 0 ? "PASS" : "FAIL",
    ticket: "64",
    condition: "(b) prove the write refusal rather than describe it",
    measuredAt: new Date().toISOString(),
    database: (await Promise.resolve(url)).replace(/:[^:@/]*@/, ":***@"),
    column: `${TABLE}.${COMPANION}`,
    columnIsStoredGenerated: true,
    sourceCollation: premise[0].collation,
    refusals: arms,
    converse,
    failures,
  };
  console.log(JSON.stringify(report, null, 2));
  if (jsonArg) fs.writeFileSync(jsonArg, JSON.stringify(report, null, 2) + "\n");
  console.error(
    report.verdict === "PASS"
      ? `PROVE-WRITE-REFUSAL-PASS: ${arms.length} of ${arms.length} writes to ${TABLE}.${COMPANION} were refused by PostgreSQL with the expected error, and the write that did not name it was accepted with the fold computed`
      : `PROVE-WRITE-REFUSAL-FAIL: ${failures.length} arm(s) did not hold: ${failures.join("; ")}`,
  );
  process.exit(report.verdict === "PASS" ? 0 : 1);
}

main().catch((e) => cannot(`the prover itself threw: ${e && e.message}`));
