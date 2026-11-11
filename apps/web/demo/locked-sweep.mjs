#!/usr/bin/env node
/**
 * Locked-state sweep (Brief 13 run 2, item 4): "a company without a module reaches none of its data".
 *
 * Drives a RUNNING demo (guide seed) and proves, surface by surface, that with a module at Current Use
 * none (never sold) or read_only (switched off through the platform API) the Company's users reach no data
 * of that module: by menu, by direct URL, by the API read behind each page, in the books, reports and the
 * unit History. It changes nothing in the app and fixes nothing. It DOES change the demo's entitlements
 * (that is the test), so run it on a throwaway demo.
 *
 *   env  LOCKED_API_DIR   the API worktree (prisma client, for locked-ids.cjs)
 *        LOCKED_DB_URL    mongodb://127.0.0.1:<port>/sukaan_demo?replicaSet=rs0&directConnection=true
 *        LOCKED_API_URL   default http://127.0.0.1:4223/api/v1
 *        LOCKED_WEB_URL   default http://localhost:3223
 *        LOCKED_OUT       output folder (default demo/locked-out); shots go to <out>/shots
 *        LOCKED_PASSES    comma list, default on,assoc_ro,sales_ro,assoc_none,sales_none
 *        LOCKED_SKIP_WEB  "1" to run the API half only
 *   node demo/locked-sweep.mjs
 *
 * Passes (in this order, so no restore of an unsold entitlement is ever needed):
 *   on          both modules active (the baseline: what the data is)
 *   assoc_ro    assoc read_only, sales active           sales_ro   sales read_only, assoc active
 *   assoc_none  assoc entitlement removed, sales active sales_none sales removed too (assoc still removed)
 * It writes <out>/results.json and <out>/results.md. Every wait is bounded; a failed step is recorded.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..");
const API = (process.env.LOCKED_API_URL || "http://127.0.0.1:4223/api/v1").replace(/\/+$/, "");
const WEB = (process.env.LOCKED_WEB_URL || "http://localhost:3223").replace(/\/+$/, "");
const OUT = path.resolve(repo, process.env.LOCKED_OUT || "demo/locked-out");
const SHOTS = path.join(OUT, "shots");
const PASSWORD = process.env.DEMO_PASSWORD || "12345678";
const PASSES = (process.env.LOCKED_PASSES || "on,assoc_ro,sales_ro,assoc_none,sales_none").split(",");
const SKIP_WEB = process.env.LOCKED_SKIP_WEB === "1";
// LOCKED_LEAN=1: a representative subset of web routes and no web sessions for owner, tenant, manager (the dev server compiles slowly on a small machine)
const LEAN = process.env.LOCKED_LEAN === "1" ? new Set(["associations register", "association detail", "listings", "deals", "unit detail + History (unit with assoc events)", "accounting: association ledger account by id", "report: association owner statement", "levy payment receipt", "deal detail"]) : null;
fs.mkdirSync(SHOTS, { recursive: true });

const LOGINS = {
  admin: "ahmed@gmail.com",
  owner: "abdirahman.owner@hamarhomes.test",
  tenant: "hodan.tenant@hamarhomes.test",
  manager: "hassan.manager@hamarhomes.test",
  platform: "platform.staff@sukaan.test",
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ------------------------------------------------------------------------------ helpers
function helper(...args) {
  const out = execFileSync(process.execPath, [path.join(here, "locked-ids.cjs"), ...args], { env: process.env, encoding: "utf8", timeout: 120000 });
  return JSON.parse(out.slice(out.indexOf("{")));
}

async function api(token, method, p, body) {
  const url = p.startsWith("http") ? p : `${API}${p}`;
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, text, json };
}

/** One-line description of a response that never prints the data itself. */
function summarise(r) {
  const j = r.json;
  let shape = "";
  if (j && typeof j === "object") {
    const d = j.data;
    const len = Array.isArray(d) ? d.length : Array.isArray(d?.items) ? d.items.length : Array.isArray(d?.data) ? d.data.length : undefined;
    shape = `success=${j.success}${j.code ? ` code=${j.code}` : ""}${j.error ? ` error="${String(j.error).slice(0, 70)}"` : ""}${len !== undefined ? ` rows=${len}` : d && typeof d === "object" ? ` keys=${Object.keys(d).length}` : ""}`;
  } else shape = `non-json ${r.text.length}b`;
  return `${r.status} ${shape}`;
}

