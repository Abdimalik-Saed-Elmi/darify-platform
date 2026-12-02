#!/usr/bin/env node
/*
 * Ticket 68's sweep: every orderBy site that sorts THROUGH AN OPTIONAL TO-ONE RELATION
 * (ticket 63's VIA-OPTIONAL class - a REQUIRED field reached through an optional relation,
 * whose missing-relation NULL the ticket-63 seam cannot reach) must be HANDLED, and the
 * handling must be visible at the site, not assumed.
 *
 * The detector is ticket 63's own committed sweep (sweep-orderby-nullable.mjs --json --prove),
 * run as a child: its VIA-OPTIONAL site list IS the reach, and its in-memory N+1 plant must
 * hold (VIA-OPTIONAL rises by exactly 1 for the planted site, 0 for the negative) or this
 * sweep answers CANNOT. On top of that list, this sweep checks each site's own file:
 *
 *   repartition             the fetch is followed (within a -15..+90 line window) by a
 *                           `mongoMissingRelationOrder(` call and a `Ticket 68` comment -
 *                           the post-fetch stable repartition on the PostgreSQL arm
 *                           (src/lib/missing-relation-sort.ts; the measurement is its warrant).
 *   in-memory-sort-decides  the response order is NOT the database's: the site is followed
 *                           (within a -15..+90 line window) by a `Ticket 68` comment AND the file carries
 *                           its own explicit ADR-028 in-memory placement of building-less rows
 *                           (`Units with no Building (ADR-028)`), identical on both arms.
 *
 * EVERY VIA-OPTIONAL site must appear in HANDLED below with a treatment its file substantiates;
 * a site missing from HANDLED, or whose file no longer substantiates its treatment, is named
 * and the sweep FAILS - that is how the NEXT such sort site reddens this gate.
 *
 * THE N+1 PLANT (this sweep's own, in memory - the tree is never edited): a virtual
 * VIA-OPTIONAL site in a file NOT in HANDLED must flip the verdict to FAIL and be named;
 * the NEGATIVE (the same virtual site declared in HANDLED with a treatment its virtual file
 * substantiates) must leave the verdict PASS. Both arms run on every invocation.
 *
 * Output: JSON. EXIT CODE IS THE VERDICT: 0 = every real site handled AND the plant behaved,
 * 1 = a site is unhandled (named), 2 = could not answer. The JSON's `verdict` says the same.
 * Usage: node scripts/m2/sweep-missing-relation-sorts.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const BEFORE = 15; // lines above the site in which its treatment may begin (the query-option comment)
const AFTER = 90; // lines below the site's end in which it must complete (the repartition follows the select block)

/** file (as ticket 63's sweep prints it, forward slashes) -> how ticket 68 handles its site(s). */
const HANDLED = {
  "src/controller/admin/owner/OwnerProfileController.ts": "repartition",
  "src/controller/admin/owner/UnitAssignmentController.ts": "repartition",
  "src/services/report/occupancy-vacancy.service.ts": "repartition",
  // The response order here is selectedLeases' own in-memory sort (ADR-028 placement explicit
  // in the file, both arms); the DB order reaches the output only through a both-engine tie.
  "src/services/financial/bulk-invoice-generate.service.ts": "in-memory-sort-decides",
};

const out = { detector: "scripts/m2/sweep-orderby-nullable.mjs --json --prove (ticket 63's committed sweep)" };
const cannot = (m) => { out.verdict = "CANNOT-ANSWER"; out.reason = m; console.log(JSON.stringify(out, null, 2)); process.exit(2); };

// 1. The detector, with ITS plant required to hold.
let base;
try {
  base = JSON.parse(execFileSync(process.execPath, [path.join(API, "scripts/m2/sweep-orderby-nullable.mjs"), "--json", "--prove"], { cwd: API, maxBuffer: 64 * 1024 * 1024 }).toString());
} catch (e) {
  cannot(`the ticket-63 sweep did not answer: ${String(e).slice(0, 400)}`);
}
if (base.verdict !== "PASS") cannot(`the ticket-63 sweep's own verdict is ${base.verdict}, not PASS`);
const basePlant = base.plant && base.plant["VIA-OPTIONAL"];
if (!basePlant || basePlant.ok !== true || basePlant.planted - basePlant.base !== 1) {
  cannot(`the ticket-63 sweep's VIA-OPTIONAL N+1 plant did not hold: ${JSON.stringify(basePlant)}`);
}
out.ref = base.ref;
out.dirty = base.dirty;
out.detectorPlant_viaOptional = basePlant;

