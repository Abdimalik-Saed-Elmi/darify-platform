/*
 * TICKET 64, option C: THE COMMITTED DDL'S FOLD IS THE APPLICATION'S FOLD, STRING FOR STRING.
 *
 * `measure-case-fold.mjs` already settled the hard question against a real mongod: MongoDB's
 * `$options: "i"` is Unicode SIMPLE CASE FOLDING, candidate F (`src/lib/case-fold.ts`) and candidate
 * G (the same fold in SQL) each diverge from it on 0 of 397 BMP pairs, and the two produce
 * byte-identical strings. That is not what this script measures, and it does not re-measure it.
 *
 * What this measures is narrower and was NOT previously established: the `sukaan_case_fold` that
 * 0004_text_search_folded_companions.sql ACTUALLY INSTALLS - a function written by
 * gen-text-collation-ddl.mjs, on one line, with its code points spelled `U&'\XXXX'` - computes the
 * same string as `caseFold()` from src/lib/case-fold.ts. The measurement's candidate G was an
 * expression built inside the measurement script; the committed migration's is a transcription of
 * it, and a transcription is exactly the kind of thing that is wrong in one character. The
 * mechanism's correctness rests on this equality, because the generated column holds the DATABASE's
 * fold while the rewritten needle carries the APPLICATION's: if they are not the same string, the
 * search silently finds nothing.
 *
 * The pair set is the measurement's own (its RANGES, NAMED and META, quoted below) so the two
 * reports are about the same characters, and BOTH forms of every pair are folded - 2 strings per
 * pair, not one - because the column folds haystacks and the rewrite folds needles.
 *
 *   DATABASE_URL_POSTGRES=... npx ts-node --transpile-only scripts/m2/prove-ddl-fold-equals-app-fold.ts [--json=<path>]
 *
 * Exit 0 = every string agrees AND the function is IMMUTABLE (which is what a STORED generated
 * column requires); 1 = a divergence, which is a finding about the committed migration; 2 = the
 * premise could not be established (no function, no database).
 */
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from ".prisma/client-postgres";

import { caseFold } from "../../src/lib/case-fold";

const jsonArg = (process.argv.find((a) => a.startsWith("--json=")) || "").slice("--json=".length) || null;
const emit = (o: unknown) => {
  const text = JSON.stringify(o, null, 2);
  console.log(text);
  if (jsonArg) fs.writeFileSync(jsonArg, text + "\n");
};
const cannot = (why: string): never => {
  emit({ verdict: "CANNOT ANSWER", ticket: "64", reason: why });
  console.error(`PROVE-DDL-FOLD-CANNOT-ANSWER: ${why}`);
  process.exit(2);
};

const url = process.env.DATABASE_URL_POSTGRES;
if (!url) cannot("DATABASE_URL_POSTGRES is not set");

/** measure-case-fold.mjs's own ranges, as [name, firstCodePoint, lastCodePoint]. */
const RANGES: ReadonlyArray<[string, number, number]> = [
  ["Latin-1 Supplement", 0x00c0, 0x00ff],
  ["Latin Extended-A", 0x0100, 0x017f],
  ["Latin Extended-B", 0x0180, 0x024f],
  ["Greek and Coptic", 0x0370, 0x03ff],
  ["Cyrillic", 0x0400, 0x04ff],
  ["Letterlike Symbols", 0x2100, 0x214f],
];
/** measure-case-fold.mjs's own named hard cases. */
const NAMED: ReadonlyArray<[string, string, string]> = [
  ["TURKISH CAPITAL I WITH DOT", "\u0130", "i"],
  ["TURKISH DOTLESS i", "\u0131", "i"],
  ["GERMAN SHARP S vs ss", "\u00df", "ss"],
  ["CAPITAL SHARP S", "\u1e9e", "\u00df"],
  ["LONG S", "\u017f", "s"],
  ["GREEK FINAL SIGMA vs SIGMA", "\u03c2", "\u03c3"],
  ["GREEK CAPITAL SIGMA vs FINAL SIGMA", "\u03a3", "\u03c2"],
  ["KELVIN SIGN", "\u212a", "k"],
  ["ANGSTROM SIGN", "\u212b", "\u00e5"],
  ["OHM SIGN", "\u2126", "\u03c9"],
  ["LATIN CAPITAL I WITH OGONEK", "\u012e", "\u012f"],
  ["CHEROKEE-STYLE: LATIN CAPITAL A WITH RING", "\u00c5", "\u00e5"],
];
const META = new Set([..."\\^$.|?*+()[]{}"]);