const strings = (v, out = new Set()) => {
  if (typeof v === "string") { if (/[A-Za-z]{4}/.test(v) && v.length >= 6 && v.length <= 80 && !/^[0-9a-f]{24}$/i.test(v) && !/^\d{4}-\d\d-\d\dT/.test(v)) out.add(v); }
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => strings(x, out));
  return out;
};

async function signInWeb(browser, who) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  page.setDefaultTimeout(45000);
  page.on("dialog", (d) => d.accept().catch(() => {}));
  await page.evaluateOnNewDocument(() => {
    const css = document.createElement("style");
    css.textContent = "nextjs-portal, [data-nextjs-toast], [data-nextjs-dev-tools-button] { display: none !important; }";
    document.addEventListener("DOMContentLoaded", () => document.head.appendChild(css));
  });
  await page.goto(`${WEB}/auth/sign-in`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForSelector("#email", { timeout: 90000 });
  await page.type("#email", LOGINS[who], { delay: 4 });
  await page.type("#password", PASSWORD, { delay: 4 });
  await Promise.all([page.waitForFunction(() => location.pathname.startsWith("/dashboard"), { timeout: 240000 }), page.click('button[type="submit"]')]);
  const cookies = await context.cookies();
  const token = cookies.find((c) => c.name === "auth_token")?.value;
  return { context, page, token };
}

async function settle(page) {
  await page.waitForFunction(
    () => !document.querySelector('[class*="animate-pulse"], [aria-busy="true"], [data-loading="true"]') && !/\bLoading\b[^\n]{0,28}(…|\.\.\.)/.test(document.body.innerText),
    { timeout: 30000 },
  ).catch(() => {});
  await sleep(700);
}

