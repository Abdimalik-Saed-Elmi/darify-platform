#!/usr/bin/env node
/**
 * M3 (Phase 4 started) - THE FIRST SCREEN ON THE NEW STACK, driven in a real browser.
 *
 * Against `pnpm dev:newstack` (web on http://localhost:3000, API on http://localhost:4000: the NestJS
 * gateway over the legacy Express app, both on the scratch PostgreSQL database p202_m3), it:
 *   1. signs in as the admin through the sign-in page;
 *   2. opens the facilities list;
 *   3. creates ONE facility through the New facilities form  -> POST /api/v1/admin/facilities (NestJS);
 *   4. creates TWO in one save                                -> POST /api/v1/admin/facilities/bulk (NestJS);
 *   5. finds each new name in the list (its search box), read back from PostgreSQL by the legacy GET.
 * A screenshot after each step goes to --out; report.json there records every API call the browser made
 * (method, URL, status) and the verdict.
 *
 *   node harness/m3-first-screen.mjs --out <dir>
 *
 * Exit code: 0 every step passed (report.json verdict PASS), 1 a step failed (FAIL), 2 could not run.
 * Uses the puppeteer already in dependencies, as harness/dom-snapshot.mjs does; nothing new is installed.
 */
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer";

const WEB_URL = process.env.NEWSTACK_WEB_URL || "http://localhost:3000";
const API_URL = process.env.NEWSTACK_API_URL || "http://localhost:4000";
const EMAIL = process.env.NEWSTACK_LOGIN_EMAIL || "ahmed@gmail.com";
const PASSWORD = process.env.NEWSTACK_PASSWORD || "Newstack-M3-preview";
const outArg = process.argv.indexOf("--out");
if (outArg < 0 || !process.argv[outArg + 1]) {
  console.error("usage: node harness/m3-first-screen.mjs --out <dir>");
  process.exit(2);
}
const OUT = path.resolve(process.argv[outArg + 1]);
fs.mkdirSync(OUT, { recursive: true });

// To the second: a facility name is unique per company, and two runs in one minute must not collide.
const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
const SINGLE = `M3 gym ${stamp}`;
const BULK = [`M3 shop ${stamp}`, `M3 storage ${stamp}`];
const steps = [];
const calls = [];
const report = (verdict, exitCode, error) => {
  fs.writeFileSync(
    path.join(OUT, "report.json"),
    JSON.stringify(
      {
        verdict,
        exitCode,
        error: error ?? null,
        webUrl: WEB_URL,
        apiUrl: API_URL,
        login: EMAIL,
        created: { single: SINGLE, bulk: BULK },
        steps,
        apiCalls: calls,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`M3 FIRST SCREEN: ${verdict}${error ? ` - ${error}` : ""} (report.json in ${OUT})`);
  process.exit(exitCode);
};

async function settle(page) {
  await page.waitForNetworkIdle({ idleTime: 800, timeout: 60000 }).catch(() => {});
}
async function shot(page, name, what) {
  await settle(page);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false });
  steps.push({ step: name, what, url: new URL(page.url()).pathname });
  console.log(`  ${name}: ${what}`);
}
// Text typed before React hydrates the page is reset by hydration (the inputs are plain useState), so a
// value is typed, given a second, and read back; it is typed again until it holds.
async function fillAndHold(page, selector, value) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    await page.locator(selector).fill(value);
    await new Promise((r) => setTimeout(r, 1000));
    const now = await page.$eval(selector, (el) => el.value).catch(() => null);
    if (now === value) return;
  }
  throw new Error(`${selector} would not hold "${value}"`);
}
async function findInList(page, name) {
  await settle(page);
  await page.goto(`${WEB_URL}/dashboard/admin/facilities`, { waitUntil: "load" });
  await settle(page);
  // The list's own search request is the proof the typed text reached React's state: retried if not.
  for (let attempt = 1; ; attempt++) {
    await fillAndHold(page, 'input[placeholder="Name or description..."]', name);
    const found = await page
      .waitForFunction((n) => document.body.innerText.includes(n), { timeout: 20000 }, name)
      .then(
        () => true,
        () => false,
      );
    if (found) return;
    if (attempt === 3) throw new Error(`"${name}" never appeared in the list`);
    await page.locator('input[placeholder="Name or description..."]').fill("");
  }
}
async function createThroughForm(page, names) {
  await settle(page);
  await page.goto(`${WEB_URL}/dashboard/admin/facilities/new`, { waitUntil: "load" });
  await settle(page);
  for (const [i, n] of names.entries()) await fillAndHold(page, `#name-${i}`, n);
  const want = names.length === 1 ? "/api/v1/admin/facilities" : "/api/v1/admin/facilities/bulk";
  const [res] = await Promise.all([
    page.waitForResponse(
      (r) => r.request().method() === "POST" && new URL(r.url()).pathname === want,
      { timeout: 60000 },
    ),
    page.evaluate(() =>
      [...document.querySelectorAll("button")]
        .find((b) => b.textContent.trim() === "Save facilities")
        .click(),
    ),
  ]);
  if (res.status() !== 201 && res.status() !== 200)
    throw new Error(`${want} answered ${res.status()}: ${await res.text()}`);
  await page.waitForFunction(() => location.pathname === "/dashboard/admin/facilities", {
    timeout: 60000,
  });
  return res;
}

