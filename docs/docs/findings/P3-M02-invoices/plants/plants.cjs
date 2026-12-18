// M02 (#222) plants: node plants.cjs <worktree> <outdir> [--control]
// Each plant: one textual mutation of a money rule's code (asserted to LAND: the file's bytes change), the real-PostgreSQL
// suite run with vitest's JSON reporter, and the named test must FAIL (and, as a control, everything else may pass).
// The file is restored from its exact prior bytes after each plant, and its sha256 asserted equal to before.
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { spawnSync } = require("child_process");
const [W, OUT] = process.argv.slice(2);
const API = path.join(W, "apps/api");
const TEST = "src/areas/pm/invoices/invoices.postgres.test.ts";
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const SERVICE = "src/areas/pm/invoices/infrastructure/service.invoice-register.ts";
const CTL = "src/areas/pm/invoices/presentation/invoices.controller.ts";
const PLANTS = [
  { name: "cancel-keeps-the-balance", rule: "a cancelled Invoice owes nothing", file: SERVICE, from: 'data: { status: "CANCELLED", balance: 0 },', to: 'data: { status: "CANCELLED" },', reddens: "1. cancel" },
  { name: "cancel-leaves-the-entry", rule: "cancelling an Invoice reverses its journal entry", file: SERVICE, from: "await syncInvoiceBooks(tx, { companyId, invoiceId, createdById: byUserId, reason });", to: "void syncInvoiceBooks;", reddens: "1. cancel" },
  { name: "cancel-without-a-reason", rule: "a cancellation says why, before anything is written", file: CTL, from: "if (!reason) {", to: "if (!reason && false) {", reddens: "1. cancel" },
  { name: "cancel-ignores-payments", rule: "an Invoice with Payments is not cancelled", file: SERVICE, from: "await assertInvoiceCancellable(tx, companyId, invoiceId);", to: "void assertInvoiceCancellable;", reddens: "2. cancel" },
  { name: "payments-counted-outside-the-transaction", rule: "the Payments are counted inside the cancel's own transaction, so a Payment it waited for refuses it", file: SERVICE, from: "    return withCashAndBankTransaction(async (tx) => {\n      await assertInvoiceCancellable(tx, companyId, invoiceId);", to: "    await assertInvoiceCancellable(prisma, companyId, invoiceId);\n    return withCashAndBankTransaction(async (tx) => {", reddens: "4b." },
  { name: "money-transaction-isolation-lowered", rule: "a money transaction runs REPEATABLE READ, so the second of two cancels conflicts and is re-run", file: "src/services/financial/cash-and-bank-posting.service.ts", from: 'const POSTGRES_MONEY_TRANSACTION: TransactionOptions = { isolationLevel: "RepeatableRead" };', to: 'const POSTGRES_MONEY_TRANSACTION: TransactionOptions = { isolationLevel: "ReadCommitted" };', reddens: "4a." },
  { name: "delete-allowed", rule: "an Invoice is never deleted, so its number is never free", file: CTL, from: "return res.status(409).json({\n        success: false,\n        code: \"INVOICE_DELETE_NOT_ALLOWED\",", to: "return res.status(200).json({\n        success: true,\n        code: \"INVOICE_DELETE_NOT_ALLOWED\",", reddens: "3. DELETE" },
  { name: "number-not-counted", rule: "each Invoice takes its own number from the counter", file: "src/services/books/document-numbering.ts", from: "data: { lastNumber: { increment: 1 } },", to: "data: { lastNumber: { increment: 0 } },", reddens: "4c." },
  { name: "reminder-for-a-cancelled-invoice", rule: "no reminder asks for money on a cancelled Invoice", file: "src/services/financial/invoice-reminder.service.ts", from: 'if (["PAID", "CANCELLED"].includes(context.invoice.status)) {', to: 'if (["PAID"].includes(context.invoice.status)) {', reddens: "5. send-reminder" },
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
const out = { tool: "m02-plants", suite: TEST, control: { ...control, ok: controlOk }, plants: rows, allRedAndLanded: bad === 0 };
fs.writeFileSync(path.join(OUT, "plants.json"), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify({ control: controlOk, plants: rows.map((r) => `${r.ok ? "RED" : "NOT RED"} ${r.plant}`), allRedAndLanded: bad === 0 }, null, 1));
process.exit(bad === 0 ? 0 : 1);
