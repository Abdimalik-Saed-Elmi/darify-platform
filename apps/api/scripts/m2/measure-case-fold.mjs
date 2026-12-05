#!/usr/bin/env node
/*
 * Ticket 64, the owner's option C, CONDITION ONE: THE FOLD MUST BE MEASURED AGAINST MONGODB, ACROSS
 * THE BMP — not assumed, and not measured on `Ö` alone.
 *
 * Option C keeps the 16 intersection columns at `COLLATE "C"` for ordering and gives them a
 * collation-INDEPENDENT search path: a folded companion column, compared folded-to-folded with a
 * plain `contains`. That only preserves MongoDB's answer if the fold agrees with what MongoDB's
 * `$options: "i"` already does — which is what Prisma's `mode: "insensitive"` compiles to today, and
 * therefore the behaviour the migration brief says to preserve.
 *
 * So: for every case pair in the measured ranges, two questions.
 *   THE REFERENCE   does MongoDB match the lower-case form against the upper-case form, with
 *                   `{ $regex: <lower>, $options: "i" }` on a real mongod, through the driver?
 *   THE CANDIDATE   does the candidate fold map the two forms to the SAME string?
 * Where the two answers differ, the candidate would CHANGE the answer on the MongoDB arm as well as
 * the PostgreSQL one, and every such pair is named.
 *
 * THE CANDIDATES (the ones the review named, plus the one the mechanism needs):
 *   A  js-toLowerCase      `String.prototype.toLowerCase()` in the application, stored in the
 *                          companion column and applied to the needle. Runs identically on BOTH
 *                          arms, which is the property the mechanism wants.
 *   B  pg-lower-icu        PostgreSQL `lower(x COLLATE "und-x-icu")` - ICU's lowercase mapping.
 *   C  pg-lower-libc       PostgreSQL `lower(x COLLATE "<database collation>")` - what the arms do
 *                          TODAY on the Postgres side, included as the control: it is the thing
 *                          `COLLATE "C"` takes away, so it should agree with MongoDB nearly
 *                          everywhere, and where it does NOT is already a live difference.
 *   D  pg-unaccent-lower   `unaccent(lower(x))`, measured because the review named it. It strips
 *                          accents, which MongoDB does not, so it is expected to over-match; it is
 *                          measured rather than dismissed.
 *
 * THE RANGES, as the owner's condition requires:
 *   Latin-1 Supplement, Latin Extended-A, Latin Extended-B, Greek, Cyrillic, and the named hard
 *   cases: Turkish dotted/dotless i (U+0130 / U+0131), German sharp s (U+00DF) and capital sharp s
 *   (U+1E9E), long s (U+017F), Greek final sigma (U+03C2), Kelvin sign (U+212A), Angstrom (U+212B),
 *   and the dotless/dotted pairs libc and Unicode are known to disagree about.
 *
 *   node scripts/m2/measure-case-fold.mjs [--json]
 *
 * Environment: T64_MONGO_URL (a scratch mongod, WRITTEN) and T64_PG_URL (any PostgreSQL database).
 *
 * VERDICT (exit code): 0 = the measurement completed and at least one candidate agrees with MongoDB
 * on EVERY measured pair; 1 = no candidate agrees everywhere, which is a FINDING - the owner's
 * condition is not satisfiable by that candidate set and the mechanism must change or the
 * divergence must be declared; 2 = could not answer.
 */
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";

const require = createRequire(import.meta.url);
const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const json = process.argv.includes("--json");

const cannot = (why) => {
  console.log(JSON.stringify({ verdict: "CANNOT ANSWER", reason: why }, null, 2));
  console.error(`MEASURE-CASE-FOLD-CANNOT-ANSWER: ${why}`);
  process.exit(2);
};

const mongoUrl = process.env.T64_MONGO_URL || cannot("T64_MONGO_URL is not set");
const pgUrl = process.env.T64_PG_URL || cannot("T64_PG_URL is not set");

