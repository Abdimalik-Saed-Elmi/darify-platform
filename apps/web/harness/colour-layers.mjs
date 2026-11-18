#!/usr/bin/env node
/**
 * THE THREE COLOUR LAYERS, PINNED (the owner, 18 November 2026, 21:10).
 *
 *   "I ordered --navy renamed to --brand across all 25 declarations - and --navy was not carrying
 *    one brand. It was carrying two: ours and the client's. So the swap repainted the platform,
 *    which was right, and repainted every company's own dashboard with it, which was not."
 *
 *   "--brand* is forbidden inside a company surface. --company-* is forbidden inside a platform
 *    surface. The meaning colours are forbidden from both settings screens. Put those three in the
 *    web diff guard the same way the money-writer register is pinned. The coupling he found
 *    existed because one token did two jobs and nothing could see it."
 *
 * | Layer            | Tokens                                              | Who may change it          |
 * |------------------|-----------------------------------------------------|----------------------------|
 * | Platform brand   | --brand, --brand-ink, --brand-mint (and their steps)| Nobody. Darify's own       |
 * | Company theme    | --company-primary, --company-secondary (and derived)| The company, in Settings   |
 * | Meaning colours  | paid, due, overdue, vacant, occupied, alarm         | Nobody, ever               |
 *
 * WHAT "PINNED LIKE THE REGISTER" MEANS HERE. The API's src/architecture/money-writers.ts is a
 * declared list, a scan that fails when something appears that is not on it, and a refusal that
 * names the site. This file is the same three things:
 *   - SURFACES below is the declared list of whose screen every path is. It is the ONE place.
 *   - The scan reads every source file. A layer token in the wrong surface fails. A layer token in
 *     a file that belongs to NO surface fails too - so a new directory cannot arrive unclassified,
 *     which is how the twelfth money writer would have arrived.
 *   - PINNED is the list of references that are allowed on purpose, each with a basis in writing.
 *     It can only shrink or be edited deliberately: a new reference fails until somebody adds it,
 *     and an entry whose reference has gone fails until somebody removes it.
 *
 * COMMENTS ARE NOT SCANNED, AND NOT BY A REGULAR EXPRESSION. This project has been bitten twice by
 * a text scan that read comments. TypeScript and JavaScript are parsed with the TypeScript
 * compiler and only string literals, template literals and JSX text are read - a comment is not a
 * node, so it cannot be matched however it is written. CSS has one comment form and it is removed
 * before the rules are read. The self-test below plants a token in a comment of each kind and
 * fails the run if the scan trips on it.
 *
 * THE VERDICT IS THE EXIT CODE (and --json for a machine): 0 = clean, 1 = a layer is crossed,
 * 2 = this check could not run or could not be trusted (its own self-test failed). Never read the
 * words.
 *
 *   node harness/colour-layers.mjs [--json] [--self-test]
 *
 * harness/diff-guard.mjs imports checkColourLayers() and fails with it, so `npm run guard` and the
 * static gate carry this without a new step to forget.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");

/* ------------------------------------------------------------------------------------------------
 * THE SURFACES. Whose screen is it? Paths are prefixes from the repository root; a trailing slash
 * is a directory. A file belongs to the first surface that claims it, most specific path first.
 * ---------------------------------------------------------------------------------------------- */
export const SURFACES = {
  /** Darify's own: the sign-in pages and the platform console. Reads --brand*. Never --company-*. */
  platform: {
    title: "a platform surface",
    paths: ["app/auth/", "app/dashboard/global/"],
    forbids: ["company"],
  },
  /**
   * A client's own screens: every dashboard whose layout passes chrome="client"
   * (app/sidebar/_components/Layout.tsx), and the public page a company sends its own customer.
   * Reads --company-*. Never --brand*.
   */
  company: {
    title: "a company surface",
    paths: [
      "app/dashboard/admin/",
      "app/dashboard/building_manager/",
      "app/dashboard/property_owner/",
      "app/dashboard/tenant/",
      "app/dashboard/utility/",
      "app/reservation-link/",
    ],
    forbids: ["brand"],
  },
  /**
   * Drawn inside BOTH: the sidebar, the top bar, the shared components, and the documents a
   * company sends out (components/pdf, components/pdf-html: "our brand must not reach them").
   * It can name neither brand. It reads the roles (--primary, --primary-tint, --highlight, --rail,
   * --rail-raised), which app/globals.css points at the platform at :root and at the company
   * inside the client scope.
   */
  shared: {
    title: "shared chrome, which is drawn inside both a platform and a company surface",
    paths: ["app/sidebar/", "components/", "app/dashboard/_components/", "app/dashboard/shadcn_components/"],
    forbids: ["brand", "company"],
  },
};

/**
 * The token layer itself: the files that DEFINE the layers. EXEMPT PER TOKEN, NEVER PER FILE.
 *
 * The first version of this list exempted these files whole, and an independent reviewer planted
 * three faults that all came back green: setProperty('--meaning-paid') in the hook,
 * setProperty('--brand') in the hook, and a --meaning-overdue row in the recipe - whose tokens the
 * settings panel spreads into an inline style, so one line would have painted "overdue" in the
 * client's chosen colour on the client's own settings screen. The rule the owner would not
 * negotiate was unenforced in exactly the files where a theme is written.
 *
 * So each file says WHICH tokens it may name, and everything else in it is refused:
 *   - a meaning token is refused in every script here, read or written. No exception.
 *   - `exact`    the only layer tokens it may name, by name;
 *   - `prefixes` or a whole family, where the file's job is that family.
 * app/globals.css is the stylesheet and is held by its own rules (the CSS branch of the check).
 */
