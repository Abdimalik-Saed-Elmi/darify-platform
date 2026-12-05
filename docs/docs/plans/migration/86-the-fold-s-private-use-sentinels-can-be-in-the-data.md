# 86 — The SQL fold's sentinels are real code points, so data containing them is corrupted

**Found by PR #68's review, measured outside the fold's own pair set.** `sukaan_case_fold` (emitted by
`gen-text-collation-ddl.mjs:230-235`, installed at `0004_text_search_folded_companions.sql:70`) uses
**U+E000–U+E003 as internal sentinels**. Those are Private Use Area code points — legal in text, and
nothing stops a row holding one. The reviewer measured it: SQL `fold(U+E000)` returns **U+0130**
while the application fold returns **U+E000** unchanged; 5 of 17 extra probes differed and every one
was a sentinel (`ﬁ`, `ǅ`, `ﬀ` and the rest all agree).

**Why it matters beyond tidiness.** The two folds are supposed to be the same function — that
equality (0 differing of 794 strings) is what lets a GENERATED column be trusted. Where they
diverge, a stored fold is wrong: a row containing U+E000 folds to `İ`, so a search for `İ` matches
it on PostgreSQL and not on MongoDB. That is a **row-set difference on a frozen response**, the
exact class tickets 64 and 72 exist to eliminate.

**No current exposure** — no fixture row holds a Private Use code point — which is why this is a
ticket and not a hold.

## What to build

- Replace the sentinels with **noncharacters** (U+FDD0–U+FDD3), which are permanently unassigned and
  must not appear in interchanged text, **or** make the fold refuse input containing its own
  sentinels rather than silently mangling it. Measure which, do not assume.
- Add those four code points to the prover's pair set, so `prove-ddl-fold-equals-app-fold.ts` would
  have caught this. The prover is sound; its input was incomplete, and that is the fix.
- **This changes `0004`, so its sha moves and all three of PR #68's lane runs stop matching their
  evidence.** The lane must therefore be re-run from nothing, twice, as part of this ticket — which
  is why PR #68 deferred it rather than smuggling it in.
- While `0004` is being regenerated, fix the inherited dead citation the same change touches:
  `0003:19` and `gen-text-collation-ddl.mjs:12,263` cite
  `M2-text-collation-1203/measure-text-collation.json`, whose real path is
  `M2-text-collation-1203/measure/measure-text-collation.json` (ticket 83's class again). It was left
  alone in PR #68 **on purpose**: editing those files moves the shas the lane evidence pins, so the
  fix belongs in the change that re-runs the lanes anyway.

**Blocked by:** nothing. Do it before any data containing Private Use code points can arrive.

## Acceptance criteria

- [ ] Sentinels replaced with noncharacters, or input carrying them refused; the choice measured
- [ ] The four code points in the prover's pair set; the prover red on the old fold, green on the new
- [ ] `0004` regenerated, `--check` exit 0, read-back 64/64 and 16/16
- [ ] The affected lane re-run from nothing twice, PASS with reporter/exit-code agreement
- [ ] The two inherited dead citations corrected in the same change
