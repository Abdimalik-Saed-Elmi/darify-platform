#!/usr/bin/env node
// Renders demo/locked-out/results.json (from locked-sweep.mjs) as compact markdown tables on stdout.
//   node demo/locked-render.mjs [results.json]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const file = process.argv[2] || path.join(here, "locked-out", "results.json");
const rows = JSON.parse(fs.readFileSync(file, "utf8"));
const passes = [...new Set(rows.map((r) => r.pass))];
const out = [];
for (const pass of passes) {
  const mine = rows.filter((r) => r.pass === pass);
  out.push(`\n## pass ${pass}`);
  const st = mine.find((r) => r.kind === "state");
  if (st) out.push(`entitlements: ${JSON.stringify(st.entitlements)}`);
  const menu = mine.find((r) => r.kind === "menu");
  if (menu) out.push(`menu: assoc section ${menu.assocSection ? "PRESENT" : "absent"}, real estate section ${menu.salesSection ? "PRESENT" : "absent"}; module hrefs in page: ${menu.hrefs.length}`);
  out.push("\n### API (company admin unless noted)\n| surface | module | login | path | result | leak | patterns |\n|---|---|---|---|---|---|---|");
  for (const r of mine.filter((x) => x.kind === "api" && !x.write)) out.push(`| ${r.surface} | ${r.module} | ${r.login} | \`${r.path}\` | ${r.result} | ${(r.leak || []).join("; ")} | ${(r.patterns || []).join(" ")} |`);
  const w = mine.filter((x) => x.kind === "api" && x.write);
  if (w.length) { out.push("\n### API writes (admin, empty body)\n| surface | module | call | result | refused by the switch | expected |\n|---|---|---|---|---|---|"); for (const r of w) out.push(`| ${r.surface} | ${r.module} | ${r.write} \`${r.path}\` | ${r.result} | ${r.refused} | ${r.expectRefusal} |`); }
  const web = mine.filter((x) => x.kind === "web");
  if (web.length) { out.push("\n### Web direct URL\n| surface | module | login | route | landed | rows | leak | write buttons | head |\n|---|---|---|---|---|---|---|---|---|"); for (const r of web) out.push(`| ${r.surface} | ${r.module} | ${r.login} | \`${r.route}\` | ${r.landed || ""} | ${r.tableRows ?? ""} | ${(r.leak || []).join("; ")}${r.error ? "ERR " + r.error : ""} | ${(r.writeButtons || []).join(", ")} | ${String(r.head || "").slice(0, 110).replace(/\|/g, "/")} |`); }
}
console.log(out.join("\n"));