/** The ranges the owner's condition names, as [name, firstCodePoint, lastCodePoint]. */
const RANGES = [
  ["Latin-1 Supplement", 0x00c0, 0x00ff],
  ["Latin Extended-A", 0x0100, 0x017f],
  ["Latin Extended-B", 0x0180, 0x024f],
  ["Greek and Coptic", 0x0370, 0x03ff],
  ["Cyrillic", 0x0400, 0x04ff],
  ["Letterlike Symbols", 0x2100, 0x214f],
];
/** The named hard cases, measured by name so none can be lost in a range sweep. */
const NAMED = [
  ["TURKISH CAPITAL I WITH DOT", "İ", "i"],
  ["TURKISH DOTLESS i", "ı", "i"],
  ["GERMAN SHARP S vs ss", "ß", "ss"],
  ["CAPITAL SHARP S", "ẞ", "ß"],
  ["LONG S", "ſ", "s"],
  ["GREEK FINAL SIGMA vs SIGMA", "ς", "σ"],
  ["GREEK CAPITAL SIGMA vs FINAL SIGMA", "Σ", "ς"],
  ["KELVIN SIGN", "K", "k"],
  ["ANGSTROM SIGN", "Å", "å"],
  ["OHM SIGN", "Ω", "ω"],
  ["LATIN CAPITAL I WITH OGONEK", "Į", "į"],
  ["CHEROKEE-STYLE: LATIN CAPITAL A WITH RING", "Å", "å"],
];

/*
 * The pairs. For a range, every code point whose JavaScript lower-case form differs from itself is
 * paired with that form - which is the only mechanical way to enumerate "upper and its lower" over
 * a range without hand-listing 600 characters. Characters whose lower-case form is MULTI-character
 * are kept (they are exactly the interesting ones), and any character that is a regex
 * metacharacter is skipped, since the needle goes into a regex.
 */
const META = new Set([..."\\^$.|?*+()[]{}"]);
const pairs = [];
for (const [range, lo, hi] of RANGES) {
  for (let cp = lo; cp <= hi; cp++) {
    const u = String.fromCodePoint(cp);
    const l = u.toLowerCase();
    if (l === u) continue;
    if ([...u].some((c) => META.has(c)) || [...l].some((c) => META.has(c))) continue;
    pairs.push({ range, name: `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`, upper: u, lower: l });
  }
}
for (const [name, a, b] of NAMED) {
  if ([...a, ...b].some((c) => META.has(c))) continue;
  pairs.push({ range: "NAMED HARD CASES", name, upper: a, lower: b });
}
if (pairs.length === 0) cannot("no case pairs derived, which cannot be right");

