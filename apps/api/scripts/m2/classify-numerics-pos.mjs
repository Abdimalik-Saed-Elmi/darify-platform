#!/usr/bin/env node
/*
 * M2 (worker `m2-pos`) - EVERY NUMERIC LEAF AND EVERY MONEY-LOOKING STRING in the bodies a judged
 * run compared, CLASSIFIED, keyed by ROUTE AND POINTER. The money map is this script's output.
 *
 * Why not derive-money-pointers.mjs alone: it finds money that IS A COLUMN (leaf key carries a
 * verdict) and keys by pointer only. Five lanes measured what that misses - 47%, 51%, 45%, 29%,
 * 0 of 25. So here every numeric leaf is listed and must end in exactly one class:
 *
 *   derived     the leaf key is a Float field with a verdict in money-verdicts/verdicts.json, on a
 *               model this lane's handlers read (LANE_MODELS) - MONEY, RATE or QUANTITY
 *   by hand     numeric-pointer-rules-pos.json: computed money, computed stock, or NOT-MONEY with
 *               the reason written down, matched by route and pointer
 *
 * A numeric leaf in neither is UNCLASSIFIED and the exit code is 1. A string that looks like money
 * ("$0.00", "12.50") is listed too and must be classified the same way.
 *
 *   node classify-numerics-pos.mjs <dump-dir> <out-money-pointers.json> <out-classified.json>
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..", "..", "..");
const VERDICTS = JSON.parse(fs.readFileSync(path.join(REPO, "docs", "scripts", "money-verdicts", "verdicts.json"), "utf8")).verdicts;
const RULES = JSON.parse(fs.readFileSync(path.join(HERE, "numeric-pointer-rules-pos.json"), "utf8"));
const LANE_MODELS = RULES.laneModels;
const [dumpDir, outMoney, outClassified] = process.argv.slice(2);
if (!dumpDir || !outMoney || !outClassified) { console.error("usage: classify-numerics-pos.mjs <dump-dir> <money.json> <classified.json>"); process.exit(2); }

const byLeaf = new Map();
for (const [key, v] of Object.entries(VERDICTS)) {
  const [model, field] = key.split(".");
  if (!LANE_MODELS.includes(model)) continue;
  if (!byLeaf.has(field)) byLeaf.set(field, []);
  byLeaf.get(field).push(`${key} - ${v.verdict}`);
}
const MONEY_TEXT = /^\s*(?:[$€£]|USD|SOS)?\s*-?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})\s*$|^\s*[$€£]\s*-?\d/;
const rel = (route) => route.replace(/^\/api\/v1\/(admin|manager)\/pos/, "");
const seen = new Map(); // "<relroute> <pointer>" -> { n, sample, sides:Set, text }
function walk(node, ptr, route, side) {
  if (Array.isArray(node)) { for (const el of node) walk(el, ptr + "/[]", route, side); return; }
  if (node && typeof node === "object") { for (const [k, v] of Object.entries(node)) walk(v, ptr + "/" + k, route, side); return; }
  const isNum = typeof node === "number";
  const isMoneyText = typeof node === "string" && MONEY_TEXT.test(node);
  if (!isNum && !isMoneyText) return;
  const key = rel(route) + " " + ptr;
  if (!seen.has(key)) seen.set(key, { n: 0, sample: node, sides: new Set(), text: isMoneyText });
  const s = seen.get(key); s.n++; s.sides.add(side);
}
const files = fs.readdirSync(dumpDir).filter((f) => f.endsWith(".json"));
if (!files.length) { console.error("no dumped bodies in " + dumpDir); process.exit(2); }
for (const f of files) {
  const b = JSON.parse(fs.readFileSync(path.join(dumpDir, f), "utf8"));
  walk(b.left.body, "", b.route, "mongo");
  walk(b.right.body, "", b.route, "postgres");
}
const glob = (pat, s) => { const parts = pat.split("*"); let at = 0; if (!s.startsWith(parts[0])) return false; at = parts[0].length; for (let k = 1; k < parts.length; k++) { const j = k === parts.length - 1 ? (s.endsWith(parts[k]) && s.length - parts[k].length >= at ? s.length - parts[k].length : -1) : s.indexOf(parts[k], at); if (j < 0) return false; at = j + parts[k].length; } return parts.length > 1 || s === pat; };
const used = new Set();
const classified = [];
const money = {};
let unclassified = 0;
for (const [key, s] of [...seen.entries()].sort()) {
  const [route, ptr] = [key.slice(0, key.indexOf(" ")), key.slice(key.indexOf(" ") + 1)];
  const leaf = ptr.split("/").pop();
  const hand = RULES.rules.findIndex((r) => glob(r.route, route) && r.pointers.some((p) => glob(p, ptr)));
  let cls, why, how;
  if (hand >= 0) { used.add(hand); cls = RULES.rules[hand].class; why = RULES.rules[hand].reason; how = "by hand"; }
  else if (byLeaf.has(leaf)) {
    const vs = byLeaf.get(leaf);
    const kinds = [...new Set(vs.map((v) => v.split(" - ")[1]))];
    cls = kinds.length === 1 ? kinds[0] : "AMBIGUOUS:" + kinds.join("/");
    why = vs.join(" / "); how = "derived";
    if (kinds.length !== 1) unclassified++;
  } else { cls = "UNCLASSIFIED"; why = ""; how = "-"; unclassified++; }
  classified.push({ route, pointer: ptr, class: cls, how, occurrences: s.n, sides: [...s.sides].sort().join("+"), sample: s.sample, moneyAsText: s.text, why });
  if (["MONEY", "RATE", "COMPUTED_MONEY", "QUANTITY", "COMPUTED_QUANTITY"].includes(cls)) {
    const label = cls === "QUANTITY" || cls === "COMPUTED_QUANTITY" ? "STOCK" : "MONEY";
    money[route + " " + ptr] = `${label} (${cls}, ${how}): ${why}`;
  }
}
const stale = RULES.rules.map((r, i) => (used.has(i) ? null : r.name)).filter(Boolean);
const tally = {};
for (const c of classified) tally[c.class + " / " + c.how] = (tally[c.class + " / " + c.how] || 0) + 1;
const derivedTagged = classified.filter((c) => c.how === "derived" && c.class !== "UNCLASSIFIED").length;
const handTagged = classified.filter((c) => c.how === "by hand" && /MONEY|QUANTITY/.test(c.class)).length;
fs.writeFileSync(outMoney, JSON.stringify({ note: "Built by classify-numerics-pos.mjs from the bodies of a judged run. Keyed '<route relative to /pos> <pointer>'; build-rules-pos.mjs applies each to both mounts.", pointers: money }, null, 2) + "\n");
fs.writeFileSync(outClassified, JSON.stringify({ dump: dumpDir, numericPointers: classified.length, tally, taggedMoneyOrStock: Object.keys(money).length, taggedByDerivationAlone: derivedTagged, taggedOnlyByHand: handTagged, unclassified, staleHandRules: stale, classified }, null, 2) + "\n");
console.log(JSON.stringify({ numericPointers: classified.length, tally, tagged: Object.keys(money).length, derivedAlone: derivedTagged, onlyByHand: handTagged, unclassified, staleHandRules: stale }, null, 1));
for (const c of classified) if (c.class === "UNCLASSIFIED" || c.class.startsWith("AMBIGUOUS")) console.log("  " + c.class + "  " + c.route + " " + c.pointer + "  sample=" + JSON.stringify(c.sample) + " sides=" + c.sides);
process.exit(unclassified || stale.length ? 1 : 0);
