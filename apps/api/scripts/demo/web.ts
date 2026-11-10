/**
 * The demo's web app (sukaan-web), started and stopped together with the API.
 * It runs `next dev` in the web project folder with every setting passed in the environment, so no
 * .env file is needed and nothing reaches the network. Not secrets: the keys below are fixed demo values.
 * Web folder: DEMO_WEB_DIR, else a folder named `sukaan-web` next to this API project.
 */
import { spawn, spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { DEMO_API_PORT, DEMO_DIR, REPO_ROOT } from "./env";

export const DEMO_WEB_PORT = Number(process.env.DEMO_WEB_PORT || 3000);
export const DEMO_API_PID_FILE = path.join(DEMO_DIR, "api.pid");
export const DEMO_WEB_PID_FILE = path.join(DEMO_DIR, "web.pid");
export const demoWebDir = () => path.resolve(process.env.DEMO_WEB_DIR || path.join(REPO_ROOT, "..", "sukaan-web"));

/** Why the web app cannot start, or null if it can. */
export function webProblem(): string | null {
  const dir = demoWebDir();
  if (!fs.existsSync(path.join(dir, "package.json"))) return `no web project at ${dir} (set DEMO_WEB_DIR to the sukaan-web folder)`;
  if (!fs.existsSync(path.join(dir, "node_modules"))) return `the web project at ${dir} has no node_modules (run \`npm ci\` there once)`;
  return null;
}

function killTree(pid: number) {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
  else {
    try { process.kill(-pid, "SIGTERM"); } catch { try { process.kill(pid, "SIGTERM"); } catch { /* gone */ } }
  }
}

/** Stop the web app if this demo started one. Returns true if something was stopped. */
export function stopWeb(): boolean {
  if (!fs.existsSync(DEMO_WEB_PID_FILE)) return false;
  const pid = Number(fs.readFileSync(DEMO_WEB_PID_FILE, "utf8").trim());
  fs.rmSync(DEMO_WEB_PID_FILE, { force: true });
  if (!pid) return false;
  killTree(pid);
  return true;
}

/** Start the web app in the background (child of this process). Returns a function that stops it. */
export function startWeb(log: (m: string) => void): () => void {
  const problem = webProblem();
  if (problem) {
    log(`Sukaan demo: the web app was NOT started: ${problem}. The API still runs; the walkthrough still works.`);
    return () => undefined;
  }
  stopWeb();
  fs.mkdirSync(DEMO_DIR, { recursive: true });
  const env = {
    ...process.env,
    NEXT_PUBLIC_API_URL: `http://localhost:${DEMO_API_PORT}`,
    NEXT_PUBLIC_APP_URL: `http://localhost:${DEMO_WEB_PORT}`,
    AUTH_SECRET: "sukaan-demo-web-auth-key-for-one-machine-only",
    SESSION_JWT_SECRET: "sukaan-demo-web-session-key-for-one-machine-only",
    AUTH_URL: `http://localhost:${DEMO_WEB_PORT}`,
    AUTH_TRUST_HOST: "true",
    NEXT_TELEMETRY_DISABLED: "1",
    PORT: String(DEMO_WEB_PORT),
    NODE_ENV: "development",
  };
  const child = spawn(`npx next dev --turbopack -p ${DEMO_WEB_PORT}`, { cwd: demoWebDir(), env, shell: true, stdio: "ignore", detached: process.platform !== "win32", windowsHide: true });
  if (child.pid) fs.writeFileSync(DEMO_WEB_PID_FILE, String(child.pid));
  log(`Sukaan demo: web app starting on http://localhost:${DEMO_WEB_PORT} (the first page takes a while to compile). Sign in there with the logins printed by the reset.`);
  const stop = () => { stopWeb(); };
  process.on("exit", stop);
  process.on("SIGINT", () => { stop(); process.exit(0); });
  process.on("SIGTERM", () => { stop(); process.exit(0); });
  return stop;
}

/** `demo:start` runs the API in its own process; record it so `demo:stop` can end it from another window. */
export function writeApiPid(): void {
  fs.mkdirSync(DEMO_DIR, { recursive: true });
  fs.writeFileSync(DEMO_API_PID_FILE, String(process.pid));
  process.on("exit", () => fs.rmSync(DEMO_API_PID_FILE, { force: true }));
}

/** Stop the API started by `demo:start` (and its process tree). Returns true if one was running. */
export function stopApi(): boolean {
  if (!fs.existsSync(DEMO_API_PID_FILE)) return false;
  const pid = Number(fs.readFileSync(DEMO_API_PID_FILE, "utf8").trim());
  fs.rmSync(DEMO_API_PID_FILE, { force: true });
  if (!pid || pid === process.pid) return false;
  killTree(pid);
  return true;
}