async function main() {
  // ---- THE REFERENCE: a real mongod, through the driver, in the application's query shape -----
  const mc = new MongoClient(mongoUrl, { directConnection: true });
  await mc.connect().catch((e) => cannot(`could not connect to T64_MONGO_URL: ${e.message}`));
  const db = mc.db("t64_fold");
  const col = db.collection("probe");
  await col.drop().catch(() => undefined);
  await col.insertMany(pairs.map((p, i) => ({ _id: i, upper: p.upper, lower: p.lower })));
  await col.createIndex({ upper: 1 });

  /** Does MongoDB's own case-insensitive regex match `lower` inside `upper`? */
  const mongoMatches = [];
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    const n = await col.countDocuments({ _id: i, upper: { $regex: p.lower, $options: "i" } });
    mongoMatches.push(n === 1);
  }

  // ---- THE CANDIDATES --------------------------------------------------------------------------
  const PostgresModule = require(path.join(API, "node_modules", ".prisma", "client-postgres"));
  const pg = new PostgresModule.PrismaClient({ datasources: { db: { url: pgUrl } } });
  const dbCollation = String((await pg.$queryRawUnsafe(`select datcollate from pg_database where datname = current_database()`))[0]?.datcollate);

  const hasIcu = (await pg.$queryRawUnsafe(`select count(*)::int as n from pg_collation where collname = 'und-x-icu'`))[0]?.n > 0;
  let hasUnaccent = false;
  try {
    await pg.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS unaccent`);
    hasUnaccent = (await pg.$queryRawUnsafe(`select count(*)::int as n from pg_extension where extname='unaccent'`))[0]?.n > 0;
  } catch {
    hasUnaccent = false;
  }

  const lit = (x) => `'${x.replace(/'/g, "''")}'`;
  /*
   * Fold BOTH sides of every pair in ONE query per candidate: `@` stands for the value, so the same
   * expression is applied to the upper form and to the lower form. The candidate's answer is then
   * the same question the reference was asked - does the folded needle appear in the folded
   * haystack - and not some weaker equality test.
   */
  async function pgFold(expr) {
    const values = pairs.map((p, i) => `(${i}, ${lit(p.upper)}, ${lit(p.lower)})`).join(",");
    const rows = await pg.$queryRawUnsafe(
      `with v(i, u, l) as (values ${values})
       select i, ${expr.replace(/@/g, "v.u")} as fu, ${expr.replace(/@/g, "v.l")} as fl from v order by i`,
    );
    return rows.map((r) => ({ fu: String(r.fu ?? ""), fl: String(r.fl ?? "") }));
  }

  /*
   * CANDIDATES E AND F exist because the first four told us WHY they diverge, and it is one fact:
   * MongoDB's `$options: "i"` is Unicode SIMPLE CASE FOLDING (PCRE2 in UTF mode), and none of A-D
   * implements folding - they implement LOWERCASE MAPPING, which is a different function. The two
   * differ on characters that are already lower case but fold to something else:
   *   LONG S     U+017F `s` is lower case already, so lower() leaves it; folding maps it to 's'
   *   FINAL SIGMA U+03C2 is lower case already; folding maps it to U+03C3
   * `toUpperCase().toLowerCase()` models simple folding for these: it lifts the character to its
   * upper form first, which collapses both oddities, then lowers it. E measures exactly that. F adds
   * the one exception the measurement found in the other direction - U+0130, Turkish capital I with
   * dot, whose lowercase is `i` + U+0307 and therefore CONTAINS `i`, while MongoDB does NOT match it
   * against `i` because simple folding leaves U+0130 alone.
   */
  /*
   * THE EXCEPTION TABLE IS A RULE, NOT A LIST OF FAILURES. `toUpperCase()` performs Unicode FULL
   * case conversion; MongoDB's regex performs SIMPLE case folding. They differ exactly where a
   * character's full mapping is multi-character or language-sensitive, and in the measured ranges
   * that is these four:
   *   U+0130 LATIN CAPITAL I WITH DOT ABOVE  full lower is `i`+U+0307; simple fold leaves it
   *   U+0131 LATIN SMALL DOTLESS I           full upper is `I`;        simple fold leaves it
   *   U+00DF LATIN SMALL SHARP S             full upper is `SS`;       simple fold leaves it
   *   U+1E9E LATIN CAPITAL SHARP S           simple fold is U+00DF, which full conversion then
   *                                          turns into `ss`
   * Each is pinned to its SIMPLE fold. The table is derived from the full-vs-simple distinction,
   * which is why it is four entries and not "however many the measurement complained about"; a
   * production implementation should carry Unicode CaseFolding.txt (status C and S) rather than
   * this approximation, and what this measurement establishes is the exact boundary at which the
   * approximation stops being equal to MongoDB over the ranges measured.
   */
  const SIMPLE_FOLD_EXCEPTIONS = new Map([
    ["İ", "İ"],
    ["ı", "ı"],
    ["ß", "ß"],
    ["ẞ", "ß"],
  ]);
  const foldE = (x) => x.toUpperCase().toLowerCase();
  const foldF = (x) => [...x].map((c) => SIMPLE_FOLD_EXCEPTIONS.get(c) ?? foldE(c)).join("");

  const candidates = {};
  candidates["A js-toLowerCase"] = pairs.map((p) => ({ fu: p.upper.toLowerCase(), fl: p.lower.toLowerCase() }));
  candidates["E js-toUpperCase-then-toLowerCase"] = pairs.map((p) => ({ fu: foldE(p.upper), fl: foldE(p.lower) }));
  candidates["F js-simple-fold (E + the full-vs-simple exception table)"] = pairs.map((p) => ({ fu: foldF(p.upper), fl: foldF(p.lower) }));
  candidates[`C pg-lower-libc (${dbCollation})`] = await pgFold(`lower(@ collate "${dbCollation}")`);
  if (hasIcu) candidates["B pg-lower-icu"] = await pgFold(`lower(@ collate "und-x-icu")`);
  /*
   * G - THE SAME FOLD, COMPUTED IN POSTGRESQL. The mechanism needs the HAYSTACK folded by the
   * database (a generated companion column) and the NEEDLE folded by the application, so the two
   * folds must produce the SAME STRING or the comparison is meaningless. This is F expressed in
   * SQL: ICU's upper and lower (Unicode full mappings, like JavaScript's) with the four
   * full-vs-simple characters protected by private-use sentinels across the conversion and restored
   * after. Whether it really equals F is measured below, per pair, and not assumed.
   */
  const SENTINEL = [
    ["İ", "", "İ"],
    ["ı", "", "ı"],
    ["ß", "", "ß"],
    ["ẞ", "", "ß"],
  ];
  const protect = (inner) => SENTINEL.reduce((acc, [ch, sent]) => `replace(${acc}, ${lit(ch)}, ${lit(sent)})`, inner);
  const restore = (inner) => SENTINEL.reduce((acc, [, sent, back]) => `replace(${acc}, ${lit(sent)}, ${lit(back)})`, inner);
  const PG_FOLD = restore(`lower(upper(${protect("@")} collate "und-x-icu") collate "und-x-icu")`);
  if (hasIcu) candidates["G pg-icu-upper-lower + sentinels (the SQL twin of F)"] = await pgFold(PG_FOLD);
  if (hasUnaccent) candidates["D pg-unaccent-lower"] = await pgFold(`unaccent(lower(@))`);

  // ---- compare each candidate with the reference ----------------------------------------------
  const results = {};
  for (const [name, folds] of Object.entries(candidates)) {
    const diverge = [];
    for (let i = 0; i < pairs.length; i++) {
      const p = pairs[i];
      const candidateMatches = folds[i].fu.includes(folds[i].fl);
      if (candidateMatches !== mongoMatches[i]) {
        diverge.push({ range: p.range, name: p.name, upper: p.upper, lower: p.lower, mongoMatches: mongoMatches[i], candidateMatches, foldOfUpper: folds[i].fu, foldOfLower: folds[i].fl });
      }
    }
    const byRange = {};
    for (const d of diverge) byRange[d.range] = (byRange[d.range] ?? 0) + 1;
    results[name] = { pairs: pairs.length, divergences: diverge.length, agreesEverywhere: diverge.length === 0, divergencesByRange: byRange, divergingPairs: diverge.slice(0, 60) };
  }

  /*
   * THE TWO FOLDS MUST PRODUCE THE SAME STRING, not merely give the same yes/no. The companion
   * column holds the database's fold and the needle carries the application's, so a pair where the
   * two folds differ while both happen to match is a latent difference, and this names it.
   */
  const fName = Object.keys(candidates).find((k) => k.startsWith("F "));
  const gName = Object.keys(candidates).find((k) => k.startsWith("G "));
  let jsVsSql = { measured: false };
  if (fName && gName) {
    const differ = [];
    for (let i = 0; i < pairs.length; i++) {
      const f = candidates[fName][i];
      const g = candidates[gName][i];
      if (f.fu !== g.fu || f.fl !== g.fl) differ.push({ name: pairs[i].name, upper: pairs[i].upper, js: f.fu, sql: g.fu, jsNeedle: f.fl, sqlNeedle: g.fl });
    }
    jsVsSql = { measured: true, pairs: pairs.length, differing: differ.length, identical: differ.length === 0, differingPairs: differ.slice(0, 40) };
  }

  const agreeing = Object.entries(results).filter(([, r]) => r.agreesEverywhere).map(([n]) => n);
  const report = {
    verdict: agreeing.length ? "PASS" : "FAIL",
    ticket: "64",
    condition: "the owner's option C requires a fold measured against MongoDB across the BMP, not assumed",
    measuredAt: new Date().toISOString(),
    reference: { engine: "mongod", shape: '{ $regex: <lower>, $options: "i" }', url: mongoUrl },
    postgres: { databaseCollation: dbCollation, icuAvailable: hasIcu, unaccentAvailable: hasUnaccent },
    ranges: RANGES.map(([n, lo, hi]) => ({ range: n, from: `U+${lo.toString(16).toUpperCase()}`, to: `U+${hi.toString(16).toUpperCase()}` })),
    pairsMeasured: pairs.length,
    mongoMatchCount: mongoMatches.filter(Boolean).length,
    candidatesAgreeingEverywhere: agreeing,
    theApplicationFoldAndTheDatabaseFoldAreTheSameString: jsVsSql,
    results,
  };
  console.log(JSON.stringify(json ? report : { verdict: report.verdict, pairsMeasured: report.pairsMeasured, candidatesAgreeingEverywhere: agreeing, summary: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, `${v.divergences} divergence(s)`])) }, null, 2));
  await col.drop().catch(() => undefined);
  await mc.close();
  await pg.$disconnect();
  if (!agreeing.length) {
    console.error(`MEASURE-CASE-FOLD-FAIL: NO candidate agrees with MongoDB on all ${pairs.length} measured pairs - ${Object.entries(results).map(([k, v]) => `${k}: ${v.divergences}`).join(", ")}`);
    process.exit(1);
  }
  console.error(`MEASURE-CASE-FOLD-PASS: ${agreeing.join(", ")} agree with MongoDB on all ${pairs.length} measured pairs`);
  process.exit(0);
}

main().catch((e) => cannot(e.stack || e.message));
