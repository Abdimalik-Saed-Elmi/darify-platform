# Brief 11 — section 2 report: close every open question

**Date:** 2026-11-07
**Output:** `docs/decisions/ALL-QUESTIONS-CLOSED.md` (one table, rounds 1–7; round 8 does not exist)
**Model:** Fable, one agent, no subagents. Nothing committed; git untouched.

## Counts

| round | rows | built | recorded only | moot |
|---|---|---|---|---|
| 1 | 22 | 14 | 6 | 2 |
| 2 | 18 | 3 | 9 | 6 |
| 3 | 8 | 1 | 4 | 3 |
| 4 | 15 | 12 | 3 | 0 |
| 5 | 61 | 42 | 15 | 4 |
| 6 | 28 | 23 | 5 | 0 |
| 7 | 23 | 11 | 10 | 2 |
| **total** | **175** | **106** | **52** | **17** |

Counts were taken by script over the status column, not by hand.

- **Superseded answers:** 16 — 7 by ADR-049 (R7-G-1, ADR-017, ADR-036, ADR-037, ADR-039 with Q8 H3, R5-2's gate, the ACL script's production dry run) and 9 by a later owner answer (Q4-14 → R5-B-6, R5-B-6's ordering → R6-0c, R5-B0, R6-0b's fallback → R7-0a, R6-H-1's shared-owner rule → R7-H-1 → R7-SA-1 → R7-SA-8, R6-H-1's radius → N-1, ADR-004's residual → R6-C-1, R5-A1-5 → R5-A1-5a, R5-A1-3 → R5-W-*).
- **Gates for the first real data, kept as gates:** R7-AC-1, R7-AS-4, R7-SA-11 (ADR-049 U10, gate items 10–12).
- **R7-SA-8 (the subdivider):** the owner's answer is recorded; it is **not built**.
- Row counting: round 5 has 61 rows where the answer file says 60 (R5-A2-1a counted as its own row); round 7 has 23 (18 filed + R7-SA-11 + R7-SA-8 + N-1, N-3 and A3 H-1 from the partial answers); round 1 includes the six held-back items and the four management facts; round 2 includes six appendix items that were deferred rather than merged.

## What I could not resolve

1. **Round 2 Q5 is not fully closable.** It is moot as a snapshot gate (ADR-049 V5), but round 6's answer to R6-H-6 made it a live question about third parties' identity documents, and ADR-049 says it returns at T-IMPORT. I marked it "moot — as a gate only" and listed it beside the three gates. It stays on the owner's list.
2. **Three round-7 "approved with an addition" items I could not verify as built:** R7-AS-1's shortfall line on the association statement, R7-SW-2's ADR-008 amendment, and R7-B1-1 (c). All three were Brief 10 section B items, and Brief 10 never ran. I marked the core decision built and the addition outstanding.
3. **R3-8 (the C4 one-line fix "rides with Tier 2").** The fix is written in `C4-company-isactive.md` but does not appear in the Tier 2 deltas; marked recorded only, not confirmed built.
4. **R6-D-3's "make it a test"** and R6-C-2's "print all four terms" I did confirm built from `b9/AS-report.md`. R6-H-3's `addTitleLink` at closing is built (`b9/SA-report.md`).
5. **Four owner judgement calls remain the owner's and are not closed by a default:** R6-H-1's radius and window (partly settled by N-1), R6-H-2's weights, R6-H-5's two approvers (now R7-SA-3's consequence), and R6-C-3's per-association Books Start Date. Each row says so.

## Where Brief 11 rests on a wrong or missing fact

1. **Brief 10's round-7 build consequences are missing from Brief 11.** The repository goes from Brief 9 straight to Brief 11; Brief 10 was written and never run. Brief 11 carries only R7-0a's gap close (section 8). Still decided and unbuilt: **R7-SA-8** (subdivider rule), **R7-SA-4** (acknowledged deposit shortfall + alarm), **R7-SA-7** (forfeiture needs only "no open hold"), **R7-AS-6** (budget cancellation), **R7-B1-1 (c)** (hide pre-handover Invoices from the tenant portal), **R7-AS-1**'s statement line, **R7-SW-2**'s ADR-008 amendment, and **R7-GU-1**'s Phase 1 task for the 21 hidden hops. The specification (section 3) will state these as behaviour the system has, and it does not. Either a section builds them this run, or the specification marks them "decided, not built".
2. **"Round 2's Q5 gated taking a snapshot" is true but incomplete.** Since round 6 it also gates holding third parties' ID scans with real data. Closing it as moot is right for the snapshot only; the brief's sentence reads as if Q5 disappears. It does not.
3. **"Eight question files, eight answer files" (section 3).** There are seven question rounds (plus a round-2 draft) and six answer files plus one partial; round 3 has no answer file (its defaults were taken). Harmless, but the specification's source list should not promise a round 8 that does not exist.
4. **Tier 1 fixes.** Brief 11 treats Tier 1 as void. ADR-049 correctly keeps S1, S2, S4 and S6 as code (U7), and the contract's O-5 checks whether they are in `main`'s initial commit. If they are not, the specification's security claims (per-company scoping of Run now, authenticated image proxy) are false until section 4 lands them. Worth a line in section 4's report.
5. **Nothing else in Brief 11 rests on a fact I found wrong.** The P2-1 numbers (107 entries, 143 call sites, 17 files, 6 indirect writes, 12–21 days), the four credentials, the Waberi Heights 12-vs-42 seed fact, and the R7-0a "no fallback" rule all check against the files.

## Agent-hours

One Fable agent, roughly 1.0 agent-hour, documentation only. No Opus time.
