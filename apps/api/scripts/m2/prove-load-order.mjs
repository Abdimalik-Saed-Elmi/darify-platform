#!/usr/bin/env node
/*
 * M2 (worker `m2-accounting`) — THE DECLARED LOAD ORDER IS A GATE, not a comment.
 *
 * THE CLAIM THIS MAKES, in one sentence: in the declared `models` list, every model a row points
 * at appears BEFORE the row's own model — counting the OPAQUE id columns as well as the declared
 * relations.
 *
 * WHY IT HAS TO BE CHECKED, and it is the quiet half of M1c's finding. `migrate-core-manager.mjs`
 * resolves a foreign key through `idMap`, which is filled model by model IN LOAD ORDER. A REQUIRED
 * key whose parent has not loaded yet throws and is therefore safe. An OPTIONAL one does not: the
 * migrator nulls it and counts it as "target outside the set" — which is correct when the target
 * really is outside, and a SILENT DATA LOSS when the target is merely later in the list. Nothing in
 * the schema distinguishes those two cases, and `plan-fixture-models.mjs`'s topological sort cannot
 * either, because an opaque id column has no relation for a sort to walk. So the order is declared
 * by hand and proved here.
 *
 *   node scripts/m2/prove-load-order.mjs <model-set.json>      exit 0 = ordered, 1 = not, 2 = cannot
 *
 * PLANT: `--plant-swap=A,B` swaps two models in the declared order before checking, so the gate's
 * own claim is exercised. It must redden.
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(HERE, "..", "..");
const require = createRequire(path.join(API_ROOT, "package.json"));
const { Prisma } = require(path.join(API_ROOT, "node_modules", ".prisma", "client-postgres"));

const argv = process.argv.slice(2);
const setArg = argv.find((a) => !a.startsWith("--"));
if (!setArg) {
  process.stderr.write("PROVE-LOAD-ORDER-CANNOT-ANSWER: no model-set JSON named\n");
  process.exit(2);
}
const SET = JSON.parse(fs.readFileSync(path.resolve(setArg), "utf8"));
const models = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));

const order = [...SET.models];
const swap = (argv.find((a) => a.startsWith("--plant-swap=")) || "").slice(13);
if (swap) {
  const [a, b] = swap.split(",");
  const i = order.indexOf(a);
  const j = order.indexOf(b);
  if (i < 0 || j < 0) {
    process.stderr.write(`PROVE-LOAD-ORDER-CANNOT-ANSWER: --plant-swap names a model not in the set: ${swap}\n`);
    process.exit(2);
  }
  order[i] = b;
  order[j] = a;
  process.stdout.write(`# PLANT: ${a} and ${b} swapped in the declared order before checking\n`);
}

const position = new Map(order.map((m, i) => [m, i]));
const missing = order.filter((m) => !models.has(m));
if (missing.length) {
  process.stderr.write(`PROVE-LOAD-ORDER-CANNOT-ANSWER: not models of the generated PostgreSQL client: ${missing.join(", ")}\n`);
  process.exit(2);
}

/** Every edge the migrator resolves through idMap: declared relations, then declared opaque ids. */
function edgesOf(name) {
  const out = [];
  const p = models.get(name);
  for (const f of p.fields) {
    if (f.kind !== "object" || (f.relationFromFields || []).length !== 1) continue;
    const scalar = p.fields.find((s) => s.name === f.relationFromFields[0]);
    out.push({ column: f.relationFromFields[0], target: f.type, required: Boolean(scalar?.isRequired), via: "relation" });
  }
  for (const [key, target] of Object.entries(SET.opaqueIdColumns ?? {})) {
    if (key.startsWith("$")) continue;
    const [m, column] = key.split(".");
    if (m !== name) continue;
    if (typeof target !== "string") continue; // null = outside the set; false = not an id here
    const scalar = p.fields.find((s) => s.name === column);
    out.push({ column, target, required: Boolean(scalar?.isRequired), via: "opaque" });
  }
  /*
   * A DISCRIMINATED id column has ONE EDGE PER DISCRIMINATOR VALUE, and this is the half a reader
   * is most likely to miss. `JournalEntry.sourceId` resolves through eleven different models
   * depending on `sourceType`, so JournalEntry must load after ALL ELEVEN - and the first ordering
   * of this lane had it loading at position 26 while Expense was at 30 and OwnerInvoice at 31, so
   * every EXPENSE and OWNER_INVOICE entry would have kept its ObjectId and been counted as
   * "target outside the declared set" when the target was merely later in the list. That is the
   * same mistake the optional-foreign-key case makes, wearing the polymorphic column's hat.
   */
  for (const [key, spec] of Object.entries(SET.discriminatedIdColumns ?? {})) {
    if (key.startsWith("$")) continue;
    const [m, column] = key.split(".");
    if (m !== name) continue;
    const scalar = p.fields.find((s) => s.name === column);
    for (const [kind, target] of Object.entries(spec.map ?? {})) {
      if (typeof target !== "string") continue;
      if (!position.has(target)) continue; // declared outside the set: carried verbatim and counted
      out.push({ column: `${column} (${spec.by}=${kind})`, target, required: Boolean(scalar?.isRequired), via: "discriminated" });
    }
  }
  return out;
}

const problems = [];
let checked = 0;
for (const name of order) {
  for (const e of edgesOf(name)) {
    checked += 1;
    if (!position.has(e.target)) {
      // Declared `null` covers an optional key out of the set; a relation to a model out of the set
      // that is REQUIRED is plan-fixture-models.mjs's hard stop and is caught there too.
      if (e.required) problems.push(`${name}.${e.column} -> ${e.target} is REQUIRED and ${e.target} is not in the set`);
      continue;
    }
    if (e.target === name) continue; // a self reference resolves within the model's own pass
    if (position.get(e.target) > position.get(name)) {
      problems.push(
        `${name}.${e.column} -> ${e.target} (${e.via}, ${e.required ? "required" : "optional"}): ` +
          `${e.target} is at position ${position.get(e.target)} and ${name} is at ${position.get(name)}`,
      );
    }
  }
}

process.stdout.write(`# ${order.length} models, ${checked} resolved edges checked (declared relations + declared opaque ids)\n`);
if (problems.length) {
  process.stdout.write(`# ${problems.length} OUT-OF-ORDER EDGE(S):\n`);
  for (const p of problems) process.stdout.write(`#   ${p}\n`);
  process.stderr.write(`PROVE-LOAD-ORDER-FAIL: ${problems.length} edge(s) point forward in the declared order\n`);
  process.exit(1);
}
process.stdout.write("# PROVE-LOAD-ORDER-PASS: every resolved edge points at an earlier model.\n");
process.exit(0);