// 2. Treatment checks, against each site's own file.
const substantiates = (treatment, file, endLine, text) => {
  const lines = text.split(/\r?\n/);
  const win = lines.slice(Math.max(0, endLine - 1 - BEFORE), endLine - 1 + AFTER).join("\n");
  if (treatment === "repartition") {
    return /mongoMissingRelationOrder\(/.test(win) && /Ticket 68/.test(win)
      ? null
      : `no mongoMissingRelationOrder(+Ticket 68 comment) within -${BEFORE}..+${AFTER} lines of ${file}:${endLine}`;
  }
  if (treatment === "in-memory-sort-decides") {
    if (!/Ticket 68/.test(win)) return `no Ticket 68 comment within -${BEFORE}..+${AFTER} lines of ${file}:${endLine}`;
    if (!text.includes("Units with no Building (ADR-028)")) return `${file} carries no explicit ADR-028 in-memory placement`;
    return null;
  }
  return `unknown treatment ${treatment}`;
};

const judge = (sites, handledMap, readFile) => {
  const judged = [];
  const problems = [];
  for (const s of sites) {
    const treatment = handledMap[s.file];
    if (!treatment) {
      problems.push(`UNHANDLED VIA-OPTIONAL site: ${s.file}:${s.line} (model ${s.model}, keys ${JSON.stringify(s.classes["VIA-OPTIONAL"])}) - not in this sweep's HANDLED map`);
      judged.push({ ...s, treatment: null, ok: false });
      continue;
    }
    const text = readFile(s.file);
    if (text === null) {
      problems.push(`cannot read ${s.file}`);
      judged.push({ ...s, treatment, ok: false });
      continue;
    }
    const why = substantiates(treatment, s.file, s.endLine, text);
    if (why) problems.push(why);
    judged.push({ ...s, treatment, ok: !why });
  }
  return { judged, problems };
};

const realSites = base.sites.filter((s) => s.classes && s.classes["VIA-OPTIONAL"] && !s.test);
const readReal = (f) => {
  try { return fs.readFileSync(path.join(API, f), "utf8"); } catch { return null; }
};
const real = judge(realSites, HANDLED, readReal);
out.viaOptionalSites = real.judged.map(({ file, line, endLine, model, classes, treatment, ok }) => ({ file, line, endLine, model, keys: classes["VIA-OPTIONAL"], treatment, ok }));
out.problems = real.problems;

// 3. THIS sweep's N+1 plant, in memory.
const virtual = { file: "src/virtual/t68-planted-site.ts", line: 1, endLine: 1, model: "unit", test: false, classes: { "VIA-OPTIONAL": ["name"] } };
const planted = judge([...realSites, virtual], HANDLED, readReal);
const plantFlips = planted.problems.some((p) => p.includes("t68-planted-site.ts"));
const virtualText = [
  "orderBy: [{ building: { name: \"asc\" } }]",
  "// Ticket 68: repartitioned below.",
  "const units = usePostgres ? mongoMissingRelationOrder(fetched, (u) => u.buildingId === null, \"asc\") : fetched;",
].join("\n");
const negative = judge([...realSites, virtual], { ...HANDLED, [virtual.file]: "repartition" }, (f) => (f === virtual.file ? virtualText : readReal(f)));
out.plant = {
  planted: { sites: planted.judged.length, flipsVerdict: plantFlips },
  negative: { problems: negative.problems.length, stillPass: negative.problems.length === real.problems.length },
};
if (!plantFlips) cannot("THE PLANT DID NOT FLIP: a virtual unhandled VIA-OPTIONAL site was not named");
if (!out.plant.negative.stillPass) cannot("THE NEGATIVE MOVED THE VERDICT: a handled virtual site was counted as a problem");

out.verdict = real.problems.length === 0 ? "PASS" : "FAIL";
console.log(JSON.stringify(out, null, 2));
process.exit(out.verdict === "PASS" ? 0 : 1);
