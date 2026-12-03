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
 *
 * DEFERRED EDGES (ticket 71, BROKEN-81-CAUSES F3). A genuine cycle of relations has NO linear load
 * order - `Company.currentMembershipId -> CompanyMembership` while `CompanyMembership.companyId`
 * points back and is REQUIRED - so the honest options are "the lane is a wall" or "the loader
 * writes that one column in a SECOND PASS, after every model has loaded". The second is only safe
 * when it is DECLARED: the set's `deferredEdges` names the edge (`"Model.column": {target, why}`),
 * the loader writes it NULL in pass 1 and resolves it in pass 2 (verifying every value landed),
 * and THIS GATE ADMITS THE FORWARD EDGE BY THAT NAME AND NO OTHER WAY. An undeclared cycle still
 * exits 1. A declaration that names no real forward edge of the set is STALE and exits 2, so the
 * list cannot quietly outlive the schema. Only an OPTIONAL edge may defer - a required column
 * cannot be written NULL in pass 1 - and declaring a required one exits 2 before anything is
 * believed.
 *
 * AND THE TARGET MUST HAVE A REQUIRED EDGE BACK (PR #54 review round, item 7). A required reverse
 * edge is what makes the pair a CYCLE, and a cycle is the only thing a second pass is for: an
 * optional forward edge with no required edge back is a MIS-ORDERED LIST, whose fix is to move the
 * model earlier. Declaring one exits 2.
 *
 * PLANT: `--plant-undeclare=Model.column` drops that one deferred declaration before checking, so
 * the admission is exercised: the cycle must redden exactly as it did before the declaration.
 *
 * PLANT: `--plant-declare=Model.column,Target` adds a declaration nobody wrote down, for the
 * reverse-required-edge check above: an ordinary optional edge must NOT buy a second pass.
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

// Deferred edges (ticket 71): declared by name, written by the loader in a second pass.
const DEFERRED = {};
for (const [key, spec] of Object.entries(SET.deferredEdges ?? {})) {
  if (key.startsWith("$")) continue;
  DEFERRED[key] = spec;
}
/*
 * PLANT (PR #54 review round, item 7): `--plant-declare=Model.column,Target` adds a deferred
 * declaration that was never written down, so the admission's own narrowness is exercised. An
 * OPTIONAL edge whose target has no REQUIRED edge back is not a cycle - it is a mis-ordered list -
 * and declaring it must exit 2 rather than buy a second pass.
 */
const declarePlant = (argv.find((a) => a.startsWith("--plant-declare=")) || "").slice(16);
if (declarePlant) {
  const [key, target] = declarePlant.split(",");
  if (!key || !target || !key.includes(".")) {
    process.stderr.write(`PROVE-LOAD-ORDER-CANNOT-ANSWER: --plant-declare wants Model.column,Target and got ${declarePlant}\n`);
    process.exit(2);
  }
  DEFERRED[key] = { target, why: "PLANTED by --plant-declare: not a real declaration" };
  process.stdout.write(`# PLANT: ${key} declared deferred onto ${target} before checking\n`);
}
const undeclare = (argv.find((a) => a.startsWith("--plant-undeclare=")) || "").slice(18);
if (undeclare) {
  if (!(undeclare in DEFERRED)) {
    process.stderr.write(`PROVE-LOAD-ORDER-CANNOT-ANSWER: --plant-undeclare names no declared deferred edge: ${undeclare}\n`);
    process.exit(2);
  }
  delete DEFERRED[undeclare];
  process.stdout.write(`# PLANT: the deferred declaration of ${undeclare} dropped before checking\n`);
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

// A deferred declaration is validated BEFORE it admits anything: the model must be in the set,
// the column must be an OPTIONAL scalar (pass 1 writes it NULL), and the declared target must be
// in the set (pass 2 resolves through the id map, which only holds the set's models).
for (const [key, spec] of Object.entries(DEFERRED)) {
  const [m, column] = key.split(".");
  if (!position.has(m)) {
    process.stderr.write(`PROVE-LOAD-ORDER-CANNOT-ANSWER: deferredEdges names ${key} and ${m} is not in the set\n`);
    process.exit(2);
  }
  const scalar = models.get(m).fields.find((s) => s.name === column);
  if (!scalar) {
    process.stderr.write(`PROVE-LOAD-ORDER-CANNOT-ANSWER: deferredEdges names ${key} and ${m} has no column ${column}\n`);
    process.exit(2);
  }
  if (scalar.isRequired) {
    process.stderr.write(`PROVE-LOAD-ORDER-CANNOT-ANSWER: deferredEdges names ${key}, which is REQUIRED - a required column cannot be written NULL in pass 1, so it cannot defer\n`);
    process.exit(2);
  }
  if (typeof spec?.target !== "string" || !position.has(spec.target)) {
    process.stderr.write(`PROVE-LOAD-ORDER-CANNOT-ANSWER: deferredEdges ${key} declares target ${spec?.target}, which is not a model of the set\n`);
    process.exit(2);
  }
  /*
   * AND THE TARGET MUST POINT BACK, REQUIRED - the admission's narrowest claim, added by PR #54's
   * review round (item 7).
   *
   * Without this, the checks above admit ANY optional forward edge: a lane whose model is merely in
   * the wrong place in its `models` list could declare that edge deferred, and the gate would wave
   * it through when the fix was to MOVE THE MODEL EARLIER. That is the opposite of what deferral is
   * for. What makes `Company.currentMembershipId` undeferrable-by-reordering is that
   * `CompanyMembership.companyId` points BACK at Company and is REQUIRED: the two together are a
   * CYCLE, and no permutation of the list resolves a cycle. So a required reverse edge is the thing
   * to insist on - it is the proof that no ordering exists, which is the only ground there is for
   * writing a column in a second pass.
   *
   * It is asked of the TARGET'S OWN EDGES, so the schema answers it, not the model set.
   */
  const backEdges = edgesOf(spec.target).filter((e) => e.target === m);
  if (!backEdges.some((e) => e.required)) {
    const optional = backEdges.map((e) => `${spec.target}.${e.column} (optional)`);
    process.stderr.write(
      `PROVE-LOAD-ORDER-CANNOT-ANSWER: deferredEdges ${key} declares target ${spec.target}, and ${spec.target} has NO REQUIRED EDGE BACK to ${m}` +
        `${optional.length ? ` (only ${optional.join(", ")})` : ""} - so this is not a cycle and no second pass is warranted: ` +
        `${m} and ${spec.target} can be put in an order. Move the model, do not defer the edge.\n`,
    );
    process.exit(2);
  }
}

const problems = [];
const admitted = [];
const deferredUsed = new Set();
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
      const spec = DEFERRED[`${name}.${e.column}`];
      if (spec && spec.target === e.target && !e.required) {
        // ADMITTED BY NAME (ticket 71): the loader writes this column in a second pass.
        deferredUsed.add(`${name}.${e.column}`);
        admitted.push(`${name}.${e.column} -> ${e.target} (${e.via}, optional): DEFERRED by declaration, written in pass 2`);
        continue;
      }
      problems.push(
        `${name}.${e.column} -> ${e.target} (${e.via}, ${e.required ? "required" : "optional"}): ` +
          `${e.target} is at position ${position.get(e.target)} and ${name} is at ${position.get(name)}`,
      );
    }
  }
}

