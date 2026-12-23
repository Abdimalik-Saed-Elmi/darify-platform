#!/usr/bin/env node
/**
 * OPENS EVERY DASHBOARD PAGE AS EACH ROLE AND LISTS ONLY THE BROKEN ONES (go-live ticket 09).
 *
 *   node harness/page-check.mjs --web <web address> --api <API address> --accounts <file> --out <dir>
 *                               [--role ADMIN] [--only <part of a page's path>] [--tabs 4]
 *
 * The pages are read from app/dashboard, so a new page is checked without touching this file. The accounts file holds
 * one login for each role; keep it, and --out (screenshots of real records), outside the repository:
 *   { "ADMIN": { "email": "...", "password": "...", "appSecret": "<authenticator key in base32, if it has one>" },
 *     "MANAGER": {...}, "PROPERTY_OWNER": {...}, "TENANT": {...}, "UTILITY_ADMIN": {...}, "GLOBAL_ADMIN": {...} }
 *
 * BROKEN: the page or a call it made answered 4xx or 5xx, or got no answer; an error in the console; no content; or the
 *   login was sent back to the sign-in page.
 * NOT CHECKED, never counted as passed: no login for the role, no record of that kind to open, a page that sends a
 *   write as it opens, or the API's request limit was reached.
 * MOVED: the page sent the role on to another page. Listed to be read; not a fault by itself.
 *
 * It changes nothing: after the sign-in every request that is not a read is stopped in the browser.
 * Exit code: 0 every page passed, 1 some are broken, 2 none is broken but some were not checked, or it could not run.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = process.env.PAGE_CHECK_APP_DIR || path.resolve(HERE, "../app");
const CODE_SCRIPT = path.resolve(HERE, "../../../deploy/prove-app-code.mjs");
// As proxy.ts sends each role.
const ROLES = {
  GLOBAL_ADMIN: "/dashboard/global",
  ADMIN: "/dashboard/admin",
  MANAGER: "/dashboard/building_manager",
  PROPERTY_OWNER: "/dashboard/property_owner",
  UTILITY_ADMIN: "/dashboard/utility",
  TENANT: "/dashboard/tenant",
};
// Lists whose name in the API is not the page's own: a record for these pages is taken from the list named here.
const LISTS = {
  branch: ["branches", "buildings"],
  expense: ["expenses"],
  floor: ["buildings"],
  "ledger-accounts": ["accounts", "ledger-accounts"],
  "my-unit": ["units", "my-units"],
  "unit-assignments": ["units"],
  user: ["users"],
};

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const stop = (why) => {
  console.error(`PAGE CHECK COULD NOT RUN: ${why}`);
  process.exit(2);
};
const [web, api, accountsFile, outDir] = ["web", "api", "accounts", "out"].map((name) => arg(name) || stop(`--${name} is needed`));
const WEB = new URL(web).origin;
const API = new URL(api).origin;
const TABS = Number(arg("tabs", 4));
const ONLY = arg("only", "");
const ONE_ROLE = arg("role");
if (!(TABS >= 1)) stop("--tabs must be 1 or more");
if (ONE_ROLE && !ROLES[ONE_ROLE]) stop(`--role is one of ${Object.keys(ROLES).join(", ")}`);
const accounts = JSON.parse(fs.readFileSync(accountsFile, "utf8"));
const OUT = path.resolve(outDir);
fs.mkdirSync(OUT, { recursive: true });

const isParam = (segment) => /^\[.+\]$/.test(segment);
const split = (p) => p.split("/").filter(Boolean);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** What a promise gives, or undefined once the time is up or it failed: one page must never hold up the rest. */
const within = (ms, promise) => Promise.race([promise.catch(() => {}), sleep(ms)]);
// A screenshot brings its tab to the front, so they are taken one at a time.
let lastShot = Promise.resolve();
const screenshot = (page, file) => (lastShot = lastShot.then(() => within(15_000, page.bringToFront().then(() => page.screenshot({ path: path.join(OUT, file) })).then(() => file))));

/** Every page address under app/dashboard; a (group) folder is not part of the address. */
function readRoutes(dir, segments) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return readRoutes(path.join(dir, e.name), /^\(.+\)$/.test(e.name) ? segments : [...segments, e.name]);
    return e.name === "page.tsx" ? [`/${segments.join("/")}`] : [];
  });
}
const ROUTES = [...new Set(readRoutes(path.join(APP, "dashboard"), ["dashboard"]))].sort();

