/*
 * TICKET 54 — THE HARNESS BOOTS, AND A CAUSE-B ROUTE ANSWERS A cuid.
 *
 * Boots the real harness (scripts/postgres-boot/serve-aggregate.ts, lane m1c - it mounts the
 * application's own Building router, so BuildingController's getBuildingLocation and its OBJECT_ID
 * guard, BROKEN-81-CAUSES cause B, are the real ones) on PostgreSQL, then asks
 * GET /api/v1/admin/buildings/:buildingId/location for the lane's four Buildings by their cuid, and
 * once for a malformed id. Before ticket 54 every cuid answered 404 "Building not found"; after, 200.
 *
 *   DATABASE_URL_POSTGRES=<clone> HARNESS_COMPANY_ID=<company> \
 *     node scripts/objectid-sweep/probe-harness-location.js --expect 404|200 [--port 4741] [--out <file>]
 *
 * Verdict = exit code: 0 every cuid answered the expected status AND the malformed id answered 404;
 * 1 not; 2 the harness did not boot.
 */
const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn, execFileSync } = require("child_process");

const API = path.resolve(__dirname, "..", "..");
const argv = process.argv.slice(2);
const arg = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
const EXPECT = Number(arg("--expect"));
const PORT = Number(arg("--port", "4741"));
const BUILDINGS = {
  "Afgooye Homes": "cetgmdvv6s2hi923ngz6oefky",
  "Bakara Plaza": "cjbg3ueo1apou4hhq0fx7y4ip",
  "Hodan Towers": "ccsdk4irfywguvtb4sv7rt9ro",
  "Waberi Heights": "c0sr0zdwihfk8kfe9u4a5f9al",
};

function get(p) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port: PORT, path: p }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode, body: body.slice(0, 300) }));
      })
      .on("error", reject);
  });
}

async function main() {
  if (EXPECT !== 200 && EXPECT !== 404) {
    console.log(JSON.stringify({ verdict: "CANNOT_ANSWER", reason: "--expect 200|404" }));
    process.exit(2);
  }
  const child = spawn(
    process.execPath,
    ["-r", "ts-node/register/transpile-only", "-r", "tsconfig-paths/register", "scripts/postgres-boot/serve-aggregate.ts"],
    { cwd: API, env: { ...process.env, SUKAAN_DB: "postgres", HARNESS_PORT: String(PORT), HARNESS_LANE: "m1c" }, stdio: ["ignore", "pipe", "pipe"] },
  );
  const bootLog = [];
  const ready = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 180000);
    const onLine = (chunk) => {
      const text = String(chunk);
      bootLog.push(...text.split(/\r?\n/).filter(Boolean));
      if (/LISTENING on http/.test(text)) {
        clearTimeout(timer);
        resolve(true);
      }
    };
    child.stdout.on("data", onLine);
    child.stderr.on("data", onLine);
    child.on("exit", () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
  if (!ready) {
    child.kill();
    console.log(JSON.stringify({ verdict: "CANNOT_ANSWER", reason: "harness did not boot", bootLog: bootLog.slice(-20) }, null, 2));
    process.exit(2);
  }
  const identity = await get("/__harness/identity").catch((e) => ({ status: 0, body: String(e) }));
  const answers = {};
  for (const [name, id] of Object.entries(BUILDINGS)) answers[name] = await get(`/api/v1/admin/buildings/${id}/location`);
  const malformed = await get("/api/v1/admin/buildings/not-an-id/location");
  child.kill();

  const holds = Object.values(answers).every((a) => a.status === EXPECT) && malformed.status === 404;
  const blob = execFileSync("git", ["hash-object", "src/controller/admin/building/BuildingController.ts"], { cwd: API, encoding: "utf8" }).trim();
  const out = {
    ticket: 54,
    route: "GET /api/v1/admin/buildings/:buildingId/location (BuildingController getBuildingLocation)",
    harness: "scripts/postgres-boot/serve-aggregate.ts, lane m1c",
    bootLog: bootLog.filter((l) => /\[harness:/.test(l)),
    identity,
    buildingControllerBlob: blob,
    expect: EXPECT,
    answers,
    malformed,
    verdict: holds ? "HOLDS" : "DOES_NOT_HOLD",
  };
  const json = JSON.stringify(out, null, 2);
  if (argv.includes("--out")) fs.writeFileSync(arg("--out"), `${json}\n`);
  else console.log(json);
  process.exit(holds ? 0 : 1);
}

main().catch((e) => {
  console.log(JSON.stringify({ verdict: "CANNOT_ANSWER", reason: String(e && e.message) }));
  process.exit(2);
});