export const TOKEN_LAYER = {
  "app/globals.css": { stylesheet: true },
  /** The one writer of the company's colours: the two it chose and the text computed for the accent. */
  "hooks/useCompanyTheme.ts": { exact: ["--company-primary", "--company-secondary", "--company-on-secondary"] },
  /** The recipe: it makes the company's derived family, so it names --company-* and nothing of ours. */
  "lib/company-colours.ts": { prefixes: ["--company-"] },
  /** The test reads the stylesheet for both layers, to pin that they are apart. */
  "lib/company-colours.test.ts": { prefixes: ["--company-", "--brand"] },
};
export const TOKEN_LAYER_FILES = Object.keys(TOKEN_LAYER);
function tokenLayerAllows(file, token) {
  const entry = TOKEN_LAYER[file];
  if (!entry) return false;
  if (entry.exact?.includes(token)) return true;
  return (entry.prefixes ?? []).some((p) => token === p || token.startsWith(p.endsWith("-") ? p : `${p}-`));
}

/**
 * "Both settings screens" - found by SHAPE, not by a list somebody has to remember to extend.
 *
 * The first version listed six paths by hand and reached one company settings screen out of five:
 * accounting, the building manager's, the tenant's and the utility's were not on it. A settings
 * screen is any file with a path segment - A DIRECTORY OR THE FILE'S OWN NAME, the same test for
 * both - that carries the word as a word:
 *   settings/  setting/  billing-settings/  fee_settings/  (settings)/  FeeSettings/
 *   Settings.tsx  CompanySettingsPage.tsx  FeeSettingsDialog.tsx  settings-api.ts
 * (The second version tested a directory for being NAMED settings and a file for CARRYING the
 * word, so FeeSettingsPanel.tsx was held and billing-settings/page.tsx walked through. One test
 * now.) So the settings screen somebody adds next month is covered on the day it appears.
 *
 * AND NO WIDER. "As a word" means bounded: typesetting/ and Typesetting.tsx are not settings
 * screens, and neither is preferences/, config/ or options/. This is not "anything that smells
 * like configuration" - a rule that refuses too much gets switched off.
 */
export const SETTINGS_SHAPE = {
  /** settings / setting as a whole segment in any case; inside camel or Pascal case; or set off by - _ . ( ) */
  word: /^settings?$|(?:^|[a-z0-9])Settings?(?![a-z])|(?:^|[-_.(])settings?(?:[-_.)]|$)/,
  whole: /^settings?$/i,
};

/** The directories that are read. Anything a screen can be built from. */
export const SCANNED_ROOTS = ["app", "components", "hooks", "lib", "contexts"];
const SCANNED_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".css"];

/* ------------------------------------------------------------------------------------------------
 * THE TOKENS.
 * ---------------------------------------------------------------------------------------------- */
/** --brand and everything that begins --brand- : the platform's. */
export const isBrandToken = (t) => t === "--brand" || t.startsWith("--brand-");
/** Everything that begins --company- : the company's two values and what is derived from them. */
export const isCompanyToken = (t) => t.startsWith("--company-");
/** The two values a company chooses. Declared at :root and nowhere below it. */
export const COMPANY_CHOSEN = ["--company-primary", "--company-secondary"];
/**
 * The meaning colours. paid, due, overdue, occupied and alarm are --meaning-*; vacant is
 * --chart-vacant-to-let (the token the brand swap made, and the pattern the others follow); and
 * the kit's own status and service colours belong to the same layer.
 */
export const MEANING_EXACT = ["--chart-vacant-to-let", "--good", "--good-bg", "--warn", "--warn-bg", "--bad", "--bad-bg"];
export const MEANING_PREFIXES = ["--meaning-", "--service-"];
export const isMeaningToken = (t) => MEANING_EXACT.includes(t) || MEANING_PREFIXES.some((p) => t.startsWith(p));
/** The six the owner named must each exist as a declared token: the list cannot quietly lose one. */
export const MEANING_REQUIRED = [
  "--meaning-paid",
  "--meaning-due",
  "--meaning-overdue",
  "--chart-vacant-to-let",
  "--meaning-occupied",
  "--meaning-alarm",
];

/** The one stylesheet that may declare a meaning colour at all. */
export const MEANING_STYLESHEET = "app/globals.css";
/** The only two rules OF THAT STYLESHEET that may declare a meaning colour: light and dark. */
export const MEANING_DECLARED_IN = [":root", 'body.dark, :root[data-theme="dark"]'];
/** The selector fragment that marks the client scope in app/globals.css. */
export const CLIENT_SCOPE = 'data-chrome="client"';

/* ------------------------------------------------------------------------------------------------
 * THE PINNED EXCEPTIONS. `file::token`, with a basis that says why. Never empty, never "existing".
 * A reference that is not here fails; an entry here with no reference fails.
 * ---------------------------------------------------------------------------------------------- */
export const PINNED = [
  {
    site: "app/reservation-link/[token]/page.tsx::--brand-tint",
    basis:
      "The offer page a company sends its own customer reads the platform's tint for its terms box. It is a company surface and should read --company-primary-tint. Not changed on 18 November 2026 because another builder was editing the same file that hour; pinned so it is seen rather than missed. Remove this entry with the one-word change.",
  },
  {
    site: "contexts/ThemeContext.tsx::--company-primary",
    basis:
      "A ThemeProvider from before the design kit that would write --company-primary (#2563eb by default) on the root element. It is mounted nowhere - hooks/useCompanyTheme.ts is the one writer - and the file is on the baseline and not on the diff guard's allowlist, so it is neither deleted nor edited here. Pinned because a second writer of the company's colour is exactly what must not be mounted by accident. HOW THE ACCIDENT WOULD HAPPEN: this file also exports a hook named useCompanyTheme - the same name as the real one in hooks/useCompanyTheme.ts - and it throws unless its ThemeProvider is mounted. An editor's auto-import that picks this path instead of the hooks one is one keystroke, and the natural 'fix' for the error it then throws is to mount the provider. Delete the file, or rename its hook, and remove these two entries.",
  },
  {
    site: "contexts/ThemeContext.tsx::--company-secondary",
    basis: "As the entry above: the same unmounted provider, its second property.",
  },
  {
    site: "hooks/useCompanyTheme.ts::--brand-accent",
    basis:
      "Named only to be REMOVED from the root element's style: before 18 November 2026 this hook wrote --brand-accent per company, and a tab left open across a deploy would keep the old value. It is never set. The name is retired (the role is --chrome-accent now); drop this entry with the clearing code once no such tab can exist.",
  },
  {
    site: "hooks/useCompanyTheme.ts::--brand-accent-strong",
    basis: "As --brand-accent above: a retired property the hook removes and never sets, its second name.",
  },
  {
    site: "hooks/useCompanyTheme.ts::--brand-accent-muted",
    basis: "As --brand-accent above: a retired property the hook removes and never sets, its third name.",
  },
];

