/**
 * Prints the Dayax click-through's step table (markdown) from what the run recorded in .demo/dayax-state.json:
 *   node scripts/demo/dayax-table.cjs > steps.md
 */
const { state } = require("./dayax-lib.cjs");
const s = state.load();
const esc = (t) => String(t).replace(/\|/g, "/").replace(/\s+/g, " ").trim();
const cut = (t, n) => (t.length > n ? t.slice(0, n) + " …" : t);
console.log("| # | Step | Result | What the screen showed (exact text in quotes) |");
console.log("|---|---|---|---|");
for (const r of Object.values(s.results || {}).sort((a, b) => a.n - b.n)) {
  const result = `${r.defects.length ? "DEFECT" : "ok"}${r.workarounds.length ? ", then worked around" : ""}${r.after && r.after.length ? ` (driven after a workaround at step ${r.after.join(", ")})` : ""}`;
  const text = [...r.defects.map((d) => `DEFECT: ${cut(esc(d), 700)}`), ...r.workarounds.map((w) => `WORKAROUND: ${esc(w)}`), ...r.notes.map((n) => cut(esc(n), 420))].join("<br>");
  console.log(`| ${r.n} | ${esc(r.title)} (\`${String(r.n).padStart(2, "0")}-${r.name}.png\`) | ${result} | ${text} |`);
}
if (s.proof) {
  console.log("\nProof, as read off the screens:\n");
  for (const [k, v] of Object.entries(s.proof)) console.log(`- ${k}: ${Array.isArray(v) ? v.join(" || ") : v}`);
}
