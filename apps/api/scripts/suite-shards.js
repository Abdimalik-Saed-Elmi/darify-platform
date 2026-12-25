#!/usr/bin/env node
/*
 * THE WHOLE-SUITE GATE, SHARDED. Item U, decided by the owner on 21 November 2026: "shard it", and
 * then, once the measurement below came in: "give detached-promises its own shard."
 *
 * THE FILE COUNT IS NOT A CONSTANT AND IS NOT CARRIED IN THIS COMMENT. It is whatever
 * `npx vitest list --filesOnly --json` reports at the ref being run - this script computes it that
 * way at line 160 and never trusts a remembered figure. The header said 314 in three places and
 * the suite holds 316 at main 569ead84; CI's own verdict line reads `316 files run of 316`. Nobody
 * was wrong, the comment simply aged, which is why the number now names its ref or is not written.
 * * WHY THIS SCRIPT EXISTS. `vitest run` over the whole suite (316 files as enumerated at main 569ead84; see the note below) returned, repeatedly, 0 test failures
 * and `success: true` in its JSON reporter while exiting 1. The cause is proved by construction
 * (docs/findings/U-exit-code-disagrees-with-the-reporter.md): an unhandled error during the run sets
 * the process exit code to 1, and the JSON reporter HAS NO FIELD IN WHICH TO SAY SO - its top-level
 * keys are the nine counts, `snapshot`, `startTime`, `success` and `testResults`, and nothing else.
 * The error is always the same one: `[vitest-worker]: Timeout calling "onTaskUpdate"`, raised inside
 * vitest's own worker-to-main RPC channel, whose timeout is a hardcoded `DEFAULT_TIMEOUT = 6e4` in
 * node_modules and is not a configuration option.
 *
 * WHAT THE SHARDING MEASURED, WHICH IS THE WHOLE REASON THE PARTITION IS NOT VITEST'S OWN.
 *
 *   4 shards: shards 1, 2 and 4 exited 0. SHARD 3 exited 1 with a green JSON - the same signature,
 *             in a 132-second run, which is half the 248 seconds of the whole suite. So the fault is
 *             not "how long a run lasts". Per-file assertion time, read out of the four reports:
 *             shard 1 37s, shard 2 31s, shard 4 29s, and SHARD 3 148s OF WHICH ONE FILE IS 108.1s.
 *   8 shards: 7 of 8 exited 0. The one that exited 1 was SHARD 5 - the shard holding that same file.
 *
 * THE FAULT FOLLOWED THE FILE ACROSS TWO DIFFERENT PARTITIONS, not the shard index. That is the
 * attribution. `src/architecture/detached-promises.test.ts` re-scans all 705 source files once per
 * case, ten cases, in a single worker. On a 4-core machine that worker holds a core for about two
 * minutes while the main thread orchestrates the others; when main cannot answer the worker's RPC
 * call inside sixty seconds, the worker raises the timeout - outside any test, so the JSON stays
 * green and only the exit code knows. The file carries `{ timeout: 120_000 }` in its own source, so
 * its cost was never a secret; nothing had ever attributed the exit code to it.
 *
 * IT ALSO EXPLAINS THE REFUTATION THAT BROKE THE PREVIOUS HYPOTHESIS. `--maxWorkers=2` was measured
 * on 21 November and did not help (same error, same frame, 47 seconds slower). Fewer workers does not
 * make one greedy worker less greedy, so the starvation survives. A remedy TO-OWNER.md had
 * recommended for two days was wrong, and this is why.
 *
 * SO THE PARTITION IS COST-AWARE, AND VITEST'S OWN `--shard` IS NOT USED. `--shard=i/n` splits the
 * file list by COUNT. The fault is COST, concentrated in one file, so a count-balanced split keeps
 * putting that file in a bucket with dozens of others - which is exactly what both runs above did.
 * This script asks vitest for the file list and partitions it itself: every file in `OWN_SHARD` gets
 * a run to itself, and the rest are dealt round-robin across `--shards=n` buckets.
 *
 * THE DANGER THIS SCRIPT MUST DEFEND AGAINST, which is worse than the fault it cures: a sharded gate
 * can go green BY RUNNING LESS. A shard whose filter matches nothing passes. That is the same bug as
 * the golden-master test under `scripts/` that matched no glob, ran nowhere and reported nothing (see
 * vitest.config.ts) - "a glob that matched nothing". So the shards are never trusted to cover the
 * suite. The script asks vitest itself what the suite is (`vitest list --filesOnly --json`, under a
 * second, the count `vitest list` reports at the ref being run) and then requires the files the shards REPORT HAVING RUN to equal that set
 * EXACTLY: nothing missing, nothing run twice, nothing run that is not in the suite. A coverage hole
 * fails the gate as loudly as a failing test. Now that the partition is this script's own work rather
 * than vitest's, that check is not a formality - it is the thing that proves the partition.
 *
 * MEASURED, SO THAT NONE OF IT RESTS ON ARGUMENT. `vitest list` IGNORES `--shard`: all four "shards"
 * list every file in the suite. That is a trap - a per-shard expectation cannot be computed from `list` - and it
 * is why coverage is read back from what the shards themselves reported.
 *
 * THE VERDICT IS AVAILABLE BOTH WAYS, as the house rule requires: this script exits 0 or 1, and
 * writes `verdict.json` beside the shard reports. No verdict is read from human output. The default
 * reporter runs alongside the JSON one in every shard precisely because the JSON cannot carry an
 * unhandled error: when the two channels disagree, the named error is on screen to read.
 *
 * ITS OWN PROOF IS `scripts/prove-suite-shards.js`, which plants a failing test and an unhandled
 * rejection and requires this gate to catch both. Run it after touching this file.
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const VITEST = path.join(ROOT, "node_modules", "vitest", "vitest.mjs");

/*
 * FILES THAT GET A RUN TO THEMSELVES. A file earns its place here BY MEASUREMENT, not by suspicion:
 * it dominates its shard's assertion time, and its shard disagrees with its own reporter. The
 * measurement for the one entry below is in the header - 108.1s of its shard's 148s, and the fault
 * following it from shard 3 of 4 to shard 5 of 8. This gate prints the slowest file in every shard on
 * every run, so the evidence for a future entry is produced without anyone going looking for it.
 *
 * Paths are repository-relative with forward slashes. An entry that matches no file in the suite
 * FAILS THE GATE rather than being skipped, because a renamed file must not silently lose its
 * isolation and take the exit code down with it.
 */
