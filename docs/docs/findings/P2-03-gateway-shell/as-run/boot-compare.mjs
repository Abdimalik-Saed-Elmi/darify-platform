/*
 * P2-03 - THE PRODUCTION ENTRYPOINT, BEFORE AND AFTER, BYTE FOR BYTE.
 *
 * Boots the REAL src/index.ts twice - once from a worktree at origin/main (BEFORE: http.createServer(app))
 * and once from this branch (AFTER: http.createServer(gateway)) - each as its own process on its own
 * port, on PostgreSQL (SUKAAN_DB=postgres) against an EMPTY scratch database (the committed baseline
 * schema, no rows), with no REDIS_URL (the limiter's memory store), no .env, NODE_ENV=test. Then puts the same requests to both and compares
 * the raw answers: status, status message, every raw header in wire order (Date masked) and body bytes.
 *
 *   node boot-compare.mjs <before-api-dir> <after-api-dir> <postgres-url> <report.json> <pid-file>
 *
 * Every process it starts is spawned as `node <ts-node bin>` directly, so child.pid IS the server; its
 * PID is written to <pid-file> at spawn and only those PIDs are stopped (taskkill /PID /T /F).
 * Verdict: the exit code (0 identical, 1 a difference, 2 could not answer) AND the report's `verdict`.
 */
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const [BEFORE_DIR, AFTER_DIR, PG_URL, REPORT, PID_FILE] = process.argv.slice(2);
if (!PID_FILE) {
  console.error("usage: node boot-compare.mjs <before-api-dir> <after-api-dir> <postgres-url> <report.json> <pid-file>");
  process.exit(2);
}
const SIDES = [
  { name: "before", dir: BEFORE_DIR, port: 4941 },
  { name: "after", dir: AFTER_DIR, port: 4942 },
];
const ORIGIN = "http://localhost:3000";
const started = [];

function boot(side) {
  const env = { ...process.env, PORT: String(side.port), SUKAAN_DB: "postgres", DATABASE_URL_POSTGRES: PG_URL, JWT_SECRET_KEY: "p2-03-boot-compare-not-a-secret-at-least-32-chars" };
  // validateEnvironmentVariables requires NODE_ENV and DATABASE_URL. NODE_ENV=test (neither development's
  // verbose errors nor production's required secrets); DATABASE_URL names a port nothing listens on, and
  // nothing dials it: with SUKAAN_DB=postgres src/lib/prisma.ts builds the PostgreSQL client.
  env.NODE_ENV = "test";
  env.DATABASE_URL = "mongodb://127.0.0.1:9/p2-03-never-dialled";
  delete env.REDIS_URL;
  const bin = path.join(side.dir, "node_modules", "ts-node", "dist", "bin.js");
  const log = fs.openSync(path.join(path.dirname(PID_FILE), `boot-${side.name}.log`), "w");
  const child = spawn(process.execPath, [bin, "-r", "tsconfig-paths/register", "--transpile-only", "src/index.ts"], { cwd: side.dir, env, stdio: ["ignore", log, log] });
  fs.appendFileSync(PID_FILE, `${child.pid} boot-${side.name} port=${side.port}\n`);
  started.push(child.pid);
  return child;
}

function send(port, r) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: r.method, path: r.path, headers: r.headers, agent: false }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const headers = [];
        // Two wall-clock headers are masked, by name and by shape only: `Date`, and `RateLimit-Reset` -
        // the seconds left in the 15-minute window each PROCESS opened at its own first request (the
        // first run measured 899 vs 900: the two processes booted a moment apart). The mask still
        // requires an integer 0..900, so a missing or malformed header remains a difference.
        for (let i = 0; i < res.rawHeaders.length; i += 2) {
          const name = res.rawHeaders[i].toLowerCase();
          const value = res.rawHeaders[i + 1];
          const masked =
            name === "date" ? "<masked>" : name === "ratelimit-reset" ? (/^\d+$/.test(value) && Number(value) <= 900 ? "<masked: 0..900>" : value) : value;
          headers.push([res.rawHeaders[i], masked]);
        }
        resolve({ status: res.statusCode, statusMessage: res.statusMessage, headers, body: Buffer.concat(chunks).toString("base64") });
      });
    });
    req.setTimeout(30000, () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    if (r.body !== undefined) req.write(r.body);
    req.end();
  });
}

