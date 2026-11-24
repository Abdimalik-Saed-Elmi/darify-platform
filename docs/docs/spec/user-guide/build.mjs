/**
 * THE USER GUIDE BUILDER (the owner's brief, docs/plans/USER-GUIDE.md, 15 November 2026).
 *
 * One guide per role. It reads a role's `content.md` (the words, in Somali, editable by anyone) and
 * `shots/<role>/` (real screenshots from the running demo) and prints a PDF a person can carry.
 *
 *   node docs/spec/user-guide/build.mjs --role manager
 *   node docs/spec/user-guide/build.mjs --role manager --check      (no browser; lists the screens)
 *
 * THE RULES IT ENFORCES, so a wrong guide cannot be printed by accident:
 *   - a screen with no capture FAILS the build (brief rule 1: nothing in the guide that is not in
 *     the system);
 *   - every screen must carry all five parts in the brief's order, and the build says which one is
 *     missing (rule 4);
 *   - a screen whose five parts do not fit on one page, with its capture at no less than 200pt, runs
 *     to TWO pages and loses nothing (the owner's ruling, 16 November 2026, 23:25): page 1 is the
 *     capture and what the screen is for, page 2 is the fields, the button and what cannot be undone.
 *     The capture is never taken below 200pt and no text is cut to save a page. Which screens run to
 *     two is decided by measuring the laid-out page in the browser, never by eye;
 *   - a page that still does not fit after that is a failure, reported by its true overflow;
 *   - the printed page count must match the planned one, or the page numbers would lie.
 *
 * Puppeteer is taken from the web project's node_modules, as the Features Guide builder does.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const CHECK = argv.includes("--check");
const ROLE = flag("role") || "manager";
const CONTENT = path.resolve(flag("content") || path.join(here, ROLE, "content.md"));
const SHOTS = path.resolve(flag("shots") || path.join(here, "shots", ROLE));
const OUT = path.resolve(flag("out") || path.join(here, "..", `Sukaan-User-Guide-${ROLE[0].toUpperCase()}${ROLE.slice(1)}-v1.pdf`));
const PUPPETEER_FROM = process.env.SUKAAN_PUPPETEER_FROM || "C:/dev/sukaan-wt/b13-land-web/package.json";

const problems = [];
const fail = (what) => {
  const list = Array.isArray(what) ? what : [what];
  console.error(`\nThe guide was NOT built:\n${list.map((l) => `  - ${l}`).join("\n")}\n`);
  process.exit(1);
};

// ------------------------------------------------------------------------------ read the words
if (!fs.existsSync(CONTENT)) fail(`there is no content file at ${CONTENT}`);
const raw = fs.readFileSync(CONTENT, "utf8");

/**
 * The format, deliberately plain so a non-engineer can edit it:
 *
 *   [cover] / [about] / [cannot] / [glossary]   one block each
 *   [screen]                                    one block per screen, in the order they are read
 *     ## <the screen's English name>            exactly as the screen says it
 *     shot: <file name in shots/<role>/>
 *     purpose: <Somali, one or two sentences>   -> part 2
 *     fields:                                   -> part 3, one "- **English** — Somali" per line
 *     button:                                   -> part 4, what pressing it does, money included
 *     undone:                                   -> part 5, or the single word "none"
 */
