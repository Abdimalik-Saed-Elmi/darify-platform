// #211 plants: node f211-plants.cjs <worktree> <outdir> <base-sha>
// The P3-M01 plants.cjs pattern. A control run of the real-PostgreSQL cash-and-bank suite (all green), then each plant:
// a mutation asserted to LAND (the bytes change), the suite run with vitest's JSON reporter, the named test(s) must
// FAIL and the run must exit non-zero; every mutated file is then restored from its exact prior bytes and its sha256
// asserted equal to before. Needs LEDGER_TOTALS_PG_URL (a scratch database). Verdict: plants.json and the exit code.
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { spawnSync } = require("child_process");
const [W, OUT, BASE] = process.argv.slice(2);
if (!W || !OUT || !BASE) { console.error("usage: node f211-plants.cjs <worktree> <outdir> <base-sha>"); process.exit(2); }
if (!process.env.LEDGER_TOTALS_PG_URL) { console.error("LEDGER_TOTALS_PG_URL is not set"); process.exit(2); }
const API = path.join(W, "apps/api");
const TEST = "src/areas/books/cash-and-bank/cash-and-bank.postgres.test.ts";
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const EVENT = "src/services/books/event-postings.service.ts";
const INFRA = "src/areas/books/cash-and-bank/infrastructure/service.cash-and-bank-books.ts";
const PORT = "src/areas/books/cash-and-bank/application/cash-and-bank-books.ts";
const CTL = "src/areas/books/cash-and-bank/presentation/cash-and-bank.controller.ts";
const atBase = (file) => {
  const r = spawnSync("git", ["show", `${BASE}:apps/api/${file}`], { cwd: W, encoding: "buffer", maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`git show ${BASE}:apps/api/${file} failed`);
  return r.stdout;
};
const PLANTS = [
  { name: "fix-reverted", rule: "the whole #211 fix reverted: the four product files back to their bytes at the base commit (origin/main before the fix)",
    edits: [EVENT, INFRA, PORT, CTL].map((file) => ({ file, whole: () => atBase(file) })),
    reddens: ["7. #211", "7b. #211"] },
  { name: "claim-not-conditional", rule: "the claim matches a retired Transfer too (isDeleted: false dropped from its where): the re-run loser claims it again and reverses both accounts a second time",
    edits: [{ file: EVENT, from: "where: { id: transfer.id, companyId, isDeleted: false },", to: "where: { id: transfer.id, companyId }," }],
    reddens: ["7. #211"] },
  { name: "loser-answered-200", rule: "the controller ignores undoTransfer's false: the losing DELETE answers 200 instead of the sequential 404",
    edits: [{ file: CTL, from: "if (!(await this.books.undoTransfer(companyId, existing, (req as AuthRequest).user?.id))) {", to: "if (!(await this.books.undoTransfer(companyId, existing, (req as AuthRequest).user?.id)) && false) {" }],
    reddens: ["7b. #211"] },
];
fs.mkdirSync(OUT, { recursive: true });
function runSuite(tag) {
  const json = path.join(OUT, `${tag}.json`).replace(/\\/g, "/");
  if (fs.existsSync(json)) fs.unlinkSync(json);
  const r = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", ["vitest", "run", TEST, "--reporter=json", `--outputFile=${json}`], { cwd: API, encoding: "utf8", shell: process.platform === "win32", env: process.env });
  fs.writeFileSync(path.join(OUT, `${tag}.log`), (r.stdout || "") + (r.stderr || ""));
  if (!fs.existsSync(json)) return { exit: r.status, report: null };
  const rep = JSON.parse(fs.readFileSync(json, "utf8"));
  const tests = rep.testResults.flatMap((f) => f.assertionResults.map((a) => ({ title: a.title, status: a.status })));
  return { exit: r.status, report: { numFailedTests: rep.numFailedTests, numPassedTests: rep.numPassedTests, numTotalTests: rep.numTotalTests, tests } };
}
const rows = [];
let bad = 0;
const control = runSuite("control");
const controlOk = control.exit === 0 && !!control.report && control.report.numFailedTests === 0 && control.report.numPassedTests === control.report.numTotalTests && control.report.numTotalTests > 0;
if (!controlOk) bad++;
for (const p of PLANTS) {
  const saved = p.edits.map((e) => ({ e, f: path.join(API, e.file), before: fs.readFileSync(path.join(API, e.file)) }));
  const anchors = saved.map(({ e, before }) => (e.whole ? 1 : before.toString("utf8").split(e.from).length - 1));
  let landed = false, res = null;
  if (anchors.every((n) => n === 1)) {
    try {
      for (const { e, f, before } of saved) fs.writeFileSync(f, e.whole ? e.whole() : before.toString("utf8").replace(e.from, e.to));
      landed = saved.every(({ f, before }) => sha(fs.readFileSync(f)) !== sha(before));
      res = runSuite(p.name);
    } finally {
      for (const { f, before } of saved) fs.writeFileSync(f, before);
    }
  }
  const restored = saved.map(({ e, f, before }) => ({ file: e.file, sha256: sha(before), restored: sha(fs.readFileSync(f)) === sha(before) }));
  const named = res && res.report ? res.report.tests.filter((t) => p.reddens.some((r) => t.title.startsWith(r))) : [];
  const red = named.length === p.reddens.length && named.every((t) => t.status === "failed") && res.exit !== 0;
  const ok = landed && restored.every((r) => r.restored) && red;
  if (!ok) bad++;
  rows.push({ plant: p.name, rule: p.rule, anchorCounts: anchors, landed, restored, exit: res && res.exit, failed: res && res.report && res.report.numFailedTests, reddens: p.reddens, namedTests: named, red, ok });
}
const out = { tool: "f211-plants", base: BASE, suite: TEST, control: { ...control, ok: controlOk }, plants: rows, allRedAndLanded: bad === 0 };
fs.writeFileSync(path.join(OUT, "plants.json"), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify({ control: controlOk, plants: rows.map((r) => `${r.ok ? "RED" : "NOT RED"} ${r.plant}`), allRedAndLanded: bad === 0 }, null, 1));
process.exit(bad === 0 ? 0 : 1);
