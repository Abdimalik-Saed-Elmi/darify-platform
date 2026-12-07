#!/usr/bin/env node
/*
 * M3 (Phase 4 started) - `pnpm dev:newstack`: the web app in a browser, served by the NEW stack.
 *
 *   pnpm dev:newstack            start (seeds the scratch database the first time)
 *   pnpm dev:newstack --reseed   rebuild the scratch database from the fixture, then start
 *   pnpm dev:newstack --stop     stop the two servers a previous run recorded (by PID), nothing else
 *
 * What it starts, each process's PID recorded in .newstack/pids.json:
 *   - the API on http://localhost:4000: the NestJS gateway over the legacy Express app, both on the
 *     scratch PostgreSQL database p202_m3 (apps/api/scripts/p4/serve-newstack.ts);
 *   - the web app on http://localhost:3000 (apps/web, `next dev`), pointed at that API.
 *
 * What it needs: Docker Desktop running with the sukaan-pg container (started here if stopped), and -
 * only for the first seed - the fixture mongod on localhost:27017 (read, never written) and Git Bash.
 * It never touches production and never writes the fixture. Ctrl+C stops both servers.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API = path.join(ROOT, "apps", "api");
const WEB = path.join(ROOT, "apps", "web");
const WORK = path.join(ROOT, ".newstack");
const PIDS = path.join(WORK, "pids.json");
const PG_CONTAINER = "sukaan-pg";
const PG_DB = process.env.NEWSTACK_PG_DB || "p202_m3";
const API_PORT = 4000;
const WEB_PORT = 3000;
const isWin = process.platform === "win32";
const args = new Set(process.argv.slice(2));
const say = (s) => process.stdout.write(`[dev:newstack] ${s}\n`);
const die = (s) => {
  say(`STOPPED: ${s}`);
  process.exit(1);
};

if (!/^p202_/.test(PG_DB)) die(`NEWSTACK_PG_DB=${PG_DB}: only a scratch p202_* database is served`);
fs.mkdirSync(WORK, { recursive: true });

function killTree(pid) {
  if (isWin) spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
  else {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      /* already gone */
    }
  }
}
// A recorded PID is only ours if the process still has the start time we recorded: Windows reuses PIDs,
// and a stale pids.json must never kill an unrelated process tree (review of PR #136).
function startTimeOf(pid) {
  if (isWin) {
    const r = spawnSync(
      "powershell",
      ["-NoProfile", "-Command", `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CreationDate`],
      { encoding: "utf8" },
    );
    return r.status === 0 ? r.stdout.trim() || null : null;
  }
  const r = spawnSync("ps", ["-o", "lstart=", "-p", String(Number(pid))], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() || null : null;
}
function stopRecorded() {
  if (!fs.existsSync(PIDS)) return say("no recorded servers");
  for (const p of JSON.parse(fs.readFileSync(PIDS, "utf8"))) {
    const now = startTimeOf(p.pid);
    if (!now) {
      say(`${p.label} (PID ${p.pid}) is not running`);
      continue;
    }
    if (!p.startedAt || now !== p.startedAt) {
      say(`NOT stopping PID ${p.pid}: it is no longer ${p.label} (start time differs - the PID was reused)`);
      continue;
    }
    killTree(p.pid);
    say(`stopped ${p.label} (PID ${p.pid})`);
  }
  fs.rmSync(PIDS, { force: true });
}
if (args.has("--stop")) {
  stopRecorded();
  process.exit(0);
}

const docker = (...a) => spawnSync("docker", a, { encoding: "utf8" });
const psql = (db, sql) =>
  docker("exec", PG_CONTAINER, "psql", "-U", "sukaan", "-d", db, "-Atc", sql);

// 1. PostgreSQL: the sukaan-pg container, started if it is stopped.
if (docker("version", "--format", "{{.Server.Version}}").status !== 0)
  die("Docker is not running - start Docker Desktop and run this again");
const state = docker("inspect", "-f", "{{.State.Running}}", PG_CONTAINER);
if (state.status !== 0) die(`there is no ${PG_CONTAINER} container on this machine`);
if (state.stdout.trim() !== "true") {
  say(`starting the ${PG_CONTAINER} container`);
  if (docker("start", PG_CONTAINER).status !== 0) die(`docker start ${PG_CONTAINER} failed`);
}
let ready = false;
for (let i = 0; i < 60 && !ready; i++) {
  ready = psql("postgres", "SELECT 1").stdout.trim() === "1";
  if (!ready) spawnSync(process.execPath, ["-e", "setTimeout(()=>{},1000)"]);
}
if (!ready) die(`${PG_CONTAINER} did not accept connections within a minute`);

// 2. The scratch database: seeded from the fixture the first time, or on --reseed.
const exists =
  psql("postgres", `SELECT 1 FROM pg_database WHERE datname = '${PG_DB}'`).stdout.trim() === "1";
if (!exists || args.has("--reseed")) {
  const gitBash = [
    "C:\\Program Files\\Git\\bin\\bash.exe",
    "C:\\Program Files (x86)\\Git\\bin\\bash.exe",
  ].find((p) => fs.existsSync(p));
  const bash = isWin ? gitBash : "bash";
  if (!bash) die("Git Bash is needed for the first seed (C:\\Program Files\\Git\\bin\\bash.exe)");
  say(`seeding ${PG_DB} from the fixture (a few minutes, first run only)`);
  const seed = spawnSync(
    bash,
    [
      path.join(API, "scripts", "p4", "seed-newstack.sh").replace(/\\/g, "/"),
      path.join(WORK, "seed").replace(/\\/g, "/"),
    ],
    {
      stdio: "inherit",
      env: { ...process.env, NEWSTACK_PG_DB: PG_DB },
    },
  );
  if (seed.status !== 0)
    die(`the seed failed (exit ${seed.status}); logs under .newstack/seed/lane`);
}

// 3. The PostgreSQL Prisma client (generated once; `pnpm install` does not generate it).
if (!fs.existsSync(path.join(API, "node_modules", ".prisma", "client-postgres", "index.js"))) {
  say("generating the PostgreSQL Prisma client");
  const g = spawnSync(
    "pnpm",
    ["exec", "prisma", "generate", "--schema", "prisma/schema.postgres.prisma"],
    { cwd: API, stdio: "inherit", shell: isWin },
  );
  if (g.status !== 0) die("prisma generate failed");
}

// 4. The two servers.
const local = (k, v) => process.env[k] || v;
const jwtSecret = local("NEWSTACK_JWT_SECRET", "newstack-m3-local-preview-secret-not-a-real-one");
const started = [];
function start(label, cmd, cmdArgs, cwd, env) {
  const child = spawn(cmd, cmdArgs, {
    cwd,
    env: { ...process.env, ...env },
    stdio: "inherit",
    shell: isWin && cmd === "pnpm",
    detached: !isWin,
  });
  started.push({ label, pid: child.pid, startedAt: startTimeOf(child.pid) });
  fs.writeFileSync(PIDS, JSON.stringify(started, null, 2) + "\n");
  say(`started ${label} (PID ${child.pid})`);
  child.on("exit", (code) => {
    say(`${label} exited (${code})`);
    shutdown(1);
  });
  return child;
}
let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const p of started) killTree(p.pid);
  if (fs.existsSync(PIDS)) fs.rmSync(PIDS, { force: true });
  process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

