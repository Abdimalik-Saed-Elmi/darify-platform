#!/usr/bin/env node
/*
 * M2 lane `m2-settings` - MEASURE WHICH POINTERS ARE VOLATILE, rather than assume it.
 *
 * A `mask-volatile` rule is honest only if the value differs between two reads of the SAME side:
 * that is what makes it a property of the process or the clock and not of the database. So this
 * reads each route that carries a mask THREE times from EACH harness side, flattens every body to
 * JSON-pointer -> value, and lists the pointers whose value is not the same across that side's own
 * reads. It then requires, per route, that the measured set on EACH side EQUALS the set of
 * mask-volatile rules rules-m2-settings.ts declares for that route:
 *
 *   - a mask on a pointer that did NOT vary is a mask hiding a real comparison -> FAIL;
 *   - a pointer that varies with no mask would make the comparator's verdict a coin toss -> FAIL.
 *
 * WHY THE READS ARE SPACED BY TRAFFIC (found by this probe's first run, 1 December 2026): with
 * three reads 25 ms apart, /health's heapTotal and arrayBuffers did NOT move, while uptime,
 * timestamp, rss, heapUsed and external did. Those two are still process memory figures, but they
 * change as the process allocates rather than with the clock, so a probe that only waits cannot
 * see them move. Between consecutive reads this probe now issues ${SPACER} GETs of
 * /api/v1/global/settings/email-templates to the SAME side - an ordinary read of this lane,
 * which the runbook's drift step proves writes nothing to either database. A pointer that moves
 * under that traffic, with no database change at all, is a property of the process, not of the
 * data. The gate is unchanged: measured set must EQUAL declared masks on both sides.
 *
 * The principal is the role alone (x-harness-user-role: GLOBAL_ADMIN): getSystemHealth and
 * exportSystemConfig read no user field, and authorize(GLOBAL_ADMIN) judges the role. GET only.
 *
 *   node measure-volatile-settings.mjs
 *   env AB_MONGO_BASE, AB_POSTGRES_BASE
 *   exit 0 = measured set equals declared masks on both sides; 1 = it does not; 2 = cannot answer.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RULES = fs.readFileSync(path.join(HERE, "..", "ab-comparator", "rules-m2-settings.ts"), "utf8");
const SIDES = { mongo: process.env.AB_MONGO_BASE || "http://127.0.0.1:4721", postgres: process.env.AB_POSTGRES_BASE || "http://127.0.0.1:4722" };
const ROUTES = { R_HEALTH: "/api/v1/global/settings/health", R_EXPORT: "/api/v1/global/settings/export" };
const READS = 3;
const SPACER = Number(process.env.M2_VOLATILE_SPACER || 40);
const SPACER_ROUTE = "/api/v1/global/settings/email-templates";

// The declared masks, read out of the rules file's own text: kind, route constant, pointer.
const declared = new Map(Object.values(ROUTES).map((r) => [r, new Set()]));
for (const m of RULES.matchAll(/kind:\s*"mask-volatile",\s*route:\s*(R_[A-Z]+),\s*pointer:\s*"([^"]+)"/g)) {
  const route = ROUTES[m[1]];
  if (!route) {
    console.log(`MEASURE-VOLATILE CANNOT ANSWER: a mask names route constant ${m[1]}, which this probe does not read`);
    process.exit(2);
  }
  declared.get(route).add(m[2]);
}
const declaredCount = [...declared.values()].reduce((a, s) => a + s.size, 0);
if (!declaredCount) {
  console.log("MEASURE-VOLATILE CANNOT ANSWER: rules-m2-settings.ts declares no mask-volatile rule");
  process.exit(2);
}

const flatten = (v, at = "", out = {}) => {
  if (v !== null && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) flatten(x, `${at}/${k}`, out);
    if (!Object.keys(v).length) out[at] = JSON.stringify(v);
  } else out[at] = JSON.stringify(v);
  return out;
};

let bad = 0;
console.log(`# ${READS} reads per side per route, ${SPACER} GETs of ${SPACER_ROUTE} to the same side between consecutive reads; declared masks read from rules-m2-settings.ts: ${declaredCount}`);
for (const route of Object.values(ROUTES)) {
  for (const [side, base] of Object.entries(SIDES)) {
    const reads = [];
    for (let i = 0; i < READS; i++) {
      let res;
      try {
        res = await fetch(`${base}${route}`, { headers: { "x-harness-user-role": "GLOBAL_ADMIN" } });
      } catch (e) {
        console.log(`MEASURE-VOLATILE CANNOT ANSWER: ${side} ${route}: ${e.message}`);
        process.exit(2);
      }
      if (res.status !== 200) {
        console.log(`MEASURE-VOLATILE CANNOT ANSWER: ${side} ${route} answered ${res.status}`);
        process.exit(2);
      }
      reads.push(flatten(await res.json()));
      if (i < READS - 1) {
        for (let k = 0; k < SPACER; k++) {
          const sp = await fetch(`${base}${SPACER_ROUTE}`, { headers: { "x-harness-user-role": "GLOBAL_ADMIN" } });
          await sp.arrayBuffer();
        }
      }
    }
    const pointers = [...new Set(reads.flatMap((r) => Object.keys(r)))].sort();
    const varied = pointers.filter((p) => new Set(reads.map((r) => r[p])).size > 1);
    const want = [...declared.get(route)].sort();
    const ok = JSON.stringify(varied) === JSON.stringify(want);
    if (!ok) bad++;
    console.log(`${ok ? "ok  " : "BAD "} ${side.padEnd(8)} ${route}: ${pointers.length} pointer(s), ${varied.length} varied between reads of this side: ${JSON.stringify(varied)}`);
    if (!ok) console.log(`        declared masks: ${JSON.stringify(want)}`);
    for (const p of varied) console.log(`        ${side} ${p}: ${reads.map((r) => r[p]).join(" | ")}`);
  }
}
console.log(bad ? `MEASURE-VOLATILE FAIL: ${bad} side/route pair(s) where the measured volatile set is not the declared mask set` : "MEASURE-VOLATILE PASS: on both sides, the pointers that vary between reads of the same side are exactly the declared masks");
process.exit(bad ? 1 : 0);
