#!/usr/bin/env node
/**
 * Offline check of the normalisation rules against an existing capture (no browser, no servers).
 *
 *   node harness/normalise-check.mjs [--baseline harness/baseline] [--current <dir>] [--expect-rename "A=>B"]
 *
 * For every page of the baseline: re-applies `normalise` (CRLF stripped) and reports how many pages
 * the current rules change (0 proves idempotency; a new rule such as N25 lists the pages it moves).
 * With --current <dir> (a compare's harness/.compare/current, or any capture of the same routes)
 * it also compares each page under the current rules and the declared substitutions, the way
 * compare mode does, and prints the pages that still differ. Brief 13 run 2 used it to prove the
 * four head-order pages close under N25 before the slot was taken.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalise, todayStrings } from "./dom-snapshot.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..");
const args = process.argv.slice(2);
const opt = { baseline: path.join(repo, "harness", "baseline"), current: null, renames: [] };
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--baseline") opt.baseline = path.resolve(repo, args[++i]);
  else if (args[i] === "--current") opt.current = path.resolve(repo, args[++i]);
  else if (args[i] === "--expect-rename") for (const p of args[++i].split(",")) { const m = p.match(/^(.+?)=>(.*)$/); opt.renames.push([m[1], m[2]]); }
}
const readLf = (f) => fs.readFileSync(f, "utf8").replace(/\r\n?/g, "\n");
const sha = (t) => createHash("sha256").update(t).digest("hex");
const withoutMasks = (t) => t.split("\n").filter((l) => !/^<masked data-module="[^"]*">$/.test(l) && l !== "</masked>").join("\n");

const base = JSON.parse(fs.readFileSync(path.join(opt.baseline, "manifest.json"), "utf8"));
const today = todayStrings(new Date(base.capturedAt));
let pages = 0, changedByRules = 0, hashMismatch = 0;
const moved = [];
const cur = opt.current ? JSON.parse(fs.readFileSync(path.join(opt.current, "manifest.json"), "utf8")) : null;
const still = [], identical = [], maskedOnly = [], missing = [];
for (const [roleName, r] of Object.entries(base.roles)) {
  for (const [slug, e] of Object.entries(r.routes)) {
    if (!e.file) continue;
    const file = path.join(repo, e.file);
    if (!fs.existsSync(file)) continue;
    pages += 1;
    const before = readLf(file);
    if (sha(before) !== e.hash) hashMismatch += 1; // the manifest hash is of the LF text as written
    let after = normalise(before, today);
    if (after !== before) { changedByRules += 1; moved.push(`${roleName}/${slug}`); }
    if (!cur) continue;
    const ce = cur.roles[roleName]?.routes?.[slug];
    if (!ce?.file || !fs.existsSync(path.join(repo, ce.file))) { missing.push(`${roleName}/${slug}`); continue; }
    for (const [from, to] of opt.renames) after = after.split(from).join(to);
    const now = normalise(readLf(path.join(repo, ce.file)), today);
    if (after === now) identical.push(`${roleName}/${slug}`);
    else if (withoutMasks(after) === withoutMasks(now)) maskedOnly.push(`${roleName}/${slug}`);
    else still.push(`${roleName}/${slug}`);
  }
}
console.log(`baseline ${path.relative(repo, opt.baseline)}: ${pages} pages; manifest hash mismatches on the stored text: ${hashMismatch}; pages the current rules change: ${changedByRules}`);
for (const m of moved) console.log(`  rule change: ${m}`);
if (cur) {
  console.log(`against ${path.relative(repo, opt.current)}: identical ${identical.length}, masked-only ${maskedOnly.length}, still different ${still.length}, missing ${missing.length}`);
  for (const s of still) console.log(`  DIFFERENT: ${s}`);
}
