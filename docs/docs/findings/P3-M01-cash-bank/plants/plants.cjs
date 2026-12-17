// M01 plants: node plants.cjs <worktree> <outdir> [--control]
// Each plant: one textual mutation of a money rule's code (asserted to LAND: the file's bytes change), the real-PostgreSQL
// suite run with vitest's JSON reporter, and the named test must FAIL (and, as a control, everything else may pass).
// The file is restored from its exact prior bytes after each plant, and its sha256 asserted equal to before.
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { spawnSync } = require("child_process");
const [W, OUT] = process.argv.slice(2);
const API = path.join(W, "apps/api");
const TEST = "src/areas/books/cash-and-bank/cash-and-bank.postgres.test.ts";
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const PLANTS = [
  { name: "balance-set-not-incremented", rule: "an Account's balance moves by the movement's amount, an increment in the database (planted: the balance SET to the amount)",
    file: "src/services/financial/cash-and-bank-posting.service.ts", from: "data: { balance: { increment: balanceDelta(entry) } },", to: "data: { balance: balanceDelta(entry) },",
    reddens: "3-4." },
  { name: "money-transaction-isolation-lowered", rule: "a money transaction runs REPEATABLE READ, so a concurrent writer of the same Account conflicts and is re-run (the race's B, attempts 2)",
    file: "src/services/financial/cash-and-bank-posting.service.ts", from: "const POSTGRES_MONEY_TRANSACTION: TransactionOptions = { isolationLevel: \"RepeatableRead\" };", to: "const POSTGRES_MONEY_TRANSACTION: TransactionOptions = { isolationLevel: \"ReadCommitted\" };",
    reddens: "5. THE RACE" },
  { name: "opening-account-outside-the-transaction", rule: "an Account and its Opening Balance are one transaction (a refused opening leaves no Account)",
    file: "src/areas/books/cash-and-bank/infrastructure/service.cash-and-bank-books.ts", from: "const account = await tx.account.create({", to: "const account = await prisma.account.create({",
    reddens: "1. POST /accounts" },
  { name: "opening-balance-set-twice", rule: "an Opening Balance is set once",
    file: "src/services/financial/cash-and-bank-posting.service.ts", from: "alreadySet: account.openingDate != null,", to: "alreadySet: false,",
    reddens: "2. POST /:accountId/opening-balance" },
  { name: "earlier-movements-not-rebased", rule: "setting an Opening Balance re-bases every earlier movement's balanceAfter",
    file: "src/services/financial/cash-and-bank-posting.service.ts", from: "data: { balanceAfter: { increment: plan.balanceAdjustment } },", to: "data: { balanceAfter: { increment: 0 } },",
    reddens: "2. POST /:accountId/opening-balance" },
  { name: "transfer-row-outside-the-transaction", rule: "a Transfer, both movements and its journal entry are one transaction (a refused Transfer leaves no BankDeposit)",
    file: "src/areas/books/cash-and-bank/infrastructure/service.cash-and-bank-books.ts", from: "const transfer = await tx.bankDeposit.create({", to: "const transfer = await prisma.bankDeposit.create({",
    reddens: "3-4." },
  { name: "transfer-delete-not-reversed", rule: "deleting a Transfer reverses both accounts and its journal entry",
    file: "src/areas/books/cash-and-bank/infrastructure/service.cash-and-bank-books.ts", from: "undoTransfer(tx, {", to: "(async (_t: unknown, _i: unknown) => undefined)(tx, {",
    reddens: "3-4." },
  { name: "source-account-refusal-skipped", rule: "a Transfer whose source is no live account of the Company's own Book answers its own 400 (\"Source Cash & Bank Account not found\") before any write - planted: the controller's check skipped; postCashAndBank is a second guard and still refuses, so the money rule itself is NOT broken by this plant, only the answer",
    file: "src/areas/books/cash-and-bank/presentation/cash-and-bank.controller.ts", from: "        if (!fromAccount) {", to: "        if (!fromAccount && false) {",
    reddens: "3-4." },
  { name: "association-account-deletable", rule: "an association's account is never deleted",
    file: "src/areas/books/cash-and-bank/presentation/cash-and-bank.controller.ts", from: "if (await this.books.accountBookRef(companyId, existing.id)) {", to: "if (false && (await this.books.accountBookRef(companyId, existing.id))) {",
    reddens: "6b." },
  { name: "test-schema-keeps-full-name-index", rule: "TEST SETUP, not product code: the scratch schema mirrors migrations-postgres/0002 (the payment-method name index is the partial live one); ruling 8 itself is proven against Express by the two ruled comparator scenarios",
    file: TEST, from: 'await raw.$executeRawUnsafe(`DROP INDEX IF EXISTS "payment_method_company_id_name_key"`);', to: "/* planted: the full unique index of 0001 kept */",
    reddens: "6a." },
];
fs.mkdirSync(OUT, { recursive: true });
function runSuite(tag) {
  const json = path.join(OUT, `${tag}.json`).replace(/\\/g, "/");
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
const controlOk = control.exit === 0 && control.report && control.report.numFailedTests === 0 && control.report.numPassedTests === control.report.numTotalTests && control.report.numTotalTests > 0;
if (!controlOk) bad++;
for (const p of PLANTS) {
  const f = path.join(API, p.file);
  const before = fs.readFileSync(f);
  const text = before.toString("utf8");
  const count = text.split(p.from).length - 1;
  let landed = false, res = null;
  if (count === 1) {
    fs.writeFileSync(f, text.replace(p.from, p.to));
    landed = sha(fs.readFileSync(f)) !== sha(before);
    try { res = runSuite(p.name); } finally { fs.writeFileSync(f, before); }
  }
  const restored = sha(fs.readFileSync(f)) === sha(before);
  const named = res && res.report ? res.report.tests.filter((t) => t.title.startsWith(p.reddens)) : [];
  const red = named.length > 0 && named.some((t) => t.status === "failed") && res.exit !== 0;
  const ok = count === 1 && landed && restored && red;
  if (!ok) bad++;
  rows.push({ plant: p.name, rule: p.rule, file: p.file, anchorCount: count, landed, restored, exit: res && res.exit, reddens: p.reddens, namedTests: named, red, ok });
}
const out = { tool: "m01-plants", suite: TEST, control: { ...control, ok: controlOk }, plants: rows, allRedAndLanded: bad === 0 };
fs.writeFileSync(path.join(OUT, "plants.json"), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify({ control: controlOk, plants: rows.map((r) => `${r.ok ? "RED" : "NOT RED"} ${r.plant}`), allRedAndLanded: bad === 0 }, null, 1));
process.exit(bad === 0 ? 0 : 1);