/** The values a seen address gives to the parameters of a route, or null. "/leases/new" is a page, not the Lease "new". */
function valuesFrom(route, address) {
  const want = split(route);
  const got = split(address);
  const last = want.findLastIndex(isParam);
  if (got.length <= last) return null;
  const values = {};
  for (let i = 0; i <= last; i++) {
    if (!isParam(want[i])) {
      if (want[i] !== got[i]) return null;
      continue;
    }
    const named = ROUTES.some((r) => split(r)[i] === got[i] && split(r).slice(0, i).join("/") === want.slice(0, i).join("/"));
    if (named) return null;
    values[want[i]] = got[i];
  }
  return values;
}

/** The address of one real record for a route: from a link a page showed, else from a list the API answered. */
function addressOf(route, seen) {
  if (!split(route).some(isParam)) return route;
  let values = null;
  for (const link of seen.links) if ((values = valuesFrom(route, link))) break;
  if (!values) {
    const segments = split(route);
    values = {};
    for (const [i, segment] of segments.entries()) {
      if (!isParam(segment)) continue;
      const list = segments[i - 1];
      const id = [list, ...(LISTS[list] ?? [])].map((name) => seen.ids.get(name)).find(Boolean);
      if (!id) return null;
      values[segment] = id;
    }
  }
  return `/${split(route).map((s) => values[s] ?? s).join("/")}`;
}

/** The first record of a list in an API answer. */
function firstId(json, depth = 0) {
  if (!json || typeof json !== "object" || depth > 4) return null;
  if (Array.isArray(json)) return typeof json[0]?.id === "string" ? json[0].id : null;
  for (const value of Object.values(json)) {
    const id = firstId(value, depth + 1);
    if (id) return id;
  }
  return null;
}

// Text typed before React takes the page over is lost, so it is read back and typed again until it holds.
async function type(page, selector, value) {
  for (let i = 0; i < 6; i++) {
    await page.locator(selector).fill(value);
    await sleep(700);
    if ((await page.$eval(selector, (el) => el.value).catch(() => null)) === value) return;
  }
  throw new Error(`the field ${selector} would not hold its text`);
}
const appCode = (secret, lastStep) =>
  execFileSync(process.execPath, [CODE_SCRIPT, "code", String(lastStep)], { env: { ...process.env, APP_SECRET: secret }, encoding: "utf8" }).trim();

