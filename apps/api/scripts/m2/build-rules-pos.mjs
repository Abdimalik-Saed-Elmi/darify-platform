#!/usr/bin/env node
/*
 * M2 (worker `m2-pos`) - BUILD scripts/ab-comparator/rules-pos.ts from its three sources, so the
 * file is a build product a second person can re-make and not something edited in three places:
 *
 *   rules-generated-pos.txt     generate-resolve-id-rules.mjs's output: the model of each id READ
 *                               OUT OF THE DATA (the collection that holds it), never typed.
 *   rules-by-hand-pos.json      the rules a person decided, each with its reason: the ids the
 *                               generator found in two collections, and the order narrowings.
 *   money-pointers-pos.json     the money map, keyed "<route> <pointer>" (route AND pointer).
 *
 *   node scripts/m2/build-rules-pos.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const gen = fs.readFileSync(path.join(HERE, "rules-generated-pos.txt"), "utf8").split(/\r?\n/).filter((l) => l.trim().startsWith("{ kind:"));
const hand = JSON.parse(fs.readFileSync(path.join(HERE, "rules-by-hand-pos.json"), "utf8")).rules;
const moneyPath = path.join(HERE, "money-pointers-pos.json");
const money = fs.existsSync(moneyPath) ? JSON.parse(fs.readFileSync(moneyPath, "utf8")).pointers : {};
const GROUPS = ["/api/v1/admin/pos", "/api/v1/manager/pos"];
const handLines = [];
for (const r of hand) {
  // A hand rule is written ONCE, relative to /pos, and applies to both mounts: one router instance.
  for (const g of GROUPS) handLines.push("  /* HAND */ " + JSON.stringify({ ...r, route: g + r.route }) + ",");
}
const moneyOut = {};
for (const [k, v] of Object.entries(money)) for (const g of GROUPS) moneyOut[g + k] = v;
const out = `/*
 * THE m2-pos LANE'S NORMALISATION RULES AND MONEY POINTERS. A BUILD PRODUCT: scripts/m2/build-rules-pos.mjs
 * writes it from rules-generated-pos.txt, rules-by-hand-pos.json and money-pointers-pos.json.
 * Do not edit it; edit a source and rebuild. Provenance: docs/docs/findings/M2-pos/.
 */
import type { NormalisationRule } from "./normalisation";

export const POS_RULES: NormalisationRule[] = [
${handLines.join("\n")}
${gen.join("\n")}
];

/** Keyed "<route> <pointer>": route AND pointer, never pointer alone. */
export const POS_MONEY_POINTERS: Record<string, string> = ${JSON.stringify(moneyOut, null, 2)};
`;
fs.writeFileSync(path.join(HERE, "..", "ab-comparator", "rules-pos.ts"), out);
console.log(`rules-pos.ts: ${handLines.length} hand rule(s), ${gen.length} generated, ${Object.keys(moneyOut).length} money pointer(s)`);