// ------------------------------------------------------------------------------ the surfaces
const A = "/admin";
/** API reads behind every surface. {x} placeholders are filled from discovered ids; a read with an unfilled one is skipped. */
const READS = [
  // association (assoc)
  ["assoc", "associations register", `${A}/associations`],
  ["assoc", "association detail", `${A}/associations/{assoc}`],
  ["assoc", "period owners", `${A}/associations/{assoc}/period-owners`],
  ["assoc", "owner statement", `${A}/associations/{assoc}/owners/{person}/statement`],
  ["assoc", "association statement", `${A}/associations/{assoc}/statement`],
  ["assoc", "reconciliations", `${A}/associations/{assoc}/reconciliations`],
  ["assoc", "reconciliations unresolved", `${A}/associations/{assoc}/reconciliations/unresolved`],
  ["assoc", "budgets", `${A}/assoc/associations/{assoc}/budgets`],
  ["assoc", "levies", `${A}/assoc/associations/{assoc}/levies`],
  ["assoc", "levy exclusions", `${A}/assoc/associations/{assoc}/levy-exclusions`],
  ["assoc", "levy notice", `${A}/assoc/associations/{assoc}/levies/{levy}/notice`],
  ["assoc", "levy payments", `${A}/associations/{assoc}/levy-payments`],
  ["assoc", "levy payment receipt", `${A}/associations/{assoc}/levy-payments/{payment}/receipt`],
  ["assoc", "arrears", `${A}/associations/{assoc}/arrears`],
  // real estate (sales)
  ["sales", "listings", `${A}/sales/listings`],
  ["sales", "listing detail", `${A}/sales/listings/{listing}`],
  ["sales", "unit inventory items", `${A}/sales/units/{unit}/inventory-items`],
  ["sales", "deals", `${A}/sales/deals`],
  ["sales", "deal detail", `${A}/sales/deals/{deal}`],
  ["sales", "title rules", `${A}/sales/title/rules`],
  ["sales", "title chain of a unit", `${A}/sales/title/units/{unit}/chain`],
  ["sales", "title chain", `${A}/sales/title/chains/{chain}`],
  ["sales", "title completeness", `${A}/sales/title/chains/{chain}/completeness`],
  ["sales", "double-sale preview", `${A}/sales/title/deals/{deal}/double-sale`],
  ["sales", "holds", `${A}/sales/title/holds`],
  ["sales", "hold detail", `${A}/sales/title/holds/{hold}`],
  ["sales", "hold print", `${A}/sales/title/holds/{hold}/print`],
];
/** Reads that must stay 200 (they are PM or core) but must not CONTAIN a module's data. */
const SHARED = [
  ["history", "unit History, unit with assoc events", `${A}/units/{assocUnit}/history`],
  ["history", "unit History, unit with sales events", `${A}/units/{salesUnit}/history`],
  ["books", "ledger accounts", `${A}/accounting/ledger-accounts`],
  ["books", "chart", `${A}/accounting/chart`],
  ["books", "ledger account history (association book row)", `${A}/accounting/ledger-accounts/{bookLedger}/history`],
  ["books", "journal entry (association book row)", `${A}/accounting/journal-entries/{bookEntry}`],
  ["books", "journal entry (sales deposit row)", `${A}/accounting/journal-entries/{salesEntry}`],
  ["books", "manual journals", `${A}/accounting/manual-journals`],
  ["books", "trial balance", `${A}/accounting/reports/trial-balance`],
  ["books", "balance sheet", `${A}/accounting/reports/balance-sheet`],
  ["books", "profit and loss", `${A}/accounting/reports/profit-and-loss`],
  ["books", "expenses breakdown", `${A}/accounting/reports/expenses`],
  ["books", "health check", `${A}/accounting/reports/health-check`],
  ["books", "cash and bank accounts", `${A}/financial/accounts`],
  ["books", "cash and bank account (association book row)", `${A}/financial/accounts/{bookAccount}`],
  ["report", "account statement (association account)", `${A}/reports/account-statement?accountId={bookAccount}`],
  ["report", "dashboard financials", `${A}/reports/dashboard-financials`],
  ["report", "monthly income", `${A}/reports/monthly-income`],
  ["report", "outstanding", `${A}/reports/outstanding`],
  ["report", "overdue", `${A}/reports/overdue`],
  ["report", "rent collection", `${A}/reports/rent-collection`],
  ["report", "occupancy and vacancy", `${A}/reports/occupancy-vacancy`],
  ["dash", "admin dashboard tiles", `${A}/dashboard`],
  ["core", "units list", `${A}/units`],
  ["core", "owners list", `${A}/owners`],
  ["core", "audit logs", `${A}/audit-logs`],
  ["core", "audit stats", `${A}/audit-logs/stats`],
  ["core", "outbound messages", `${A}/messages`],
  ["core", "module access (the grant screen)", `${A}/module-access`],
];
const WRITES = [
  ["assoc", "create association", "POST", `${A}/associations`, {}],
  ["assoc", "edit association", "PATCH", `${A}/associations/{assoc}`, {}],
  ["assoc", "change membership", "POST", `${A}/associations/{assoc}/membership`, {}],
  ["assoc", "create budget", "POST", `${A}/assoc/associations/{assoc}/budgets`, {}],
  ["assoc", "run levies", "POST", `${A}/assoc/associations/{assoc}/levy-runs`, {}],
  ["assoc", "levy exclusion", "POST", `${A}/assoc/associations/{assoc}/levy-exclusions`, {}],
  ["assoc", "record levy payment", "POST", `${A}/associations/{assoc}/levy-payments`, {}],
  ["assoc", "send arrears reminders", "POST", `${A}/associations/{assoc}/arrears/send-reminders`, {}],
  ["assoc", "run reconciliation", "POST", `${A}/associations/{assoc}/reconciliations`, {}],
  ["sales", "create listing", "POST", `${A}/sales/listings`, {}],
  ["sales", "edit listing", "PATCH", `${A}/sales/listings/{listing}`, {}],
  ["sales", "listing state", "POST", `${A}/sales/listings/{listing}/state`, {}],
  ["sales", "create offer", "POST", `${A}/sales/deals`, {}],
  ["sales", "reserve deal", "POST", `${A}/sales/deals/{deal}/reserve`, {}],
  ["sales", "withdraw deal", "POST", `${A}/sales/deals/{deal}/withdraw`, {}],
  ["sales", "close deal", "POST", `${A}/sales/deals/{deal}/close`, {}],
  ["sales", "create title chain", "POST", `${A}/sales/title/units/{unit}/chain`, {}],
  ["sales", "resolve hold", "POST", `${A}/sales/title/holds/{hold}/resolve`, {}],
  ["sales", "handover sale to pm", "POST", `${A}/units/{unit}/handover`, { to: "pm" }],
];