start(
  "api",
  process.execPath,
  [
    "-r",
    "ts-node/register/transpile-only",
    "-r",
    "tsconfig-paths/register",
    "scripts/p4/serve-newstack.ts",
  ],
  API,
  {
    SUKAAN_DB: "postgres",
    DATABASE_URL: "",
    DATABASE_URL_POSTGRES: `postgresql://sukaan:sukaan@localhost:5432/${PG_DB}`,
    NEWSTACK_PORT: String(API_PORT),
    JWT_SECRET_KEY: jwtSecret,
    LOGIN_ENV: "development",
    // As the write comparator's arms: the app branches on NODE_ENV only for CORS without an Origin and the
    // error handler's message; "development" would add Prisma query logging and nothing else.
    NODE_ENV: "test",
    FRONTEND_URL: `http://localhost:${WEB_PORT}`,
    REDIS_URL: "",
    DO_SPACES_ACCESS_KEY_ID: "",
    DO_SPACES_SECRET_ACCESS_KEY: "",
    DO_SPACES_BUCKET: "",
    DO_SPACES_ENDPOINT: "",
  },
);
start("web", "pnpm", ["exec", "next", "dev", "--turbopack", "--port", String(WEB_PORT)], WEB, {
  NEXT_PUBLIC_API_URL: `http://localhost:${API_PORT}`,
  AUTH_SECRET: local("NEWSTACK_AUTH_SECRET", "newstack-m3-local-preview-auth-secret"),
  AUTH_URL: `http://localhost:${WEB_PORT}`,
  NEXTAUTH_URL: `http://localhost:${WEB_PORT}`,
  JWT_SECRET_KEY: jwtSecret,
});
say(
  `open http://localhost:${WEB_PORT}/auth/sign-in - login ahmed@gmail.com / Newstack-M3-preview (Ctrl+C stops both)`,
);
