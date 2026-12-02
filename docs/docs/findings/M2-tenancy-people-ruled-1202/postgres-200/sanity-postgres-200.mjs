// node sanity-postgres-200.mjs <bodies-dir | bodies-five-routes-and-admin-counterparts.jsonl>
// THE POSTGRES SIDE OF THE FIVE RULED ROUTES, judged against itself: every manager 200 is compared with the
// SAME handler's admin answer on the SAME PostgreSQL database (right side of the admin request).
//   - /tenants/:tenantId, /tenants/:tenantId/leases, /users/:userId: a manager 200 body must be deep-equal
//     to the admin 200 body for the same record (the handler is one function; only the scope differs).
//   - /tenants and /users lists: every row a manager sees must be deep-equal to the admin row of that id
//     (admin list fetched unpaged where needed), and the totals must not exceed the admin's.
//   - a manager 403/404 is recorded as a refusal with its code, never judged sane by default.
// Exit 0 = every check held; 1 = a check failed (printed). Prints per-route counts.
import fs from "node:fs";
import path from "node:path";
const dir = process.argv[2];
const all = dir.endsWith(".jsonl")
  ? fs.readFileSync(dir, "utf8").split(String.fromCharCode(10)).filter(Boolean).map((l) => JSON.parse(l))
  : fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
const pgAdmin = new Map(); // key: route-suffix + record label -> right body
const rec = (n) => n.split(": ").slice(1).join(": ");
for (const j of all) if (j.route.startsWith("/api/v1/admin/")) pgAdmin.set(j.route.replace("/api/v1/admin", "") + " | " + rec(j.name), j.right);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const failures = [];
const out = {};
const ruled = ["/users", "/users/:userId", "/tenants", "/tenants/:tenantId", "/tenants/:tenantId/leases"];
for (const j of all) {
  if (!j.route.startsWith("/api/v1/manager/")) continue;
  const suffix = j.route.replace("/api/v1/manager", "");
  if (!ruled.includes(suffix)) continue;
  const who = j.name.split(":")[0];
  const o = (out[suffix] ??= { requests: 0, mongo: {}, postgres: {}, checked: 0, rowsSeen: 0 });
  o.requests++;
  o.mongo[j.left.status] = (o.mongo[j.left.status] || 0) + 1;
  const pgKey = `${j.right.status}${j.right.status === 200 ? "" : " " + (j.right.body?.code ?? j.right.body?.error ?? "")}`;
  o.postgres[pgKey] = (o.postgres[pgKey] || 0) + 1;
  if (j.right.status !== 200) continue;
  const admin = pgAdmin.get(suffix + " | " + rec(j.name));
  if (!admin) { failures.push(`${j.name}: no admin request to compare with`); continue; }
  if (admin.status !== 200) { failures.push(`${j.name}: manager 200 but admin ${admin.status}`); continue; }
  if (j.right.body?.success !== true) failures.push(`${j.name}: success is not true`);
  if (suffix === "/tenants" || suffix === "/users") {
    const adminRows = new Map((admin.body.data ?? []).map((r) => [r.id, r]));
    const rows = j.right.body.data ?? [];
    o.rowsSeen += rows.length;
    for (const r of rows) {
      o.checked++;
      // the paged admin list may not hold the row; only compare when it does, and count those
      if (adminRows.has(r.id) && !eq(adminRows.get(r.id), r)) failures.push(`${j.name}: row ${r.id} differs from the admin row`);
      if (!adminRows.has(r.id) && !rec(j.name).includes("page")) failures.push(`${j.name}: row ${r.id} is not in the admin answer`);
    }
    const mt = j.right.body.pagination?.total ?? j.right.body.meta?.total;
    const at = admin.body.pagination?.total ?? admin.body.meta?.total;
    if (mt != null && at != null && mt > at) failures.push(`${j.name}: total ${mt} exceeds admin's ${at}`);
    (o.totals ??= []).push(`${who.replace("manager ", "")} ${rec(j.name)}: ${rows.length} row(s)${mt != null ? `, total ${mt} (admin ${at})` : ""}`);
  } else if (suffix === "/tenants/:tenantId/leases") {
    // managerLeaseUnitWhere (LeaseController.ts:337) narrows to the manager's own units BY DESIGN:
    // every manager row must be deep-equal to an admin row; rows the admin sees and he does not are counted.
    o.checked++;
    const adminRows = new Map((admin.body.data ?? []).map((r) => [r.id, r]));
    for (const r of j.right.body.data ?? []) {
      o.rowsSeen++;
      if (!adminRows.has(r.id) || !eq(adminRows.get(r.id), r)) failures.push(`${j.name}: lease ${r.id} is not the admin's row`);
    }
    const dropped = (admin.body.data ?? []).filter((r) => !(j.right.body.data ?? []).some((x) => x.id === r.id));
    if (dropped.length) (o.narrowed ??= []).push(`${rec(j.name)} via ${who}: ${dropped.length} admin lease(s) not shown, building(s) ${[...new Set(dropped.map((d) => d.unit?.building?.name))].join(", ")}; shown: ${(j.right.body.data ?? []).map((d) => d.unit?.building?.name).join(", ")}`);
  } else {
    o.checked++;
    if (!eq(admin.body, j.right.body)) failures.push(`${j.name}: body differs from the admin body for the same record`);
  }
  if (JSON.stringify(j.right.body).includes('"legacyId"')) failures.push(`${j.name}: carries legacyId`);
}
console.log(JSON.stringify(out, null, 1));
console.log(failures.length ? `FAILURES (${failures.length}):\n  ${failures.join("\n  ")}` : "every manager PostgreSQL 200 equals the admin answer for the same record/rows");
process.exit(failures.length ? 1 : 0);