const pairs: Array<{ range: string; name: string; upper: string; lower: string }> = [];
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

const hex = (s: string) => [...s].map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`).join(" ");

async function main(): Promise<void> {
  const db = new PrismaClient({ datasources: { db: { url: url as string } } });

  const fn = (await db.$queryRawUnsafe(
    `select provolatile as volatility, pg_get_functiondef(oid) as definition from pg_proc where proname = 'sukaan_case_fold'`,
  )) as Array<{ volatility: string; definition: string }>;
  if (fn.length !== 1) {
    await db.$disconnect();
    cannot(`this database holds ${fn.length} function(s) named sukaan_case_fold, not 1: apply 0004 first`);
  }
  if (fn[0].volatility !== "i") {
    await db.$disconnect();
    cannot(`sukaan_case_fold is not IMMUTABLE (provolatile = ${JSON.stringify(fn[0].volatility)}), so a STORED generated column could not use it and the mechanism is not what is installed`);
  }

  /*
   * ONE QUERY, so the comparison cannot drift between round trips: the strings go in as an array
   * and come back folded by the installed function, in the order sent.
   */
  const inputs = pairs.flatMap((p) => [p.upper, p.lower]);
  const folded = (await db.$queryRawUnsafe(
    `select i as idx, sukaan_case_fold(v) as sql_fold from unnest($1::text[]) with ordinality as u(v, i)`,
    inputs,
  )) as Array<{ idx: bigint | number; sql_fold: string | null }>;
  if (folded.length !== inputs.length) {
    await db.$disconnect();
    cannot(`asked the database to fold ${inputs.length} string(s) and got ${folded.length} back`);
  }
  const byIdx = new Map(folded.map((r) => [Number(r.idx), r.sql_fold]));

  const diverged: Array<Record<string, unknown>> = [];
  for (let i = 0; i < inputs.length; i++) {
    const input = inputs[i];
    const sql = byIdx.get(i + 1) ?? null;
    const app = caseFold(input);
    if (sql !== app) {
      const p = pairs[Math.floor(i / 2)];
      diverged.push({
        range: p.range,
        pair: p.name,
        form: i % 2 === 0 ? "upper" : "lower",
        input,
        inputCodePoints: hex(input),
        appFold: app,
        appFoldCodePoints: hex(app),
        sqlFold: sql,
        sqlFoldCodePoints: sql === null ? null : hex(sql),
      });
    }
  }

  await db.$disconnect();
  const report = {
    verdict: diverged.length === 0 ? "PASS" : "FAIL",
    ticket: "64",
    question:
      "does the sukaan_case_fold that the COMMITTED 0004 installs compute the same string as src/lib/case-fold.ts, over the measurement's own pair set?",
    measuredAt: new Date().toISOString(),
    database: (url as string).replace(/:[^:@/]*@/, ":***@"),
    functionIsImmutable: true,
    functionDefinition: fn[0].definition.replace(/\s+/g, " ").trim(),
    pairs: pairs.length,
    stringsFolded: inputs.length,
    differing: diverged.length,
    divergences: diverged,
  };
  emit(report);
  console.error(
    report.verdict === "PASS"
      ? `PROVE-DDL-FOLD-PASS: the installed sukaan_case_fold and src/lib/case-fold.ts agree on all ${inputs.length} string(s) of ${pairs.length} pair(s), and the function is IMMUTABLE`
      : `PROVE-DDL-FOLD-FAIL: ${diverged.length} of ${inputs.length} string(s) differ between the committed DDL's fold and the application's`,
  );
  process.exit(report.verdict === "PASS" ? 0 : 1);
}

main().catch((e) => cannot(`the prover itself threw: ${e instanceof Error ? e.message : String(e)}`));
