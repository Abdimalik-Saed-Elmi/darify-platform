#!/usr/bin/env node
/**
 * Builds the Sukaan Features Guide PDF.
 *
 *   node docs/spec/features-guide/build.mjs
 *
 * Reads   content.md  (the words)      and   shots/<name>.png  (real screenshots from the running demo),
 * lays the pages out through template.html, works out the contents page and "Page N of M", and prints
 * the PDF with puppeteer. A feature whose screenshot is missing FAILS THE BUILD, listing every one that
 * is missing. The script never prints a placeholder.
 *
 * Options (flags or environment):
 *   --content <file>   env GUIDE_CONTENT   default ./content.md
 *   --shots <dir>      env GUIDE_SHOTS     default ./shots
 *   --out <file>       env GUIDE_OUT       default ../Sukaan-Features-Guide-v4.pdf
 *   --check            read and validate only (no browser): lists the features and their shots
 * Puppeteer is resolved from the web project's node_modules (the one the PDF templates already use):
 *   env SUKAAN_PUPPETEER_FROM = path to that project's package.json
 *   default C:\dev\sukaan-wt\b12-web\package.json
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// ------------------------------------------------------------------------------ arguments
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const CHECK = args.includes("--check");
const CONTENT = path.resolve(flag("content") || process.env.GUIDE_CONTENT || path.join(here, "content.md"));
const SHOTS = path.resolve(flag("shots") || process.env.GUIDE_SHOTS || path.join(here, "shots"));
const OUT = path.resolve(flag("out") || process.env.GUIDE_OUT || path.join(here, "..", "Sukaan-Features-Guide-v4.pdf"));
const ASSETS = path.join(here, "assets");
const PUPPETEER_FROM = process.env.SUKAAN_PUPPETEER_FROM || "C:\\dev\\sukaan-wt\\b12-web\\package.json";

const fail = (lines) => {
  console.error("\nThe guide was NOT built:");
  for (const l of [].concat(lines)) console.error("  - " + l);
  process.exit(1);
};

// ------------------------------------------------------------------------------ content parser
const KEYS = new Set(["shot", "caption", "intro", "logo", "tagline", "title", "subtitle", "audience", "year"]);

function parseContent(text) {
  const blocks = [];
  let cur = null;
  const problems = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const m = raw.match(/^\[(cover|about|feature|modules)\]\s*$/);
    if (m) { cur = { type: m[1], line: i + 1, lines: [] }; blocks.push(cur); return; }
    if (cur) cur.lines.push({ n: i + 1, text: raw });
  });
  for (const b of blocks) {
    const items = [];
    let para = null, list = null, table = null, titleSeen = false;
    const flush = () => { para = null; list = null; table = null; };
    for (const { n, text: raw } of b.lines) {
      const line = raw.trimEnd();
      if (!line.trim()) { flush(); continue; }
      let m;
      if ((m = line.match(/^### (.+)$/))) { flush(); items.push({ k: "sub", text: m[1] }); continue; }
      if ((m = line.match(/^## (.+)$/))) { flush(); b.heading = m[1].trim(); continue; }
      if ((m = line.match(/^# (.+)$/))) {
        flush();
        if ((b.type === "about" || b.type === "modules") && !titleSeen) { b.heading = m[1].trim(); titleSeen = true; }
        continue; // any other "# " line is a note to the editor
      }
      if (/^logo\s*$/.test(line)) { flush(); items.push({ k: "logo" }); continue; }
      if ((m = line.match(/^callout (green|blue):\s*(.+?)\s*\|\s*(.+)$/))) { flush(); items.push({ k: "callout", color: m[1], title: m[2], text: m[3] }); continue; }
      if ((m = line.match(/^- (.+)$/))) { para = null; table = null; if (!list) { list = { k: "ul", items: [] }; items.push(list); } list.items.push(m[1]); continue; }
      if (line.startsWith("|")) {
        para = null; list = null;
        if (!table) { table = { k: "table", rows: [] }; items.push(table); }
        table.rows.push(line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
        continue;
      }
      if ((m = line.match(/^([a-z]+):\s*(.*)$/)) && KEYS.has(m[1])) { flush(); b[m[1]] = m[2].trim(); continue; }
      if (b.type === "feature") { problems.push(`content.md line ${n}: this line is not part of a feature page layout: "${line.slice(0, 60)}"`); continue; }
      // a paragraph (about / modules)
      list = null; table = null;
      if (para) para.text += " " + line.trim(); else { para = { k: "p", text: line.trim() }; items.push(para); }
    }
    b.items = items;
    delete b.lines;
  }
  return { blocks, problems };
}

function validate(blocks, problems) {
  const cover = blocks.find((b) => b.type === "cover");
  if (!cover) problems.push("there is no [cover] block");
  else for (const k of ["tagline", "title", "subtitle", "audience", "year"]) if (!cover[k]) problems.push(`[cover] has no "${k}:"`);
  if (!blocks.some((b) => b.type === "about")) problems.push("there is no [about] block");
  if (!blocks.some((b) => b.type === "modules")) problems.push("there is no [modules] block (Additional Modules)");
  const features = blocks.filter((b) => b.type === "feature");
  features.forEach((f) => {
    const at = `feature at content.md line ${f.line}${f.heading ? ` ("${f.heading}")` : ""}`;
    if (!f.heading) problems.push(`${at}: no "## Heading" line`);
    for (const k of ["shot", "caption", "intro"]) if (!f[k]) problems.push(`${at}: no "${k}:" line`);
    if (!f.items.some((i) => i.k === "ul")) problems.push(`${at}: no bullets`);
    if (f.items.filter((i) => i.k === "callout").length !== 1) problems.push(`${at}: it needs exactly one callout`);
    if (f.shot && !/^[a-z0-9][a-z0-9-]*$/.test(f.shot)) problems.push(`${at}: shot name "${f.shot}" must be lower-case letters, digits and hyphens`);
  });
  return features;
}

// ------------------------------------------------------------------------------ rendering helpers
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
const fileUrl = (p) => pathToFileURL(p).href;

function renderItems(items) {
  return items.map((it) => {
    switch (it.k) {
      case "sub": return `<h3>${inline(it.text)}</h3>`;
      case "p": return `<p>${inline(it.text)}</p>`;
      case "ul": return `<ul>${it.items.map((x) => `<li>${inline(x)}</li>`).join("")}</ul>`;
      case "table": {
        const [head, ...rows] = it.rows;
        return `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
      }
      case "callout": return `<div class="callout ${it.color}"><div class="t">${inline(it.title)}</div><div class="x">${inline(it.text)}</div></div>`;
      case "logo": return `<img class="endlogo" src="${fileUrl(path.join(ASSETS, "logo-cover.png"))}" alt="Sukaan">`;
      default: return "";
    }
  }).join("\n");
}

const chrome = (n, total) => `
  <div class="hdr"><img src="${fileUrl(path.join(ASSETS, "logo-mark.png"))}" alt=""><span>SUKAAN \u00b7 FEATURES GUIDE</span></div>
  <div class="ftr">Page ${n} of ${total}</div>`;

// ------------------------------------------------------------------------------ main
if (!fs.existsSync(CONTENT)) fail(`the content file is missing: ${CONTENT}`);
for (const a of ["logo-cover.png", "logo-mark.png"]) if (!fs.existsSync(path.join(ASSETS, a))) fail(`the logo file is missing: assets/${a}`);

const { blocks, problems } = parseContent(fs.readFileSync(CONTENT, "utf8"));
const features = validate(blocks, problems);
if (problems.length) fail(problems);

// every feature must have a real screenshot
const missing = features.filter((f) => !fs.existsSync(path.join(SHOTS, `${f.shot}.png`)));
if (missing.length) {
  fail([
    `${missing.length} of ${features.length} features have no screenshot in ${SHOTS}. A page without a real screen is never printed.`,
    ...missing.map((f) => `"${f.heading}" needs ${f.shot}.png (capture it with the demo, or take the feature out of content.md and list it under Additional Modules)`),
  ]);
}

// the page plan: cover, contents (as many pages as it needs), about, features, additional modules
const cover = blocks.find((b) => b.type === "cover");
const about = blocks.find((b) => b.type === "about");
const modules = blocks.find((b) => b.type === "modules");
const tocEntries = [
  { name: about.heading, kind: "about" },
  ...features.map((f, i) => ({ name: `${i + 1}. ${f.heading}`, kind: "feature", f })),
  { name: modules.heading, kind: "modules" },
];
const PER_TOC_PAGE = 46;
const tocPages = Math.ceil(tocEntries.length / PER_TOC_PAGE);
const firstAbout = 2 + tocPages;
const total = firstAbout + 1 + features.length;
tocEntries.forEach((e, i) => { e.page = firstAbout + i; });

const pages = [];
pages.push(`<section class="page cover">
  <img class="logo" src="${fileUrl(path.join(ASSETS, "logo-cover.png"))}" alt="Sukaan">
  <div class="tagline">${inline(cover.tagline)}</div><div class="rule"></div>
  <div class="title">${inline(cover.title)}</div><div class="subtitle">${inline(cover.subtitle)}</div>
  <div class="audience">${inline(cover.audience)}</div><div class="year">${inline(cover.year)}</div></section>`);

for (let t = 0; t < tocPages; t++) {
  const slice = tocEntries.slice(t * PER_TOC_PAGE, (t + 1) * PER_TOC_PAGE);
  pages.push(`<section class="page" data-kind="contents">${chrome(2 + t, total)}<div class="content"><h1>Contents${t ? " (continued)" : ""}</h1>
    <ul class="toc">${slice.map((e) => `<li><span class="name">${inline(e.name)}</span><span class="dots"></span><span class="pg">${e.page}</span></li>`).join("")}</ul></div></section>`);
}

// page numbers are fixed by construction: one page per block, so the contents page is always right
pages.push(`<section class="page" data-kind="about" data-name="${esc(about.heading)}">${chrome(firstAbout, total)}<div class="content"><h1>${inline(about.heading)}</h1>${renderItems(about.items)}</div></section>`);

features.forEach((f, i) => {
  const n = firstAbout + 1 + i;
  const intro = `<p class="intro">${inline(f.intro)}</p>`;
  const shot = `<figure class="shot"><img src="${fileUrl(path.join(SHOTS, `${f.shot}.png`))}" alt="${esc(f.caption)}"><figcaption>${inline(f.caption)}</figcaption></figure>`;
  pages.push(`<section class="page feature" data-kind="feature" data-name="${esc(f.heading)}">${chrome(n, total)}<div class="content">
    <h1>${i + 1}. ${inline(f.heading)}</h1>${intro}${shot}<h2>What it does</h2>${renderItems(f.items)}</div></section>`);
});

pages.push(`<section class="page" data-kind="modules" data-name="${esc(modules.heading)}">${chrome(total, total)}<div class="content"><h1>${inline(modules.heading)}</h1>${renderItems(modules.items)}</div></section>`);

if (pages.length !== total) fail(`internal: planned ${total} pages but laid out ${pages.length}`);

const template = fs.readFileSync(path.join(here, "template.html"), "utf8");
const html = template.replace("<!--@@PAGES@@-->", pages.join("\n"));

console.log(`Content: ${path.relative(process.cwd(), CONTENT)}; ${features.length} features, ${total} pages.`);
if (CHECK) {
  console.log("Check passed: every feature has its screenshot. (No PDF was printed: --check.)");
  features.forEach((f, i) => console.log(`  ${String(i + 1).padStart(2)}. ${f.shot}.png  ${f.heading}`));
  process.exit(0);
}

// ------------------------------------------------------------------------------ print
let puppeteer;
try {
  puppeteer = createRequire(PUPPETEER_FROM)("puppeteer");
} catch (e) {
  fail(`puppeteer could not be loaded from ${PUPPETEER_FROM} (set SUKAAN_PUPPETEER_FROM to the web project's package.json): ${e.message}`);
}

const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), "sukaan-guide-"));
const htmlFile = path.join(buildDir, "guide.html");
fs.writeFileSync(htmlFile, html, "utf8");

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox", "--allow-file-access-from-files"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 816, height: 1056 });
  await page.goto(pathToFileURL(htmlFile).href, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => document.fonts.status === "loaded" && [...document.images].every((i) => i.complete), { timeout: 60000 });

  // Fit: a feature page whose bullets run too long gets a slightly shorter screenshot, never a second page.
  const report = await page.evaluate(() => {
    const PT = 96 / 72;
    const limit = 730 * PT; // the footer rule is at 738pt
    const out = { overflow: [], shrunk: [], fonts: [...new Set([...document.querySelectorAll("body, h1")].map((e) => getComputedStyle(e).fontFamily))] };
    for (const pg of document.querySelectorAll(".page")) {
      const content = pg.querySelector(".content");
      if (!content) continue;
      const top = pg.getBoundingClientRect().top;
      const bottom = () => content.getBoundingClientRect().bottom - top;
      if (bottom() > limit && pg.dataset.kind === "feature") {
        for (let h = 290; h >= 190 && bottom() > limit; h -= 10) { pg.style.setProperty("--shot-h", h + "pt"); }
        if (bottom() <= limit) out.shrunk.push(pg.dataset.name);
      }
      if (bottom() > limit) out.overflow.push(`${pg.dataset.name || pg.dataset.kind} (${Math.round(bottom() / PT - 730)}pt too long)`);
    }
    return out;
  });
  if (report.overflow.length) fail(report.overflow.map((o) => `"${o}": the page's text does not fit on one page. Shorten the bullets in content.md.`));
  if (report.shrunk.length) console.log(`Note: the screenshot was shortened on ${report.shrunk.length} page(s) to fit: ${report.shrunk.join("; ")}`);

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  fs.writeFileSync(OUT, pdf);
  const printed = (Buffer.from(pdf).toString("latin1").match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
  if (printed !== total) fail(`the PDF has ${printed} pages but ${total} were planned, so the contents page numbers would be wrong`);
  console.log(`Printed ${path.relative(process.cwd(), OUT)}: ${printed} pages (${(pdf.length / 1048576).toFixed(1)} MB). Fonts: ${report.fonts.join(" | ")}`);
} finally {
  await browser.close();
  // SUKAAN_GUIDE_KEEP=1 keeps the laid-out HTML, so the pages can be previewed as images.
  if (process.env.SUKAAN_GUIDE_KEEP) console.log(`Kept the laid-out HTML: ${htmlFile}`);
  else fs.rmSync(buildDir, { recursive: true, force: true });
}
