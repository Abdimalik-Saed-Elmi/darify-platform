/**
 * F3 evidence: the shared money checksum (scripts/p2/write-comparator/money-checksum.ts) over EVERY money table of the
 * golden master's two databases right after both arms ran at the same head - MongoDB (the harness mongod) and
 * PostgreSQL (sukaan_golden_master_pg) - then seen red once: a copy of the PostgreSQL database (f3_checksum_red, made
 * from it as a template) with one cent added to one Invoice, then dropped.
 *
 *   GM_MONGO_PORT=27317 ts-node --transpile-only -r tsconfig-paths/register scripts/p2/write-comparator/f3-checksum-proof.ts <out.json>
 *
 * Verdict: the JSON's `verdict` and the exit code (0 = every table equal on both arms AND the planted cent seen red).
 */
import fs from "fs";
import { MongoClient } from "mongodb";
import { MONEY_CHECKSUM_TABLES, moneyChecksumOfDocuments, moneyChecksumSql } from "./money-checksum";
import { harnessDatabaseUrl } from "../../golden-master/local-mongo";
import { harnessPostgresUrl, postgresModule } from "../../golden-master/local-postgres";

type Pg = { $queryRawUnsafe: (sql: string) => Promise<Array<Record<string, unknown>>>; $executeRawUnsafe: (sql: string) => Promise<number>; $disconnect: () => Promise<void> };

async function pgChecksums(url: string): Promise<Record<string, string>> {
  const { PrismaClient } = postgresModule();
  const c = new PrismaClient({ datasourceUrl: url }) as unknown as Pg;
  try {
    const out: Record<string, string> = {};
    for (const model of Object.keys(MONEY_CHECKSUM_TABLES)) {
      const rows = await c.$queryRawUnsafe(moneyChecksumSql(model));
      out[model] = String(Object.values(rows[0])[0]);
    }
    return out;
  } finally {
    await c.$disconnect();
  }
}

async function main() {
  const outPath = process.argv[2];
  if (!outPath) throw new Error("usage: f3-checksum-proof.ts <out.json>");
  const pgUrl = harnessPostgresUrl();
  const mongoUrl = harnessDatabaseUrl();

  const mc = new MongoClient(mongoUrl);
  const mongo: Record<string, string> = {};
  try {
    await mc.connect();
    const db = mc.db();
    for (const [model, t] of Object.entries(MONEY_CHECKSUM_TABLES)) mongo[model] = moneyChecksumOfDocuments(model, await db.collection(t.collection).find({}).toArray());
  } finally {
    await mc.close();
  }
  const postgres = await pgChecksums(pgUrl);
  const tables = Object.keys(MONEY_CHECKSUM_TABLES).map((model) => ({
    model,
    rows: Number(postgres[model].split(" ")[1]),
    equal: mongo[model] === postgres[model],
    mongo: mongo[model],
    postgres: postgres[model],
  }));

  // Seen red: a template copy of the PostgreSQL database, one Invoice's balance plus one cent, then dropped.
  const { PrismaClient } = postgresModule();
  const adminUrl = new URL(pgUrl);
  adminUrl.pathname = "/postgres";
  const admin = new PrismaClient({ datasourceUrl: adminUrl.toString() }) as unknown as Pg;
  const RED = "f3_checksum_red";
  let red: { planted: string; before: string; after: string; seenRed: boolean };
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${RED}`);
    await admin.$executeRawUnsafe(`CREATE DATABASE ${RED} TEMPLATE sukaan_golden_master_pg`);
    const redUrl = new URL(pgUrl);
    redUrl.pathname = `/${RED}`;
    const c = new PrismaClient({ datasourceUrl: redUrl.toString() }) as unknown as Pg;
    try {
      const before = String(Object.values((await c.$queryRawUnsafe(moneyChecksumSql("Invoice")))[0])[0]);
      const planted = "UPDATE invoice SET balance = balance + 0.01 WHERE id = (SELECT id FROM invoice ORDER BY id LIMIT 1)";
      await c.$executeRawUnsafe(planted);
      const after = String(Object.values((await c.$queryRawUnsafe(moneyChecksumSql("Invoice")))[0])[0]);
      red = { planted, before, after, seenRed: before !== after && before === postgres.Invoice };
    } finally {
      await c.$disconnect();
    }
  } finally {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${RED}`);
    await admin.$disconnect();
  }

  const unequal = tables.filter((t) => !t.equal).map((t) => t.model);
  const verdict = unequal.length === 0 && red.seenRed ? "PASS" : "FAIL";
  const report = { verdict, tables: tables.length, rowsChecked: tables.reduce((a, t) => a + t.rows, 0), unequal, red, perTable: tables };
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(`money checksum proof: ${verdict} (${tables.length} tables, ${report.rowsChecked} rows; unequal: ${unequal.join(", ") || "none"}; planted cent seen red: ${red.seenRed})`);
  process.exit(verdict === "PASS" ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
