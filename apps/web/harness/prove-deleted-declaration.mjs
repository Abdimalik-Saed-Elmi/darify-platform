#!/usr/bin/env node
/**
 * THE PROOF THAT THE DECLARED DELETION CAN FAIL (item W). Run it after touching diff-guard.mjs's
 * deletion handling or the `deleted` block.
 *
 * The owner authorised this guard change on 19 November 2026, 06:30 section 3, in these terms: "The
 * declared `deleted` list, answering only a `D`, with a stale declaration failing." A mechanism that
 * lets a watched file be removed is a hole unless each of those clauses is load-bearing, so each one
 * is planted here and must produce a refusal:
 *
 *   1  AN UNDECLARED DELETION of a watched file - still refused, as it always was.
 *   2  A DECLARED DELETION of that same file - accepted. (The one plant that must NOT fail: a
 *      mechanism that never lets anything through is not a mechanism.)
 *   3  A DECLARED DELETION WITH A ONE-WORD REASON - refused. A rubber stamp is not a declaration.
 *   4  A STALE DECLARATION, deleting nothing - refused. This is the clause that stops the list
 *      becoming a standing permission to delete those paths, which is the "lie in the pin list" he
 *      refused one level up.
 *
 * Every plant restores both victims - the file and allowlist.json - and the run fails if a byte moved.
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..");
const GUARD = path.join(here, "diff-guard.mjs");
const ALLOWLIST = path.join(here, "allowlist.json");

/*
 * A watched path: on the allowlist for modification, so a deletion of it is the case under test.
 *
 * IT MUST ALSO EXIST AT THE MERGE BASE, and the first victim chosen here did not. The guard diffs the
 * working tree against the merge base, so deleting a file that this branch ADDED is absent on both
 * sides and produces no `D` at all - every plant then looked like a stale declaration and the proof
 * reported holes that were not there. Written down because the failure was indistinguishable from a
 * broken guard, and the next person to pick a victim needs to know the constraint.
 */
const VICTIM_REL = "app/types/global.d.ts";
const VICTIM = path.join(ROOT, VICTIM_REL);

const LONG =
  "A real sentence saying what this file was and why it is dead, long enough to clear the sixty " +
  "character bar the guardChange block uses, because a one-word reason is a rubber stamp.";

const sha = (p) =>
  fs.existsSync(p)
    ? crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex").slice(0, 16)
    : "(absent)";

function runGuard() {
  try {
    const out = execFileSync(process.execPath, [GUARD], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    });
    return { status: 0, out };
  } catch (e) {
    return { status: e.status ?? 1, out: `${e.stdout || ""}${e.stderr || ""}` };
  }
}

const readAllow = () => JSON.parse(fs.readFileSync(ALLOWLIST, "utf8"));
function writeAllow(obj, crlf) {
  let out = `${JSON.stringify(obj, null, 2)}\n`;
  if (crlf) out = out.split("\n").join("\r\n");
  fs.writeFileSync(ALLOWLIST, out);
}

const plants = [
  {
    name: "1  AN UNDECLARED DELETION of a watched file",
    wantRefusal: true,
    needle: "is on the allowlist for modification, not deletion",
    deleteVictim: true,
    entry: null,
  },
  {
    name: "2  A DECLARED DELETION of that same file",
    wantRefusal: false,
    needle: "declared deletion:",
    deleteVictim: true,
    entry: { path: VICTIM_REL, reason: LONG },
  },
  {
    name: "3  A DECLARED DELETION WITH A ONE-WORD REASON",
    wantRefusal: true,
    needle: "at least 60 are needed",
    deleteVictim: true,
    entry: { path: VICTIM_REL, reason: "dead" },
  },
  {
    name: "4  A STALE DECLARATION, deleting nothing",
    wantRefusal: true,
    needle: "nothing deletes it in this change",
    deleteVictim: false,
    entry: { path: VICTIM_REL, reason: LONG },
  },
];

console.log(`PROVING the declared deletion in ${path.relative(ROOT, GUARD)}\n`);

const allowRaw = fs.readFileSync(ALLOWLIST, "utf8");
const crlf = allowRaw.includes("\r\n");
const victimBody = fs.readFileSync(VICTIM);
const victimSha = sha(VICTIM);
const allowSha = sha(ALLOWLIST);

console.log("BASELINE (nothing planted)");
const base = runGuard();
console.log(`  guard exit     : ${base.status}`);
if (base.status !== 0) {
  console.error("\nBASELINE NOT CLEAN: the guard already refuses, so no plant below would prove anything.");
  console.error(base.out.split(/\r?\n/).filter((l) => /VIOLATION|refus|not on the allowlist/i.test(l)).slice(0, 6).join("\n"));
  process.exit(2);
}

let caught = 0;
for (const p of plants) {
  const original = readAllow();
  if (p.entry) {
    const next = readAllow();
    next.deleted = [...(next.deleted || []), p.entry];
    writeAllow(next, crlf);
  }
  if (p.deleteVictim) fs.rmSync(VICTIM, { force: true });

  const r = runGuard();

  /* restore both victims before judging anything */
  fs.writeFileSync(VICTIM, victimBody);
  writeAllow(original, crlf);
  fs.writeFileSync(ALLOWLIST, allowRaw);

  const refused = r.status !== 0;
  const mentions = r.out.includes(p.needle);
  const ok = refused === p.wantRefusal && mentions;
  if (ok) caught++;

  console.log(`\nPLANT ${p.name}`);
  console.log(`  wanted         : ${p.wantRefusal ? "a REFUSAL" : "an ACCEPTANCE"} mentioning "${p.needle}"`);
  console.log(`  guard exit     : ${r.status}`);
  console.log(`  said it        : ${mentions ? "yes" : "NO"}`);
  console.log(
    `  restored       : file ${sha(VICTIM) === victimSha ? "ok" : "*** MOVED ***"}, allowlist ${
      sha(ALLOWLIST) === allowSha ? "ok" : "*** MOVED ***"
    }`,
  );
  console.log(`  ${ok ? "AS SPECIFIED" : "*** HOLE: THE GUARD DID NOT BEHAVE AS DECLARED ***"}`);
  if (sha(VICTIM) !== victimSha || sha(ALLOWLIST) !== allowSha) {
    console.error("\nA VICTIM WAS NOT RESTORED. Fix that before trusting anything above.");
    process.exit(2);
  }
}

console.log(`\nPLANTS BEHAVING AS DECLARED: ${caught} of ${plants.length}`);
if (caught !== plants.length) {
  console.error("THE DECLARED DELETION IS NOT WHAT IT CLAIMS. Do not trust a green guard run.");
  process.exit(1);
}
console.log("Each clause of the declaration is load-bearing, and every file is back exactly as it was.");