/* ------------------------------------------------------------------------------------------------
 * Reading.
 * ---------------------------------------------------------------------------------------------- */
const TOKEN = /--[a-z][a-z0-9]*(?:-[a-z0-9]+)*/g;

const norm = (p) => p.replace(/\\/g, "/");
const claims = (prefix, file) => (prefix.endsWith("/") ? file.startsWith(prefix) : file === prefix);

export function surfaceOf(file) {
  let best = null;
  for (const [name, surface] of Object.entries(SURFACES)) {
    for (const prefix of surface.paths) {
      if (claims(prefix, file) && (!best || prefix.length > best.prefix.length)) best = { name, prefix, ...surface };
    }
  }
  return best;
}
export function isSettingsScreen(file) {
  const parts = file.split("/");
  parts.push(parts.pop().replace(/\.[a-z]+$/i, ""));
  return parts.some((segment) => SETTINGS_SHAPE.whole.test(segment) || SETTINGS_SHAPE.word.test(segment));
}

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

/** CSS with its comments blanked out (same length, same line numbers). */
export function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
}

/**
 * The string-like text of a TypeScript or JavaScript file: string literals, template literal
 * pieces and JSX text, each with the line it starts on. Comments are not nodes and are never
 * returned.
 */
export function literalsOf(ts, file, text) {
  const kind = file.endsWith(".tsx") || file.endsWith(".jsx") ? ts.ScriptKind.TSX : file.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, kind);
  const out = [];
  const visit = (node) => {
    if (
      node.kind === ts.SyntaxKind.StringLiteral ||
      node.kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral ||
      node.kind === ts.SyntaxKind.TemplateHead ||
      node.kind === ts.SyntaxKind.TemplateMiddle ||
      node.kind === ts.SyntaxKind.TemplateTail ||
      node.kind === ts.SyntaxKind.JsxText ||
      node.kind === ts.SyntaxKind.RegularExpressionLiteral
    ) {
      const start = node.getStart(source);
      out.push({ text: text.slice(start, node.end), start });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** Every layer token in a TS/JS file, outside comments: { token, line, read }. */
function tokensInScript(ts, file, text) {
  const found = [];
  for (const lit of literalsOf(ts, file, text)) {
    for (const m of lit.text.matchAll(TOKEN)) {
      const token = m[0];
      if (!isBrandToken(token) && !isCompanyToken(token) && !isMeaningToken(token)) continue;
      // `var(--x)` reads a token. Anything else names it to set it: a style key, setProperty(),
      // an arbitrary property in a class.
      const read = /var\(\s*$/.test(lit.text.slice(0, m.index));
      found.push({ token, line: lineOf(text, lit.start + m.index), read });
    }
  }
  return found;
}

/** The innermost rules of a stylesheet: { selector, body, bodyStart }. Comments already removed. */
function cssRules(css) {
  const rules = [];
  const re = /([^{}]*)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const selector = m[1].replace(/\s+/g, " ").trim();
    rules.push({ selector, body: m[2], bodyStart: m.index + m[1].length + 1 });
  }
  return rules;
}

/* ------------------------------------------------------------------------------------------------
 * The check. `read(file)` returns the text of a file or null; `files` is the list to read. Both are
 * parameters so the self-test can hand it a tree that exists only in memory.
 * ---------------------------------------------------------------------------------------------- */
export function checkColourLayers({ ts, files, read, pinned = PINNED }) {
  const violations = [];
  const pinnedBySite = new Map(pinned.map((p) => [p.site, p]));
  const pinnedSeen = new Set();
  const declaredMeaning = new Set();
  let scanned = 0;
  let references = 0;

  for (const p of pinned) {
    if (typeof p.basis !== "string" || p.basis.trim().length < 40 || /^existing\b/i.test(p.basis.trim())) {
      violations.push({
        rule: "pinned-without-basis",
        file: "harness/colour-layers.mjs",
        line: 0,
        token: p.site,
        why: `PINNED lists "${p.site}" without a basis. Say in writing why this reference is allowed; "existing" is not a reason.`,
      });
    }
  }

  const refuse = (rule, file, line, token, why) => {
    const site = `${file}::${token}`;
    if (pinnedBySite.has(site)) {
      pinnedSeen.add(site);
      return;
    }
    violations.push({ rule, file, line, token, why });
  };
  const howToAllow = (file, token) =>
    `If the reference is deliberate, add "${file}::${token}" to PINNED in harness/colour-layers.mjs with a basis.`;

  for (const file of files.map(norm).sort()) {
    const text = read(file);
    if (text === null) continue;
    scanned += 1;
    // A cheap first look, on the raw text, only to skip files that cannot contain a layer token.
    if (!text.includes("--brand") && !text.includes("--company-") && !/--(meaning-|service-|chart-vacant-to-let|good|warn|bad)/.test(text)) {
      continue;
    }

    /* ---------- stylesheets ---------- */
    if (file.endsWith(".css")) {
      const css = stripCssComments(text);
      for (const rule of cssRules(css)) {
        const inClientScope = rule.selector.includes(CLIENT_SCOPE);
        // Declarations: `--name: value;`
        for (const d of rule.body.matchAll(/(--[a-z][a-z0-9-]*)\s*:\s*([^;]*)/g)) {
          const [, name, value] = d;
          const line = lineOf(css, rule.bodyStart + d.index);
          references += 1;
          if (isBrandToken(name) && inClientScope) {
            refuse(
              "brand-declared-in-client-scope",
              file,
              line,
              name,
              `${file}:${line} declares ${name} inside the client scope (${rule.selector}). --brand* is the platform's own and has ONE value for everybody; giving it a company's colour inside a company's screens is the coupling of 18 November 2026 - one token doing two jobs. Point a role at --company-* instead. ${howToAllow(file, name)}`,
            );
          }
          if (COMPANY_CHOSEN.includes(name) && rule.selector !== ":root") {
            refuse(
              "company-pair-declared-below-root",
              file,
              line,
              name,
              `${file}:${line} declares ${name} in "${rule.selector}". The company's two values are declared once, at :root (the default), and set on the root element by hooks/useCompanyTheme.ts; a second declaration below it overrides what the company chose. Move a DERIVED token instead. ${howToAllow(file, name)}`,
            );
          }
          if (isMeaningToken(name) && file !== MEANING_STYLESHEET) {
            // Not counted toward MEANING_REQUIRED: a second stylesheet cannot stand in for the first.
            refuse(
              "meaning-declared-outside-globals",
              file,
              line,
              name,
              `${file}:${line} declares the meaning colour ${name}. A meaning colour is declared in ${MEANING_STYLESHEET} and in no other stylesheet, whatever the selector: a second file that says ":root { ${name}: ... }" is a second opinion about what "overdue" looks like, loaded after the first. ${howToAllow(file, name)}`,
            );
          } else if (isMeaningToken(name)) {
            declaredMeaning.add(name);
            if (!MEANING_DECLARED_IN.includes(rule.selector)) {
              refuse(
                "meaning-declared-in-a-scope",
                file,
                line,
                name,
                `${file}:${line} declares the meaning colour ${name} in "${rule.selector}". A meaning colour has a light value and a dark value and no other: it is declared in ${MEANING_DECLARED_IN.map((s) => `"${s}"`).join(" and ")} only, so no surface, scope or company can give "overdue" a different colour. ${howToAllow(file, name)}`,
              );
            }
            if (/var\(/.test(value)) {
              refuse(
                "meaning-derived",
                file,
                line,
                name,
                `${file}:${line} makes the meaning colour ${name} from another token (${value.trim()}). A meaning colour is a literal, derived from nothing: whatever it was derived from could be moved, and the figure would lie. Write the colour. ${howToAllow(file, name)}`,
              );
            }
          }
          if (inClientScope) {
            for (const v of value.matchAll(/var\(\s*(--[a-z][a-z0-9-]*)/g)) {
              if (isBrandToken(v[1])) {
                refuse(
                  "brand-read-in-client-scope",
                  file,
                  line,
                  v[1],
                  `${file}:${line} reads ${v[1]} inside the client scope (${rule.selector}), for ${name}. Inside a company's screens a role is fed from --company-*, never from the platform's brand. ${howToAllow(file, v[1])}`,
                );
              }
            }
          }
        }
      }
      if (!TOKEN_LAYER_FILES.includes(file)) {
        // Any other stylesheet is a surface like any other file.
        for (const m of css.matchAll(TOKEN)) {
          const token = m[0];
          if (!isBrandToken(token) && !isCompanyToken(token)) continue;
          judgeReference(file, lineOf(css, m.index), token, true);
        }
      }
      continue;
    }

    /* ---------- TypeScript and JavaScript ---------- */
    for (const ref of tokensInScript(ts, file, text)) {
      references += 1;
      judgeReference(file, ref.line, ref.token, ref.read);
    }
  }

  function judgeReference(file, line, token, read) {
    const tokenLayer = TOKEN_LAYER_FILES.includes(file);

    if (tokenLayer) {
      if (isMeaningToken(token)) {
        refuse(
          "meaning-in-the-token-layer",
          file,
          line,
          token,
          `${file}:${line} names ${token} - a meaning colour - in a file that writes or derives a company's theme. This is the one place the rule cannot bend: whatever ${file} names can end up set from a client's chosen colour (the recipe's tokens are spread into an inline style on the settings screen), and then "overdue" is whatever the client picked. Paid, due, overdue, vacant, occupied and alarm are never read, written or derived here. ${howToAllow(file, token)}`,
        );
      } else if (!tokenLayerAllows(file, token)) {
        const whose = isBrandToken(token) ? "a platform brand token, which is Darify's own and which nothing sets at run time" : "a company theme token this file is not declared to name";
        refuse(
          "token-layer-names-another-layer",
          file,
          line,
          token,
          `${file}:${line} names ${token} - ${whose}. ${file} is part of the token layer and is exempt PER TOKEN, not whole: TOKEN_LAYER in harness/colour-layers.mjs lists exactly what it may name, and ${token} is not on it. If the file's job has grown, add the token there in the same change, on purpose. ${howToAllow(file, token)}`,
        );
      }
      return;
    }

    if (isMeaningToken(token)) {
      if (isSettingsScreen(file)) {
        refuse(
          "meaning-on-a-settings-screen",
          file,
          line,
          token,
          `${file}:${line} names ${token} - a meaning colour, on a settings screen. Paid, due, overdue, vacant, occupied and alarm are forbidden from both settings screens: they are nobody's to choose, show as a choice, or set, because a client's taste must never be able to make a figure lie. ${howToAllow(file, token)}`,
        );
      } else if (!read) {
        refuse(
          "meaning-written-from-script",
          file,
          line,
          token,
          `${file}:${line} names ${token} without reading it through var(): that is how a token is SET (a style key, setProperty, an arbitrary property in a class). A meaning colour has one value, written in app/globals.css, and nothing sets it at run time. ${howToAllow(file, token)}`,
        );
      }
      return;
    }

    const surface = surfaceOf(file);
    const layer = isBrandToken(token) ? "brand" : "company";
    if (!surface) {
      refuse(
        "unclassified-file",
        file,
        line,
        token,
        `${file}:${line} names ${token}, and ${file} belongs to no surface. Every file that names a ${layer === "brand" ? "platform brand" : "company theme"} token must be the platform's, a company's or shared chrome: add its path to SURFACES in harness/colour-layers.mjs, so that whose screen it is was decided by a person. ${howToAllow(file, token)}`,
      );
      return;
    }
    if (!surface.forbids.includes(layer)) return;
    if (layer === "brand") {
      const instead =
        surface.name === "company"
          ? "A company's screen reads --company-* (the company's theme, #00467a by default)"
          : "Shared chrome reads the roles (--primary, --primary-tint, --highlight, --rail, --rail-raised)";
      refuse(
        `brand-in-${surface.name}-surface`,
        file,
        line,
        token,
        `${file}:${line} names ${token} - a platform brand token - inside ${surface.title} (${surface.prefix}). --brand* is Darify's own and is forbidden here: changing our brand must never repaint a client's dashboard. ${instead}. If ${file} is not ${surface.name === "company" ? "a company surface" : "shared chrome"}, say so in SURFACES in harness/colour-layers.mjs. ${howToAllow(file, token)}`,
      );
    } else {
      const instead =
        surface.name === "platform"
          ? "The platform's own screens read --brand*"
          : "Shared chrome reads the roles (--primary, --primary-tint, --highlight, --rail, --rail-raised)";
      refuse(
        `company-in-${surface.name}-surface`,
        file,
        line,
        token,
        `${file}:${line} names ${token} - a company theme token - inside ${surface.title} (${surface.prefix}). --company-* is the client's own and is forbidden here: a company's choice of colour must never repaint the sign-in page or the platform console. ${instead}. If ${file} is not ${surface.name === "platform" ? "a platform surface" : "shared chrome"}, say so in SURFACES in harness/colour-layers.mjs. ${howToAllow(file, token)}`,
      );
    }
  }

  for (const p of pinned) {
    if (!pinnedSeen.has(p.site)) {
      violations.push({
        rule: "pinned-entry-is-stale",
        file: "harness/colour-layers.mjs",
        line: 0,
        token: p.site,
        why: `PINNED lists "${p.site}" and no such reference exists any more. Remove the entry: the list may shrink, it may not rot into permission for a reference nobody has read.`,
      });
    }
  }
  if (files.map(norm).includes("app/globals.css")) {
    for (const token of MEANING_REQUIRED) {
      if (!declaredMeaning.has(token)) {
        violations.push({
          rule: "meaning-colour-missing",
          file: "app/globals.css",
          line: 0,
          token,
          why: `app/globals.css no longer declares ${token}. Paid, due, overdue, vacant, occupied and alarm each have their own token; one of them has been removed or renamed without this list being told.`,
        });
      }
    }
  }

  return { ok: violations.length === 0, violations, scanned, references, pinned: pinned.length };
}

/* ------------------------------------------------------------------------------------------------
 * The real tree.
 * ---------------------------------------------------------------------------------------------- */
function listRealFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".next" || entry.name === ".git") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (SCANNED_EXTENSIONS.includes(path.extname(entry.name))) out.push(norm(path.relative(root, full)));
    }
  };
  for (const r of SCANNED_ROOTS) {
    const dir = path.join(root, r);
    if (fs.existsSync(dir)) walk(dir);
  }
  return out;
}

