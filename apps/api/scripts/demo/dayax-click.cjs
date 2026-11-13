/**
 * The Dayax Apartments acceptance walkthrough (Brief 16): "A building is registered once, and works in
 * all three businesses", DRIVEN THROUGH THE SCREENS as the signed-in users.
 *
 *   node scripts/demo/dayax-click.cjs                 every step, from a demo freshly reset and seeded
 *   node scripts/demo/dayax-click.cjs --from 7 --to 9 some steps (it keeps what it learned in .demo/dayax-state.json)
 *   node scripts/demo/dayax-click.cjs --probe /dashboard/admin/owners   print what a screen offers
 *
 * Needs the demo up (API + web) and scripts/demo/dayax-seed.ts run after the reset. scripts/demo/dayax.sh
 * does the lot. Each step takes a screenshot into docs/demo/dayax/NN-step-name.png (DAYAX_SHOTS) and logs
 * "STEP NN ok" or "STEP NN DEFECT: ...". A step that cannot be clicked is a DEFECT. Only so that the later
 * steps can still be attempted, the state it would have produced is then made over the API as the signed-in
 * admin (never the database), logged as "WORKAROUND at step NN", and every later step that leaned on it says so.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const L = require("./dayax-lib.cjs");
const { sleep, state, go, clickText, fill, fillLabel, chooseSelect, chooseSearchable, searchableOptions, pickDate, dateByLabel, waitToast, toasts, shot, bodyText, has, api, waitForText, fieldByLabel, findByText } = L;

// The story lives in its own company, "Dayax Holdings", whose books start on 1 January 2026 (dayax-seed.ts). Every login of it
// ends @dayaxholdings.test, so none can meet a login of the first demo company (Hamar Homes, @hamarhomes.test / ahmed@gmail.com).
const COMPANY_NAME = "Dayax Holdings";
const ADMIN = "ahmed@dayaxholdings.test";
const SECOND_ADMIN = "yusuf.admin@dayaxholdings.test";
const MANAGER = "hassan.manager@dayaxholdings.test";
const A = "/dashboard/admin";

// ------------------------------------------------------------------ the story's numbers
const BUILDING = { name: "Dayax Apartments", code: "DAYAX", location: "Hodan Road", city: "Hamar Weyne", floors: 5, units: 10 };
/** unit number -> buyer, price (USD) and quota (percent). Ten prices total $520,000; quotas total 100.00%. */
const FLATS = [
  { unit: "UNIT 1", buyer: "hodan", price: 55000, quota: "10.42" },
  { unit: "UNIT 2", buyer: "hodan", price: 55000, quota: "10.42" },
  { unit: "UNIT 3", buyer: "hodan", price: 55000, quota: "10.42" },
  { unit: "UNIT 4", buyer: "cali", price: 55000, quota: "10.42" },
  { unit: "UNIT 5", buyer: "cali", price: 55000, quota: "10.42" },
  { unit: "UNIT 6", buyer: "cali", price: 55000, quota: "10.42" },
  { unit: "UNIT 7", buyer: "zahra", price: 50000, quota: "10.41" },
  { unit: "UNIT 8", buyer: "zahra", price: 50000, quota: "10.42" },
  { unit: "UNIT 9", buyer: "faarax", price: 45000, quota: "8.32" },
  { unit: "UNIT 10", buyer: "faarax", price: 45000, quota: "8.33" },
];
const BUYER_NAME = { hodan: "Hodan Cumar", cali: "Cali Nuur", zahra: "Zahra Maxamed", faarax: "Faarax Yuusuf" };
// Created by the handover dialog (step 8), as before: first name.last name@dayaxholdings.test.
const BUYER_LOGIN = { hodan: "hodan.cumar@dayaxholdings.test", cali: "cali.nuur@dayaxholdings.test", zahra: "zahra.maxamed@dayaxholdings.test", faarax: "faarax.yuusuf@dayaxholdings.test" };
// The story's own months: registered January, the sale and the handovers in March (the Real Estate business ends 31 March), the association in June.
const DATES = { registered: "2026-01-15", sold: "2026-03-20", salesEnd: "2026-03-31", association: "2026-06-14", pm: "2026-09-01", leaseStart: "2026-11-01", november: "2026-11-01" };

