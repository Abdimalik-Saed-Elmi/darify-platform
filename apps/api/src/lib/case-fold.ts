/*
 * MONGODB'S CASE-INSENSITIVE MATCH, AS A PURE FUNCTION — ticket 64, the owner's option C.
 *
 * WHY THIS EXISTS. `COLLATE "C"` makes PostgreSQL order text the way MongoDB does (code point /
 * UTF-8 byte order), and it is the only seam that can, because Prisma 6.12 cannot put a collation
 * on an `orderBy`. But `C`'s ctype folds ASCII ONLY, so `ILIKE` and `lower()` stop folding accented
 * case — and MongoDB folds it. On a column that is both sorted and searched, no single collation
 * satisfies both (16 such columns, measured in
 * `docs/docs/findings/M2-text-collation-1203/review-pr61/measure-text-column-roles.json`). The
 * owner's ruling is to keep `C` for the order and make the SEARCH collation-independent: fold both
 * sides in the application and compare folded-to-folded with a plain `contains`, which removes the
 * database's ctype — and Prisma's inability to express a per-query collation — from the path
 * entirely. This is that fold.
 *
 * WHAT IT MODELS, AND THAT IS MEASURED RATHER THAN ASSERTED. MongoDB's `$options: "i"` — what
 * Prisma's MongoDB connector compiles `mode: "insensitive"` to — is Unicode SIMPLE CASE FOLDING.
 * That is NOT lowercase mapping, and the difference is why four obvious candidates all failed:
 *
 *     candidate                                        divergences from MongoDB over 397 pairs
 *     js toLowerCase()                                  5
 *     PostgreSQL lower() under the database collation    4   <- what the arms do TODAY
 *     PostgreSQL lower() under ICU                       5
 *     PostgreSQL unaccent(lower())                       6
 *     THIS FUNCTION                                      0
 *
 * measured by `scripts/m2/measure-case-fold.mjs` (exit 0) against a real mongod over Latin-1
 * Supplement, Latin Extended-A, Latin Extended-B, Greek, Cyrillic, Letterlike Symbols and twelve
 * named hard cases. The report is `review-pr61/measure-case-fold.json`.
 *
 * NOTE THE THIRD ROW: today's `lower()`/`ILIKE` path already disagrees with MongoDB on four pairs
 * (long s, both sigma directions, Turkish capital I). This function is therefore not merely a
 * replacement for what `C` takes away — it is STRICTLY CLOSER to MongoDB than what main does now.
 *
 * HOW IT WORKS, and the exception table is a RULE. `toUpperCase().toLowerCase()` models simple
 * folding for the characters that defeat plain `toLowerCase()`: a character that is already lower
 * case but folds to something else — LONG S (U+017F) folds to `s`, GREEK FINAL SIGMA (U+03C2) folds
 * to U+03C3 — is lifted to its upper form first, which collapses the oddity. What that breaks in
 * turn is the handful of characters whose FULL case conversion is multi-character or
 * language-sensitive, because `toUpperCase()` is full and folding is simple. In the measured ranges
 * that is exactly four characters, and each is pinned to its simple fold below.
 *
 * LIMIT, STATED SO NOBODY HAS TO DISCOVER IT. This is an approximation of Unicode simple case
 * folding built from two JavaScript primitives and a four-entry table, VALIDATED over the ranges
 * above and nowhere else. A production implementation should carry Unicode `CaseFolding.txt`
 * (status C and S) and be measured the same way. Anything outside the measured ranges — most of
 * the supplementary planes, Armenian, Georgian, Deseret, Adlam, Warang Citi — is unverified, and
 * `measure-case-fold.mjs` is the thing to extend before relying on it there.
 */

/**
 * Characters where Unicode FULL case conversion (what `toUpperCase`/`toLowerCase` perform) differs
 * from SIMPLE case folding (what MongoDB's regex performs). Each maps to its simple fold.
 */
const FULL_VS_SIMPLE: ReadonlyMap<string, string> = new Map([
  ["İ", "İ"], // LATIN CAPITAL LETTER I WITH DOT ABOVE: full lower is "i" + U+0307
  ["ı", "ı"], // LATIN SMALL LETTER DOTLESS I: full upper is "I"
  ["ß", "ß"], // LATIN SMALL LETTER SHARP S: full upper is "SS"
  ["ẞ", "ß"], // LATIN CAPITAL LETTER SHARP S: folds to U+00DF, which full upper turns into "SS"
]);

/**
 * `s` folded the way MongoDB's `$options: "i"` folds it, so that `caseFold(haystack)` contains
 * `caseFold(needle)` exactly when MongoDB's case-insensitive regex matches. Pure, locale-free and
 * collation-free: the same answer on the MongoDB arm and on the PostgreSQL arm, which is the whole
 * point — it takes the database's ctype out of the comparison.
 *
 * Applied PER CODE POINT (via the string iterator, not `charAt`), so a surrogate pair is folded as
 * one character and never split.
 */
export function caseFold(s: string): string {
  let out = "";
  for (const ch of s) {
    const pinned = FULL_VS_SIMPLE.get(ch);
    out += pinned !== undefined ? pinned : ch.toUpperCase().toLowerCase();
  }
  return out;
}

/** Does `needle` appear in `haystack` under MongoDB's case-insensitive matching? */
export const caseFoldedContains = (haystack: string, needle: string): boolean =>
  caseFold(haystack).includes(caseFold(needle));

/** `caseFold` of a nullable value, for writing a folded companion column. */
export const caseFoldOrNull = (s: string | null | undefined): string | null =>
  s === null || s === undefined ? null : caseFold(s);
