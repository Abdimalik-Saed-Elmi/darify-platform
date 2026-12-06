#!/usr/bin/env node
/*
 * SECURITY #26 (owner's ruling, 6 Dec 2026) - carry the classes a --record run found on the routes the
 * fix changed into a lane's committed expected-differences file, with the hand-written reason, and
 * NOTHING else: a recorded class on any other route is refused, so this cannot launder an unrelated
 * difference. Existing classes are kept byte for byte; a class of the same name is replaced only when
 * it is on one of the fixed routes.
 *
 *   node scripts/m2/merge-security-26-classes.mjs <recorded.json> <committed-expected.json> <reason-file.txt> <route> [<route> ...]
 *
 * <route> is "<METHOD> <path>" exactly as the class name starts, e.g. "GET /api/v1/manager/tenants/:tenantId/documents".
 * Exit 0 = merged (counts printed), 1 = a recorded class lies outside the named routes, 2 = cannot answer.
 */
import fs from "node:fs";

const [recordedPath, committedPath, reasonPath, ...routes] = process.argv.slice(2);
if (!recordedPath || !committedPath || !reasonPath || !routes.length) {
  console.error("usage: merge-security-26-classes.mjs <recorded.json> <committed.json> <reason.txt> <route> [...]");
  process.exit(2);
}
const recorded = JSON.parse(fs.readFileSync(recordedPath, "utf8"));
const committed = JSON.parse(fs.readFileSync(committedPath, "utf8"));
const reason = fs.readFileSync(reasonPath, "utf8").trim();
const onRoute = (name) => routes.find((r) => name.startsWith(r + " "));

const outside = Object.keys(recorded.classes ?? {}).filter((n) => !onRoute(n) && !(n in (committed.classes ?? {})));
if (outside.length) {
  console.error("REFUSED: recorded classes outside the fixed routes and not already declared:\n  " + outside.join("\n  "));
  process.exit(1);
}
committed.classes = committed.classes ?? {};
let added = 0;
let replaced = 0;
for (const [name, klass] of Object.entries(recorded.classes)) {
  const route = onRoute(name);
  if (!route) continue;
  if (name in committed.classes) replaced++;
  else added++;
  committed.classes[name] = {
    reason,
    keyPattern: klass.keyPattern,
    membersSha: klass.membersSha,
    members: klass.members,
    cause: "security-26-manager-tenant-scope-mongo-500",
    needsReviewer: true,
  };
}
// Classes on a fixed route that the recording did NOT find any more are stale: drop them.
let dropped = 0;
for (const name of Object.keys(committed.classes)) {
  if (onRoute(name) && !(name in recorded.classes)) {
    delete committed.classes[name];
    dropped++;
  }
}
committed.classes = Object.fromEntries(Object.entries(committed.classes).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(committedPath, JSON.stringify(committed, null, 2) + "\n");
console.log(JSON.stringify({ added, replaced, dropped, routes }));