const OWN_SHARD = [
  "src/architecture/detached-promises.test.ts",
  // Phase 5: the data import end to end, several minutes on two real databases.
  "scripts/import/load.postgres.test.ts",
];

function flag(name, dflt) {
  const hit = process.argv.slice(2).find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : dflt;
}

const SHARDS = Number(flag("shards", process.env.SUITE_SHARDS || "4"));
const OUT = flag("out", path.join(os.tmpdir(), "suite-shards"));

/* Declared HERE, beside OUT, and not beside the removal below: `fail()` reads it, `fail()` is
 * defined above the removal, and a `const` read before its declaration is a temporal dead zone,
 * not an undefined. No call site reaches `fail()` that early today - every one is below - but the
 * next one added would crash on the line that is meant to report the failure. */
const VERDICT_AT = path.join(OUT, "verdict.json");

/*
 * THE PROVING HATCH, AND WHY IT CAN NEVER PRODUCE A PASS. `--only=<text>` keeps just the test files
 * whose path contains <text>, so `scripts/prove-suite-shards.js` can plant a fault and get a verdict
 * in seconds instead of eight minutes. A hatch that narrows the suite is exactly the
 * green-by-running-less danger this gate exists to refuse, so a run that uses it is FORCED to fail:
 * `pass` is false whatever the shards say, and the reason names the hatch. The proof reads the
 * `broken` field - the per-shard verdict - which stays truthful, and coverage is still checked
 * against the narrowed list, so the coverage logic itself is exercised on every proof run.
 */
const ONLY = flag("only", "");

/*
 * A SUITE THAT SKIPS IS NOT A SUITE THAT PASSED (the owner, 23 November 2026, 16:50 decision 2).
 *
 * Thirty `*.mongo.test.ts` files skipped silently for days and this gate stayed green, because a
 * file whose every test is skipped reports `status: "passed"` to the JSON reporter and exits 0.
 * Measured on one such file alone, rather than assumed:
 *     success: true | total 3 | passed 0 | pending 3 | failed 0 | file status: "passed"
 * BOTH channels of the two-way rule said green about a file that tested nothing. That is the same
 * fault as a plant that never applied: a green meaning "I never tested it" wearing the face of "it
 * held", for the third time this month in a different costume.
 *
 * From here a wholly skipped file is a FAULT, named. The only way to skip the mongo suites is to
 * DECLARE it with --no-mongo (or SUITE_NO_MONGO=1), and a declared run can never be mistaken for a
 * full one: `noMongo: true` goes in verdict.json, every skipped file is listed there by name, and
 * the pass line says in words that it was not the whole suite. A declaration is not a hatch - it
 * cannot excuse a NON-mongo file that skips, which stays a fault whatever is declared.
 */
const NO_MONGO =
  process.argv.slice(2).includes("--no-mongo") || !!process.env.SUITE_NO_MONGO;

const norm = (p) => String(p).split("\\").join("/");
const PREFIX = `${norm(ROOT)}/`;
const rel = (f) =>
  norm(f).startsWith(PREFIX) ? norm(f).slice(PREFIX.length) : norm(f);

/* Suffix match, not a regex: an unescaped dot in a pattern matches any character, and a gate that
 * decides which refusals are excused must not be the place that guess goes wrong. */
const IS_MONGO_SUITE = (f) => norm(f).endsWith(".mongo.test.ts");