/**
 * PROVED BOTH WAYS, EVERY RUN. A check that has only ever been seen to pass has not been seen to
 * work. Each case is a small tree in memory: a plant that must be refused BY NAME for the right
 * rule, or a legitimate file that must not be. If any case goes the wrong way the check itself is
 * broken and the run exits 2 - not 0, and not 1.
 */
export function selfTest(ts) {
  const CSS_OK = [
    ":root {",
    "  --brand: #0f6b5f;",
    "  --company-primary: #00467a;",
    "  --company-secondary: #ea9e18;",
    "  --meaning-paid: #2c8a4b; --meaning-due: #b4740a; --meaning-overdue: #c0392b;",
    "  --meaning-occupied: #2c8a4b; --meaning-alarm: #c0392b; --chart-vacant-to-let: #ea9e18;",
    "  --primary: var(--brand);",
    "}",
    'body:has([data-chrome="client"]) {',
    "  /* --brand: #00467a; is what this block used to say, and a comment must not trip the scan */",
    "  --primary: var(--company-primary);",
    "}",
    "",
  ].join("\n");
  const cases = [
    {
      name: "plant: --brand in a company surface",
      files: { "app/dashboard/admin/x/Card.tsx": 'export const c = "bg-[var(--brand)]";\n' },
      expect: [["brand-in-company-surface", "app/dashboard/admin/x/Card.tsx", "--brand"]],
    },
    {
      name: "plant: --brand-tint in the tenant's dashboard, inside a template literal",
      files: { "app/dashboard/tenant/page.tsx": "export const c = (a: string) => `${a} text-[color:var(--brand-tint)]`;\n" },
      expect: [["brand-in-company-surface", "app/dashboard/tenant/page.tsx", "--brand-tint"]],
    },
    {
      name: "plant: --company-primary in a platform surface",
      files: { "app/auth/sign-in/Thing.tsx": 'export const c = "text-[color:var(--company-primary)]";\n' },
      expect: [["company-in-platform-surface", "app/auth/sign-in/Thing.tsx", "--company-primary"]],
    },
    {
      name: "plant: --company-secondary in the platform console",
      files: { "app/dashboard/global/_components/X.tsx": 'export const s = { color: "var(--company-secondary)" };\n' },
      expect: [["company-in-platform-surface", "app/dashboard/global/_components/X.tsx", "--company-secondary"]],
    },
    {
      name: "plant: either brand in shared chrome",
      files: {
        "app/sidebar/_components/A.tsx": 'export const c = "bg-[var(--brand-ink)]";\n',
        "components/ui/b.tsx": 'export const c = "bg-[var(--company-primary)]";\n',
      },
      expect: [
        ["brand-in-shared-surface", "app/sidebar/_components/A.tsx", "--brand-ink"],
        ["company-in-shared-surface", "components/ui/b.tsx", "--company-primary"],
      ],
    },
    {
      name: "plant: a meaning colour on the company's settings screen",
      files: { "app/dashboard/admin/settings/_components/P.tsx": 'export const c = "text-[color:var(--meaning-overdue)]";\n' },
      expect: [["meaning-on-a-settings-screen", "app/dashboard/admin/settings/_components/P.tsx", "--meaning-overdue"]],
    },
    {
      name: "plant: a meaning colour on the platform's settings screen",
      files: { "app/dashboard/global/(pages)/settings/page.tsx": 'export const c = "bg-[var(--bad-bg)]";\n' },
      expect: [["meaning-on-a-settings-screen", "app/dashboard/global/(pages)/settings/page.tsx", "--bad-bg"]],
    },
    {
      name: "plant: a meaning colour set from script",
      files: { "hooks/useThing.ts": 'export const f = (e: HTMLElement) => e.style.setProperty("--meaning-paid", "#ff0000");\n' },
      expect: [["meaning-written-from-script", "hooks/useThing.ts", "--meaning-paid"]],
    },
    {
      name: "plant: a brand token in a file that belongs to no surface",
      files: { "app/new-area/page.tsx": 'export const c = "bg-[var(--brand)]";\n' },
      expect: [["unclassified-file", "app/new-area/page.tsx", "--brand"]],
    },
    {
      name: "plant: --brand declared inside the client scope",
      files: { "app/globals.css": CSS_OK.replace("  --primary: var(--company-primary);", "  --brand: #00467a;") },
      expect: [["brand-declared-in-client-scope", "app/globals.css", "--brand"]],
    },
    {
      name: "plant: a role fed from --brand inside the client scope",
      files: { "app/globals.css": CSS_OK.replace("  --primary: var(--company-primary);", "  --primary: var(--brand-lift);") },
      expect: [["brand-read-in-client-scope", "app/globals.css", "--brand-lift"]],
    },
    {
      name: "plant: the company's own value re-declared below :root",
      files: { "app/globals.css": CSS_OK.replace("  --primary: var(--company-primary);", "  --company-primary: #4a9edc;") },
      expect: [["company-pair-declared-below-root", "app/globals.css", "--company-primary"]],
    },
    {
      name: "plant: a meaning colour derived from the company's theme",
      files: { "app/globals.css": CSS_OK.replace("--meaning-paid: #2c8a4b;", "--meaning-paid: var(--company-primary);") },
      expect: [["meaning-derived", "app/globals.css", "--meaning-paid"]],
    },
    {
      name: "plant: a meaning colour given another value inside the client scope",
      files: { "app/globals.css": CSS_OK.replace("  --primary: var(--company-primary);", "  --meaning-overdue: #2c8a4b;") },
      expect: [["meaning-declared-in-a-scope", "app/globals.css", "--meaning-overdue"]],
    },
    {
      name: "plant: one of the six meaning colours removed",
      files: { "app/globals.css": CSS_OK.replace(" --meaning-alarm: #c0392b;", "") },
      expect: [["meaning-colour-missing", "app/globals.css", "--meaning-alarm"]],
    },
    {
      name: "plant: a pinned entry whose reference has gone",
      files: { "app/dashboard/admin/x/Card.tsx": 'export const c = "bg-[var(--company-primary)]";\n' },
      pinned: [{ site: "app/dashboard/admin/x/Card.tsx::--brand", basis: "A reference that was removed and whose entry was left behind, for the self-test." }],
      expect: [["pinned-entry-is-stale", "harness/colour-layers.mjs", "app/dashboard/admin/x/Card.tsx::--brand"]],
    },
    {
      name: "plant: the theme hook SETS a meaning colour (the reviewer's first plant)",
      files: { "hooks/useCompanyTheme.ts": 'export const f = (e: HTMLElement) => e.style.setProperty("--meaning-paid", "#123456");\n' },
      expect: [["meaning-in-the-token-layer", "hooks/useCompanyTheme.ts", "--meaning-paid"]],
    },
    {
      name: "plant: the theme hook SETS the platform's brand (the reviewer's second plant)",
      files: { "hooks/useCompanyTheme.ts": 'export const f = (e: HTMLElement) => e.style.setProperty("--brand", "#123456");\n' },
      expect: [["token-layer-names-another-layer", "hooks/useCompanyTheme.ts", "--brand"]],
    },
    {
      name: "plant: a meaning colour as a row of the recipe (the reviewer's third plant)",
      files: { "lib/company-colours.ts": 'export const R = [{ token: "--company-primary-lift" }, { token: "--meaning-overdue", from: "primary" }];\n' },
      expect: [["meaning-in-the-token-layer", "lib/company-colours.ts", "--meaning-overdue"]],
    },
    {
      name: "plant: the recipe names a platform brand token, and the hook a company token it is not declared to write",
      files: {
        "lib/company-colours.ts": 'export const R = [{ token: "--brand-lift", from: "primary" }];\n',
        "hooks/useCompanyTheme.ts": 'export const P = ["--company-primary", "--company-primary-lift"];\n',
      },
      expect: [
        ["token-layer-names-another-layer", "lib/company-colours.ts", "--brand-lift"],
        ["token-layer-names-another-layer", "hooks/useCompanyTheme.ts", "--company-primary-lift"],
      ],
    },
    {
      name: "plant: a meaning colour read through var() in the token layer is refused too",
      files: { "lib/company-colours.ts": 'export const c = "var(--bad)";\n' },
      expect: [["meaning-in-the-token-layer", "lib/company-colours.ts", "--bad"]],
    },
    {
      name: "plant: a meaning colour on the settings screens the hand-written list missed, and on one that does not exist yet",
      files: {
        "app/dashboard/admin/accounting/settings/page.tsx": 'export const c = "text-[color:var(--meaning-overdue)]";\n',
        "app/dashboard/tenant/settings/_components/Panel.tsx": 'export const c = "bg-[var(--good-bg)]";\n',
        "app/dashboard/building_manager/settings/page.tsx": 'export const c = "bg-[var(--warn)]";\n',
        "app/dashboard/utility/settings/page.tsx": 'export const c = "bg-[var(--meaning-due)]";\n',
        "app/dashboard/admin/brand-new-module/settings/deep/Thing.tsx": 'export const c = "bg-[var(--meaning-paid)]";\n',
        "app/dashboard/admin/owners/_components/FeeSettingsDialog.tsx": 'export const c = "bg-[var(--bad)]";\n',
      },
      expect: [
        ["meaning-on-a-settings-screen", "app/dashboard/admin/accounting/settings/page.tsx", "--meaning-overdue"],
        ["meaning-on-a-settings-screen", "app/dashboard/tenant/settings/_components/Panel.tsx", "--good-bg"],
        ["meaning-on-a-settings-screen", "app/dashboard/building_manager/settings/page.tsx", "--warn"],
        ["meaning-on-a-settings-screen", "app/dashboard/utility/settings/page.tsx", "--meaning-due"],
        ["meaning-on-a-settings-screen", "app/dashboard/admin/brand-new-module/settings/deep/Thing.tsx", "--meaning-paid"],
        ["meaning-on-a-settings-screen", "app/dashboard/admin/owners/_components/FeeSettingsDialog.tsx", "--bad"],
      ],
    },
    {
      name: "plant: a meaning colour under a DIRECTORY whose name carries the word (the *-settings/ shape)",
      files: {
        "app/dashboard/utility/billing-settings/page.tsx": 'export const c = "text-[color:var(--meaning-overdue)]";\n',
        "app/dashboard/admin/x/fee_settings/Panel.tsx": 'export const c = "bg-[var(--bad)]";\n',
        "app/dashboard/admin/x/FeeSettings/index.tsx": 'export const c = "bg-[var(--warn)]";\n',
        "app/dashboard/admin/x/(settings)/page.tsx": 'export const c = "bg-[var(--good)]";\n',
        "app/dashboard/admin/x/SETTINGS/page.tsx": 'export const c = "bg-[var(--meaning-due)]";\n',
        "app/dashboard/utility/preferences/FeeSettingsPanel.tsx": 'export const c = "bg-[var(--meaning-paid)]";\n',
      },
      expect: [
        ["meaning-on-a-settings-screen", "app/dashboard/utility/billing-settings/page.tsx", "--meaning-overdue"],
        ["meaning-on-a-settings-screen", "app/dashboard/admin/x/fee_settings/Panel.tsx", "--bad"],
        ["meaning-on-a-settings-screen", "app/dashboard/admin/x/FeeSettings/index.tsx", "--warn"],
        ["meaning-on-a-settings-screen", "app/dashboard/admin/x/(settings)/page.tsx", "--good"],
        ["meaning-on-a-settings-screen", "app/dashboard/admin/x/SETTINGS/page.tsx", "--meaning-due"],
        ["meaning-on-a-settings-screen", "app/dashboard/utility/preferences/FeeSettingsPanel.tsx", "--meaning-paid"],
      ],
    },
    {
      name: "legitimate: NOT widened - preferences, config, options and a name that only resembles the word",
      files: {
        "app/dashboard/utility/preferences/page.tsx": 'export const c = "text-[color:var(--meaning-overdue)]";\n',
        "app/dashboard/admin/config/page.tsx": 'export const c = "text-[color:var(--meaning-overdue)]";\n',
        "app/dashboard/admin/options/Panel.tsx": 'export const c = "text-[color:var(--meaning-overdue)]";\n',
        "app/dashboard/admin/x/TypesettingPreview.tsx": 'export const c = "text-[color:var(--meaning-overdue)]";\n',
        "app/dashboard/admin/typesetting/page.tsx": 'export const c = "text-[color:var(--meaning-overdue)]";\n',
        "app/dashboard/admin/resettings/page.tsx": 'export const c = "text-[color:var(--meaning-overdue)]";\n',
      },
      expect: [],
    },
    {
      name: "plant: a second stylesheet declares a meaning colour at :root",
      files: { "app/globals.css": CSS_OK, "app/print-styles.css": ":root { --meaning-overdue: #2c8a4b; }\n" },
      expect: [["meaning-declared-outside-globals", "app/print-styles.css", "--meaning-overdue"]],
    },
    {
      name: "plant: a second stylesheet cannot stand in for a meaning colour the first has lost",
      files: { "app/globals.css": CSS_OK.replace(" --meaning-alarm: #c0392b;", ""), "app/print-styles.css": ":root { --meaning-alarm: #c0392b; }\n" },
      expect: [
        ["meaning-colour-missing", "app/globals.css", "--meaning-alarm"],
        ["meaning-declared-outside-globals", "app/print-styles.css", "--meaning-alarm"],
      ],
    },
    {
      name: "plant: a pinned entry with no basis, with a short one, and with the word 'existing'",
      files: {
        "app/dashboard/admin/y/Old.tsx": 'export const c = "bg-[var(--brand-tint)] text-[color:var(--brand)] border-[color:var(--brand-lift)]";\n',
      },
      pinned: [
        { site: "app/dashboard/admin/y/Old.tsx::--brand-tint", basis: "" },
        { site: "app/dashboard/admin/y/Old.tsx::--brand", basis: "legacy" },
        { site: "app/dashboard/admin/y/Old.tsx::--brand-lift", basis: "Existing reference from before the split, kept as it was and not examined." },
      ],
      expect: [
        ["pinned-without-basis", "harness/colour-layers.mjs", "app/dashboard/admin/y/Old.tsx::--brand-tint"],
        ["pinned-without-basis", "harness/colour-layers.mjs", "app/dashboard/admin/y/Old.tsx::--brand"],
        ["pinned-without-basis", "harness/colour-layers.mjs", "app/dashboard/admin/y/Old.tsx::--brand-lift"],
      ],
    },
    {
      name: "legitimate: the token layer naming exactly what each file is declared to name",
      files: {
        "hooks/useCompanyTheme.ts": 'export const P = ["--company-primary", "--company-secondary", "--company-on-secondary"]; // never --brand, never --meaning-paid\n',
        "lib/company-colours.ts": 'export const R = [{ token: "--company-primary-lift" }, { token: "--company-hero-from" }, { token: "--highlight" }, { token: "--rail-top" }];\n',
        "lib/company-colours.test.ts": 'export const a = ["--brand: #0f6b5f;", "--brand-mint: #6fd6c3;", "--company-primary: #00467a;"]; export const r = /--brand(-[a-z-]+)?\\s*:/;\n',
      },
      expect: [],
    },
    {
      name: "legitimate: each surface reading its own layer, and a pinned reference",
      files: {
        "app/globals.css": CSS_OK,
        "app/dashboard/admin/x/Card.tsx": 'export const c = "bg-[var(--company-primary)] text-[color:var(--meaning-overdue)]";\n',
        "app/auth/sign-in/Thing.tsx": 'export const c = "text-[color:var(--brand)] bg-[var(--brand-mint)]";\n',
        "app/sidebar/_components/A.tsx": 'export const c = "bg-[var(--primary-tint)] text-[var(--primary)] bg-[var(--rail-raised)]";\n',
        "app/dashboard/admin/settings/_components/P.tsx": 'export const s = { "--company-primary": "#123456", color: "var(--company-primary-text)" };\n',
        "hooks/useCompanyTheme.ts": 'export const f = (e: HTMLElement) => e.style.setProperty("--company-primary", "#123456");\n',
        "app/dashboard/admin/y/Old.tsx": 'export const c = "bg-[var(--brand-tint)]";\n',
      },
      pinned: [{ site: "app/dashboard/admin/y/Old.tsx::--brand-tint", basis: "A reference allowed on purpose, with a reason long enough to be one, for the self-test." }],
      expect: [],
    },
    {
      name: "legitimate: a COMMENT that mentions a forbidden token, in every comment form",
      files: {
        "app/dashboard/admin/x/Card.tsx": [
          "// This used to read var(--brand) and --brand-tint; it reads the company's theme now.",
          "/* --brand, --brand-ink and --brand-mint are Darify's own. */",
          "/**",
          " * setProperty('--meaning-paid', ...) is exactly what must never be written.",
          " */",
          "export function Card() {",
          "  return (",
          '    <div className="bg-[var(--company-primary)]">',
          "      {/* was bg-[var(--brand)] before the split */}",
          "      hello // not a comment, and names no token",
          "    </div>",
          "  );",
          "}",
          "",
        ].join("\n"),
        "app/auth/sign-in/Thing.tsx": '// --company-primary is the client\'s and is not read here\nexport const c = "text-[color:var(--brand)]"; // not var(--company-secondary)\n',
        "app/dashboard/admin/settings/_components/P.tsx": "/* --meaning-overdue, --bad and --good are forbidden on this screen */\nexport const c = 1;\n",
        "app/globals.css": CSS_OK,
      },
      expect: [],
    },
  ];

  const failures = [];
  for (const c of cases) {
    const files = Object.keys(c.files);
    const result = checkColourLayers({ ts, files, read: (f) => c.files[f] ?? null, pinned: c.pinned ?? [] });
    const got = result.violations.map((v) => `${v.rule} | ${v.file} | ${v.token}`).sort();
    const want = c.expect.map((e) => e.join(" | ")).sort();
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      failures.push({ name: c.name, want, got });
    }
    // A refusal must name the file and the token in words a person reads.
    for (const v of result.violations) {
      if (v.rule.startsWith("pinned-") || v.rule === "meaning-colour-missing") continue;
      if (!v.why.includes(v.file) || !v.why.includes(v.token)) failures.push({ name: `${c.name} (wording)`, want: ["file and token named"], got: [v.why] });
    }
  }
  return { ok: failures.length === 0, cases: cases.length, failures };
}