async function waitUp(port) {
  for (let i = 0; i < 180; i++) {
    try {
      const a = await send(port, { method: "GET", path: "/api/v1/__p2_03_ready__" });
      if (a.status === 404) return true;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

const malformed = '{"email": "x@y.z", ';
const SCENARIOS = [
  { name: "404 unknown path, whitelisted Origin", method: "GET", path: "/api/v1/no-such-route?x=1", headers: { origin: ORIGIN } },
  { name: "404 unknown path, no Origin", method: "GET", path: "/nothing/here" },
  { name: "401 admin read, no token", method: "GET", path: "/api/v1/admin/buildings", headers: { origin: ORIGIN } },
  { name: "401 admin read, invalid bearer token", method: "GET", path: "/api/v1/admin/buildings?page=2&filter[a]=b", headers: { authorization: "Bearer not-a-jwt" } },
  { name: "401 manager read, no token", method: "GET", path: "/api/v1/manager/buildings" },
  { name: "401 tenant read, no token", method: "GET", path: "/api/v1/tenant/dashboard" },
  { name: "401 global read, no token", method: "GET", path: "/api/v1/global/companies" },
  { name: "CORS preflight, whitelisted", method: "OPTIONS", path: "/api/v1/admin/buildings", headers: { origin: ORIGIN, "access-control-request-method": "POST" } },
  { name: "CORS blocked origin", method: "GET", path: "/api/v1/admin/buildings", headers: { origin: "https://not-allowed.example" } },
  { name: "malformed JSON body (the parser's error path)", method: "POST", path: "/api/v1/auth/login", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(malformed) }, body: malformed },
  { name: "login, unknown user (a real controller on an empty database)", method: "POST", path: "/api/v1/auth/login", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "nobody@example.invalid", password: "wrong-password-1" }) },
];

let exitCode = 2;
const report = { verdict: "CANNOT ANSWER", before: BEFORE_DIR, after: AFTER_DIR, scenarios: [] };
try {
  SIDES.forEach(boot);
  for (const s of SIDES) if (!(await waitUp(s.port))) throw new Error(`${s.name} never answered on ${s.port}; see boot-${s.name}.log`);
  let differ = 0;
  for (const sc of SCENARIOS) {
    const before = await send(SIDES[0].port, sc);
    const after = await send(SIDES[1].port, sc);
    const identical = JSON.stringify(before) === JSON.stringify(after);
    if (!identical) differ++;
    report.scenarios.push({ name: sc.name, request: `${sc.method} ${sc.path}`, identical, status: before.status, body: Buffer.from(before.body, "base64").toString("utf8").slice(0, 300), ...(identical ? {} : { before, after }) });
  }
  report.verdict = differ === 0 ? "IDENTICAL" : "DIFFERENT";
  report.differing = differ;
  exitCode = differ === 0 ? 0 : 1;
} catch (e) {
  report.reason = e.message;
} finally {
  for (const pid of started) {
    try {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
      fs.appendFileSync(PID_FILE, `stopped ${pid}\n`);
    } catch (e) {
      fs.appendFileSync(PID_FILE, `stop ${pid} failed: ${e.message}\n`);
    }
  }
  fs.writeFileSync(REPORT, `${JSON.stringify(report, null, 1)}\n`);
  console.log(`BOOT-COMPARE ${report.verdict} (${report.scenarios.length} scenarios)`);
  process.exit(exitCode);
}