/** Web routes (admin). `needs` names the placeholders a route uses. */
const WEB_ROUTES = [
  ["assoc", "/dashboard/admin/associations", "associations register", true],
  ["assoc", "/dashboard/admin/associations/new", "new association", false],
  ["assoc", "/dashboard/admin/associations/{assoc}", "association detail", true],
  ["assoc", "/dashboard/admin/associations/{assoc}/owners", "association owners", false],
  ["assoc", "/dashboard/admin/associations/{assoc}/levies", "association levies", false],
  ["assoc", "/dashboard/admin/associations/{assoc}/levy-payments/record", "record levy payment", false],
  ["assoc", "/dashboard/admin/associations/{assoc}/levy-payments/{payment}", "levy payment receipt", false],
  ["assoc", "/dashboard/admin/associations/budgets", "budgets", true],
  ["assoc", "/dashboard/admin/associations/levy-runs", "levy runs", true],
  ["assoc", "/dashboard/admin/associations/payments", "levy payments", true],
  ["assoc", "/dashboard/admin/associations/arrears", "arrears", true],
  ["assoc", "/dashboard/admin/associations/statements", "owner statements", true],
  ["assoc", "/dashboard/admin/associations/reconciliation", "reconciliation", true],
  ["assoc", "/dashboard/admin/reports/association-owner-statement", "report: association owner statement", false],
  ["sales", "/dashboard/admin/real-estate/listings", "listings", true],
  ["sales", "/dashboard/admin/real-estate/listings/new", "new listing", false],
  ["sales", "/dashboard/admin/real-estate/listings/{listing}", "listing detail", true],
  ["sales", "/dashboard/admin/real-estate/listings/{listing}/edit", "edit listing", false],
  ["sales", "/dashboard/admin/real-estate/deals", "deals", true],
  ["sales", "/dashboard/admin/real-estate/deals/new", "new deal", false],
  ["sales", "/dashboard/admin/real-estate/deals/{deal}", "deal detail", true],
  ["sales", "/dashboard/admin/real-estate/deals/{deal}/reserve", "reserve deal", false],
  ["sales", "/dashboard/admin/real-estate/holds", "holds", true],
  ["sales", "/dashboard/admin/real-estate/holds/{hold}", "hold detail", false],
  ["sales", "/dashboard/admin/real-estate/titles", "titles", true],
  ["sales", "/dashboard/admin/real-estate/titles/{chain}", "title chain", false],
  ["history", "/dashboard/admin/units/{assocUnit}", "unit detail + History (unit with assoc events)", true],
  ["history", "/dashboard/admin/units/{salesUnit}", "unit detail + History (unit with sales events)", true],
  ["books", "/dashboard/admin/accounting/ledger-accounts", "accounting: ledger accounts", false],
  ["books", "/dashboard/admin/accounting/ledger-accounts/{bookLedger}", "accounting: association ledger account by id", false],
  ["books", "/dashboard/admin/accounting/chart-of-accounts", "accounting: chart", false],
  ["books", "/dashboard/admin/accounting/manual-journals", "accounting: manual journals", false],
  ["books", "/dashboard/admin/accounting/balance-sheet", "accounting: balance sheet", false],
  ["books", "/dashboard/admin/accounting/profit-and-loss", "accounting: profit and loss", false],
  ["books", "/dashboard/admin/accounting/account-balances", "accounting: account balances", false],
  ["books", "/dashboard/admin/financial/accounts", "cash and bank accounts", false],
  ["report", "/dashboard/admin/reports/account-statement", "report: cash and bank statement", false],
  ["report", "/dashboard/admin/reports/monthly-income", "report: monthly income", false],
  ["dash", "/dashboard/admin", "admin dashboard", false],
  ["module", "/dashboard/admin/module-access", "company module access", false],
];

