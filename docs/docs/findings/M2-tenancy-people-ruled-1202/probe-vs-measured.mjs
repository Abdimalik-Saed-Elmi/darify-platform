// node probe-vs-measured.mjs <comparator-report.json> <probe-application-filters.txt>
// THE MONGO SIDE'S 500s AGAINST THE COMMITTED PROBE'S PREDICTIONS, request by request.
//   GET /manager/users/:userId: the probe's `(per user) got=FAIL|OK <manager> ... (id <email> ...)` lines
//     predict, per (manager, user), whether MongoDB fails. Measured: left status 500 <=> predicted FAIL.
//   GET /manager/users, /tenants/:tenantId, /tenants/:tenantId/leases: predicted to fail for both
//     managers on every request. Measured: every left status is 500.
//   GET /manager/tenants: the probe exercised the DEFAULT form; that request must be 500 for both
//     managers. The other forms are reported, not predicted.
// Exit 0 = every prediction held; 1 = a mismatch (printed).
import fs from "node:fs";
const report = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const probe = fs.readFileSync(process.argv[3], "utf8").split(/\r?\n/);
const predicted = new Map();
for (const l of probe) {
  const m = l.match(/\(per user\) got=(FAIL|OK)\s+(\S+) \(\d+ building\(s\)\): user\.findFirst\(id (\S+) /);
  if (m) predicted.set(`${m[2]}|${m[3]}`, m[1]);
}
const bad = [];
const lines = [];
const reqs = (route) => report.perRequest.filter((p) => p.route === route);
const mgr = (name) => name.match(/^manager (\S+)/)[1];
let agree = 0;
for (const p of reqs("/api/v1/manager/users/:userId")) {
  const user = p.name.match(/: user (\S+)$/)[1];
  const want = predicted.get(`${mgr(p.name)}|${user}`);
  const got = p.status[0] === 500 ? "FAIL" : "OK";
  if (want !== got) bad.push(`/users/:userId ${mgr(p.name)} -> ${user}: probe ${want}, measured MongoDB ${p.status[0]}`);
  else agree++;
}
const fails = reqs("/api/v1/manager/users/:userId").filter((p) => p.status[0] === 500);
lines.push(`GET /manager/users/:userId: ${agree} of ${predicted.size} (manager, user) pairs agree with the probe; MongoDB 500 on ${fails.length} (per manager: ${[...new Set(fails.map((p) => mgr(p.name)))].map((m) => `${m} ${fails.filter((p) => mgr(p.name) === m).length}`).join(", ")})`);
for (const route of ["/api/v1/manager/users", "/api/v1/manager/tenants/:tenantId", "/api/v1/manager/tenants/:tenantId/leases"]) {
  const r = reqs(route);
  const not500 = r.filter((p) => p.status[0] !== 500);
  for (const p of not500) bad.push(`${route} ${p.name}: probe predicts 500, measured MongoDB ${p.status[0]}`);
  lines.push(`GET ${route.replace("/api/v1", "")}: MongoDB 500 on ${r.length - not500.length} of ${r.length} (both managers, every request)`);
}
const t = reqs("/api/v1/manager/tenants");
for (const p of t) {
  const isDefault = /: tenants$/.test(p.name);
  if (isDefault && p.status[0] !== 500) bad.push(`/tenants default form ${p.name}: probe predicts 500, measured ${p.status[0]}`);
  lines.push(`GET /manager/tenants ${isDefault ? "(probe-predicted) " : "(not in the probe)  "}${p.name}: MongoDB ${p.status[0]}, PostgreSQL ${p.status[1]}`);
}
console.log(lines.join("\n"));
console.log(bad.length ? `MISMATCHES (${bad.length}):\n  ${bad.join("\n  ")}` : "every probe prediction held");
process.exit(bad.length ? 1 : 0);
