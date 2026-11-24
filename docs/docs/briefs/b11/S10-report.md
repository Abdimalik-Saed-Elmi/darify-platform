# Brief 11, section 10 — the dormant-machinery inventory, and the status page: report

**Date:** 2026-11-07. **Model:** Fable, one agent, no subagents. **Docs plus one script; nothing committed; git read-only throughout; no runbook step executed; no secrets opened.**
**Code read on:** `sukaan-api` `origin/spike/b9-integration` (`4c4008d`) and `spike/three-lines-base` (`9043585`) via `git show` / `git ls-tree` / `git grep` in `C:\dev\sukaan-wt\three-base`, read-only.

## Part 1. `C:\dev\sukaan property\docs\plans\DORMANT-INVENTORY.md`

**Part A: the sixteen dormant items of ADR-049 §2 (D1–D16).** Each has: what it does with its files named (line counts from the branch), why an empty database does not need it, the exact reactivation trigger (T-IMPORT, T-UPGRADE, T-OBJECTS, or for D16 "a chosen deploy target"), the time to reactivate with its basis, and an ordered list of what must be done on the day. An index at the foot gives the run order per trigger:

- **T-IMPORT:** D3 → D6 (R1, R3) → D4 → D5 → D1 → D2 → D6 (R4); D7's domain report at the import; D14 after it; D7's anonymiser and D15 before any test on a copy of real data.
- **T-UPGRADE:** D12 → D13 → D8 opens → D11 → `db push` → D1 → D2 → restart → D10's bake → D8 closes.
- **T-OBJECTS:** D9, three separate approvals (R7-AC-4).