async function signIn(context, account) {
  const page = await context.newPage();
  const signedIn = () => page.waitForFunction(() => location.pathname.startsWith("/dashboard"), { timeout: 60_000, polling: 250 });
  await page.goto(`${WEB}/auth/sign-in`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await type(page, "#email", account.email);
  await type(page, "#password", account.password);
  await page.click('form button[type="submit"]');
  await page
    .waitForFunction(() => location.pathname.startsWith("/dashboard") || document.querySelector("#app-code"), { timeout: 60_000, polling: 250 })
    .catch(async () => {
      throw new Error(`the sign-in did not go on: ${(await page.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").slice(0, 200)}`);
    });
  if (await page.$("#app-code")) {
    if (!account.appSecret) throw new Error("it asks for the authenticator app, and the accounts file has no appSecret");
    // A code works once: if this one was used a moment ago, the next one is waited for.
    let lastStep = 0;
    for (let attempt = 1; ; attempt++) {
      const code = appCode(account.appSecret, lastStep);
      lastStep = Math.floor(Date.now() / 30_000);
      await type(page, "#app-code", code);
      await page.click('form button[type="submit"]');
      const refused = page.waitForFunction(() => document.querySelector("#app-code")?.value === "", { timeout: 60_000, polling: 250 }).then(() => "refused");
      const result = await Promise.any([signedIn().then(() => "in"), refused]);
      if (result === "in") break;
      if (attempt === 2) throw new Error("the code from the authenticator app was refused twice");
    }
  }
  await page.close();
}

/** Opens one page in a tab of its own and says what is wrong with it. */
async function check(context, address, seen, shot) {
  const page = await context.newPage();
  const faults = new Set();
  const writes = new Set();
  const reading = [];
  let limited = false;
  const ours = (url) => url.startsWith(`${WEB}/`) || url.startsWith(`${API}/`);
  const name = (url) => new URL(url).pathname;
  page.on("dialog", (d) => d.accept().catch(() => {}));
  await page.setViewport({ width: 1366, height: 900 });
  await page.setBypassServiceWorker(true);
  await page.setRequestInterception(true);
  page.on("request", (r) => {
    const read = ["GET", "HEAD", "OPTIONS"].includes(r.method());
    // next-auth's own calls keep the session alive.
    if (read || r.url().startsWith(`${WEB}/api/auth/`)) return void r.continue().catch(() => {});
    if (ours(r.url())) writes.add(`${r.method()} ${name(r.url())}`);
    r.abort("blockedbyclient").catch(() => {});
  });
  page.on("requestfailed", (r) => {
    const why = r.failure()?.errorText ?? "";
    // A read the page itself gave up (it moved on) is no fault.
    if (ours(r.url()) && !/ERR_ABORTED|BLOCKED_BY_CLIENT/.test(why)) faults.add(`no answer (${why}): ${r.method()} ${name(r.url())}`);
  });
  page.on("response", (r) => {
    if (!ours(r.url())) return;
    if (r.status() === 429) limited = true;
    else if (r.status() >= 400) faults.add(`${r.status()}: ${r.request().method()} ${name(r.url())}`);
    else if (r.url().startsWith(`${API}/`) && r.request().method() === "GET" && (r.headers()["content-type"] ?? "").includes("json")) {
      reading.push(
        r.json().then((json) => {
          const id = firstId(json);
          const list = split(name(r.url())).at(-1);
          if (id && !seen.ids.has(list)) seen.ids.set(list, id);
        }, () => {}),
      );
    }
  });
  page.on("pageerror", (e) => faults.add(`error in the page: ${String(e?.message ?? e).split("\n")[0].slice(0, 300)}`));
  page.on("console", (m) => {
    // A failed request is already listed with its address.
    if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) faults.add(`console: ${m.text().split("\n")[0].slice(0, 300)}`);
  });

  let movedTo = null;
  try {
    await page.goto(`${WEB}${address}`, { waitUntil: "domcontentloaded", timeout: 90_000 });
    // Waits run on a timer: a tab behind another is not redrawn, and a wait for a redraw would never end.
    // Quiet for a moment, then something to read. A page that keeps calling is judged as it stands.
    await page.waitForNetworkIdle({ idleTime: 700, timeout: 20_000 }).catch(() => {});
    const content = () => {
      const text = (document.querySelector("main") ?? document.body).innerText.replace(/\s+/g, " ").trim();
      return text.length >= 10 && !/^(please wait|loading)[^a-z]*$/i.test(text);
    };
    const filled = await page.waitForFunction(content, { timeout: 15_000, polling: 250 }).then(() => true, () => false);
    if (!filled) faults.add("no content");
    const at = new URL(page.url()).pathname;
    if (at.startsWith("/auth/")) faults.add("sent back to the sign-in page");
    else if (at !== address) movedTo = at;
    const links = await page.$$eval("a[href]", (all) => all.map((a) => a.href));
    for (const link of links) if (link.startsWith(`${WEB}/dashboard/`)) seen.links.add(new URL(link).pathname);
    await within(5_000, Promise.all(reading));
  } catch (e) {
    faults.add(`did not open: ${String(e?.message ?? e).split("\n")[0]}`);
  }
  let result = { status: "PASSED", movedTo };
  // A page whose write was stopped, or whose calls were refused by the limit, shows faults of this script's making.
  if (limited) result = { status: "NOT CHECKED", why: "the API's request limit was reached (429)", limited: true };
  else if (writes.size) result = { status: "NOT CHECKED", why: `it sends a write as it opens: ${[...writes].join(", ")}`, alsoSeen: [...faults] };
  else if (faults.size) {
    result = { status: "BROKEN", movedTo, faults: [...faults] };
    result.screenshot = await screenshot(page, `${shot}.png`);
  }
  await within(10_000, page.close());
  return result;
}

