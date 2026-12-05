#!/usr/bin/env node
/*
 * TICKET 64's PLANT FOR THE SEARCH HALF OF THE MECHANISM - the N+1 plant the ticket's acceptance
 * criteria ask for, on the side 0003's own `--collation-only` plant cannot reach.
 *
 * The collation half already has a plant: apply-raw-ddl.js `--collation-only` is reddened by putting
 * a column back on the database collation, and the step FAILS. The SEARCH half had none, and it
 * needs one for a reason the measurement found rather than anybody predicting it:
 *
 *   while the 16 ordered-AND-searched columns were EXCLUDED from 0003 (which is where
 *   fix/64-text-collation-c left them), their search still agreed with MongoDB - `en_US.utf8`'s
 *   ctype folds non-ASCII, exactly as MongoDB's `i` does on the measured pairs. So the lane's
 *   non-ASCII request was GREEN on that branch, and the committed red run
 *   (review-pr61/lane-sees-the-class/, exit 1) is evidence of the PRE-NARROWING code, when 0003
 *   collated every text column. Measured three ways on one database in
 *   docs/docs/findings/M2-text-collation-1203/option-c/step3/three-states-of-the-same-column.txt.
 *
 * So the red arm of this ticket's regression test cannot be inherited; it has to be MANUFACTURED on
 * this branch, and this is the thing that manufactures it. It turns OFF the one seam that rewrites
 * an insensitive search onto the folded companion column, leaving `mode: "insensitive"` on a column
 * 0003 has collated `"C"` - which is the exact state the 16 columns would be in if 0003 took them
 * and 0004 did not land. The lane then returns a DIFFERENT NUMBER OF ROWS on the two arms for the
 * same non-ASCII search, and that is the failure the mechanism exists to remove.
 *
 *   node scripts/m2/plant-fold-rewrite-off.mjs --plant     # the seam off; prints what it changed
 *   node scripts/m2/plant-fold-rewrite-off.mjs --restore   # the seam back
 *   node scripts/m2/plant-fold-rewrite-off.mjs --state     # which state the file is in
 *
 * It reports the file's sha256 before and after every time, so a run that claims to have planted or
 * restored can be checked against `git hash-object` rather than believed. Exit 0 = the file is now
 * in the state asked for; 2 = the anchor is not in the file (the seam moved: the plant is stale and
 * must not be trusted), or the file is already in that state and nothing was changed.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TARGET = path.resolve(HERE, "..", "..", "src", "lib", "postgres-translated-fields.ts");

const LIVE = `      const companion = foldedOf(model, k);
      if (companion !== undefined && isObj(v) && v.mode === "insensitive") {`;
const PLANTED = `      const companion = foldedOf(model, k);
      if (false && companion !== undefined && isObj(v) && v.mode === "insensitive") { // TICKET 64 PLANT: the fold rewrite is OFF`;

const mode = process.argv.includes("--plant") ? "plant" : process.argv.includes("--restore") ? "restore" : process.argv.includes("--state") ? "state" : null;
const emit = (o) => console.log(JSON.stringify(o, null, 2));
const sha = (t) => crypto.createHash("sha256").update(t.split("\r\n").join("\n"), "utf8").digest("hex");
const cannot = (why, extra = {}) => {
  emit({ verdict: "CANNOT ANSWER", ticket: "64", reason: why, ...extra });
  console.error(`PLANT-FOLD-REWRITE-CANNOT-ANSWER: ${why}`);
  process.exit(2);
};

if (!mode) cannot("one of --plant, --restore or --state is required");
if (!fs.existsSync(TARGET)) cannot(`the seam is not where this plant expects it: ${TARGET}`);
const before = fs.readFileSync(TARGET, "utf8");
const nl = before.includes("\r\n") ? "\r\n" : "\n";
const live = LIVE.split("\n").join(nl);
const planted = PLANTED.split("\n").join(nl);
const hasLive = before.includes(live);
const hasPlanted = before.includes(planted);

if (mode === "state") {
  emit({ verdict: "PASS", ticket: "64", file: path.relative(path.resolve(HERE, "..", ".."), TARGET).split(path.sep).join("/"), state: hasPlanted ? "PLANTED (the fold rewrite is OFF)" : hasLive ? "LIVE (the fold rewrite is ON)" : "UNRECOGNISED", sha256: sha(before) });
  if (!hasLive && !hasPlanted) cannot("neither the live nor the planted anchor is in the file: the seam moved and this plant is stale", { sha256: sha(before) });
  process.exit(0);
}

const [from, to] = mode === "plant" ? [live, planted] : [planted, live];
if (!before.includes(from)) {
  cannot(
    mode === "plant"
      ? hasPlanted
        ? "the file is ALREADY planted; nothing was changed, and a plant that silently re-plants cannot be told from one that did nothing"
        : "the live anchor is not in the file: the seam moved and this plant is stale"
      : hasLive
        ? "the file is ALREADY live; nothing was changed"
        : "the planted anchor is not in the file: nothing to restore",
    { sha256: sha(before), state: hasPlanted ? "PLANTED" : hasLive ? "LIVE" : "UNRECOGNISED" },
  );
}
if (before.split(from).length !== 2) cannot(`the anchor appears ${before.split(from).length - 1} times; this plant edits exactly one site`);
const after = before.split(from).join(to);
fs.writeFileSync(TARGET, after, "utf8");
emit({
  verdict: "PASS",
  ticket: "64",
  action: mode,
  file: path.relative(path.resolve(HERE, "..", ".."), TARGET).split(path.sep).join("/"),
  state: mode === "plant" ? "PLANTED (the fold rewrite is OFF: mode: insensitive is left on a COLLATE \"C\" column)" : "LIVE (the fold rewrite is ON)",
  sha256Before: sha(before),
  sha256After: sha(after),
  lineChanged: to.split(nl)[1].trim(),
});
console.error(`PLANT-FOLD-REWRITE-${mode.toUpperCase()}D: ${TARGET}`);
process.exit(0);