/*
 * THE REAL-POSTGRES SUITES, DECLARED THE SAME WAY - AND HELD TIGHTER (issue #111, 6 December 2026).
 *
 * Ticket 94 (PR #98) added `ledger-totals.postgres.test.ts`, which skips its four tests unless
 * LEDGER_TOTALS_PG_URL names a scratch PostgreSQL. With the variable unset this gate refused it as
 * "not a mongo suite, so no declaration can excuse it" - correctly by the rule, and it left main red
 * for everyone without a scratch PostgreSQL. The answer is not to loosen "RAN NOTHING"; it is the
 * mongo answer, a declaration: --no-postgres (or SUITE_NO_POSTGRES=1).
 *
 * TIGHTER THAN THE MONGO DECLARATION IN TWO WAYS, because each suite's switch is ONE variable this
 * gate can read:
 *   1. A real-Postgres suite is excused only if it is REGISTERED below with the variable that gates
 *      it. A `*.postgres.test.ts` that is not registered is never excused, declared or not - so a new
 *      one cannot ride in on an old declaration without saying what switches it.
 *   2. The declaration excuses a skip ONLY WHILE THAT VARIABLE IS UNSET. Where the URL is set (CI's
 *      gate job sets it), a skip means the suite was given a database and still tested nothing, and
 *      that fails whatever is declared.
 * Every registered entry must name a file in the suite (the OWN_SHARD rule): a renamed suite must not
 * silently drop out of the register.
 */