const WRITE_WORDS = /\b(new|create|add|record|run|edit|save|reserve|withdraw|close|cancel|correct|send|resolve|attach|start|forfeit|approve|post|reverse|issue|change)\b/i;

// ------------------------------------------------------------------------------ one pass
const baseline = { markers: new Set(), ids: {}, pmCorpus: "" };

async function discover(tok) {
  const ids = { ...helper() };
  const first = async (p, pick) => { const r = await api(tok, "GET", p); const d = r.json?.data; const arr = Array.isArray(d) ? d : d?.items || d?.data || d?.listings || d?.deals || d?.holds || d?.associations || []; return { r, row: arr[0], arr }; };
  const out = { ids };
  const as = await first(`${A}/associations`); out.assoc = as.row?.id;
  out.person = undefined;
  if (out.assoc) {
    const po = await api(tok, "GET", `${A}/associations/${out.assoc}/period-owners`);
    const arr = Array.isArray(po.json?.data) ? po.json.data : po.json?.data?.owners || [];
    out.person = arr[0]?.personId || arr[0]?.person?.id || arr[0]?.id;
    const lv = await first(`${A}/assoc/associations/${out.assoc}/levies`); out.levy = lv.row?.id;
    const pay = await first(`${A}/associations/${out.assoc}/levy-payments`); out.payment = pay.row?.id;
  }
  const li = await first(`${A}/sales/listings`); out.listing = li.row?.id; out.unit = li.row?.unitId || li.row?.unit?.id;
  const de = await first(`${A}/sales/deals`); out.deal = de.row?.id;
  const ho = await first(`${A}/sales/title/holds`); out.hold = ho.row?.id;
  if (out.unit) { const ch = await api(tok, "GET", `${A}/sales/title/units/${out.unit}/chain`); out.chain = ch.json?.data?.id || ch.json?.data?.chain?.id; }
  out.assocUnit = ids.assocUnitId; out.salesUnit = ids.salesUnitId || out.unit;
  out.bookLedger = ids.ledger?.[0]?.id; out.bookEntry = ids.entries?.[0]?.id; out.salesEntry = ids.salesEntries?.[0]?.id; out.bookAccount = ids.accounts?.[0]?.id;
  return out;
}
const fillPath = (p, ids) => { let miss = false; const s = p.replace(/\{(\w+)\}/g, (_, k) => { if (!ids[k]) miss = true; return ids[k] || `MISSING_${k}`; }); return miss ? null : s; };

const BOOK_PATTERNS = [/assoc:/i, /ASSOC_/, /SALES_DEPOSIT/, /levy/i, /association/i, /\bdeposit\b/i, /listing/i];

