# Brief 11, section 3 — the single specification: report

**Date:** 2026-11-07. **Model:** Fable, one section agent plus three Fable digest subagents (Brief 8 reports; Brief 9 reports and reviews; question rounds 5 and 6). **Docs only; nothing committed; no git.**
**Output:** `C:\dev\sukaan property\docs\spec\SUKAAN-SPECIFICATION.md` (new file; the owner's PDFs in `docs/spec/` untouched).

## 1. Structure and count

Nine sections, each claim numbered so the owner can mark it right or wrong:

| § | Subject | Claims |
|---|---|---|
| 0 | How to read it: the four status marks; there is no production, but the code is the predecessor's; the security fixes' status | 6 |
| 1 | The three business lines, a month in each, and what they share | 30 |
| 2 | The shared core: Property/Unit/Plot, Address, Person and User, Ownership and Owner's Share, Unit History, Documents, the role tables and the Mandate, the handover | 36 |
| 3 | Money: Books and Funds, liabilities that are never income, Company revenue, the two apportionment rules, period apportionment, numbering, what refuses and why (fourteen refusals), the reconciliation and the four controls, statements | 55 |
| 4 | Title evidence and double-sale detection: the chain, the completeness score, the eight match kinds, location (4 decimals, 15 m), the narrowed shared-owner rule, holds and who may clear them, who sees evidence | 27 |
| 5 | Entitlements: the record, Current Use, layers 0 to 4, a Company without a Module, roles, wind-down | 20 |
| 6 | The areas, what may read what, why, and the architecture test | 18 |
| 7 | Not built yet: dormant machinery (ADR-049), the release gates for the first real data, the decided-not-built round 7 consequences, the remaining Phase 0 steps and P2-1, Phase 1 and later | 31 |
| 8–9 | Identifiers appendix; the owner's blank corrections table | 6 |

**217 behaviour claims** in sections 1 to 7 (plus 6 in section 0 and 6 in the appendices). Status marks across the body: **[built]** 60, **[built, off the main line]** 108, **[decided]** 54, **[dormant]** 4 (a claim may carry two marks where part is built and part decided). Branch names appear only in section 8. Every claim that rests on an ADR carries "(why: ADR-0xx)"; decisions that exist only in a round 6 or 7 answer carry the round id instead.

The built rules in sections 3, 4 and 5 were checked against the integrated code at `spike/b9-integration` `4c4008d` (thresholds, state machines, refusal conditions, the catalogue, the access layers), not only against the reports. Nothing from the round 7 consequences in Brief 10 is in that code (grep for `acknowledgeShortfall`, budget cancellation, a secondary shared-owner rule, a tenant-portal filter: none), so each is marked **[decided]** as the orchestrator asked.

ADR-049 and ALL-QUESTIONS-CLOSED.md were both re-read before finishing and the specification agrees with both: the three first-real-data gates, the dormant triggers (first import, first upgrade, first old public objects), steps 8 and 9 starting now, Brief 10 never having run.

## 2. Where the sources contradicted each other, and how each was resolved

1. **Levy receipt numbers.** RUN-DECISIONS D-4 says levy payments take "no typed receipt numbers, the counter only". Round 6 R6-D-3, Brief 8 D's report and the code (`LRC-<year>-00001`, kind `ASSOC_RECEIPT`) all have typed receipts. **The code wins**; the spec states `LRC-`. D-4 is stale.
2. **The reconciliation identity.** ADR-045 says "bank = Σ fund balances = Σ owner balances and liabilities"; the built check prints `bank = fund − arrears + owner credit`. These are the same identity written in the Book's four accounts; the spec states the built form and says so. ADR-045's wording is not amended anywhere.
3. **Behaviour before the Books Start Date.** A levy run refuses (C), a sale deposit refuses (G), a levy payment moves cash and skips the journal (D, Property Management's older rule). Three sections, two rules. The spec states all three as built in one claim (3.7.5a) and names the difference rather than smoothing it.
4. **Document links.** ADR-014 says a core Document links Property, Building, Unit and Person; the schema still links Building, Unit, tenant and lease. Stated as built versus decided (2.6.1), with the move as step 10.
5. **ADR-008 "shown locked, not hidden" versus the built hiding of a switched-off Module's traces.** Resolved by round 7 R7-SW-2 (the module is shown locked; its data is not reachable); the ADR text is not yet amended. The spec states the built behaviour, cites R7-SW-2, and lists the amendment under decided-not-built.
6. **P2-1's estimate.** Round 5 R5-D-6 says 10.5 to 18 engineer-days; `PHASE-2-prerequisites.md`, Brief 10 and Brief 11 say 12 to 21. The spec uses 12 to 21 (the later, itemised count) and notes the earlier figure.
7. **Where `periodApportionment` is resolved.** ADR-046's Brief 9 amendment still says the Association's copy "becomes a fallback, read only when no Mandate exists" (R6-0b); round 7 R7-0a reverses that (associations never read a Mandate). The spec states R7-0a; the ADR text is section 8's to amend.
8. **Forfeiture.** Built: the full double-sale check runs on a forfeiture. Decided (R7-SA-7): only "no open hold". Stated as both, marked built and decided (3.7.10).
9. **The shared-owner rule's comment versus its code.** The header of `double-sale.ts` still says the rule matches "whatever the dates (R7-H-1(a))"; the code below implements R7-SA-1 (b) (whatever the dates only when the owner gave up title on at least one chain; otherwise only on close acquisition dates). The spec follows the code and the owner's partial answer. The comment is stale.
10. **Where the tenancy disclosure is recorded.** Round 6 R6-LR-I-1 said "at closing"; it was built at the handover (RUN-DECISIONS B1-16 filtered the difference). The spec states the handover.
11. **Credit applied to a later levy.** Brief 8 E's statement and reconciliation tests assumed a `CREDIT_APPLIED` posting; D built no writer for it, and Brief 9 confirmed none exists. The spec says Owner Credit is held, not applied, and that no apply posting exists (3.2.4, 3.9.1).
12. **A possible double Role-attached event** at an Association membership change (I's adapter and B's `changeMembership` may both write one) is flagged in the Brief 8 digest as unresolved. Not stated in the spec; recorded here for the integration pass.
13. **"The four permission layers"** (the brief, the plan) versus five checks as built (layer 0, the operator's release switch, sits above the four). The spec lists layers 0 to 4 and says what each refuses.
14. **ADR-004 versus Brief 8 on the odd cent.** Resolved by round 6 R6-C-1 into two rules; ADR-004 already carries the Brief 9 amendment. The spec states both rules (3.4.1, 3.4.2).
15. **Where Tier 2 lands.** ADR-049 records a default (after steps 3 to 7, as its own commits); the Brief 11 contract O-1 merges `spike/three-lines-base` after the cherry-pick. Both put the Property Management money fixes on the main line; the spec says they are there and does not say how.
16. **Sale deposits and ADR-009.** Buyer Deposits Held and Owed to Sellers live in the Company's Book, not a per-Association Book; the ledger review confirmed that as client money held, like a tenant's deposit. Stated as such (3.2.3).
17. **Fund on every line.** RUN-DECISIONS AS-13 (all-or-none per entry) was superseded by the A1 re-check N-1 (every line of an Association Book carries its Fund). The spec states every line.
18. **The private-ACL gate.** `PHASE-0-plan.md` gate item 9 required "the production bucket confirmed" and "the script's production dry run"; ADR-049 V13 voids both and D9 makes the script dormant. The spec uses ADR-049's wording (7.2.2).
19. **ALL-QUESTIONS-CLOSED marks Q0.12 "built"** (the Entitlement store) while Property Management itself is neither gated nor backfilled. The spec says both (5.1.5).

## 3. Things in Brief 11 that rest on a wrong or missing fact

1. **"Started fresh" is true of the repository and the data, not the code** (also section 1's first finding). `sukaan-api` is the predecessor's tree squashed; every defect in `EXISTING-DEFECTS.md` is live in this code. The spec says so in 0.3, because a reader of "fresh" would otherwise assume a clean slate.
2. **Section 2 says "rounds 1 to 8" and section 3 says "eight question files, eight answer files".** There are seven rounds; round 8 does not exist (round 3 has no answer file of its own; round 7 has a partial file). Harmless, but a reader counting files will come up short.
3. **Section 3 asks for "the four permission layers".** The system as built has five checks (layers 0 to 4); layer 0 is the operator's deployment-wide release switch, kept from Brief 8. The spec describes all five.
4. **Section 3 says "keep the ADRs as the record of why" and "cross-reference".** For most of the money and title rules built in Briefs 8 and 9 there is no ADR: the reasoning lives only in round 6 and 7 answers (levy posting R6-C-2, the reconciliation ties, hold clearance R7-SA-3, the N-1 location rule, the narrowed shared-owner rule R7-SA-1). The spec cites round ids for those. If the ADRs are to stay the record of why, those decisions need ADRs (ADR-050 onward) or ALL-QUESTIONS-CLOSED.md must be accepted as a second record.
5. **Section 9's demo script will meet refusals it does not mention.** The handover into Property Management refuses joint buyers, refuses a buyer with no owner login (`BUYER_HAS_NO_OWNER_LOGIN`, a labelled temporary gate), and refuses while any pre-transfer Invoice is open or any pre-transfer rent is unbilled. The seed must create the buyer's owner login and settle the rent first, or the owner will spend his evening on a refusal that is correct but not the one he came to see. Likewise "an owner statement" for Property Management: there is no owner-statement PDF; the Owner Ledger is the owner statement. And "a double-sale attempt that is refused" needs title chains with qualifying evidence on **both** units; a unit with no chain is refused as `NO_TITLE_CHAIN`, which is a different and less convincing refusal than a shared-owner or same-plot hold.
6. **Section 4's "the rehearsal is exactly what this branch would be"**: the rehearsal lacks Tier 2 (section 1's finding 2; contract O-1 handles it). Noted, not re-argued.
7. **Section 8's "close ADR-046's named gap, which existed only for that fallback"**: ADR-046's Brief 9 amendment contains two sentences to amend, the named gap and the "becomes a fallback" sentence that R7-0a reverses. Both must change or the ADR will contradict the spec.

## 4. What may change the spec before the run ends

Sections 5 to 8 can flip marks: the kernel split (6.1.2, 6.2.1, 6.2.2), the Mandate (2.7.4, 3.5.2, 1.1.1), step 9 (2.1.4), P2-1 slices (6.2.3, 7.4.3) and, if any section builds a round 7 consequence, 7.3.1 to 7.3.8. Each is one mark to change and one sentence to drop; no restructuring. The orchestrator said it would send word if any land.

## Summary (6 lines)

1. `docs/spec/SUKAAN-SPECIFICATION.md` written: 217 numbered behaviour claims in seven system-shaped sections, each marked built / built off the main line / decided / dormant, with "(why: ADR-0xx)" or a round id, and a blank corrections table.
2. Built rules were verified against the integrated code, not only the reports; every round 7 consequence from Brief 10 is marked decided, because none is in the code.
3. 19 source contradictions found and each resolved in the spec by a stated rule (code over stale run-decision; latest owner answer over earlier; built versus decided where both exist).
4. 7 places where Brief 11 rests on a wrong or missing fact, the costly one being section 9's demo meeting handover refusals (owner login, open rent, joint buyers) and `NO_TITLE_CHAIN` instead of a real double-sale hold.
5. ADR-049 and ALL-QUESTIONS-CLOSED.md re-read before finishing; the spec agrees with both.
6. Agent time: about 2.0 Fable agent-hours for the section agent and about 0.35 Fable agent-hours across three digest subagents; no Opus.