Time estimates, in brief: D1 one hour; D2 one to two hours; D3 two to four hours; D4 half a day to a day (review-bound); D5 one hour; D6 half a day; **D7 three to five engineer-days** (the anonymiser exists only as the §6 pseudocode sketch) plus a day for the run and an hour for the domain report; D8 a day's preparation and a two-to-three-hour window; **D9 one day** (basis: `b9/AC-report.md` §10's "executing it with the human: 1.0"); D10 an hour plus three working days of bake by definition; D11 one to two hours; D12 a day for the rehearsal; D13 half a day to a day; D14 one hour; D15 one to two days; **D16 one to two days** to write a deploy for a new target (the existing `deploy.sh` and workflow are the predecessor's path, process and `.env` throughout, and R-13 b is still open).

**Part B: what the empty database simplifies (B1–B16), nothing changed.** The notable ones:

- **B1.** The M2 receipt index could be a plain unique, even an `@@unique` in `schema.prisma` (`receiptNumber` is a required `String`, as `OwnerInvoicePayment`'s already is). Three checks before anyone acts: it cannot coexist with the partial index; the golden-master seed must hold no duplicate receipt numbers (the harness hook currently places T after the newest seeded payment, which would hide one); and a schema `@@unique` cannot be made partial at T-IMPORT without taking it out again.
- **B2.** The M1 gateway index is only *half* dormant: its `gatewayReference: {$type: "string"}` filter is structural (the field is optional; a MongoDB unique treats every missing value as one null), so it can never be a schema `@@unique` and the raw index script stays whatever happens to B1.
- **B5–B7.** The Phase 0 backfills (3–7, 8, 11, 12) are no-ops on an empty database, but only their *operational* half simplifies: the golden-master harness and the demo seed run them on pre-step data, so the code stays load-bearing.
- **B10.** None of the pre-`aebf690` migration scripts needs to run; `migrate-owner-ledger-types.ts`'s "legacy enum values can be removed once it has run everywhere" is now true vacuously, but removing them is a schema change under the golden master, not a tidy-up.
- **B11.** The import itself at T-IMPORT is the one piece of work no dormant item covers; written to set `createdAt` and go through the application's services, it would leave D3–D6 nothing to find.

## Part 2. `C:\dev\sukaan property\scripts\status\generate.mjs` (and the regenerated `docs\status\index.html`)

**Before:** the headline was "DEPLOYS HAVE BEEN FAILING SINCE 2026-10-06: 32 DAYS", computed from `DEPLOY-PATH.md`'s Actions table and the bake log, both now superseded as the predecessor's.

**After (when `docs/decisions/ADR-049-no-production-re-baseline.md` exists):**

- **Headline:** "NO PRODUCTION DEPLOYMENT (ADR-049, 2026-11-07)", with: this system has never been deployed; the deploy history and bake log describe the predecessor (`server-skyproperty`) and are superseded; the integration line `phase-0/boundaries` (from git: "not on origin yet (Brief 11 section 4 cuts it)" until it is pushed, then its sha and date); what is built on spike lines (`spike/p0-boundaries-rehearsal` @ `628cf7d`, `spike/three-lines-base` @ `9043585`, `spike/b9-integration` @ `4c4008d`, from git); and the owner's still-live runbook steps (5, 6, 9, 10, 11: the leaked credentials, ADR-049 U13), parsed from the runbook's superseded header rather than hard-coded.
- **"Built versus on the integration line"** replaces "Deployed versus built": the integration line with the contract's O-1 definition, `main`, the three built lines, any `spike/b11-*` branches on origin, the Tier 2 stack (as code; its landing is ADR-049's open point), `sukaan-web main`, and a last row "Deployed anywhere: Nothing". The predecessor's deployed/built table is kept, collapsed, labelled as the predecessor's.
- **"Waiting on you"** shows only the still-live steps (5 of 5 not done) with the superseded server steps collapsed under "execute nothing here".
- **Tier 1** is "security fixes, as code (ADR-049 U7)"; the bake-derived "not deployed: 0 of 8 after-probes observed" is gone. **Tier 2** says where it lands is ADR-049's open point and that the at-release steps (C4, C5, C6, R3b, C2, AT-1) are dormant, pointing at the inventory.
- **Questions:** rounds 7 and 8 are parsed (round 7: 19/19 answered, R7-G-1 noted as superseded by ADR-049; round 8: "does not exist yet", honestly). `docs/decisions/ALL-QUESTIONS-CLOSED.md` is parsed when present: **175 entries: 106 built, 52 recorded only, 17 moot**, matching section 2's own counts exactly; the per-round rows (29 still open by the question files alone) fold into a collapsed block with the closed file named as the record.
- **Brief 11 sections** get their own table (report written / docs only / branch from git; "wrong in the brief" items), with the last row of `BRIEF-11-progress.md`. Docs-only sections are read from the contract table's "Where" column, so a docs section with no branch is not reported as unparsed.
- **Gate table:** VOID rows are uncoloured (neither done nor waiting).

**Kept:** plain Node, no dependencies; the "unparsed: <file>" honesty on everything (the run reports 0 unparsed facts; a missing still-live header or closed-questions table would show as unparsed, not guessed); the pre-ADR-049 behaviour unchanged. **Checked:** `node --check`; `node scripts/status/generate.mjs` from `C:\dev\sukaan property` (wrote 39,293 bytes); a regression run with `STATUS_DOCS` pointed at a scratch copy of `docs/` without ADR-049 still produces the old headline.

## Files touched

- Created: `docs\plans\DORMANT-INVENTORY.md`, `docs\briefs\b11\S10-report.md`.
- Edited: `scripts\status\generate.mjs`; `docs\status\index.html` (regenerated by the script, never by hand).
- Nothing else. Not committed.

## Things worth the orchestrator's eye

1. **The S2 report and section 3 both say round 8 does not exist.** The generator handles it either way; the page says "does not exist yet" until a file appears.
2. **`parseAllClosed` picks the widest table with a question-like column and a status column** and reads the status as the cell's leading word. If section 2 restructures the file, the page will say "unparsed" rather than guess.
3. **The inventory's D10 note:** ADR-049 ties the bake log to T-UPGRADE; a first install is not an upgrade, so by the letter no bake happens on this system's first deploy. The inventory follows the ADR and says so; the owner may want the §3 after-probes on the first deploy anyway.
4. **B1 is the only Part B item that would remove code from the path**, and it costs D1–D3 back at T-IMPORT. Recorded as a trade, not taken.
5. **Agent-hours:** Fable, one agent, about 1.3 hours; no Opus time.

## Summary (6 lines)

1. `DORMANT-INVENTORY.md` written: all sixteen ADR-049 dormant items, each with files, why-not-now, exact trigger, timed reactivation with basis, and an ordered day-of list; plus a per-trigger run order.
2. Part B surveys sixteen simplifications (B1–B16) the empty database allows and changes none; B1 (a plain or schema unique for receipt numbers) is the only one that removes code and it carries a T-IMPORT cost.
3. The status generator now leads with "NO PRODUCTION DEPLOYMENT (ADR-049)", shows built lines versus `phase-0/boundaries` from git, and demotes every predecessor fact to a collapsed, labelled block.
4. Rounds 7 and 8 and `ALL-QUESTIONS-CLOSED.md` are parsed (175 entries: 106 built, 52 recorded only, 17 moot, equal to section 2's count); Brief 11 sections have their own table.
5. Plain Node, no dependencies, 0 unparsed facts on this run, old behaviour preserved without ADR-049; `node scripts/status/generate.mjs` run from the repo root and the page regenerated.
6. Only the two named files and the generated page were touched; nothing committed; Fable only, about 1.3 agent-hours.
