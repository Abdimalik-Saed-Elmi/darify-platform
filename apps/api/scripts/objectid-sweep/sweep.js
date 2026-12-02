/*
 * TICKET 54 — THE OBJECTID REGEX SWEEP, AS A MEASUREMENT.
 *
 * Every hand-written 24-hex ObjectId regex answers 400/404 for every real row on PostgreSQL (ids there
 * are cuid(), ADR-055). The reach of that defect is not "the first grep": PR #24's review showed the
 * nine-file count was a sample of one spelling. So the site list is produced by five named searches,
 * each reported per file, at the ref and tree state it was taken at:
 *
 *   S1 known-spellings  the four spellings PR #24's review named, as literal substrings
 *   S2 regexp-ctor      every `RegExp(...)` call (new or bare) whose text names a hex class or 24
 *   S3 quantifier-24    any `{24}` / `{24,}` / `{24,n}` quantifier, whatever the class beside it
 *   S4 hex-class        any character class holding a-f or A-F with a quantifier, \p{AHex}, [:xdigit:]
 *   S5 behaviour        every regex LITERAL and every RegExp(<string literal>) in the AST, compiled and
 *                       asked: does it accept a 24-hex ObjectId, refuse the same id with one non-hex
 *                       character in it, and refuse 23 hex characters? A pattern that does is an
 *                       ObjectId pattern however it is spelt ((?:[\da-f]{12}){2} has no {24} at all)
 *
 * Every hit of S1, S3, S5 and a hex-ish S2 must then be CLASSIFIED: wrapped in `recordIdPattern(`
 * (src/utils/record-id.ts), the kernel itself, or carried by a written verdict in verdicts.json. An
 * unclassified hit, or a verdict that matches nothing (stale), is a FAIL. S4 alone is a superset
 * (colours, uuids) and is reported, not judged.
 *
 * The verdict is the exit code (0 pass, 1 fail, 2 cannot answer) and the JSON on stdout (or --out).
 *
 *   node scripts/objectid-sweep/sweep.js [--measure] [--out <file>]
 *     --measure  report only: exit 0 whatever is unclassified (the BEFORE measurement)
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const ts = require("typescript");

const SCRIPT_DIR = __dirname;
const VERDICTS_FILE = path.join(SCRIPT_DIR, "verdicts.json");

const KNOWN_SPELLINGS = ["[0-9a-f]{24}", "[a-f0-9]{24}", "[0-9a-fA-F]{24}", "[a-f\\d]{24}"];
const QUANTIFIER_24 = /\{\s*24\s*(?:,\s*\d*\s*)?\}/;
const HEX_CLASS = /\[[^\]\n]*(?:a-f|A-F)[^\]\n]*\](?:\{\d+(?:,\d*)?\}|[+*])|\\p\{(?:AHex|ASCII_Hex_Digit)\}|\[:xdigit:\]/;
const HEXISH = /\{\s*24|a-f|A-F|xdigit|AHex/;
const CODE_FILE = /\.(?:ts|tsx|js|mjs|cjs|jsx)$/;
const EXCLUDED_DIR = /(?:^|\/)(?:node_modules|\.next|dist|coverage)\//;
// The instrument itself: its search spellings are not sites. Excluded from the scan AND the dirty check.
const INSTRUMENT_DIR = "apps/api/scripts/objectid-sweep/";

const OID = "6afd5936cb73743928a01e33";

function git(root, args) {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

/** The repository this script lives in - never the caller's cwd (a judge must not depend on where it is run from). */
function repoRoot() {
  return git(SCRIPT_DIR, ["rev-parse", "--show-toplevel"]).trim();
}

function filesInScope(root) {
  const out = git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "apps", "packages"]);
  const seen = new Set();
  return out
    .split("\0")
    .filter((f) => f && CODE_FILE.test(f) && !EXCLUDED_DIR.test(f) && !f.startsWith(INSTRUMENT_DIR))
    .filter((f) => (seen.has(f) ? false : (seen.add(f), true)))
    .filter((f) => fs.existsSync(path.join(root, f)))
    .sort();
}

/** Does this compiled pattern behave as an ObjectId pattern? Fresh copy each time: a /g pattern carries lastIndex. */
function behavesAsObjectId(source, flags) {
  let re;
  try {
    re = new RegExp(source, flags.replace(/[gy]/g, ""));
  } catch {
    return null;
  }
  const t = (s) => re.test(s);
  const midG = (id) => `${id.slice(0, 12)}g${id.slice(13)}`;
  const accepts = t(OID) || t(OID.toUpperCase());
  const refusesNonHex = !t(midG(OID)) && !t(midG(OID.toUpperCase()));
  const refuses23 = !t(OID.slice(1)) && !t(OID.toUpperCase().slice(1));
  return { hit: accepts && refusesNonHex && refuses23, acceptsLower: t(OID), acceptsUpper: t(OID.toUpperCase()), anchored: !t(`x${OID}`) };
}

function stringValue(node) {
  if (!node) return undefined;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return undefined;
}