const IS_POSTGRES_SUITE = (f) => norm(f).endsWith(".postgres.test.ts");
const POSTGRES_SUITES = {
  // Phase 5: the data import, end to end. It makes and drops its own databases (p202_import_*) beside this one, and
  // reads TIER2_INDEX_TEST_URL for its MongoDB.
  "scripts/import/load.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  "src/services/books/ledger-totals.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The install: the database step (its own databases, p202_install_*), and the first platform administrator (its own schema).
  "scripts/install/install-database.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  "src/prisma/create-platform-admin.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // #146: the unit-type rulings on real rows. The same scratch database as ticket 94 (CI's gate job sets the
  // variable); the file makes and drops its own schema in it.
  "src/business/core/unit-type/unit-type-rulings.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // #155: the unit rulings and the unit-type race (row locks) on real rows. Same scratch database; its own schema.
  "src/business/core/unit/unit-rulings.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // #190: the supplier-utility re-post RUNS on PostgreSQL (it was silently skipped). Same scratch database; its own schema.
  "src/services/books/repost-guard.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // F2 (owner ruling 2): two money transactions colliding on PostgreSQL, forced through the real runner and routes.
  // Same scratch database; each file makes and drops its own schema (src/test-support/pg-race.ts).
  "src/services/financial/money-concurrency.race.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  "src/controller/admin/financial/payment-invoice.race.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  "src/business/pm/building-attachment.concurrent.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  "src/business/sales/building-attachment.concurrent.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  "src/controller/utility/cancel-bill.race.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // #203 (Fable on #206): a tenant's portal login and a tenant document, written through the real client on PostgreSQL.
  // Same scratch database; its own schema.
  "src/business/pm/tenants/infrastructure/tenant-login-and-upload.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // #214 (P2-17): a staff member's login, written and answered through the real client on PostgreSQL: the answer names
  // only the selected fields, never the hash. Same scratch database; its own schema.
  "src/business/hr/people/infrastructure/prisma-people.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // #221 (P2-18): the settings writes the write comparator cannot compare (a random IV or secret), through the real client
  // on PostgreSQL, with the providers faked. Same scratch database; its own schema.
  "src/platform/company-settings/infrastructure/prisma-company-settings.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // #233 (P2-19): company settings B and the utility portal's settings, the same way: the writes the comparator cannot compare.
  "src/business/utility/portal-settings/infrastructure/prisma-portal-settings.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  "src/services/utility/utility-bill-reminder.race.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // P3 F1: the six money guards of migration 0005 and the Finding D recognisers on real rows. Same scratch
  // database; its own schema.
  "src/lib/pg-money-guards.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // #223: two requests both the first to need a Ledger Account, the books settings or a letting guard. Same scratch
  // database; its own schema.
  "src/services/books/books-first-use.race.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  "src/services/books/same-source-posting.race.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // #205 (P3 M01): every Cash & Bank money 2xx and two Transfers into one Account at once. Same scratch database; its own schema.
  "src/business/books/cash-and-bank/cash-and-bank.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // #222 (P3 M02): cancel, DELETE, numbering and a reminder on real rows, with their races. Same scratch database; its own schema.
  "src/business/pm/invoices/invoices.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // Overlapping-request hardening: two requests on one Invoice, one rent period, one Utility Charge or one Expense, and migration
  // 0006 against the clash rule. Same scratch database; each its own schema.
  "src/controller/admin/financial/invoice-overlap.race.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  "src/services/financial/rent-period-guard.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  "src/controller/admin/expense/expense-overlap.race.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // An Expense larger than its account holds (owner ruling, 21 Dec 2026): cash refuses, the rest warn, two at once. Likewise.
  "src/controller/admin/expense/expense-over-balance.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // An Invoice total is stored in cents, and a full payment of it leaves the Invoice PAID. Same scratch database; its own schema.
  "src/controller/admin/financial/invoice-total-cents.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // A Payment with more than two decimals is refused on every payment route, and a balance with a float tail reads
  // as settled (WaafiPay, the overdue job, the tenant portal, the bulk run). Same scratch database; its own schema.
  "src/controller/admin/financial/payment-cents.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // Every other route where a typed amount moves money refuses more than two decimals, and nothing is written
  // (Owner Invoices, top-ups and payouts, Transfers, Suppliers, Expenses, the books, payroll, utility, the Shop).
  // Same scratch database; its own schema.
  "src/controller/admin/financial/money-cents.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // WaafiPay charges and refunds once (migration 0008), against a stand-in on 127.0.0.1. Same scratch database; its own schema.
  "src/services/financial/waafi-once.race.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // #204 (P3 M25): the platform catalogue's money 2xx and the owner's rulings 6, 6 by analogy (FK) and 8 on real
  // rows. Same scratch database; its own schema.
  "src/platform/billing/catalogue/platform-catalogue.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // #207 (P3 M05): the ownership writes' money 2xx, and two changes of Owner racing on one Unit
  // (one_active_mandate_per_unit). Same scratch database; each its own schema.
  "src/business/core/ownership-writes/ownership-writes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  "src/services/ownership-creation.race.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // #210: the handover moves the Management Mandate and no money. Same scratch database; its own schema.
  "src/business/core/ownership-writes/unit-handover.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The save routes of leases, rent schedules, reservations and owner logins still on Express, by real requests
  // through the whole app. Same scratch database; its own schema.
  "src/business/pm/save-routes/lease-save-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // Lease discount checks: what the two lease saves and migrations 0002 and 0007 take and refuse. Same scratch database; its own schema.
  "src/business/pm/save-routes/lease-discount.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The save routes that take, split, cancel or refund a payment, and the payment settings and callbacks. Likewise.
  "src/business/pm/save-routes/payment-save-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The save routes of expenses and their categories, invoices, owner invoices and the books. Likewise.
  "src/business/pm/save-routes/expense-save-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // Lease discounts lower the invoiced rent: every run that bills or schedules rent, and by real requests. Likewise.
  "src/services/financial/lease-discount-billing.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  "src/business/pm/save-routes/lease-discount-billing.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // Rent schedules and the invoicing runs agree: regenerate, Invoices that name no Lease, the deposit, the alarm. Likewise.
  "src/services/financial/rent-schedule-runs.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The save routes of owners, their money and a building's period in Property Management. Likewise.
  "src/business/pm/save-routes/owner-save-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The save routes of payroll: allowances, deductions, salary structures, advances and payrolls. Likewise.
  "src/business/pm/save-routes/payroll-save-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The save routes of utilities: meter readings on Invoices, Service Providers and their logins, Bulk Bills, and the
  // service provider portal's bills. Likewise.
  "src/business/pm/save-routes/utility-save-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The saves that read an Association's rows not ended yet, and the close of a sale. Likewise.
  "src/business/pm/save-routes/assoc-title-save-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The save routes and the reads of Association Management: associations, quotas, budgets, levies, payments and reconciliations. Likewise.
  "src/business/pm/save-routes/assoc-save-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The save routes of the shop and stock: Supplies, Shop Products, Shop sales, and Supplier Bills and payouts. Likewise.
  "src/business/pm/save-routes/shop-save-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The save routes of sign-in, users and messages: signing in and out, invitations, the Company's and the platform's
  // logins, module access, alarms, the automation run, messages and the platform's e-mail, SMS and WhatsApp. Likewise.
  "src/business/pm/save-routes/auth-users-save-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The save routes of the platform and settings: the Company's profile and lease terms, platform staff's Companies, plans,
  // memberships, Module switches, e-mail templates and system settings, an audit row hidden, and a login's own password. Likewise.
  "src/business/pm/save-routes/platform-save-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The reports of the administrator and of the platform, and the dashboards: reads only, each compared with Express's recorded answer. Likewise.
  "src/business/pm/save-routes/report-read-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The Tenant's portal: its reads, each Tenant's own and nobody else's. Likewise.
  "src/business/pm/save-routes/tenant-portal-read-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The Owner's portal: its reads, each Owner's own and nobody else's. Likewise.
  "src/business/pm/save-routes/owner-portal-read-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // ADR-060, lane 5: the messages a Company sent, the communication monitor and the platform's inbox, asked on Express and on NestJS.
  "src/business/pm/save-routes/messaging-read-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // What a manager reads is of the Buildings he manages: asked as two managers of one Company and as its administrator.
  "src/business/pm/save-routes/manager-buildings-reads.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The messages of a Module that is switched off are left out of the communication monitor, the alerts, the admin dashboard's SMS
  // block, a manager's communication summary, the SMS messages, batches and analytics, and four SMS reports.
  "src/business/pm/save-routes/hidden-module-messages.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The whole answer of every route of sign-in and of a login's own password, headers and cookies too, and their limits. Likewise.
  "src/business/pm/save-routes/sign-in-answers.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
  // The save routes and the reads of Real Estate sales: a Building in sales, listings, deals and double-sale holds. Likewise.
  "src/business/sales/save-routes/sales-save-routes.postgres.test.ts": "LEDGER_TOTALS_PG_URL",
};
const NO_POSTGRES =
  process.argv.slice(2).includes("--no-postgres") ||
  !!process.env.SUITE_NO_POSTGRES;

