#!/usr/bin/env node
/**
 * THE TWO LABEL MAPS MUST AGREE.
 *
 * Found while adding the first new catch-up kind in months (the Security Deposit refund, 18
 * November 2026). The API owns `CATCH_UP_KINDS` and `CATCH_UP_LABELS`; the web keeps its OWN copy
 * in `app/dashboard/admin/accounting/_components/accounting-api.ts` as `CATCH_UP_LABEL`, and
 * `KindChips` falls back to `?? kind`.
 *
 * So a kind added on one side and forgotten on the other is not a crash and not a test failure -
 * it is a person on the System Start screen being shown `SECURITY_DEPOSIT_REFUND` where the other
 * seventeen chips say words. Nothing would have caught it. I only saw it because I went looking.
 *
 * This fails when:
 *   - a kind in `CATCH_UP_KINDS` has no entry in the web's `CATCH_UP_LABEL`; or
 *   - the web labels a kind the API does not have (a rename left the old one behind).
 *
 * It does NOT compare the label TEXT. The web deliberately says "Supplier service bills" where the
 * API says "Supplier utility bills", because the screens dropped the word "utility" for customers.
 * Pinning the text would turn a wording decision into a gate failure, and the gate would then be
 * teaching the wrong lesson.
 *
 * WHERE THE API IS. `API_WORKTREE`, or the sibling worktree this repo is normally checked out
 * beside. With no API tree to read, it says SKIPPED and exits 0 rather than inventing a verdict:
 * a check that cannot see one side has nothing to say, and must not say it passed either.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "..");

const API = process.env.API_WORKTREE || path.resolve(web, "..", "b15-int");
const PORT = path.join(API, "src", "services", "books", "ports", "catch-up-port.ts");
const WEB_API = path.join(web, "app", "dashboard", "admin", "accounting", "_components", "accounting-api.ts");

if (!fs.existsSync(PORT)) {
  console.log(`catch-up-labels: SKIPPED (no API worktree at ${API})`);
  process.exit(0);
}

/** The names inside `export const CATCH_UP_KINDS = [ ... ] as const;`. */
function apiKinds(source) {
  const block = /export const CATCH_UP_KINDS = \[([\s\S]*?)\] as const;/.exec(source);
  if (!block) throw new Error("CATCH_UP_KINDS not found in catch-up-port.ts — has it moved or been renamed?");
  return [...block[1].matchAll(/"([A-Z0-9_]+)"/g)].map((m) => m[1]);
}

/** The keys of `export const CATCH_UP_LABEL: Record<string, string> = { ... };`. */
function webLabelKeys(source) {
  const block = /export const CATCH_UP_LABEL: Record<string, string> = \{([\s\S]*?)\n\};/.exec(source);
  if (!block) throw new Error("CATCH_UP_LABEL not found in accounting-api.ts — has it moved or been renamed?");
  return [...block[1].matchAll(/^\s*([A-Z0-9_]+)\s*:/gm)].map((m) => m[1]);
}

const kinds = apiKinds(fs.readFileSync(PORT, "utf8"));
const labelled = webLabelKeys(fs.readFileSync(WEB_API, "utf8"));

const unlabelled = kinds.filter((k) => !labelled.includes(k));
const orphans = labelled.filter((k) => !kinds.includes(k));

console.log(`catch-up-labels: ${kinds.length} kind(s) in the API, ${labelled.length} labelled in the web.`);

if (unlabelled.length) {
  console.log(`\nNo label in the web (the person would see the constant):`);
  for (const k of unlabelled) console.log(`  ${k}`);
}
if (orphans.length) {
  console.log(`\nLabelled in the web but not a kind in the API (left behind by a rename):`);
  for (const k of orphans) console.log(`  ${k}`);
}

if (unlabelled.length || orphans.length) {
  /*
   * Each case names ITS OWN action. The first version of this said "Add it to CATCH_UP_LABEL" for
   * both, which is the wrong instruction for an orphan — and the owner's rule of 18 November 2026,
   * "a refusal may only name an action that exists", is about a gate's message as much as an API's.
   */
  const file = "app/dashboard/admin/accounting/_components/accounting-api.ts";
  console.log("");
  if (unlabelled.length) console.log(`Add the missing kind(s) to CATCH_UP_LABEL in ${file}.`);
  if (orphans.length) console.log(`Remove the orphaned key(s) from CATCH_UP_LABEL in ${file}, or restore the kind in the API.`);
  console.log("catch-up-labels: FAIL");
  process.exit(1);
}

console.log("\ncatch-up-labels: OK (every kind has a label, and no label is orphaned)");
process.exit(0);