async function main() {
  for (const [label, url] of [
    ["web", `${WEB_URL}/auth/sign-in`],
    ["API", `${API_URL}/health`],
  ]) {
    const ok = await fetch(url)
      .then((r) => r.status < 500)
      .catch(() => false);
    if (!ok)
      report(
        "CANNOT ANSWER",
        2,
        `${label} is not answering at ${url} - start it with pnpm dev:newstack`,
      );
  }
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-gpu"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    page.setDefaultTimeout(90000);
    page.on("dialog", (d) => d.dismiss().catch(() => {}));
    page.on("response", (r) => {
      const u = new URL(r.url());
      if (u.origin === new URL(API_URL).origin && r.request().method() !== "OPTIONS")
        calls.push({
          method: r.request().method(),
          path: u.pathname + u.search,
          status: r.status(),
        });
    });

    await page.goto(`${WEB_URL}/auth/sign-in`, { waitUntil: "load", timeout: 180000 });
    await page.waitForSelector("#email", { timeout: 120000 });
    await page.type("#email", EMAIL, { delay: 5 });
    await page.type("#password", PASSWORD, { delay: 5 });
    await shot(page, "01-sign-in", `the sign-in page, ${EMAIL} entered`);
    await Promise.all([
      page.waitForFunction(() => location.pathname.startsWith("/dashboard"), { timeout: 180000 }),
      page.click('button[type="submit"]'),
    ]);
    await shot(page, "02-signed-in", "signed in: the admin dashboard");

    await page.goto(`${WEB_URL}/dashboard/admin/facilities`, { waitUntil: "load" });
    await page.waitForSelector('input[placeholder="Name or description..."]');
    await shot(page, "03-facilities-list", "the facilities list, read from PostgreSQL");

    await createThroughForm(page, [SINGLE]);
    await shot(
      page,
      "04-created-one",
      `"${SINGLE}" saved through POST /api/v1/admin/facilities (NestJS)`,
    );
    await findInList(page, SINGLE);
    await shot(page, "05-one-listed", `"${SINGLE}" found in the list`);

    await createThroughForm(page, BULK);
    await shot(
      page,
      "06-created-two",
      `${BULK.join(" and ")} saved through POST /api/v1/admin/facilities/bulk (NestJS)`,
    );
    await findInList(page, `M3 `);
    for (const n of [SINGLE, ...BULK])
      await page.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 60000 }, n);
    await shot(page, "07-all-three-listed", "all three new facilities found in the list");
  } catch (e) {
    await browser.close().catch(() => {});
    report("FAIL", 1, e.message);
  }
  await browser.close();
  report("PASS", 0);
}

main().catch((e) => report("CANNOT ANSWER", 2, e.message));
