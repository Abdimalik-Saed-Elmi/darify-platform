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
 * sweep answers CANNOT. On top of that list, this sweep checks each site's own file.
 *
 * HARDENED after the PR #52 review (item 3) - the first cut keyed HANDLED by file alone and
 * grepped a window for the call name, so a site with DB paging restored on both arms, or with
 * the repartition direction flipped, still swept PASS. Now:
 *   - a HANDLED entry is matched by file AND the site's own orderBy text (not by line number,
 *     which drifts), so a second VIA-OPTIONAL site appearing in the same file is UNHANDLED;
 *   - `repartition` requires, in a -15..+90 line window of the site: a `Ticket 68` comment,
 *     a `mongoMissingRelationOrder(` call whose direction LITERAL EQUALS the direction of the
 *     `building: { name: ... }` key it rides (a flipped direction is named), and - for a site
 *     declared `paged` - the `usePostgres ? {}` conditional that drops skip/take on the
 *     PostgreSQL arm (DB paging restored on both arms is named);
 *   - `two-block` (ticket 70, the bounded successor for the PAGED sites) requires, in the same
 *     window: a `Ticket 70` comment, a `pageAcrossMissingRelation({ ... direction: "asc"|"desc" })`
 *     call whose direction equals the orderBy's, the relation block predicates (`building: { is:
 *     null }` and `isNot: null`), and the `if (usePostgres)` guard that keeps MongoDB's one query;
 *   - `in-memory-sort-decides` requires the `Ticket 68` comment at the site AND the file's own
 *     explicit ADR-028 placement of building-less rows.
 * The two review sabotages are committed as controls beside this sweep's own plant:
 * sweep/sabotage-paging-restored.json and sweep/sabotage-direction-flipped.json, each FAIL
 * exit 1 naming the sabotaged site, with the clean PASS re-run after each revert.
 *
 * THE N+1 PLANT (this sweep's own, in memory - the tree is never edited): a virtual
 * VIA-OPTIONAL site in a file NOT in HANDLED must flip the verdict to FAIL and be named;
 * the NEGATIVE (the same virtual site declared in HANDLED with a treatment its virtual file
 * substantiates) must leave the verdict PASS. Both arms run on every invocation.
 *
 * Output: JSON. EXIT CODE IS THE VERDICT: 0 = every real site handled AND the plant behaved,
 * 1 = a site is unhandled or unsubstantiated (named), 2 = could not answer. The JSON's
 * `verdict` says the same.
 * Usage: node scripts/m2/sweep-missing-relation-sorts.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const BEFORE = 15; // lines above the site in which its treatment may begin (the query-option comment)
const AFTER = 90; // lines below the site's end in which it must complete (the repartition follows the select block)

/**
 * The handled sites: matched by file AND the site's own orderBy text (orderByMarker tests the
 * lines the detector attributed to the site), never by line number.
 * `paged: true` = the site pages in the query on MongoDB and must therefore carry the
 * `usePostgres ? {}` skip/take drop on the PostgreSQL arm.
 */
const HANDLED = [
  // Ticket 70: the two PAGINATED sites page the missing and present blocks separately (bounded).
  { file: "src/controller/admin/owner/OwnerProfileController.ts", orderByMarker: /unit:\s*\{\s*building:\s*\{\s*name:/, treatment: "two-block", paged: true },
  { file: "src/controller/admin/owner/UnitAssignmentController.ts", orderByMarker: /\{\s*building:\s*\{\s*name:/, treatment: "two-block", paged: true },
  { file: "src/services/report/occupancy-vacancy.service.ts", orderByMarker: /\{\s*building:\s*\{\s*name:/, treatment: "repartition", paged: false },
  // The response order here is selectedLeases' own in-memory sort (ADR-028 placement explicit
  // in the file, both arms); the DB order reaches the output only through both-engine ties.
  { file: "src/services/financial/bulk-invoice-generate.service.ts", orderByMarker: /unit:\s*\{\s*building:\s*\{\s*name:/, treatment: "in-memory-sort-decides", paged: false },
];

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

// 2. Treatment checks, against each site's own file and its own orderBy text.
const substantiates = (entry, s, text) => {
  const lines = text.split(/\r?\n/);
  const siteText = lines.slice(s.line - 1, s.endLine).join("\n");
  const win = lines.slice(Math.max(0, s.endLine - 1 - BEFORE), s.endLine - 1 + AFTER).join("\n");
  const at = `${s.file}:${s.line}`;
  if (!entry.orderByMarker.test(siteText)) {
    return `the HANDLED entry for ${s.file} does not match this site's own orderBy text at ${at} - a second VIA-OPTIONAL site in the file is NOT covered by the first one's entry`;
  }
  const dirMatch = siteText.match(/building:\s*\{\s*name:\s*["'](asc|desc)["']/);
  if (!dirMatch) return `could not read the building-name direction out of the orderBy at ${at}`;
  const siteDir = dirMatch[1];
  if (entry.treatment === "repartition") {
    if (!/Ticket 68/.test(win)) return `no Ticket 68 comment within -${BEFORE}..+${AFTER} lines of ${at}`;
    const call = win.match(/mongoMissingRelationOrder\([\s\S]{0,400}?["'](asc|desc)["']\s*\)/);
    if (!call) return `no mongoMissingRelationOrder(..., "asc"|"desc") call within -${BEFORE}..+${AFTER} lines of ${at}`;
    if (call[1] !== siteDir) return `REPARTITION DIRECTION FLIPPED at ${at}: the orderBy sorts "${siteDir}" but mongoMissingRelationOrder is called with "${call[1]}"`;
    if (entry.paged && !/usePostgres\s*\?\s*\{\}/.test(win)) {
      return `DB PAGING NOT DROPPED ON THE POSTGRESQL ARM at ${at}: a paged site must carry the \`usePostgres ? {}\` skip/take conditional, or the repartition runs on an already-cut page`;
    }
    return null;
  }
  if (entry.treatment === "two-block") {
    // Ticket 70: the bounded successor of `repartition` for a paged site. The page is read as two
    // separately-paged blocks (the relation missing / present) on the PostgreSQL arm only.
    if (!/Ticket 70/.test(win)) return `no Ticket 70 comment within -${BEFORE}..+${AFTER} lines of ${at}`;
    const call = win.match(/pageAcrossMissingRelation\(\{[\s\S]{0,400}?direction:\s*["'](asc|desc)["']/);
    if (!call) return `no pageAcrossMissingRelation({ ..., direction: "asc"|"desc" }) call within -${BEFORE}..+${AFTER} lines of ${at}`;
    if (call[1] !== siteDir) return `TWO-BLOCK DIRECTION FLIPPED at ${at}: the orderBy sorts "${siteDir}" but pageAcrossMissingRelation is called with "${call[1]}"`;
    if (!/building:\s*\{\s*is:\s*null\s*\}/.test(win) || !/isNot:\s*null/.test(win)) {
      return `NO RELATION BLOCK PREDICATE at ${at}: the blocks must be cut by the relation (\`building: { is: null }\` / \`isNot: null\`), as the sort's LEFT JOIN sees it`;
    }
    if (!/if\s*\(usePostgres\)/.test(win)) return `the two-block read at ${at} is not guarded by \`if (usePostgres)\` - the MongoDB arm must keep its one paged query`;
    return null;
  }
  if (entry.treatment === "in-memory-sort-decides") {
    if (!/Ticket 68/.test(win)) return `no Ticket 68 comment within -${BEFORE}..+${AFTER} lines of ${at}`;
    if (!text.includes("Units with no Building (ADR-028)")) return `${s.file} carries no explicit ADR-028 in-memory placement`;
    return null;
  }
  return `unknown treatment ${entry.treatment}`;
};

const judge = (sites, handled, readFile) => {
  const judged = [];
  const problems = [];
  for (const s of sites) {
    const text = readFile(s.file);
    if (text === null) {
      problems.push(`cannot read ${s.file}`);
      judged.push({ ...s, treatment: null, ok: false });
      continue;
    }
    const lines = text.split(/\r?\n/);
    const siteText = lines.slice(s.line - 1, s.endLine).join("\n");
    const entry = handled.find((h) => h.file === s.file && h.orderByMarker.test(siteText));
    if (!entry) {
      problems.push(`UNHANDLED VIA-OPTIONAL site: ${s.file}:${s.line} (model ${s.model}, keys ${JSON.stringify(s.classes["VIA-OPTIONAL"])}) - no HANDLED entry matches this file AND this site's orderBy text`);
      judged.push({ ...s, treatment: null, ok: false });
      continue;
    }
    const why = substantiates(entry, s, text);
    if (why) problems.push(why);
    judged.push({ ...s, treatment: entry.treatment, paged: entry.paged, ok: !why });
  }
  return { judged, problems };
};

const realSites = base.sites.filter((s) => s.classes && s.classes["VIA-OPTIONAL"] && !s.test);
const readReal = (f) => {
  try { return fs.readFileSync(path.join(API, f), "utf8"); } catch { return null; }
};
const real = judge(realSites, HANDLED, readReal);
out.viaOptionalSites = real.judged.map(({ file, line, endLine, model, classes, treatment, paged, ok }) => ({ file, line, endLine, model, keys: classes["VIA-OPTIONAL"], treatment, paged, ok }));
out.problems = real.problems;

// 3. THIS sweep's N+1 plant, in memory.
const virtual = { file: "src/virtual/t68-planted-site.ts", line: 1, endLine: 1, model: "unit", test: false, classes: { "VIA-OPTIONAL": ["name"] } };
const virtualText = [
  'orderBy: [{ building: { name: "asc" } }]',
  "// Ticket 68: repartitioned below.",
  'const units = usePostgres ? mongoMissingRelationOrder(fetched, (u) => u.building === null, "asc") : fetched;',
].join("\n");
const readPlanted = (f) => (f === virtual.file ? virtualText : readReal(f));
const planted = judge([...realSites, virtual], HANDLED, readPlanted);
const plantFlips = planted.problems.some((p) => p.includes("t68-planted-site.ts"));
const negativeHandled = [...HANDLED, { file: virtual.file, orderByMarker: /\{\s*building:\s*\{\s*name:/, treatment: "repartition", paged: false }];
const negative = judge([...realSites, virtual], negativeHandled, readPlanted);
out.plant = {
  planted: { sites: planted.judged.length, flipsVerdict: plantFlips },
  negative: { problems: negative.problems.length, stillPass: negative.problems.length === real.problems.length },
};
if (!plantFlips) cannot("THE PLANT DID NOT FLIP: a virtual unhandled VIA-OPTIONAL site was not named");
if (!out.plant.negative.stillPass) cannot("THE NEGATIVE MOVED THE VERDICT: a handled virtual site was counted as a problem");

out.verdict = real.problems.length === 0 ? "PASS" : "FAIL";
console.log(JSON.stringify(out, null, 2));
process.exit(out.verdict === "PASS" ? 0 : 1);