/*
 * `fail()` MUST NOT CLOBBER THE DETAILED VERDICT, and in the first draft it did - found by this
 * gate's own first proof run on 21 November 2026. The thin { pass: false, reason } object landed on
 * top of the full report, so the machine-readable channel lost its per-shard rows and its list of
 * uncovered files at precisely the moment a reader needs them. A gate whose JSON goes vaguer when it
 * fails is the same fault as a verdict read from human output, one layer in.
 */
let detailWritten = false;

function fail(why) {
  console.error(`\nSUITE SHARDS: FAILED - ${why}`);
  const at = VERDICT_AT;
  try {
    const base = detailWritten ? JSON.parse(fs.readFileSync(at, "utf8")) : {};
    fs.writeFileSync(
      at,
      JSON.stringify({ ...base, pass: false, reason: why }, null, 2),
    );
  } catch {
    /* the exit code is the verdict that always survives */
  }
  process.exit(1);
}

/* ---- 1. what the whole suite is, according to vitest and not according to this script ---- */
function wholeSuite() {
  const r = spawnSync(
    process.execPath,
    [VITEST, "list", "--filesOnly", "--json"],
    {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  if (r.status !== 0)
    fail(`could not list the suite (vitest list exited ${r.status})`);
  const text = String(r.stdout || "");
  const at = text.indexOf("[");
  if (at < 0) fail("vitest list printed no JSON array");
  let parsed = [];
  try {
    parsed = JSON.parse(text.slice(at));
  } catch (e) {
    fail(`vitest list printed unparseable JSON: ${e.message}`);
  }
  let files = parsed.map((x) => norm(x.file || x));
  if (!files.length)
    fail(
      "vitest list found no test files at all - a glob that matched nothing",
    );
  if (ONLY) files = files.filter((f) => f.includes(ONLY));
  if (!files.length) fail(`--only=${ONLY} matched no test file`);
  return files.sort();
}

/*
 * ---- 2. the partition: own-shard files first, then the rest dealt round-robin ----
 *
 * Round-robin rather than contiguous chunks, because the list is sorted by path and contiguous chunks
 * would gather a whole directory - and so a whole family of similarly expensive tests - into one
 * bucket. Dealing them out spreads cost without needing a cost model.
 *
 * Each file is handed to vitest as a positional filter, and vitest turns a filter into a regular
 * expression. A path holding a regex metacharacter would either throw or match something else, so
 * rather than quietly escaping it the gate refuses to run and names the file. Anything that slipped
 * through regardless would still be caught downstream by the coverage check.
 */
function partition(expected) {
  const unsafe = expected.filter((f) => !/^[A-Za-z0-9/._-]+$/.test(rel(f)));
  if (unsafe.length) {
    fail(
      `these test file paths cannot be used as vitest filters unescaped: ${unsafe.map(rel).join(", ")}`,
    );
  }

  if (!ONLY) {
    const missed = OWN_SHARD.filter(
      (want) => !expected.some((f) => rel(f) === want),
    );
    if (missed.length) {
      fail(
        `OWN_SHARD names ${missed.join(", ")}, which is not in the suite any more. A renamed file ` +
          "must not silently lose its own shard - update OWN_SHARD in this script.",
      );
    }
    const unregistered = Object.keys(POSTGRES_SUITES).filter(
      (want) => !expected.some((f) => rel(f) === want),
    );
    if (unregistered.length) {
      fail(
        `POSTGRES_SUITES names ${unregistered.join(", ")}, which is not in the suite any more. A ` +
          "renamed real-Postgres suite must not silently leave the register - update POSTGRES_SUITES.",
      );
    }
  }

  const own = [];
  const rest = [];
  for (const f of expected) (OWN_SHARD.includes(rel(f)) ? own : rest).push(f);

  const shards = own.map((f) => ({
    label: `own  ${rel(f)}`,
    slug: `own-${rel(f).replace(/[^A-Za-z0-9]+/g, "-")}`,
    files: [f],
  }));
  const buckets = Array.from({ length: SHARDS }, () => []);
  rest.forEach((f, i) => buckets[i % SHARDS].push(f));
  buckets.forEach((files, i) => {
    if (files.length)
      shards.push({
        label: `rest ${i + 1}/${SHARDS}`,
        slug: `rest-${i + 1}-of-${SHARDS}`,
        files,
      });
  });
  return shards;
}

/* ---- 3. run one shard, with both reporters ---- */
function runShard(shard, n, of) {
  const json = path.join(OUT, `shard-${shard.slug}.json`);
  if (fs.existsSync(json)) fs.unlinkSync(json);
  console.log(
    `\n=== shard ${n} of ${of}: ${shard.label}  (${shard.files.length} files) ===============`,
  );
  const began = Date.now();
  const r = spawnSync(
    process.execPath,
    [
      VITEST,
      "run",
      ...shard.files.map(rel),
      "--reporter=default",
      "--reporter=json",
      `--outputFile.json=${norm(json)}`,
    ],
    { cwd: ROOT, stdio: "inherit" },
  );
  const ms = Date.now() - began;
  const out = {
    shard: n,
    label: shard.label,
    asked: shard.files.length,
    exit: r.status,
    ms,
    json: norm(json),
  };
  if (!fs.existsSync(json)) {
    out.reason = "the shard wrote no JSON report";
    return out;
  }
  let j;
  try {
    j = JSON.parse(fs.readFileSync(json, "utf8"));
  } catch (e) {
    out.reason = `the shard JSON will not parse: ${e.message}`;
    return out;
  }
  out.success = j.success;
  out.totalTests = j.numTotalTests;
  out.failedTests = j.numFailedTests;
  out.failedSuites = j.numFailedTestSuites;
  out.pendingTests = j.numPendingTests;
  out.files = (j.testResults || []).map((t) => norm(t.name));

  /* The cost evidence for the next OWN_SHARD entry, produced without anyone going looking for it. */
  const costs = (j.testResults || []).map((t) => ({
    file: rel(t.name),
    ms: Math.round(
      (t.assertionResults || []).reduce((a, x) => a + (x.duration || 0), 0),
    ),
  }));
  costs.sort((a, b) => b.ms - a.ms);
  out.assertionMs = costs.reduce((a, c) => a + c.ms, 0);
  out.slowest = costs.slice(0, 3);

  /*
   * WHAT EACH FILE ACTUALLY RAN. Counted from the per-assertion status rather than from the shard's
   * `numPendingTests`, because a shard total cannot say WHICH file was hollow and the refusal has to
   * name it. "skipped" is what this reporter writes on the assertion while the top-level count calls
   * the same thing "pending"; both spellings are counted, so a reporter that changes its word cannot
   * quietly turn a skip into a run.
   */
  const RAN = new Set(["passed", "failed"]);
  const SKIPPED = new Set(["skipped", "pending", "todo"]);
  out.hollow = [];
  out.partial = [];
  for (const t of j.testResults || []) {
    const a = t.assertionResults || [];
    const ran = a.filter((x) => RAN.has(x.status)).length;
    const skipped = a.filter((x) => SKIPPED.has(x.status)).length;
    if (ran === 0 && (skipped > 0 || a.length === 0)) {
      const urlVar = POSTGRES_SUITES[rel(t.name)] || null;
      out.hollow.push({
        file: rel(t.name),
        skipped,
        mongo: IS_MONGO_SUITE(t.name),
        postgres: IS_POSTGRES_SUITE(t.name),
        urlVar,
        urlSet: urlVar ? !!process.env[urlVar] : undefined,
      });
    }
    else if (skipped > 0)
      out.partial.push({ file: rel(t.name), ran, skipped });
  }
  return out;
}

fs.mkdirSync(OUT, { recursive: true });

/*
 * THE STALE VERDICT, and it is the owner's finding of 25 November 2026 05:10:
 *
 *   "`verdict.json` is deleted at the start of every run. A crash leaving the previous run's
 *    verdict standing means the gate can answer `pass: true` about a run that never happened - and
 *    Lane 1's whole claim is *every gate gives the same verdict*."
 *
 * `OUT` defaults to a directory in the system temp that SURVIVES between runs, and the verdict was
 * only ever written at the END of a run (and by `fail()`). So every path that died before either -
 * a crash, a kill, a machine that slept, Ctrl-C - left the PREVIOUS run's file in place, with its
 * own `pass`, its own counts and its own wall time, and nothing in it saying which run it was
 * about. A reader that found a verdict had no way to tell it from a verdict that was never
 * produced.
 *
 * So it goes here: after the directory exists, and BEFORE the first thing that can fail (the
 * `--shards` validation and the vitest check are both below). After this line, "no verdict file"
 * means "this run did not reach a verdict", which is the fact a gate actually needs.
 *
 * And if it cannot be removed, that is not a thing to continue past - the file would be read as
 * this run's answer. It is overwritten with a refusal instead, because a gate that cannot answer
 * must say so and fail.
 */
try {
  fs.rmSync(VERDICT_AT, { force: true });
} catch {
  /* fall through to the existence check below, which is the thing that actually matters */
}
if (fs.existsSync(VERDICT_AT)) {
  try {
    fs.writeFileSync(
      VERDICT_AT,
      JSON.stringify(
        {
          pass: false,
          reason:
            `the previous run's verdict.json could not be removed from ${norm(OUT)}, so this run ` +
            "cannot own the verdict at that path. Nothing was tested.",
        },
        null,
        2,
      ),
    );
  } catch {
    /* the exit code is the verdict that always survives */
  }
  console.error(
    `
SUITE SHARDS: FAILED - could not clear the previous verdict at ${norm(VERDICT_AT)}.`,
  );
  process.exit(1);
}

if (!Number.isInteger(SHARDS) || SHARDS < 1)
  fail(`--shards must be a positive whole number, got ${SHARDS}`);
if (!fs.existsSync(VITEST)) fail(`vitest is not installed at ${VITEST}`);

const expected = wholeSuite();
const plan = partition(expected);
console.log(
  `SUITE SHARDS: ${expected.length} test files in ${plan.length} shards, run one at a time ` +
    `(${plan.length - SHARDS} on their own by measurement, the rest dealt across ${SHARDS}).`,
);
console.log(`Reports in ${norm(OUT)}`);
if (ONLY) {
  console.log(
    `--only=${ONLY} IS THE PROVING HATCH: this run is forced to fail whatever the shards say, ` +
      "because a narrowed suite must never read as a pass. The broken field of verdict.json carries " +
      "the per-shard verdict.",
  );
}

const runs = plan.map((s, i) => runShard(s, i + 1, plan.length));

/* ---- 4. the two-way rule, per shard ---- */
const broken = [];
for (const r of runs) {
  const faults = [];
  if (r.reason) faults.push(r.reason);
  if (r.exit !== 0) faults.push(`exit ${r.exit}`);
  if (r.success === false) faults.push("the JSON reporter says success: false");
  if (r.failedTests > 0) faults.push(`${r.failedTests} failed tests`);
  if (r.failedSuites > 0) faults.push(`${r.failedSuites} failed suites`);
  if ((r.files || []).length !== r.asked)
    faults.push(`asked for ${r.asked} files and ran ${(r.files || []).length}`);
  /*
   * A hollow file is a fault. A mongo one is forgiven ONLY by the declaration, and even then it is
   * recorded rather than forgotten. A non-mongo one is never forgiven: nothing in this suite skips a
   * whole file on purpose, so if one starts, this gate should be what says so.
   *
   * THE MESSAGE DOES NOT NAME AN ENVIRONMENT VARIABLE, and the first version of it did - wrongly.
   * It said "TIER2_INDEX_TEST_URL is set but did not match 127.0.0.1", which was true of 26 of the
   * 30 mongo suites and false of the other four: `src/business/assoc/*` three use ASSOC_MONGO_TEST_URL
   * (and want a URL carrying a `<name>_test?` database), and `src/business/sales/double-sale` uses
   * TITLE_TEST_URL. So the gate confidently blamed a variable that was not the one at fault. A gate
   * that guesses the cause is worse than one that reports only what it measured, because the guess
   * is what gets acted on - it points at the file's own header instead, which is where the truth is.
   */
  for (const h of r.hollow || []) {
    if (h.mongo && NO_MONGO) continue;
    if (h.postgres) {
      if (NO_POSTGRES && h.urlVar && !h.urlSet) continue;
      faults.push(
        !h.urlVar
          ? `${h.file} RAN NOTHING - ${h.skipped} test(s) skipped. It is a real-Postgres suite that is ` +
              "not registered in POSTGRES_SUITES with the variable that switches it, so no declaration " +
              "can excuse it"
          : h.urlSet
            ? `${h.file} RAN NOTHING - ${h.skipped} test(s) skipped although ${h.urlVar} IS SET. A ` +
              "suite given its database that still tests nothing is a fault no declaration excuses"
            : `${h.file} RAN NOTHING - ${h.skipped} test(s) skipped, because ${h.urlVar} is unset. A ` +
              "suite that skips is not a suite that passed; set it to a scratch PostgreSQL, or " +
              "declare --no-postgres to run without it",
      );
      continue;
    }
    faults.push(
      h.mongo
        ? `${h.file} RAN NOTHING - ${h.skipped} test(s) skipped. Its own env switch did not match; ` +
          "the switch and the URL shape it wants are named in the file's header comment, and they " +
          "are NOT the same for every mongo suite. A suite that skips is not a suite that passed; " +
          "declare --no-mongo to run without it"
        : `${h.file} RAN NOTHING - ${h.skipped} test(s) skipped, and it is not a mongo suite, so no ` +
          "declaration can excuse it",
    );
  }
  if (faults.length) broken.push(`${r.label}: ${faults.join("; ")}`);
}

/* ---- 5. coverage: the shards together must be the suite, exactly ---- */
const ran = [];
for (const r of runs) for (const f of r.files || []) ran.push(f);
const seen = new Set(ran);
const missing = expected.filter((f) => !seen.has(f));
const twice = ran.filter((f, i) => ran.indexOf(f) !== i);
const stranger = [...seen].filter((f) => !expected.includes(f));

/* ---- 6. the report, and a verdict in both channels ---- */
console.log(
  `\n${"=".repeat(96)}\nSUITE SHARDS - ${plan.length} shards\n${"=".repeat(96)}`,
);
console.log(
  "exit  JSON      files  tests  failed  skipped   duration  assert   shard",
);
for (const r of runs) {
  console.log(
    `${String(r.exit).padStart(4)}` +
      `${String(r.success).padStart(10)}` +
      `${String((r.files || []).length).padStart(7)}` +
      `${String(r.totalTests ?? "-").padStart(7)}` +
      `${String(r.failedTests ?? "-").padStart(8)}` +
      `${String(r.pendingTests ?? "-").padStart(9)}` +
      `${((r.ms / 1000).toFixed(1) + "s").padStart(11)}` +
      `${(((r.assertionMs || 0) / 1000).toFixed(0) + "s").padStart(8)}   ` +
      r.label,
  );
  const top = (r.slowest || [])[0];
  if (top && top.ms > 20_000 && r.asked > 1) {
    console.log(
      `${" ".repeat(10)}slowest file here: ${(top.ms / 1000).toFixed(1)}s  ${top.file}`,
    );
    console.log(
      `${" ".repeat(10)}^ a candidate for OWN_SHARD if this shard ever disagrees with its own reporter`,
    );
  }
}
const wall = runs.reduce((a, r) => a + r.ms, 0);
const tests = runs.reduce((a, r) => a + (r.totalTests || 0), 0);
console.log(
  `TOTAL: ${ran.length} files run of ${expected.length} in the suite, ${tests} tests, ${(wall / 1000).toFixed(1)}s`,
);

const coverage = [];
if (missing.length)
  coverage.push(`${missing.length} test files in the suite ran in NO shard`);
if (twice.length)
  coverage.push(`${twice.length} test files ran in more than one shard`);
if (stranger.length)
  coverage.push(`${stranger.length} files ran that the suite does not contain`);
for (const f of missing.slice(0, 10))
  console.error(`  RAN NOWHERE:  ${rel(f)}`);
for (const f of twice.slice(0, 10)) console.error(`  RAN TWICE:    ${rel(f)}`);
for (const f of stranger.slice(0, 10))
  console.error(`  NOT IN SUITE: ${rel(f)}`);

/*
 * THE DECLARED SKIPS, LISTED BY NAME. A --no-mongo run may skip mongo suites and may NOT look like a
 * full one, so what it did not test is written into the verdict rather than left to the reader's
 * memory of which flag somebody passed.
 */
const hollowAll = [];
for (const r of runs) for (const h of r.hollow || []) hollowAll.push(h);
const declaredSkips = hollowAll
  .filter((h) => h.mongo)
  .map((h) => h.file)
  .sort();
const declaredPostgresSkips = hollowAll
  .filter((h) => h.postgres && NO_POSTGRES && h.urlVar && !h.urlSet)
  .map((h) => h.file)
  .sort();
const partialAll = [];
for (const r of runs) for (const q of r.partial || []) partialAll.push(q);
if (NO_POSTGRES) {
  console.log(
    "\nDECLARED: --no-postgres. " +
      `${declaredPostgresSkips.length} registered real-Postgres suite(s) ran nothing with their URL ` +
      "unset and are excused by the declaration. verdict.json records it as noPostgres: true.",
  );
  for (const f of declaredPostgresSkips) console.log(`  NOT TESTED:   ${f}`);
}
if (NO_MONGO) {
  console.log(
    "\nDECLARED: --no-mongo. " +
      `${declaredSkips.length} mongo suite(s) ran nothing and are excused by the declaration. ` +
      "THIS IS NOT THE WHOLE SUITE, and verdict.json records it as noMongo: true.",
  );
  for (const f of declaredSkips.slice(0, 40)) console.log(`  NOT TESTED:   ${f}`);
} else if (declaredSkips.length) {
  console.error(
    `\n${declaredSkips.length} mongo suite(s) RAN NOTHING and this run did not declare --no-mongo.`,
  );
}
for (const q of partialAll.slice(0, 10))
  console.log(`  partly skipped: ${q.file} - ${q.ran} ran, ${q.skipped} skipped`);

const pass = !broken.length && !coverage.length && !ONLY;
fs.writeFileSync(
  VERDICT_AT,
  JSON.stringify(
    {
      pass,
      only: ONLY || undefined,
      /* A green from a declared no-mongo run must never read as a green from the whole suite. */
      noMongo: NO_MONGO,
      noPostgres: NO_POSTGRES,
      wholeSuiteTested: pass && !NO_MONGO && !declaredPostgresSkips.length,
      declaredSkips,
      declaredPostgresSkips,
      hollowFiles: hollowAll,
      partlySkipped: partialAll,
      ownShard: OWN_SHARD,
      shards: plan.length,
      restBuckets: SHARDS,
      expectedFiles: expected.length,
      ranFiles: ran.length,
      totalTests: tests,
      wallMs: wall,
      shardResults: runs.map(({ files, ...keep }) => ({
        ...keep,
        fileCount: (files || []).length,
      })),
      missing: missing.map(rel),
      duplicated: twice.map(rel),
      notInSuite: stranger.map(rel),
      broken,
    },
    null,
    2,
  ),
);
detailWritten = true;

if (ONLY)
  fail(
    `--only=${ONLY} was used: a narrowed suite is never a pass. Shard verdicts: ${JSON.stringify(broken)}`,
  );
if (!pass) {
  for (const b of broken) console.error(`  ${b}`);
  fail([...broken, ...coverage].join(" | "));
}
if (declaredPostgresSkips.length)
  console.log(
    `\nSUITE SHARDS: ${declaredPostgresSkips.length} declared real-Postgres suite(s) ran nothing ` +
      "(--no-postgres, URL unset): THIS IS NOT THE WHOLE SUITE either.",
  );
console.log(
  NO_MONGO
    ? "\nSUITE SHARDS: PASS, BUT NOT THE WHOLE SUITE - every shard green in both channels and " +
        `every file present, BUT ${declaredSkips.length} declared mongo suite(s) ran nothing. This ` +
        "is the no-mongo run; it does not clear what those suites exist to prove."
    : declaredPostgresSkips.length
      ? "\nSUITE SHARDS: PASS, BUT NOT THE WHOLE SUITE - every shard green in both channels and " +
        `every file present, BUT ${declaredPostgresSkips.length} declared real-Postgres suite(s) ran ` +
        "nothing. This is the no-postgres run; it does not clear what those suites exist to prove."
      : "\nSUITE SHARDS: PASS - every shard green in both channels, every file ran something, and " +
        "together they are the whole suite.",
);
