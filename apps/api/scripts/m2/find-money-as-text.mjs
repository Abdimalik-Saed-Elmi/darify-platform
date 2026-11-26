#!/usr/bin/env node
/*
 * M2 (m2-hrm-branches) - MONEY AS TEXT: which STRING leaves of the response bodies carry an amount?
 *
 * The numeric surveys (find-money-pointers, find-untagged-numeric-pointers) see NUMBERS. An earlier
 * lane's plant reddened `"$0.00"` vs `"$0.01"` inside message previews and merge variables - money
 * rendered into a string, which no numeric survey can tag. So this walks every plan's body on both
 * sides and reports each JSON pointer whose STRING value looks like an amount:
 *
 *   - a currency symbol or ISO code next to digits     ($12, USD 12.50, 12.50 USD, SOS 4,000)
 *   - a bare decimal amount                            ("450.00", "1,250.5")
 *
 * ISO dates, times, phone numbers, ids and codes are excluded by shape. It over-reports on purpose:
 * a string it lists is one a person looks at; a string it does not list contains no digit run that
 * could be an amount.
 *
 *   node scripts/m2/find-money-as-text.mjs <comparator-report.json> [--out=<file.json>]
 *
 * Environment: AB_MONGO_BASE, AB_POSTGRES_BASE, M2_PROBE_MONGO_COMPANY_ID,
 * M2_PROBE_POSTGRES_COMPANY_ID. Exit 0 having printed; 2 if it cannot answer. A survey, not a gate.
 */
import fs from "node:fs";

const args = process.argv.slice(2);
const reportPath = args.find((a) => !a.startsWith("--"));
const out = (args.find((a) => a.startsWith("--out=")) || "").slice(6);
const cannot = (m) => {
  process.stderr.write(`MONEY-AS-TEXT-CANNOT-ANSWER: ${m}\n`);
  process.exit(2);
};
const PROVE = args.includes("--prove");
if (!reportPath && !PROVE) cannot("usage: find-money-as-text.mjs <comparator-report.json>");
const SIDES = [
  { name: "mongo", base: process.env.AB_MONGO_BASE, company: process.env.M2_PROBE_MONGO_COMPANY_ID, key: "left" },
  { name: "postgres", base: process.env.AB_POSTGRES_BASE, company: process.env.M2_PROBE_POSTGRES_COMPANY_ID, key: "right" },
];
for (const s of SIDES) if (!PROVE && (!s.base || !s.company)) cannot(`the ${s.name} side needs its base URL and its company id in the environment`);
let report = { perRequest: [] };
if (!PROVE) {
  try {
    report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  } catch (e) {
    cannot(String(e.message));
  }
}

const CURRENCY = /(?:[$€£¥]|\b(?:USD|SOS|EUR|GBP|KES|ETB|AED|SAR|SLSH|SH)\b)\s*-?\d|\d\s*(?:[$€£¥]|\b(?:USD|SOS|EUR|GBP|KES|ETB|AED|SAR|SLSH)\b)/i;
const BARE_DECIMAL = /^\s*-?\d{1,3}(?:,\d{3})*\.\d{1,2}\s*$|^\s*-?\d+\.\d{1,2}\s*$/;
const NOT_MONEY = [
  /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/, // ISO date / datetime
  /^\+?\d[\d\s()-]{6,}$/, // phone number
  /^[a-f0-9]{24}$/i, // ObjectId
  /^c[a-z0-9]{24}$/, // cuid
];

const found = new Map(); // `${side}|${pointer}` -> { samples:Set, routes:Set, kind }
let strings = 0;
function walk(v, pointer, side, route) {
  if (Array.isArray(v)) return v.forEach((x) => walk(x, `${pointer}/[]`, side, route));
  if (v && typeof v === "object") return Object.entries(v).forEach(([k, x]) => walk(x, `${pointer}/${k}`, side, route));
  if (typeof v !== "string") return;
  strings++;
  if (NOT_MONEY.some((rx) => rx.test(v))) return;
  const kind = CURRENCY.test(v) ? "currency-next-to-digits" : BARE_DECIMAL.test(v) ? "bare-decimal" : null;
  if (!kind) return;
  const key = `${side}|${pointer}`;
  if (!found.has(key)) found.set(key, { side, pointer, kind, samples: new Set(), routes: new Set() });
  const f = found.get(key);
  if (f.samples.size < 3) f.samples.add(v.length > 80 ? `${v.slice(0, 80)}...` : v);
  f.routes.add(route);
}

// --prove: the scanner must SEE a planted string and must NOT see a date, a phone or an id.
// A scanner that reports nothing has to be shown able to report something.
if (args.includes("--prove")) {
  walk({ data: [{ preview: "Your balance is $0.01", total: "450.00", note: "USD 12.50 due", when: "2026-11-18T07:52:42.419Z", phone: "+252616666886", id: "6afd5939cb73743928a01f23", name: "Transport" }] }, "", "prove", "/prove");
  const got = [...found.keys()].sort().join(",");
  const want = "prove|/data/[]/note,prove|/data/[]/preview,prove|/data/[]/total";
  process.stdout.write(`MONEY-AS-TEXT-PROVE: saw [${got}]
`);
  process.exit(got === want ? 0 : 1);
}
let bodies = 0;
for (const p of report.perRequest) {
  for (const side of SIDES) {
    const res = await fetch(`${side.base}${p[side.key]}`, { headers: { "x-harness-company-id": side.company } });
    let json = null;
    try {
      json = await res.json();
    } catch {
      continue;
    }
    bodies++;
    walk(json, "", side.name, p.route);
  }
}
const rows = [...found.values()].map((f) => ({ ...f, samples: [...f.samples], routes: [...f.routes].sort() })).sort((a, b) => (a.pointer + a.side).localeCompare(b.pointer + b.side));
const result = {
  gate: "m2-find-money-as-text",
  lane: report.lane,
  plans: report.perRequest.length,
  bodiesRead: bodies,
  stringLeavesRead: strings,
  stringPointersThatLookLikeAnAmount: rows.length,
  rows,
};
if (out) fs.writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
process.stdout.write(`# ${bodies} bodies, ${strings} string leaves, ${rows.length} pointer(s) whose string looks like an amount\n`);
for (const r of rows) process.stdout.write(`${r.side}|${r.pointer}|${r.kind}|${JSON.stringify(r.samples)}|${r.routes.join(" ")}\n`);
process.exit(0);