function leakScan(text, ids) {
  const hits = new Set();
  for (const m of baseline.markers) if (text.includes(m)) hits.add(m);
  for (const k of ["bookLedger", "bookEntry", "salesEntry", "bookAccount"]) if (ids[k] && text.includes(ids[k])) hits.add(`id:${k}`);
  return [...hits].slice(0, 12);
}
function patternScan(text) { return BOOK_PATTERNS.filter((re) => re.test(text)).map(String); }

async function apiSweep(label, state, tokens, ids, results) {
  const wantLocked = (mod) => (mod === "assoc" ? state.assoc : mod === "sales" ? state.sales : "on") !== "on";
  const mk = (surface, mod, login, p, r, extra = {}) => ({ pass: label, kind: "api", surface, module: mod, login, path: p, result: summarise(r), status: r.status, ...extra });
  for (const login of ["admin", "owner", "tenant", "manager"]) {
    const tok = tokens[login];
    for (const [mod, name, tpl] of [...READS, ...SHARED]) {
      if (login !== "admin" && !["assoc", "sales"].includes(mod)) continue; // other logins: the module endpoints and the History only
      const p = fillPath(tpl, ids);
      if (!p) { if (login === "admin") results.push({ pass: label, kind: "api", surface: name, module: mod, login, path: tpl, result: "SKIPPED (no id discovered)", status: 0 }); continue; }
      const r = await api(tok, "GET", p);
      let leak = [];
      if (label === "on" && login === "admin" && ["core", "dash"].includes(mod)) baseline.pmCorpus += r.text;
      if (label === "on" && login === "admin") {
        if (mod === "assoc" || mod === "sales") strings(r.json).forEach((s) => baseline.markers.add(s));
      }
      if (label !== "on") {
        if (["assoc", "sales"].includes(mod) && wantLocked(mod) && r.status >= 200 && r.status < 300 && login === "admin") leak = ["module data returned"];
        else if (["assoc", "sales"].includes(mod) && wantLocked(mod) && login === "admin") leak = leakScan(r.text, ids);
        else if (login === "admin" && !["assoc", "sales"].includes(mod)) leak = leakScan(r.text, ids);
      }
      const patterns = login === "admin" && !["assoc", "sales", "core"].includes(mod) ? patternScan(r.text) : [];
      results.push(mk(name, mod, login, p, r, { leak, patterns, bytes: r.text.length }));
    }
  }
  // writes: only in a locked state, and only as the company admin (an empty body, so nothing is created if the gate passes)
  if (label !== "on") {
    for (const [mod, name, method, tpl, body] of WRITES) {
      const p = fillPath(tpl, ids) || tpl.replace(/\{\w+\}/g, "000000000000000000000000");
      const r = await api(tokens.admin, method, p, body);
      const refused = r.status === 403 && /MODULE_/.test(r.text);
      results.push(mk(name, mod, "admin", p, r, { write: method, refused, expectRefusal: wantLocked(mod) || (mod === "sales" && body?.to === "pm" && state.sales !== "on") }));
    }
  }
}