/** S2 and S5 from the AST: regex literals and RegExp(...) calls, with their line numbers. */
function astFindings(file, text) {
  const kind = file.endsWith(".tsx") || file.endsWith(".jsx") ? ts.ScriptKind.TSX : file.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const ctor = [];
  const behaviour = [];
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const visit = (node) => {
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
      const lit = node.getText(sf);
      const cut = lit.lastIndexOf("/");
      const verdict = behavesAsObjectId(lit.slice(1, cut), lit.slice(cut + 1));
      if (verdict && verdict.hit) behaviour.push({ line: lineOf(node), pattern: lit, ...verdict });
    } else if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && ts.isIdentifier(node.expression) && node.expression.text === "RegExp") {
      const callText = node.getText(sf);
      const args = node.arguments || [];
      const source = stringValue(args[0]);
      const flags = args.length > 1 ? stringValue(args[1]) : "";
      ctor.push({ line: lineOf(node), hexish: HEXISH.test(callText), evaluable: source !== undefined && flags !== undefined, text: callText.slice(0, 200) });
      if (source !== undefined && flags !== undefined) {
        const verdict = behavesAsObjectId(source, flags);
        if (verdict && verdict.hit) behaviour.push({ line: lineOf(node), pattern: `RegExp(${JSON.stringify(source)}, ${JSON.stringify(flags)})`, ...verdict });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { ctor, behaviour };
}

function bump(map, file) {
  map[file] = (map[file] || 0) + 1;
}

function sweep(root = repoRoot()) {
  const head = git(root, ["rev-parse", "HEAD"]).trim();
  const dirtyPaths = git(root, ["status", "--porcelain", "--untracked-files=all", "--", "apps", "packages"])
    .split("\n")
    .map((l) => l.slice(3).trim())
    .filter((p) => p && !p.startsWith(INSTRUMENT_DIR));
  const dirty = dirtyPaths.length > 0;
  const files = filesInScope(root);
  const per = { S1: {}, S2: {}, S2all: {}, S3: {}, S4: {}, S5: {} };
  const hits = new Map(); // file:line -> site

  const site = (file, line, lineText) => {
    const key = `${file}:${line}`;
    if (!hits.has(key)) hits.set(key, { file, line, text: lineText.trim().slice(0, 240), searches: [] });
    return hits.get(key);
  };

  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    const lines = text.split(/\r?\n/);
    lines.forEach((l, i) => {
      if (KNOWN_SPELLINGS.some((s) => l.includes(s))) {
        bump(per.S1, file);
        site(file, i + 1, l).searches.push("S1");
      }
      if (QUANTIFIER_24.test(l)) {
        bump(per.S3, file);
        site(file, i + 1, l).searches.push("S3");
      }
      if (HEX_CLASS.test(l)) bump(per.S4, file);
    });
    let ast;
    try {
      ast = astFindings(file, text);
    } catch (err) {
      throw new Error(`cannot parse ${file}: ${err.message}`);
    }
    for (const c of ast.ctor) {
      bump(per.S2all, file);
      if (c.hexish) {
        bump(per.S2, file);
        site(file, c.line, lines[c.line - 1] || "").searches.push("S2");
      }
    }
    for (const b of ast.behaviour) {
      bump(per.S5, file);
      const s = site(file, b.line, lines[b.line - 1] || "");
      s.searches.push("S5");
      s.behaviour = { pattern: b.pattern, acceptsUpper: b.acceptsUpper, anchored: b.anchored };
    }
  }

  const verdicts = JSON.parse(fs.readFileSync(VERDICTS_FILE, "utf8")).verdicts;
  const used = new Set();
  const sites = [...hits.values()].sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1));
  for (const s of sites) {
    s.searches = [...new Set(s.searches)];
    if (s.file === "apps/api/src/utils/record-id.ts") s.class = "kernel";
    else if (s.text.includes("recordIdPattern(")) s.class = "wrapped";
    else {
      const v = verdicts.findIndex((v) => v.file === s.file && s.text.includes(v.match));
      if (v >= 0) {
        used.add(v);
        s.class = `verdict:${verdicts[v].class}`;
      } else s.class = "UNCLASSIFIED";
    }
  }
  const unclassified = sites.filter((s) => s.class === "UNCLASSIFIED");
  const staleVerdicts = verdicts.filter((_, i) => !used.has(i));
  const total = (m) => Object.values(m).reduce((a, b) => a + b, 0);
  const searches = Object.fromEntries(
    Object.entries(per).map(([k, m]) => [k, { files: Object.keys(m).length, matches: total(m), perFile: m }]),
  );
  return {
    ticket: 54,
    ref: head,
    dirtyTree: dirty,
    dirtyPaths,
    scope: "git ls-files (tracked + untracked, not ignored) under apps/ and packages/, code files only",
    filesScanned: files.length,
    searches,
    sites,
    counts: {
      sites: sites.length,
      wrapped: sites.filter((s) => s.class === "wrapped").length,
      kernel: sites.filter((s) => s.class === "kernel").length,
      verdict: sites.filter((s) => s.class.startsWith("verdict:")).length,
      unclassified: unclassified.length,
      staleVerdicts: staleVerdicts.length,
    },
    unclassified,
    staleVerdicts,
    verdict: unclassified.length === 0 && staleVerdicts.length === 0 ? "PASS" : "FAIL",
  };
}

module.exports = { sweep, behavesAsObjectId, KNOWN_SPELLINGS };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const measure = argv.includes("--measure");
  const outAt = argv.indexOf("--out");
  let report;
  try {
    report = sweep();
  } catch (err) {
    console.log(JSON.stringify({ verdict: "CANNOT_ANSWER", reason: String(err && err.message) }, null, 2));
    process.exit(2);
  }
  const json = JSON.stringify(report, null, 2);
  if (outAt >= 0) fs.writeFileSync(argv[outAt + 1], `${json}\n`);
  else console.log(json);
  console.error(`objectid-sweep: ${report.verdict} - ${report.counts.sites} sites (${report.counts.wrapped} wrapped, ${report.counts.verdict} verdict, ${report.counts.unclassified} unclassified, ${report.counts.staleVerdicts} stale verdicts) at ${report.ref}${report.dirtyTree ? " +dirty" : ""}`);
  process.exit(measure || report.verdict === "PASS" ? 0 : 1);
}