// A declaration that admitted nothing is STALE: the schema no longer has that forward edge, and a
// list that outlives the schema is exactly how an admission widens unnoticed.
const stale = Object.keys(DEFERRED).filter((k) => !deferredUsed.has(k));
if (stale.length) {
  process.stderr.write(`PROVE-LOAD-ORDER-CANNOT-ANSWER: deferredEdges declares ${stale.join(", ")}, which match(es) no forward edge of this order - a stale declaration, remove it\n`);
  process.exit(2);
}

process.stdout.write(`# ${order.length} models, ${checked} resolved edges checked (declared relations + declared opaque ids)\n`);
for (const a of admitted) process.stdout.write(`#   DEFERRED (admitted by name): ${a}\n`);
if (problems.length) {
  process.stdout.write(`# ${problems.length} OUT-OF-ORDER EDGE(S):\n`);
  for (const p of problems) process.stdout.write(`#   ${p}\n`);
  process.stderr.write(`PROVE-LOAD-ORDER-FAIL: ${problems.length} edge(s) point forward in the declared order\n`);
  process.exit(1);
}
process.stdout.write(
  admitted.length
    ? `# PROVE-LOAD-ORDER-PASS: every resolved edge points at an earlier model, except ${admitted.length} DEFERRED edge(s) admitted by name above.\n`
    : "# PROVE-LOAD-ORDER-PASS: every resolved edge points at an earlier model.\n",
);
process.exit(0);