const blocks = [];
let current = null;
let key = null;
raw.split(/\r?\n/).forEach((line, i) => {
  const at = `${path.basename(CONTENT)}:${i + 1}`;
  const m = line.match(/^\[(cover|about|screen|cannot|later|glossary)\]\s*$/);
  if (m) {
    current = { kind: m[1], at, lines: {}, order: [] };
    blocks.push(current);
    key = null;
    return;
  }
  if (!current) {
    if (line.trim() && !line.startsWith("#")) problems.push(`${at}: a line before the first block`);
    return;
  }
  const h = line.match(/^## (.+)$/);
  if (h) {
    current.heading = h[1].trim();
    key = null;
    return;
  }
  const kv = line.match(/^(shot|purpose|button|undone|fields|body|title|subtitle|role|date|version|logo):\s*(.*)$/);
  if (kv) {
    key = kv[1];
    current.lines[key] = kv[2] ? [kv[2]] : [];
    current.order.push(key);
    return;
  }
  if (key) (current.lines[key] ||= []).push(line);
});

const text = (b, k) => (b.lines[k] || []).join("\n").trim();
const bullets = (b, k) =>
  (b.lines[k] || [])
    .map((l) => l.trim())
    .filter((l) => l.startsWith("- "))
    .map((l) => l.slice(2).trim());

const screens = blocks.filter((b) => b.kind === "screen");
if (!screens.length) problems.push("there is not one [screen] block");
screens.forEach((s, i) => {
  const n = `screen ${i + 1} (${s.heading || "no heading"})`;
  if (!s.heading) problems.push(`${s.at}: a [screen] with no "## Name" line`);
  for (const part of ["shot", "purpose", "fields", "button", "undone"]) {
    if (!text(s, part)) problems.push(`${n}: the brief's part "${part}" is missing — every screen gets all five, in order`);
  }
  const shot = path.join(SHOTS, `${text(s, "shot")}.png`);
  if (text(s, "shot") && !fs.existsSync(shot)) problems.push(`${n}: its capture ${path.relative(process.cwd(), shot)} does not exist`);
});
if (problems.length) fail(problems);

// ------------------------------------------------------------------------------ lay it out
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>");
const dataUrl = (file) => `data:image/png;base64,${fs.readFileSync(file).toString("base64")}`;

const cover = blocks.find((b) => b.kind === "cover") || { lines: {} };
const about = blocks.find((b) => b.kind === "about");
const cannot = blocks.find((b) => b.kind === "cannot");
const later = blocks.find((b) => b.kind === "later");
const glossary = blocks.find((b) => b.kind === "glossary");

const ASSETS = path.join(here, "..", "features-guide", "assets");
const logoCover = path.join(ASSETS, "logo-cover.png");
const logoMark = path.join(ASSETS, "logo-mark.png");

const roleName = text(cover, "role") || ROLE;
const header = (title) =>
  `<div class="hdr">${fs.existsSync(logoMark) ? `<img src="${dataUrl(logoMark)}" alt="">` : ""}<span>${esc(title)}</span></div>`;
const footer = (n) => `<div class="ftr">${esc(roleName)} · ${esc(text(cover, "date") || "")} · ${n}</div>`;

/**
 * Lays the whole guide out. `split` is the set of screens (by position, 0-based) that run to two
 * pages. It is empty on the first pass; the browser's measurement decides who goes in it, and the
 * guide is then laid out again, so every footer number after a split screen is the true one.
 *
 * A screen that runs to two pages is cut where the owner ruled (16 November 2026, 23:25):
 *   page 1 - the heading, the capture, and what the screen is for;
 *   page 2 - the fields, what the button does, and what cannot be undone.
 *
 * `glossaryPages` is how many pages the glossary takes. It is 1 on the first pass and the browser's
 * measurement raises it, the same way `split` is filled for screens. His six Somali bullets of
 * 17 November 2026 are full definitions rather than translations, and 48 of those do not fit on one
 * page - so the glossary flows, split BETWEEN bullets and never through one. His reason for letting a
 * screen run to two reaches this too: nothing is dropped, and nothing is shrunk until it cannot be
 * read.
 */
function layOut(split, glossaryPages = 1) {
  const pages = [];

  // cover
  pages.push(`<section class="page" data-kind="cover">
  <div class="cover">
    ${fs.existsSync(logoCover) ? `<img class="mark" src="${dataUrl(logoCover)}" alt="Sukaan">` : ""}
    <h1>${esc(text(cover, "title") || "Hagaha isticmaalaha")}</h1>
    <p class="sub">${rich(text(cover, "subtitle") || "")}</p>
    <p class="role">${esc(roleName)}</p>
    <p class="meta">${esc(text(cover, "date") || "")} · ${esc(text(cover, "version") || "v1")}</p>
  </div>
</section>`);

  // contents: the English name, and what the screen is for in Somali. It is numbered by screen, not
  // by page, so a screen running to two pages does not change it.
  const toc = screens
    .map((s, i) => `<li><span class="n">${i + 1}.</span> <strong>${esc(s.heading)}</strong> — ${rich(text(s, "purpose").split("\n")[0])}</li>`)
    .join("");
  pages.push(`<section class="page" data-kind="contents">${header("Tusmada")}
  <div class="content"><h1>Tusmada</h1><ol class="toc">${toc}</ol></div>${footer(pages.length + 1)}</section>`);

  if (about) {
    pages.push(`<section class="page" data-kind="about">${header(esc(about.heading || "Shaqadaada"))}
    <div class="content"><h1>${esc(about.heading || "Shaqadaada")}</h1><p>${rich(text(about, "body"))}</p></div>${footer(pages.length + 1)}</section>`);
  }

  screens.forEach((s, i) => {
    const shot = path.join(SHOTS, `${text(s, "shot")}.png`);
    const fieldList = bullets(s, "fields").map((f) => `<li>${rich(f)}</li>`).join("");
    const undone = text(s, "undone");
    const undoneBlock =
      undone.toLowerCase() === "none"
        ? `<div class="callout green"><div class="t">Wax aan dib loo celin karin ma jiro</div><div class="x">Shaashaddan wax kasta oo lagu sameeyo waa la saxi karaa ama dib loo celin karaa.</div></div>`
        : `<div class="callout red"><div class="t">Waxa aan dib loo celin karin</div><div class="x">${rich(undone)}</div></div>`;
    // parts 1 and 2 of the brief: the capture, and what the screen is for
    const first = `<figure class="shot"><img src="${dataUrl(shot)}" alt="${esc(s.heading)}"><figcaption>${esc(s.heading)}</figcaption></figure>
      <h2>Shaashaddan maxay u tahay?</h2>
      <p>${rich(text(s, "purpose"))}</p>`;
    // parts 3, 4 and 5: the fields, the button, and what cannot be undone
    const second = `<h2>Meelaha la buuxiyo, siday u kala horreeyaan</h2>
      <ul class="fields">${fieldList}</ul>
      <h2>Marka aad batoonka riixdo</h2>
      <p>${rich(text(s, "button"))}</p>
      ${undoneBlock}`;
    const open = (part) =>
      `<section class="page" data-kind="screen" data-screen="${i}" data-part="${part}" data-name="${esc(s.heading)}">`;
    const num = `<span class="num">${i + 1}</span>`;

    if (!split.has(i)) {
      pages.push(`${open("whole")}${header(esc(s.heading))}
    <div class="content">
      <h1>${num} ${esc(s.heading)}</h1>
      ${first}
      ${second}
    </div>${footer(pages.length + 1)}</section>`);
      return;
    }
    // Two pages. Both carry the screen's number and name, and each says which of the two it is, so
    // a reader who opens the guide at the second page knows whose fields these are.
    pages.push(`${open("1 of 2")}${header(`${esc(s.heading)} · 1/2`)}
    <div class="content">
      <h1>${num} ${esc(s.heading)}</h1>
      ${first}
      <p><em>Meelaha la buuxiyo iyo waxa batoonku sameeyo waxay ku qoran yihiin bogga xiga.</em></p>
    </div>${footer(pages.length + 1)}</section>`);
    pages.push(`${open("2 of 2")}${header(`${esc(s.heading)} · 2/2`)}
    <div class="content">
      <h1>${num} ${esc(s.heading)} — sii socda (2/2)</h1>
      ${second}
    </div>${footer(pages.length + 1)}</section>`);
  });

  if (cannot) {
    const items = bullets(cannot, "body").map((b) => `<li>${rich(b)}</li>`).join("");
    pages.push(`<section class="page" data-kind="cannot">${header("Waxa aadan samayn karin")}
    <div class="content"><h1>${esc(cannot.heading || "Waxa aadan samayn karin, iyo sababta")}</h1>
    <p>${rich((cannot.lines.body || []).filter((l) => !l.trim().startsWith("- ")).join("\n").trim())}</p>
    <ul>${items}</ul></div>${footer(pages.length + 1)}</section>`);
  }

  if (later) {
    // Brief rule 1: a screen that is not built, or not usable by this role, is NOT in the guide. It is
    // here, at the back, with no capture.
    const items = bullets(later, "body").map((b) => `<li>${rich(b)}</li>`).join("");
    pages.push(`<section class="page" data-kind="later">${header("Weli ma diyaarna")}
    <div class="content"><h1>${esc(later.heading || "Weli ma diyaarna")}</h1>
    <p>${rich((later.lines.body || []).filter((l) => !l.trim().startsWith("- ")).join("\n").trim())}</p>
    <ul>${items}</ul></div>${footer(pages.length + 1)}</section>`);
  }

  if (glossary) {
    const all = bullets(glossary, "body");
    const n = Math.max(1, glossaryPages);
    // Even-sized slices, cut between bullets. A definition is never split across a page break: a
    // half-sentence at the foot of a page is the illegibility his ruling is against, in another form.
    const per = Math.ceil(all.length / n);
    const slices = [];
    for (let i = 0; i < all.length; i += per) slices.push(all.slice(i, i + per));
    while (slices.length < n) slices.push([]);
    slices.forEach((slice, i) => {
      if (!slice.length && slices.length > 1) return;
      const items = slice.map((b) => `<li>${rich(b)}</li>`).join("");
      const of = slices.length > 1 ? ` \u00b7 ${i + 1}/${slices.length}` : "";
      pages.push(`<section class="page" data-kind="glossary">${header(`Erayada${of}`)}
    <div class="content"><h1>${esc(glossary.heading || "Erayada")}${of}</h1><ul class="gloss">${items}</ul></div>${footer(pages.length + 1)}</section>`);
    });
  }

  return pages;
}

const template = fs.readFileSync(path.join(here, "template.html"), "utf8");
const htmlOf = (pages) => template.replace("<!--@@PAGES@@-->", pages.join("\n"));

const unsplit = layOut(new Set());
console.log(`Role: ${roleName}. Content: ${path.relative(process.cwd(), CONTENT)}; ${screens.length} screens, ${unsplit.length} pages at one page a screen.`);
if (CHECK) {
  screens.forEach((s, i) => console.log(`  ${String(i + 1).padStart(2)}. ${text(s, "shot")}.png  ${s.heading}`));
  console.log("Check passed: every screen has its capture and all five parts. (No PDF was printed: --check. Whether a screen runs to two pages is only known when it is laid out, so the printed guide may be longer.)");
  process.exit(0);
}

// ------------------------------------------------------------------------------ print
let puppeteer;
try {
  puppeteer = createRequire(PUPPETEER_FROM)("puppeteer");
} catch (e) {
  fail(`puppeteer could not be loaded from ${PUPPETEER_FROM} (set SUKAAN_PUPPETEER_FROM): ${e.message}`);
}
const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), "sukaan-user-guide-"));
const htmlFile = path.join(buildDir, "guide.html");

