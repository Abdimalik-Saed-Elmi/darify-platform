// node cause-of-the-500s.mjs retake/serve/harness-mongo.log
// THE CAUSE OF THE DECLARED MongoDB 500s, counted from the harness log the retake wrote (both comparator runs,
// committed beside this file). The wire body of a 500 is generic, so this log is the artifact.
//
// COUNTED, NOT ATTRIBUTED LINE BY LINE. The comparator asks both sides at once and the handlers log
// asynchronously, so an error block can be printed next to a NEIGHBOURING request's line. A first version of
// this script paired each error with the preceding request line and mis-attributed 164 of them. So this
// version counts three things independently and requires them to agree:
//   (a) `[harness:mongodb] GET <path> -> 500` lines, per route template;
//   (b) Prisma error blocks in the whole log, by class, with the ruled `$size` message and the invocation site;
//   (c) the declared HTTP-status members (158 per run: manager /users 2, /users/:userId 20, /tenants 8,
//       /tenants/:tenantId 64, /tenants/:tenantId/leases 64).
// Exit 0 when: every 500 is on a ruled route; the number of 500s equals 2 x 158; the number of Prisma error
// blocks equals the number of 500s; every one of those blocks is a PrismaClientKnownRequestError carrying
// "The argument to $size must be an array"; and every invocation site is one of the ruled builders'
// call sites. Exit 1 otherwise.
import fs from "node:fs";
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const text = strip(fs.readFileSync(process.argv[2], "utf8"));
const lines = text.split(/\r?\n/);
const RULED = ["/api/v1/manager/users", "/api/v1/manager/users/:userId", "/api/v1/manager/tenants", "/api/v1/manager/tenants/:tenantId", "/api/v1/manager/tenants/:tenantId/leases"];
const DECLARED_PER_RUN = 2 + 20 + 8 + 64 + 64;
const RUNS = 2;
const template = (p) =>
  p.split("?")[0].replace(/\/[0-9a-f]{24}(?=\/|$)/g, (m, off, str) => (str.slice(0, off).endsWith("/tenants") ? "/:tenantId" : str.slice(0, off).endsWith("/users") ? "/:userId" : "/:id"));
const status500 = {};
let requests = 0;
for (const l of lines) {
  const m = l.match(/^\[harness:mongodb\] GET (\S+) -> (\d{3})/);
  if (!m) continue;
  requests++;
  if (m[2] === "500") status500[template(m[1])] = (status500[template(m[1])] || 0) + 1;
}
// (b) error blocks: every "<Class>Error:" header, the message lines up to the next request line or header.
const blocks = [];
for (let i = 0; i < lines.length; i++) {
  const h = lines[i].match(/^(Prisma[A-Za-z]*Error):/);
  if (!h) continue;
  let j = i + 1;
  const body = [];
  while (j < lines.length && !/^\[harness:/.test(lines[j]) && !/^Prisma[A-Za-z]*Error:/.test(lines[j])) body.push(lines[j++]);
  const b = body.join("\n");
  const site = (b.match(/(src[\\/][^\s]+\.ts:\d+:\d+)/) || [])[1]?.replace(/\\/g, "/") ?? "(no site)";
  const call = (b.match(/Invalid `([^`]+)` invocation/) || [])[1] ?? "(no call)";
  const label = (lines[i - 1] || "").match(/ERROR\s*\S*\s*(.*)$/)?.[1]?.trim() ?? "";
  blocks.push({ kind: h[1], size: /The argument to \$size must be an array/.test(b), site, call, label });
}
const by = (f) => blocks.reduce((a, x) => ((a[f(x)] = (a[f(x)] || 0) + 1), a), {});
const total500 = Object.values(status500).reduce((a, n) => a + n, 0);
const bad = [];
for (const r of Object.keys(status500)) if (!RULED.includes(r)) bad.push(`a 500 on a route that is not ruled: ${r}`);
if (total500 !== RUNS * DECLARED_PER_RUN) bad.push(`500s ${total500} != ${RUNS} runs x ${DECLARED_PER_RUN} declared statuses`);
if (blocks.length !== total500) bad.push(`Prisma error blocks ${blocks.length} != 500s ${total500}`);
for (const b of blocks) if (b.kind !== "PrismaClientKnownRequestError" || !b.size) { bad.push(`an error block that is not the ruled crash: ${b.kind} at ${b.site}`); break; }
const RULED_SITES = [/manager-scope\.ts:2\d\d:/, /TenantController\.ts:\d+:/, /CompanyUsers\.Controller\.ts:\d+:/];
for (const [s] of Object.entries(by((x) => x.site))) if (!RULED_SITES.some((re) => re.test(s))) bad.push(`an invocation site outside the ruled builders' callers: ${s}`);
console.log(`requests served by the MongoDB side across both comparator runs: ${requests}`);
console.log(`(a) 500 lines, per route template (both runs): total ${total500}`);
for (const [k, v] of Object.entries(status500).sort()) console.log(`      ${k.padEnd(46)} x${v}`);
console.log(`(c) declared HTTP-status members: ${DECLARED_PER_RUN} per run x ${RUNS} runs = ${RUNS * DECLARED_PER_RUN}`);
console.log(`(b) Prisma error blocks in the whole log: ${blocks.length}`);
console.log(`      by class: ${JSON.stringify(by((x) => x.kind))}`);
console.log(`      carrying "The argument to $size must be an array": ${blocks.filter((b) => b.size).length}`);
console.log(`      by invocation:`);
for (const [k, v] of Object.entries(by((x) => `${x.call} at ${x.site}`)).sort()) console.log(`        ${k}  x${v}`);
console.log(`      by the handler's own log label:`);
for (const [k, v] of Object.entries(by((x) => x.label || "(none)")).sort()) console.log(`        ${k}  x${v}`);
console.log(bad.length ? `NOT SHOWN (${bad.length}):\n  ${bad.join("\n  ")}` : `every 500 is accounted for by the ruled $size crash: ${total500} 500s = ${RUNS} x ${DECLARED_PER_RUN} declared = ${blocks.length} error blocks, all PrismaClientKnownRequestError with the $size message, no other error kind in the log`);
process.exit(bad.length ? 1 : 0);