/** Loads the TypeScript compiler from the repository's own node_modules. Throws if it is absent. */
export async function loadTypeScript() {
  const mod = await import("typescript");
  return mod.default ?? mod;
}

/** The whole run on the real tree: self-test first, then the scan. */
export async function runColourLayers(root = repoRoot) {
  let ts;
  try {
    ts = await loadTypeScript();
  } catch (err) {
    return { status: "could-not-run", reason: `the TypeScript compiler could not be loaded, and comments cannot be told from code without it (${err.message})` };
  }
  const self = selfTest(ts);
  if (!self.ok) return { status: "could-not-run", reason: "the check's own self-test failed, so its verdict cannot be trusted", self };
  const files = listRealFiles(root);
  const result = checkColourLayers({
    ts,
    files,
    read: (f) => {
      try {
        return fs.readFileSync(path.join(root, f), "utf8");
      } catch {
        return null;
      }
    },
  });
  return { status: result.ok ? "ok" : "violations", self, ...result };
}

async function main() {
  const argv = process.argv.slice(2);
  const json = argv.includes("--json");
  const onlySelf = argv.includes("--self-test");
  const unknown = argv.filter((a) => !["--json", "--self-test"].includes(a));
  if (unknown.length) {
    console.error(`colour-layers: unknown argument ${unknown[0]}`);
    process.exit(2);
  }

  if (onlySelf) {
    let ts;
    try {
      ts = await loadTypeScript();
    } catch (err) {
      console.error(`colour-layers: COULD NOT RUN - ${err.message}`);
      process.exit(2);
    }
    const self = selfTest(ts);
    if (json) console.log(JSON.stringify({ check: "colour-layers-self-test", ...self }, null, 2));
    else {
      console.log(`colour-layers self-test: ${self.cases} case(s), ${self.failures.length} failure(s)`);
      for (const f of self.failures) console.log(`  ${f.name}\n    wanted: ${JSON.stringify(f.want)}\n    got:    ${JSON.stringify(f.got)}`);
    }
    process.exit(self.ok ? 0 : 2);
  }

  const run = await runColourLayers();
  if (json) {
    console.log(JSON.stringify({ check: "colour-layers", ...run }, null, 2));
  } else if (run.status === "could-not-run") {
    console.error(`colour-layers: COULD NOT RUN - ${run.reason}`);
    for (const f of run.self?.failures ?? []) console.error(`  ${f.name}\n    wanted: ${JSON.stringify(f.want)}\n    got:    ${JSON.stringify(f.got)}`);
  } else {
    console.log(
      `colour-layers: ${run.scanned} file(s) read, ${run.references} layer token reference(s), ${run.pinned} pinned, self-test ${run.self.cases}/${run.self.cases}`,
    );
    for (const v of run.violations) console.log(`  REFUSED [${v.rule}]\n    ${v.why}`);
    console.log(run.status === "ok" ? "colour-layers: OK" : `colour-layers: FAIL (${run.violations.length})`);
  }
  process.exit(run.status === "ok" ? 0 : run.status === "violations" ? 1 : 2);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`colour-layers: COULD NOT RUN - ${err.stack || err.message}`);
    process.exit(2);
  });
}