const SHOT_MAX = 240; // the capture's height when there is room, in pt
const SHOT_MIN = 200; // the owner's floor: below this a capture cannot be read, so it is never used

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox", "--allow-file-access-from-files"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 816, height: 1056 });

  /** Loads one layout and measures every page of it. Nothing is judged here; it only reports. */
  const measure = async (pages) => {
    fs.writeFileSync(htmlFile, htmlOf(pages), "utf8");
    await page.goto(pathToFileURL(htmlFile).href, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction(() => document.fonts.status === "loaded" && [...document.images].every((i) => i.complete), { timeout: 60000 });
    return page.evaluate(
      (SHOT_MAX, SHOT_MIN) => {
        const PT = 96 / 72;
        const LIMIT_PT = 712; // the footer rule sits at 738pt; keep clear of it
        const limit = LIMIT_PT * PT;
        const out = { overflow: [], shrunk: [] };
        for (const pg of document.querySelectorAll(".page")) {
          const content = pg.querySelector(".content");
          if (!content) continue;
          const top = pg.getBoundingClientRect().top;
          const bottom = () => content.getBoundingClientRect().bottom - top;
          const isScreen = pg.dataset.kind === "screen";
          const who = { kind: pg.dataset.kind, name: pg.dataset.name || pg.dataset.kind, screen: isScreen ? Number(pg.dataset.screen) : null, part: pg.dataset.part || null };
          if (bottom() > limit && isScreen && pg.querySelector("figure.shot")) {
            // Give up capture height to fit, but never below the floor.
            let used = SHOT_MAX;
            for (let h = SHOT_MAX; h >= SHOT_MIN && bottom() > limit; h -= 10) {
              pg.style.setProperty("--shot-h", h + "pt");
              used = h;
            }
            if (bottom() <= limit) out.shrunk.push({ ...who, height: used });
          }
          // The true figure: how far the content runs past the limit it is judged against.
          if (bottom() > limit) out.overflow.push({ ...who, over: Math.ceil((bottom() - limit) / PT), limit: LIMIT_PT });
        }
        return out;
      },
      SHOT_MAX,
      SHOT_MIN,
    );
  };
  const tooLong = (o) => `${o.over}pt past the ${o.limit}pt limit`;
  const notScreen = (o) => `the "${o.name}" page is ${tooLong(o)}: its text does not fit on one page, and only a screen may run to two.`;

  // Pass 1: one page a screen. A screen that does not fit with its capture at the floor runs to two.
  let pages = unsplit;
  let report = await measure(pages);
  // THE GLOSSARY FLOWS, LIKE A SCREEN (17 November 2026). 48 full definitions do not fit on one page,
  // and the answer is more pages rather than smaller text or fewer terms. It grows until it fits, and
  // the cap exists so a runaway content file fails loudly instead of printing a hundred pages.
  let glossaryPages = 1;
  const GLOSSARY_PAGE_CAP = 6;
  while (report.overflow.some((o) => o.kind === "glossary") && glossaryPages < GLOSSARY_PAGE_CAP) {
    glossaryPages += 1;
    console.log(`The glossary runs to ${glossaryPages} pages: its definitions do not fit on ${glossaryPages - 1}.`);
    pages = layOut(new Set(), glossaryPages);
    report = await measure(pages);
  }
  const other = report.overflow.filter((o) => o.kind !== "screen");
  if (other.length) fail(other.map(notScreen));
  const split = new Set(report.overflow.map((o) => o.screen));
  if (split.size) {
    console.log(`Run to two pages, because one page could not hold them with the capture at ${SHOT_MIN}pt (${split.size} of ${screens.length} screens):`);
    for (const o of report.overflow) console.log(`  ${String(o.screen + 1).padStart(2)}. ${o.name} (on one page: ${tooLong(o)})`);
    // Pass 2: the same guide with those screens on two pages, measured again from nothing.
    pages = layOut(split, glossaryPages);
    report = await measure(pages);
  }
  if (report.overflow.length) {
    fail(
      report.overflow.map((o) =>
        o.kind === "screen"
          ? `"${o.name}", page ${o.part}, is ${tooLong(o)}: it does not fit${o.part === "whole" ? "" : " even on its own page of the two"}. Nothing was cut and the capture was not taken below ${SHOT_MIN}pt, so this needs a ruling, not a trim.`
          : notScreen(o),
      ),
    );
  }
  if (report.shrunk.length)
    console.log(`Note: the capture was shortened to fit, never below ${SHOT_MIN}pt, on ${report.shrunk.length} page(s): ${report.shrunk.map((s) => `${s.name} (${s.height}pt)`).join("; ")}`);
  const total = pages.length;

  // With SUKAAN_GUIDE_KEEP=1 the HTML is written back AFTER the fit pass, so a preview of it is the
  // page that prints - not the page before the captures were shortened to fit.
  if (process.env.SUKAAN_GUIDE_KEEP) {
    fs.writeFileSync(htmlFile, await page.content(), "utf8");
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  fs.writeFileSync(OUT, pdf);
  const printed = (Buffer.from(pdf).toString("latin1").match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
  if (printed !== total) fail(`the PDF has ${printed} pages but ${total} were planned, so the page numbers would be wrong`);
  console.log(`Printed ${path.relative(process.cwd(), OUT)}: ${printed} pages (${(pdf.length / 1048576).toFixed(1)} MB). ${screens.length} screens, ${split.size} of them on two pages.`);
} finally {
  await browser.close();
  if (process.env.SUKAAN_GUIDE_KEEP) console.log(`Kept the laid-out HTML: ${htmlFile}`);
  else fs.rmSync(buildDir, { recursive: true, force: true });
}