async function checkRole(browser, role) {
  const routes = ROUTES.filter((r) => (r === ROLES[role] || r.startsWith(`${ROLES[role]}/`)) && r.includes(ONLY));
  const results = [];
  const record = (route, result) => results.push({ role, route, ...result });
  const none = (list, why) => list.forEach((route) => record(route, { status: "NOT CHECKED", why }));
  if (!routes.length) return results;
  if (!accounts[role]) return none(routes, "the accounts file has no login for this role"), results;
  const context = await browser.createBrowserContext();
  const seen = { links: new Set(), ids: new Map() };
  let limited = false;
  try {
    await signIn(context, accounts[role]);
    // Lists come before the pages of one record, which need a record from them.
    let waiting = routes;
    if (ONLY && routes.some((r) => split(r).some(isParam))) {
      const lists = ROUTES.filter((r) => r.startsWith(`${ROLES[role]}/`) && !split(r).some(isParam) && !routes.includes(r));
      const near = lists.filter((r) => routes.some((one) => one.startsWith(`${r}/`)));
      for (const list of near) await check(context, list, seen, "list");
    }
    while (waiting.length && !limited) {
      const ready = waiting.map((route) => ({ route, address: addressOf(route, seen) })).filter((x) => x.address);
      if (!ready.length) break;
      waiting = waiting.filter((route) => !ready.some((x) => x.route === route));
      const worker = async () => {
        for (let next; (next = ready.shift()); ) {
          if (limited) {
            waiting.push(next.route);
            continue;
          }
          const shot = `${role}${next.route.slice(ROLES[role].length).replace(/[^A-Za-z0-9]+/g, "-")}`;
          const result = await check(context, next.address, seen, shot);
          if (result.limited) limited = true;
          record(next.route, { address: next.address, ...result });
          process.stdout.write(result.status === "PASSED" ? "." : result.status === "BROKEN" ? "X" : "?");
        }
      };
      await Promise.all(Array.from({ length: TABS }, worker));
    }
    none(waiting, limited ? "the API's request limit was reached (429)" : "no record of this kind was found to open");
  } catch (e) {
    const done = new Set(results.map((r) => r.route));
    none(routes.filter((r) => !done.has(r)), `${role} could not go on: ${String(e?.message ?? e).split("\n")[0]}`);
  } finally {
    await within(15_000, context.close());
  }
  return results;
}

const browser = await puppeteer.launch({ headless: true, args: ["--no-first-run"] }).catch((e) => stop(e.message));
const results = [];
for (const role of ONE_ROLE ? [ONE_ROLE] : Object.keys(ROLES)) {
  process.stdout.write(`\n${role} `);
  results.push(...(await checkRole(browser, role)));
}
await within(15_000, browser.close());

const of = (status) => results.filter((r) => r.status === status);
const broken = of("BROKEN");
const unchecked = of("NOT CHECKED");
const moved = results.filter((r) => r.movedTo);
const outside = ROUTES.filter((r) => !Object.values(ROLES).some((root) => r === root || r.startsWith(`${root}/`)));
fs.writeFileSync(path.join(OUT, "report.json"), `${JSON.stringify({ web: WEB, api: API, pagesInTheApp: ROUTES.length, outsideEveryRole: outside, results }, null, 2)}\n`);

// The same fault on many pages has one cause: grouped by fault, the commonest first.
const byFault = new Map();
for (const r of broken) for (const f of r.faults) byFault.set(f, [...(byFault.get(f) ?? []), r.route]);
console.log(`\n\nBROKEN (${broken.length})`);
for (const [fault, routes] of [...byFault].sort((a, b) => b[1].length - a[1].length)) console.log(`  ${fault}\n${routes.map((r) => `      ${r}`).join("\n")}`);
console.log(`\nNOT CHECKED (${unchecked.length + outside.length})`);
const byWhy = new Map();
for (const r of unchecked) byWhy.set(r.why, [...(byWhy.get(r.why) ?? []), r.route]);
if (outside.length) byWhy.set("no role's pages: this script does not know them", outside);
for (const [why, routes] of byWhy) console.log(`  ${why}\n${routes.map((r) => `      ${r}`).join("\n")}`);
if (moved.length) console.log(`\nMOVED (${moved.length})\n${moved.map((r) => `  ${r.route} -> ${r.movedTo}`).join("\n")}`);
console.log(`\n${results.length} pages of ${ROUTES.length}: ${of("PASSED").length} passed, ${broken.length} broken, ${unchecked.length} not checked. ${path.join(OUT, "report.json")}`);
if (!results.length) stop("no page matches --role and --only");
process.exit(broken.length ? 1 : unchecked.length || outside.length ? 2 : 0);
