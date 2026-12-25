/**
 * Demo Company "Hamar Homes" (ticket 16). NEVER runs automatically and
 * is meant for a local TEST database only.
 *
 * Builds two Buildings, twelve Units, three Owners, nine Tenants and three
 * months of history through the app's own services (src/prisma/demo-company.ts),
 * with the Books Start Date and confirmed Opening Balances, so the books are
 * what real use produces.
 *
 * Guards (src/prisma/demo-seed-guard.ts):
 *   - refuses without --confirm-demo (or DEMO_SEED_CONFIRM=yes, for npm on
 *     Windows, which may not forward `--` arguments);
 *   - refuses a non-local database (anything but localhost / 127.0.0.1 / ::1),
 *     and in particular the production host in server/.env, unless
 *     --allow-remote (or DEMO_SEED_ALLOW_REMOTE=yes) is also given;
 *   - refuses if the demo Company already exists.
 * Nothing connects to a database before the checks pass.
 *
 * Every phone number it writes is DEMO_SEED_PHONE, or a placeholder when that is not set (demoPhone, in the same file).
 *
 * Usage (from server/, with a local MongoDB replica set — Prisma needs one for transactions):
 *   PowerShell:
 *     $env:DATABASE_URL="mongodb://localhost:27017/skyproperty_demo?replicaSet=rs0"
 *     npx prisma db push          # once, creates the collections and indexes on the test DB
 *     npm run db:seed:demo -- --confirm-demo
 *   bash:
 *     export DATABASE_URL="mongodb://localhost:27017/skyproperty_demo?replicaSet=rs0"
 *     npx prisma db push && npm run db:seed:demo -- --confirm-demo
 */
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { decideDemoSeedRun, demoPhone } from "../src/prisma/demo-seed-guard";

const yes = (v: string | undefined) => !!v && ["1", "yes", "true"].includes(v.toLowerCase());

function productionUrl(): string | undefined {
  const file = path.resolve(__dirname, "..", ".env");
  return fs.existsSync(file) ? dotenv.parse(fs.readFileSync(file)).DATABASE_URL : undefined;
}

async function main() {
  // The caller's DATABASE_URL wins; otherwise server/.env's (normally production) is used — and refused.
  dotenv.config({ path: path.resolve(__dirname, "..", ".env") });
  const databaseUrl = process.env.DATABASE_URL;
  const decision = decideDemoSeedRun({
    databaseUrl,
    productionUrl: productionUrl(),
    confirmed: process.argv.includes("--confirm-demo") || yes(process.env.DEMO_SEED_CONFIRM),
    allowRemote: process.argv.includes("--allow-remote") || yes(process.env.DEMO_SEED_ALLOW_REMOTE),
  });
  const database = databaseUrl?.replace(/^[^/]*\/\/[^/]*\/?/, "").split("?")[0] || "(default)";

  console.log("Hamar Homes: demo Company seed");
  console.log(`  Database: ${decision.hosts.join(", ") || "(DATABASE_URL not set)"} / ${database}`);
  console.log("  It will create, through the app's services: the Company, an admin login, 2 manager logins,");
  console.log("  6 Owners, 3 Buildings, 40 Units, 32 Tenants with Leases, 5 staff, 4 Cash & Bank Accounts with Opening Balances,");
  console.log("  the Books Start Date and confirmed Opening Balances, then 3 months of Invoices, Payments,");
  console.log("  Owner Invoices, payouts, Expenses, payroll, Transfers, stock, Shop sales and utilities.");
  console.log(`  Every phone number is ${demoPhone()} (${process.env.DEMO_SEED_PHONE?.trim() ? "DEMO_SEED_PHONE" : "a placeholder; DEMO_SEED_PHONE sets another"}).`);

  if (!decision.ok) {
    console.error(`\nRefused: ${decision.reason}`);
    if (!/confirm-demo/.test(decision.reason)) console.error("Nothing was written.");
    process.exit(1);
  }
  if (decision.isProduction) console.warn("\nWARNING: this is the PRODUCTION host from server/.env (--allow-remote given).");

  // Loaded only now, so nothing touches a database before the checks pass.
  const { default: prisma } = await import("../src/lib/prisma");
  const { seedDemoCompany } = await import("../src/prisma/demo-company");
  try {
    const summary = await seedDemoCompany({ client: prisma, log: (message) => console.log(message) });
    console.log("\nDone.");
    console.log(`  Books Start Date: ${summary.booksStartDate}; history: ${summary.months.join(", ")}`);
    console.log(`  Password for every login: ${summary.password}`);
    console.log(`  Admin:    ${summary.adminEmail}`);
    console.log(`  Managers: ${summary.managerEmails.join(", ")}`);
    console.log(`  Owners:   ${summary.ownerEmails.join(", ")}`);
    console.log(`  Tenants:  ${summary.tenantEmails.join(", ")}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Demo seed failed:", err);
  process.exit(1);
});
