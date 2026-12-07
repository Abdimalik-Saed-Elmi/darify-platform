#!/usr/bin/env node
/**
 * Phase 4 - THE BUILDINGS AND UNIT TYPES SCREENS ON THE NEW STACK, driven in a real browser (as M3 drove the
 * facilities screen: harness/m3-first-screen.mjs).
 *
 * Against `pnpm dev:newstack` (web on http://localhost:3000, API on http://localhost:4000: the NestJS gateway over
 * the legacy Express app, both on a scratch PostgreSQL database), it:
 *   1. signs in as the admin through the sign-in page;
 *   2. opens the buildings list (the legacy GET, from PostgreSQL) and picks, from the list's own answer, one
 *      building to edit and one with no units and no staff to delete;
 *   3. edits that building in its edit form - a new name and a cover picture - and saves:
 *        PUT  /api/v1/admin/buildings/:id                 (NestJS)
 *        POST /api/v1/admin/buildings/upload/:id/image    (NestJS)
 *      then finds the new name, with its cover, in the list;
 *   4. deactivates it from the branch screen's row menu - the web app's only caller of the status toggle:
 *        PATCH /api/v1/admin/branches/:id/toggle-status   (NestJS)
 *      then sees it Inactive in the buildings list;
 *   5. deletes the other building from the list's Delete action:
 *        DELETE /api/v1/admin/buildings/:id               (NestJS)
 *      and sees it gone;
 *   6. on the unit types screen, creates one, edits it and deletes it:
 *        POST /api/v1/admin/unit-types/bulk, PUT and DELETE /api/v1/admin/unit-types/:id   (NestJS)
 * Creating a building (POST /api/v1/admin/buildings) is NOT driven: it answers 500 on PostgreSQL until #109.
 * A screenshot after each step goes to --out; report.json there records every API call the browser made (method,
 * URL, status), each write the screens sent with its status, and the verdict.
 *
 *   node harness/m4-buildings-screens.mjs --out <dir>
 *
 * Exit code: 0 every step passed (report.json verdict PASS), 1 a step failed (FAIL), 2 could not run.
 * Uses the puppeteer already in dependencies, as harness/m3-first-screen.mjs does; nothing new is installed.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const WEB_URL = process.env.NEWSTACK_WEB_URL || "http://localhost:3000";
const API_URL = process.env.NEWSTACK_API_URL || "http://localhost:4000";
const EMAIL = process.env.NEWSTACK_LOGIN_EMAIL || "ahmed@gmail.com";
const PASSWORD = process.env.NEWSTACK_PASSWORD || "Newstack-M3-preview";
// The write comparator's own cover picture (a 4x4 PNG, 99 bytes): the upload the B2 port was proved with.
const COVER_PNG = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../api/scripts/p2/write-comparator/fixtures/building-cover.png",
);
const outArg = process.argv.indexOf("--out");
if (outArg < 0 || !process.argv[outArg + 1]) {
  console.error("usage: node harness/m4-buildings-screens.mjs --out <dir>");
  process.exit(2);
}
const OUT = path.resolve(process.argv[outArg + 1]);
fs.mkdirSync(OUT, { recursive: true });

// To the second: names are unique per company, and two runs in one minute must not collide.
const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
const EDITED_NAME = `P4 edited ${stamp}`;
const TYPE_NAME = `P4 2+1 ${stamp}`;
const TYPE_RENAMED = `P4 3+1 ${stamp}`;
const steps = [];
const calls = [];
const writes = [];
const targets = {};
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
        names: { editedBuilding: EDITED_NAME, unitType: TYPE_NAME, unitTypeRenamed: TYPE_RENAMED },
        targets,
        steps,
        writes,
        apiCallsAtOrAbove400: calls.filter((c) => c.status >= 400).length,
        apiCalls: calls,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`P4 BUILDINGS SCREENS: ${verdict}${error ? ` - ${error}` : ""} (report.json in ${OUT})`);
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
// Text typed before React hydrates the page is reset by hydration (the inputs are plain useState), so a value
// is typed, given a second, and read back; it is typed again until it holds.
async function fillAndHold(page, selector, value) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    await page.locator(selector).fill(value);
    await new Promise((r) => setTimeout(r, 1000));
    const now = await page.$eval(selector, (el) => el.value).catch(() => null);
    if (now === value) return;
  }
  throw new Error(`${selector} would not hold "${value}"`);
}
const apiPath = (r) => new URL(r.url()).pathname;
const waitForApi = (page, method, test, what) =>
  page
    .waitForResponse((r) => r.request().method() === method && test(apiPath(r)), { timeout: 60000 })
    .catch(() => {
      throw new Error(`${what}: the screen never sent ${method}`);
    });
// A write the screen sent: recorded, and refused unless it answered 2xx.
async function expectWrite(res, what) {
  const entry = { what, method: res.request().method(), path: apiPath(res), status: res.status() };
  writes.push(entry);
  if (res.status() < 200 || res.status() > 299)
    throw new Error(`${what}: ${entry.method} ${entry.path} answered ${res.status()}: ${await res.text()}`);
  return res;
}
// The button (or link) with this exact text, optionally inside the open dialog; clicked with the real mouse,
// which Radix's triggers need (they open on pointerdown).
async function clickText(page, text, scope = "body") {
  const handle = await page.waitForFunction(
    (t, s) => {
      const roots = [...document.querySelectorAll(s)];
      for (const root of roots)
        for (const el of root.querySelectorAll('button, a, [role="menuitem"]'))
          if (el.textContent.trim() === t && !el.disabled) return el;
      return null;
    },
    { timeout: 30000 },
    text,
    scope,
  );
  await handle.asElement().click();
}
// The control with this aria-label in the table row that shows `name`.
async function clickInRow(page, name, selector) {
  const handle = await page.waitForFunction(
    (n, sel) => {
      const row = [...document.querySelectorAll("tr")].find((tr) => tr.innerText.includes(n));
      return row?.querySelector(sel) ?? null;
    },
    { timeout: 30000 },
    name,
    selector,
  );
  await handle.asElement().click();
}
const textShown = (page, text, timeout = 30000) =>
  page.waitForFunction((x) => document.body.innerText.includes(x), { timeout }, text);
const textGone = (page, text, timeout = 30000) =>
  page.waitForFunction((x) => !document.body.innerText.includes(x), { timeout }, text);

async function openBuildingsList(page) {
  await settle(page);
  const [res] = await Promise.all([
    waitForApi(page, "GET", (p) => p === "/api/v1/admin/buildings", "the buildings list"),
    page.goto(`${WEB_URL}/dashboard/admin/buildings`, { waitUntil: "load" }),
  ]);
  if (res.status() !== 200) throw new Error(`GET /api/v1/admin/buildings answered ${res.status()}`);
  await settle(page);
  return (await res.json()).data ?? [];
}
// The list filters on the name column in the browser; the typed text is retried until the row shows.
async function searchBuildings(page, name) {
  const box = 'input[placeholder="Search..."]';
  await page.waitForSelector(box);
  for (let attempt = 1; ; attempt++) {
    await fillAndHold(page, box, name);
    const found = await textShown(page, name, 15000).then(
      () => true,
      () => false,
    );
    if (found) return;
    if (attempt === 3) throw new Error(`"${name}" never appeared in the buildings list`);
  }
}

async function main() {
  if (!fs.existsSync(COVER_PNG)) report("CANNOT ANSWER", 2, `no cover picture at ${COVER_PNG}`);
  for (const [label, url] of [
    ["web", `${WEB_URL}/auth/sign-in`],
    ["API", `${API_URL}/health`],
  ]) {
    const ok = await fetch(url)
      .then((r) => r.status < 500)
      .catch(() => false);
    if (!ok) report("CANNOT ANSWER", 2, `${label} is not answering at ${url} - start it with pnpm dev:newstack`);
  }
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    page.setDefaultTimeout(90000);
    // The list's answer is read for its ids: no cache, so no conditional GET answers 304 without a body.
    await page.setCacheEnabled(false);
    page.on("dialog", (d) => d.dismiss().catch(() => {}));
    page.on("response", (r) => {
      const u = new URL(r.url());
      if (u.origin === new URL(API_URL).origin && r.request().method() !== "OPTIONS")
        calls.push({ method: r.request().method(), path: u.pathname + u.search, status: r.status() });
    });

    // 1. Sign in.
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

    // 2. The buildings list, and the two buildings this run works on, chosen from the list's own answer.
    const buildings = await openBuildingsList(page);
    const empty = (b) => (b.metrics?.totalUnits ?? 0) === 0 && (b.metrics?.totalUsers ?? 0) === 0;
    const toDelete = buildings.find(empty);
    // A building with units on it is edited (one the fixture brought); an empty one (the seed's) is deleted.
    const toEdit =
      buildings.find((b) => b.isActive && !empty(b)) ?? buildings.find((b) => b !== toDelete && b.isActive);
    if (!toEdit || !toDelete)
      throw new Error(
        `the list has no ${!toEdit ? "active building to edit" : "building without units or staff to delete"} (${buildings.length} listed) - pnpm dev:newstack --reseed`,
      );
    Object.assign(targets, {
      edited: { id: toEdit.id, nameBefore: toEdit.name, nameAfter: EDITED_NAME },
      deleted: { id: toDelete.id, name: toDelete.name },
    });
    await shot(page, "03-buildings-list", `the buildings list (${buildings.length}), read from PostgreSQL`);

    // 3. Edit: a new name and a cover picture, one Save.
    await settle(page);
    await page.goto(`${WEB_URL}/dashboard/admin/buildings/${toEdit.id}/edit`, { waitUntil: "load" });
    await page.waitForSelector("#name");
    await settle(page);
    await fillAndHold(page, "#name", EDITED_NAME);
    const cover = await page.waitForSelector('input[type="file"][accept="image/jpeg,image/png,image/jpg"]');
    await cover.uploadFile(COVER_PNG);
    await page.waitForSelector('img[alt="Building preview"]', { timeout: 30000 });
    await shot(page, "04-edit-form", `the edit form of "${toEdit.name}": new name typed, cover picture chosen`);
    const [put, upload] = await Promise.all([
      waitForApi(page, "PUT", (p) => p === `/api/v1/admin/buildings/${toEdit.id}`, "Save Building"),
      waitForApi(page, "POST", (p) => p === `/api/v1/admin/buildings/upload/${toEdit.id}/image`, "the cover upload"),
      clickText(page, "Save Building"),
    ]);
    await expectWrite(put, "edit the building");
    await expectWrite(upload, "upload its cover picture");
    await textShown(page, "Building saved");
    await shot(page, "05-edit-saved", `saved through PUT /buildings/:id and POST /buildings/upload/:id/image (NestJS)`);

    await openBuildingsList(page);
    await searchBuildings(page, EDITED_NAME);
    await page.waitForFunction(
      (n) => [...document.querySelectorAll("tr")].some((tr) => tr.innerText.includes(n) && tr.querySelector(`img[alt="${n}"]`)),
      { timeout: 30000 },
      EDITED_NAME,
    );
    await shot(page, "06-edited-listed", `"${EDITED_NAME}" in the list, with its new cover`);

    // 4. Status: the branch screen's row menu, Deactivate.
    await settle(page);
    await Promise.all([
      waitForApi(page, "GET", (p) => p === "/api/v1/admin/branches", "the branch list"),
      page.goto(`${WEB_URL}/dashboard/admin/branch`, { waitUntil: "load" }),
    ]);
    await textShown(page, EDITED_NAME);
    await settle(page);
    await clickInRow(page, EDITED_NAME, "button");
    await page.waitForSelector('[role="menuitem"]');
    await shot(page, "07-branch-menu", `the branch screen's menu on "${EDITED_NAME}"`);
    const [toggle] = await Promise.all([
      waitForApi(page, "PATCH", (p) => p === `/api/v1/admin/branches/${toEdit.id}/toggle-status`, "Deactivate"),
      clickText(page, "Deactivate", '[role="menu"]'),
    ]);
    await expectWrite(toggle, "deactivate the building");
    await textShown(page, "Status updated");
    await shot(page, "08-deactivated", `deactivated through PATCH /branches/:id/toggle-status (NestJS)`);

    const after = await openBuildingsList(page);
    if (after.find((b) => b.id === toEdit.id)?.isActive !== false)
      throw new Error(`the list still answers "${EDITED_NAME}" active after the toggle`);
    await searchBuildings(page, EDITED_NAME);
    await page.waitForFunction(
      (n) => [...document.querySelectorAll("tr")].some((tr) => tr.innerText.includes(n) && tr.innerText.includes("Inactive")),
      { timeout: 30000 },
      EDITED_NAME,
    );
    await shot(page, "09-inactive-listed", `"${EDITED_NAME}" listed Inactive`);

    // 5. Delete the other building from the list.
    await openBuildingsList(page);
    await searchBuildings(page, toDelete.name);
    await clickInRow(page, toDelete.name, '[aria-label="Delete building"]');
    await page.waitForSelector('[role="alertdialog"]');
    await shot(page, "10-delete-confirm", `the delete confirmation for "${toDelete.name}"`);
    const [del] = await Promise.all([
      waitForApi(page, "DELETE", (p) => p === `/api/v1/admin/buildings/${toDelete.id}`, "Delete building"),
      clickText(page, "Delete building", '[role="alertdialog"]'),
    ]);
    await expectWrite(del, "delete a building");
    await textShown(page, "Building deleted");
    await shot(page, "11-deleted", `"${toDelete.name}" deleted through DELETE /buildings/:id (NestJS)`);
    const remaining = await openBuildingsList(page);
    if (remaining.some((b) => b.id === toDelete.id)) throw new Error(`"${toDelete.name}" is still listed after the delete`);
    await shot(page, "12-buildings-after", `the list without "${toDelete.name}" (${remaining.length})`);

    // 6. Unit types: create, edit, delete. The list holds 50 a page and the fixture company has four, so a new row is
    // found without the search box: its search asks the API once per keystroke, and the API's limiter allows 100
    // requests per 15 minutes from one address.
    await settle(page);
    await page.goto(`${WEB_URL}/dashboard/admin/unit-types`, { waitUntil: "load" });
    await page.waitForSelector('input[placeholder="Search by name…"]');
    await shot(page, "13-unit-types", "the unit types list, read through NestJS (GET /unit-types)");
    await clickText(page, "New unit type");
    const firstName = '[role="dialog"] tbody tr:first-child td:nth-child(2) input';
    await page.waitForSelector(firstName);
    await fillAndHold(page, firstName, TYPE_NAME);
    await shot(page, "14-unit-type-new", `the New unit types dialog, "${TYPE_NAME}" entered`);
    const [created] = await Promise.all([
      waitForApi(page, "POST", (p) => p === "/api/v1/admin/unit-types/bulk", "Create unit types"),
      clickText(page, "Create unit types", '[role="dialog"]'),
    ]);
    await expectWrite(created, "create a unit type");
    const createdBody = await created.json();
    const typeId = createdBody?.data?.created?.[0]?.id;
    if (!typeId) throw new Error(`POST /unit-types/bulk created nothing: ${JSON.stringify(createdBody)}`);
    targets.unitType = { id: typeId, created: TYPE_NAME, renamed: TYPE_RENAMED };
    await textShown(page, "Unit type created");
    await page.waitForFunction(
      (n) => [...document.querySelectorAll("tr")].some((tr) => tr.innerText.includes(n)),
      { timeout: 30000 },
      TYPE_NAME,
    );
    await shot(page, "15-unit-type-created", `"${TYPE_NAME}" created through POST /unit-types/bulk (NestJS) and listed`);

    await clickInRow(page, TYPE_NAME, '[aria-label="Edit unit type"]');
    await page.waitForSelector("#ut-name");
    await fillAndHold(page, "#ut-name", TYPE_RENAMED);
    await fillAndHold(page, "#ut-rooms", "3");
    await shot(page, "16-unit-type-edit", `the Edit unit type dialog: renamed "${TYPE_RENAMED}", 3 rooms`);
    const [updated] = await Promise.all([
      waitForApi(page, "PUT", (p) => p === `/api/v1/admin/unit-types/${typeId}`, "Save"),
      clickText(page, "Save", '[role="dialog"]'),
    ]);
    await expectWrite(updated, "edit the unit type");
    await textShown(page, "Unit type updated");
    await page.waitForFunction(
      (n) => [...document.querySelectorAll("tr")].some((tr) => tr.innerText.includes(n)),
      { timeout: 30000 },
      TYPE_RENAMED,
    );
    await shot(page, "17-unit-type-edited", `"${TYPE_RENAMED}" saved through PUT /unit-types/:id (NestJS) and listed`);

    await clickInRow(page, TYPE_RENAMED, '[aria-label="Delete unit type"]');
    await page.waitForSelector('[role="alertdialog"]');
    const [deletedType] = await Promise.all([
      waitForApi(page, "DELETE", (p) => p === `/api/v1/admin/unit-types/${typeId}`, "Delete"),
      clickText(page, "Delete", '[role="alertdialog"]'),
    ]);
    await expectWrite(deletedType, "delete the unit type");
    await textShown(page, "Unit type deleted");
    await textGone(page, TYPE_RENAMED).catch(() => {
      throw new Error(`"${TYPE_RENAMED}" is still listed after the delete`);
    });
    await shot(page, "18-unit-type-deleted", `"${TYPE_RENAMED}" deleted through DELETE /unit-types/:id (NestJS), gone from the list`);
  } catch (e) {
    // What the screen showed when the step failed, beside the step screenshots.
    const pages = await browser.pages().catch(() => []);
    if (pages.length) await pages[pages.length - 1].screenshot({ path: path.join(OUT, "failed-step.png") }).catch(() => {});
    await browser.close().catch(() => {});
    report("FAIL", 1, e.message);
  }
  await browser.close();
  report("PASS", 0);
}

main().catch((e) => report("CANNOT ANSWER", 2, e.message));
