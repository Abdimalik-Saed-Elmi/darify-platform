/*
 * THE SWITCH IN src/lib/prisma.ts DID NOT MOVE THE MEASURING INSTRUMENT — proved, not asserted.
 *
 * The owner's standing rule is "never move the measuring instrument and the thing measured in the
 * same change". src/lib/prisma.ts now chooses between two generated clients, and EVERY oracle gate,
 * the 3,361-test baseline and the golden master import that file. So the claim that needs proving
 * is not "the Postgres client works" but "WITH SUKAAN_DB UNSET, NOTHING ABOUT THE OLD PATH CHANGED".
 *
 * Three things are checked, each in its own child process because the client is a module singleton:
 *
 *   1. SUKAAN_DB unset        -> the live connection answers MongoDB, and the Postgres client module
 *                                is NOT in require.cache. Not loaded, not constructed, not reachable.
 *   2. SUKAAN_DB=postgres     -> the live connection answers PostgreSQL. The variable is the request;
 *                                the connection is the answer.
 *   3. SUKAAN_DB=nonsense     -> treated as the default, i.e. MongoDB. A typo must not silently
 *                                point the app at the other database.
 *
 * Each child's verdict comes out of the LIVE CONNECTION (live-database-identity.ts), so a child that
 * merely reports the variable back cannot pass. The verdict is this process's exit code and its JSON
 * report together, and a child that cannot answer makes the whole thing exit 2.
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only \
 *     scripts/postgres-boot/prove-default-client-unmoved.ts
 *
 * Needs DATABASE_URL (a reachable mongod) and DATABASE_URL_POSTGRES (a reachable PostgreSQL).
 */
import { spawnSync } from "child_process";
import path from "path";

type ChildAnswer = { provider?: string; postgresClientLoaded?: boolean; error?: string };

/** Child mode: load the app's own client module and ask the connection what it is. */
async function child(): Promise<void> {
  const out: ChildAnswer = {};
  try {
    const prisma = (await import("@/lib/prisma")).default;
    const { readLiveDatabaseIdentity } = await import("./live-database-identity");
    const identity = await readLiveDatabaseIdentity(prisma as never);
    out.provider = identity.provider;
    out.postgresClientLoaded = Object.keys(require.cache).some((k) => k.includes(`.prisma${path.sep}client-postgres`));
    await prisma.$disconnect();
  } catch (e) {
    out.error = (e as Error).message.split("\n").filter(Boolean).slice(0, 2).join(" | ");
  }
  process.stdout.write(`__ANSWER__${JSON.stringify(out)}`);
}

function runChild(env: Record<string, string | undefined>): ChildAnswer {
  const res = spawnSync(
    process.execPath,
    [path.join(__dirname, "..", "..", "node_modules", "ts-node", "dist", "bin.js"), "-r", "tsconfig-paths/register", "--transpile-only", __filename, "--child"],
    { cwd: path.join(__dirname, "..", ".."), env: { ...process.env, ...env, PROVE_CHILD: "1" }, encoding: "utf8" },
  );
  const marker = (res.stdout || "").split("__ANSWER__")[1];
  if (!marker) return { error: `the child printed no answer (exit ${res.status}): ${(res.stderr || res.stdout || "").slice(-400)}` };
  try {
    return JSON.parse(marker) as ChildAnswer;
  } catch (e) {
    return { error: `the child's answer was unreadable: ${(e as Error).message}` };
  }
}

function main(): void {
  const cases = [
    { name: "SUKAAN_DB unset (the default, and the only thing any existing caller does)", env: { SUKAAN_DB: undefined }, expect: "mongodb", expectPostgresLoaded: false },
    { name: "SUKAAN_DB=postgres", env: { SUKAAN_DB: "postgres" }, expect: "postgresql", expectPostgresLoaded: true },
    { name: "SUKAAN_DB=postgress (a typo must fall back to the default, never to the other database)", env: { SUKAAN_DB: "postgress" }, expect: "mongodb", expectPostgresLoaded: false },
  ];

  const results = cases.map((c) => {
    const answer = runChild(c.env);
    const ok = !answer.error && answer.provider === c.expect && answer.postgresClientLoaded === c.expectPostgresLoaded;
    return { ...c, answer, ok };
  });

  for (const r of results) {
    console.log(`  ${r.ok ? "as expected" : "FAILED     "}  ${r.name}`);
    console.log(`      expected provider=${r.expect} postgresClientLoaded=${r.expectPostgresLoaded}`);
    console.log(`      the live connection answered ${JSON.stringify(r.answer)}`);
  }

  const cannotAnswer = results.some((r) => r.answer.error);
  const ok = results.every((r) => r.ok);
  const report = {
    verdict: cannotAnswer ? "CANNOT ANSWER" : ok ? "PASS" : "FAIL",
    cases: results.map((r) => ({ name: r.name, expected: r.expect, got: r.answer, ok: r.ok })),
  };
  console.log(`\n${JSON.stringify(report, null, 2)}`);
  console.log(`\nprove-default-client-unmoved: ${report.verdict}`);
  process.exit(cannotAnswer ? 2 : ok ? 0 : 1);
}

if (process.argv.includes("--child")) void child();
else main();