// ------------------------------------------------------------------ run bookkeeping
const results = [];
let current = null;
const log = (m) => console.log(m);
const pad = (n) => String(n).padStart(2, "0");
function note(text) {
  log(`     ${text}`);
  if (current) current.notes.push(text);
}
function defect(text) {
  log(`STEP ${pad(current.n)} DEFECT: ${text}`);
  current.defects.push(text);
}
function workaround(text) {
  log(`     WORKAROUND at step ${pad(current.n)}: ${text}`);
  current.workarounds.push(text);
  state.data.workarounds = [...new Set([...(state.data.workarounds || []), current.n])];
}

function fixtures() {
  const dir = path.join(os.tmpdir(), "dayax-fixtures");
  fs.mkdirSync(dir, { recursive: true });
  // A 1x1 PNG and a minimal PDF: invented papers, as the demo seed's are.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const files = {};
  // The lobby is a different image from the front (a 2x2 PNG), so the building page cannot fold the two into one.
  const zlib = require("zlib");
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = Buffer.concat([0, 1].map(() => Buffer.from([0, 200, 120, 40, 40, 120, 200])));
  const lobbyPng = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
  for (const n of ["dayax-front.png", "dayax-lobby.png"]) {
    files[n] = path.join(dir, n);
    fs.writeFileSync(files[n], n === "dayax-lobby.png" ? lobbyPng : png);
  }
  for (const n of ["sale-deed-dayax.pdf", "witness-1.pdf", "witness-2.pdf", "district-approval.pdf", "tax-receipt.pdf"]) {
    files[n] = path.join(dir, n);
    fs.writeFileSync(files[n], `%PDF-1.4\n% Sukaan demo paper (invented): ${n}\n%%EOF\n`);
  }
  return files;
}

// ------------------------------------------------------------------ steps
const STEPS = [];
const step = (n, name, title, fn) => STEPS.push({ n, name, title, fn });

module.exports = { step, STEPS, note, defect, workaround, fixtures, BUILDING, FLATS, BUYER_NAME, BUYER_LOGIN, DATES, COMPANY_NAME, ADMIN, SECOND_ADMIN, MANAGER, A, L };
require("./dayax-steps.cjs");
STEPS.sort((a, b) => a.n - b.n);

async function main() {
  const args = process.argv.slice(2);
  const arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
  state.load();
  const browser = await L.launch();
  try {
    if (args.includes("--probe")) {
      const page = await L.signIn(browser, arg("--as", ADMIN));
      await go(page, "/" + arg("--probe").replace(/^\/+/, ""));
      await sleep(Number(arg("--wait", 4000)));
      console.log(JSON.stringify(await L.controls(page), null, 1));
      if (args.includes("--text")) console.log((await bodyText(page)).slice(0, 6000));
      await shot(page, `probe-${arg("--probe").replace(/[^a-z0-9]+/gi, "-").slice(-60)}`);
      return;
    }
    const from = Number(arg("--from", 1));
    const to = Number(arg("--to", 999));
    const ctx = { browser, pages: {}, async page(email = ADMIN) {
      if (!this.pages[email]) this.pages[email] = await L.signIn(browser, email);
      return this.pages[email];
    } };
    for (const s of STEPS) {
      if (s.n < from || s.n > to) continue;
      current = { n: s.n, name: s.name, title: s.title, notes: [], defects: [], workarounds: [], after: (state.data.workarounds || []).filter((w) => w < s.n) };
      log(`\n--- STEP ${pad(s.n)} ${s.title}`);
      let page = null;
      try {
        page = await ctx.page();
        await s.fn(page, ctx);
      } catch (e) {
        defect(`the step stopped: ${e.message}${e.options ? ` (offered: ${e.options.slice(0, 12).join(" | ")})` : ""}`);
      }
      try {
        const p = current.shotPage || page;
        if (p) await shot(p, `${pad(s.n)}-${s.name}`);
      } catch {}
      if (!current.defects.length) log(`STEP ${pad(s.n)} ok${current.after.length ? ` (driven after a workaround at step ${current.after.map(pad).join(", ")})` : ""}`);
      state.data.results = { ...(state.data.results || {}), [s.n]: current };
      state.save();
      results.push(current);
    }
    log("\n=== SUMMARY");
    for (const r of Object.values(state.data.results || {}).sort((a, b) => a.n - b.n)) {
      log(`${pad(r.n)} ${r.title}: ${r.defects.length ? "DEFECT" : "ok"}${r.workarounds.length ? " +workaround" : ""}${r.after && r.after.length ? ` (after workaround at ${r.after.join(",")})` : ""}`);
    }
  } finally {
    await browser.close().catch(() => {});
  }
}

main().catch((e) => {
  console.error("DAYAX_CLICK_FAIL", e);
  process.exit(1);
});
