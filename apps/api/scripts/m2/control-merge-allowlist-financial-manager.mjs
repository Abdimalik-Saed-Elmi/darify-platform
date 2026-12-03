// M2 financial-manager unpark - THE ALLOWLIST CONTROL (PR #53 review, fix 1).
//
// merge-unpark-reasons-financial-manager.mjs claims to refuse any class nobody measured. Its first
// version classified by ROUTE PREFIX, so the reviewer's planted class
// `GET /api/v1/manager/financial/invoices /data/[]/PLANTED_unmeasured` was stamped "measured cause B"
// and the script exited 0. A note is not a refusal; this script is, and it proves it BOTH WAYS:
//
//   1. strip the committed declaration back to a record-shaped input (reasons -> TO BE WRITTEN BY HAND)
//   2. the real 44: merge must exit 0
//   3. the pins are untouched by the re-merge: every class's keyPattern/membersSha/members must equal
//      the git HEAD declaration the PASS runs judged against (passed in with --head=<file>)
//   4. the plant: the same input plus one unmeasured class must be REFUSED, exit 1
//
// Verdict (exit code): 0 = all four expectations hold; 1 = any one of them does not. Nothing here is
// grepped from prose - each arm is the merge script's own exit code or an exact field comparison.
//
// Usage (from apps/api):
//   git -C <repo> show HEAD:apps/api/scripts/m2/expected-differences-financial-manager.json > <head.json>
//   node scripts/m2/control-merge-allowlist-financial-manager.mjs --head=<head.json> --tmp=<dir>
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").slice(k.length + 3);
const HEAD = arg("head");
const TMP = arg("tmp") || fs.mkdtempSync(path.join(process.cwd(), ".allowlist-control-"));
const HERE = new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const LIVE = `${HERE}expected-differences-financial-manager.json`;
// --merge= points the control at another copy of the merge script. That is how this control is proved
// BOTH WAYS: run against the pre-fix copy (`git show HEAD~1:...`, the route-prefix catch-all) it must
// FAIL exit 1 on arm 4; against the allowlist copy it must PASS exit 0.
const MERGE = arg("merge") || `${HERE}merge-unpark-reasons-financial-manager.mjs`;
const PLANT = "GET /api/v1/manager/financial/invoices /data/[]/PLANTED_unmeasured";
if (!HEAD) { console.error("REFUSING: --head=<git HEAD copy of the declaration> is required"); process.exit(1); }
fs.mkdirSync(TMP, { recursive: true });

const run = (file) => {
  const r = spawnSync(process.execPath, [MERGE, `--file=${file}`], { encoding: "utf8" });
  process.stdout.write(r.stdout ?? "");
  process.stdout.write(r.stderr ?? "");
  console.log(`exit ${r.status}`);
  return r.status;
};
const fail = [];
const expect = (ok, what) => { console.log(`${ok ? "OK  " : "FAIL"}  ${what}`); if (!ok) fail.push(what); };

console.log("== THE ALLOWLIST CONTROL (PR #53 review, fix 1): the merge script must refuse an unmeasured class ==\n");

// 1. strip
const decl = JSON.parse(fs.readFileSync(LIVE, "utf8"));
const stripped = JSON.parse(JSON.stringify(decl));
for (const c of Object.values(stripped.classes)) c.reason = "TO BE WRITTEN BY HAND";
stripped.note = "TO BE WRITTEN";
const realFile = path.join(TMP, "real-input.json");
const plantFile = path.join(TMP, "planted-input.json");
fs.writeFileSync(realFile, `${JSON.stringify(stripped, null, 2)}\n`);
const planted = JSON.parse(JSON.stringify(stripped));
planted.classes[PLANT] = { keyPattern: "planted", membersSha: "planted", members: ["planted"], reason: "TO BE WRITTEN BY HAND" };
fs.writeFileSync(plantFile, `${JSON.stringify(planted, null, 2)}\n`);
console.log(`-- 1. stripped the committed declaration back to a record-shaped input: ${Object.keys(stripped.classes).length} classes --\n`);

// 2. the real 44
console.log("-- 2. the real 44: merge must exit 0 --");
console.log(`$ node scripts/m2/merge-unpark-reasons-financial-manager.mjs --file=${path.basename(realFile)}`);
expect(run(realFile) === 0, "the real declaration's classes are all on the allowlist (exit 0)");
expect(
  Buffer.compare(fs.readFileSync(realFile), fs.readFileSync(LIVE)) === 0,
  "the regenerated declaration is BYTE-IDENTICAL to the committed one",
);

// 3. the pins
console.log("\n-- 3. the pins are untouched by the re-merge (vs the git HEAD copy the PASS runs judged against) --");
const head = JSON.parse(fs.readFileSync(HEAD, "utf8"));
const now = JSON.parse(fs.readFileSync(LIVE, "utf8"));
const moved = [];
for (const [name, n] of Object.entries(now.classes)) {
  const h = head.classes[name];
  if (!h) { moved.push(`added: ${name}`); continue; }
  if (h.keyPattern !== n.keyPattern || h.membersSha !== n.membersSha || JSON.stringify(h.members) !== JSON.stringify(n.members)) moved.push(`changed: ${name}`);
}
for (const name of Object.keys(head.classes)) if (!now.classes[name]) moved.push(`removed: ${name}`);
if (moved.length) console.log(moved.join("\n"));
expect(moved.length === 0, `all ${Object.keys(now.classes).length} classes identical by keyPattern, membersSha, members`);

// 4. the plant
console.log("\n-- 4. the plant: the same input plus one unmeasured class must be REFUSED, exit 1 --");
console.log(`$ node scripts/m2/merge-unpark-reasons-financial-manager.mjs --file=${path.basename(plantFile)}`);
const plantStatus = run(plantFile);
expect(plantStatus === 1, `the planted class \`${PLANT}\` is REFUSED (exit 1)`);
expect(
  JSON.parse(fs.readFileSync(plantFile, "utf8")).classes[PLANT].reason === "TO BE WRITTEN BY HAND",
  "the refused input was NOT rewritten (no reason was stamped onto the plant)",
);

console.log(`\n${fail.length ? `CONTROL FAIL: ${fail.length} expectation(s) broken:\n  ${fail.join("\n  ")}` : "CONTROL PASS: 5 of 5 expectations hold"}`);
process.exit(fail.length ? 1 : 0);