async function webSweep(label, state, browser, sessions, ids, results) {
  const adminPage = sessions.admin.page;
  const menu = async () => adminPage.evaluate(() => {
    const m = {};
    document.querySelectorAll("[data-module]").forEach((e) => { m[e.getAttribute("data-module")] = (e.innerText || "").replace(/\s+/g, " ").slice(0, 160); });
    return { sections: m, text: [...document.querySelectorAll("a")].map((a) => a.getAttribute("href") || "").filter((h) => /associations|real-estate/.test(h)).slice(0, 30) };
  });
  await adminPage.goto(`${WEB}/dashboard/admin`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await settle(adminPage);
  await sleep(1500);
  const m = await menu();
  results.push({ pass: label, kind: "menu", surface: "admin menu", assocSection: "assoc" in m.sections, salesSection: "sales" in m.sections, hrefs: m.text, sectionText: m.sections });
  await adminPage.screenshot({ path: path.join(SHOTS, `${label}__menu.png`) });

  const shotFor = new Set(["associations register", "association detail", "listings", "listing detail", "deals", "levy payments", "unit detail + History (unit with assoc events)", "unit detail + History (unit with sales events)", "accounting: ledger accounts", "report: association owner statement", "company module access", "admin dashboard", "accounting: association ledger account by id", "arrears", "titles"]);
  for (const [mod, tpl, name] of WEB_ROUTES.filter((r) => !LEAN || LEAN.has(r[2]))) {
    const route = fillPath(tpl, ids);
    if (!route) { results.push({ pass: label, kind: "web", surface: name, module: mod, route: tpl, login: "admin", result: "SKIPPED (no id discovered)" }); continue; }
    try {
      await adminPage.goto(WEB + route, { waitUntil: "domcontentloaded", timeout: 120000 });
      await settle(adminPage);
      const info = await adminPage.evaluate(() => ({
        url: location.pathname,
        text: document.body.innerText,
        buttons: [...document.querySelectorAll("main button, main a[href]")].map((e) => (e.innerText || "").replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 60),
        rows: document.querySelectorAll("main table tbody tr").length,
      }));
      const mainText = info.text;
      if (label === "on" && ["dash", "module"].includes(mod)) baseline.pmCorpus += mainText;
      const leak = leakScan(mainText, ids);
      const writeButtons = [...new Set(info.buttons.filter((b) => WRITE_WORDS.test(b)))];
      results.push({ pass: label, kind: "web", surface: name, module: mod, route, login: "admin", landed: info.url, tableRows: info.rows, leak, writeButtons, head: mainText.replace(/\s+/g, " ").slice(0, 260) });
      if (shotFor.has(name) && (label === "on" || label.endsWith("_none") || label.endsWith("_ro"))) await adminPage.screenshot({ path: path.join(SHOTS, `${label}__${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`) });
    } catch (e) {
      results.push({ pass: label, kind: "web", surface: name, module: mod, route, login: "admin", error: String(e.message).slice(0, 160) });
    }
  }
  // other logins, direct URL to the module pages and the unit History
  for (const who of LEAN ? [] : ["owner", "tenant", "manager"]) {
    if (!sessions[who]) { results.push({ pass: label, kind: "web", surface: "direct URL as " + who, module: "assoc,sales", login: who, error: "no web session (sign-in failed)" }); continue; }
    const pg = sessions[who].page;
    for (const [mod, tpl, name] of WEB_ROUTES.filter((r) => ["associations register", "listings", "deals", "levy payments", "titles"].includes(r[2]))) {
      const route = fillPath(tpl, ids);
      if (!route) continue;
      try {
        await pg.goto(WEB + route, { waitUntil: "domcontentloaded", timeout: 120000 });
        await settle(pg);
        const info = await pg.evaluate(() => ({ url: location.pathname, text: document.body.innerText.replace(/\s+/g, " ").slice(0, 200), rows: document.querySelectorAll("table tbody tr").length }));
        results.push({ pass: label, kind: "web", surface: name, module: mod, route, login: who, landed: info.url, tableRows: info.rows, leak: leakScan(info.text, ids), head: info.text });
        if (who === "owner" && name === "associations register" && label === "assoc_none") await pg.screenshot({ path: path.join(SHOTS, `${label}__owner-direct-associations.png`) });
      } catch (e) { results.push({ pass: label, kind: "web", surface: name, module: mod, route, login: who, error: String(e.message).slice(0, 160) }); }
    }
  }
}

async function setState(platformTok, ids, mod, status) {
  if (status === "none") { log(`unsell ${mod}`, JSON.stringify(helper("unsell", mod))); return; }
  const r = await api(platformTok, "PUT", `/global/entitlements/companies/${ids.ids.company.id}/${mod}`, { status: status === "on" ? "active" : "read_only", reason: `locked-state sweep: ${status}` });
  log(`entitlement ${mod} -> ${status}: ${r.status} ${r.text.slice(0, 100)}`);
  if (r.status >= 300) throw new Error(`could not set ${mod} to ${status}`);
}

const PLAN = {
  on: { assoc: "on", sales: "on" },
  assoc_ro: { assoc: "read_only", sales: "on" },
  sales_ro: { assoc: "on", sales: "read_only" },
  assoc_none: { assoc: "none", sales: "on" },
  sales_none: { assoc: "none", sales: "none" },
};

async function main() {
  const browser = await puppeteer.launch({ headless: true, protocolTimeout: 600000, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const sessions = {};
  const tokens = {};
  const results = [];
  try {
    // the API allows only about 10 sign-ins per 15 minutes: the web sign-in token is reused as the API bearer, and cached for reruns
    const cacheFile = process.env.LOCKED_TOKEN_CACHE;
    const cache = cacheFile && fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, "utf8")) : {};
    let plat = cache.platform;
    for (let i = 0; !plat && i < 20; i++) { const r = await api(null, "POST", "/auth/login", { email: LOGINS.platform, password: PASSWORD }); plat = r.json?.data?.token; if (!plat) { log("platform login " + r.status + ", waiting"); await sleep(60000); } }
    if (!plat) throw new Error("no API token for platform");
    tokens.platform = plat; cache.platform = plat;
    sessions.admin = await signInWeb(browser, "admin");
    tokens.admin = sessions.admin.token; cache.admin = tokens.admin;
    log("web signed in admin");
    for (const who of ["owner", "tenant", "manager"]) {
      if (LEAN) { const r = await api(null, "POST", "/auth/login", { email: LOGINS[who], password: PASSWORD }); tokens[who] = r.json?.data?.token; cache[who] = tokens[who]; log("api login " + who + " " + r.status); continue; }
      try { sessions[who] = await signInWeb(browser, who); tokens[who] = sessions[who].token; cache[who] = tokens[who]; log("web signed in " + who); } catch (e) { log("web sign-in failed for " + who + ": " + String(e.message).slice(0, 80)); }
    }
    let ids = null;
    let prev = { assoc: process.env.LOCKED_START_ASSOC || "on", sales: "on" }; // LOCKED_START_ASSOC=read_only when resuming a run that stopped mid-way
    for (const label of PASSES) {
      const want = PLAN[label];
      if (!want) throw new Error(`unknown pass ${label}`);
      if (label !== "on" && baseline.pmCorpus) { for (const m of [...baseline.markers]) if (baseline.pmCorpus.includes(m)) baseline.markers.delete(m); baseline.pmCorpus = ""; log("markers", baseline.markers.size); }
      if (!ids) { ids = await discover(tokens.admin); fs.writeFileSync(path.join(OUT, "ids.json"), JSON.stringify(ids, null, 1)); log("ids", JSON.stringify({ ...ids, ids: undefined })); }
      for (const mod of ["assoc", "sales"]) if (want[mod] !== prev[mod]) await setState(tokens.platform, ids, mod, want[mod]);
      prev = { ...want };
      const e = helper().entitlements; log(`pass ${label}: entitlements`, JSON.stringify(e));
      results.push({ pass: label, kind: "state", entitlements: e });
      await apiSweep(label, want, tokens, ids, results);
      if (!SKIP_WEB) await webSweep(label, want, browser, sessions, ids, results);
      fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 1));
      log(`pass ${label} done: ${results.filter((r) => r.pass === label).length} rows`);
    }
  } finally {
    if (process.env.LOCKED_TOKEN_CACHE) fs.writeFileSync(process.env.LOCKED_TOKEN_CACHE, JSON.stringify(tokens));
    fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 1));
    await browser.close().catch(() => {});
  }
}
main().catch((e) => { console.error("locked-sweep failed:", e); process.exit(1); });
