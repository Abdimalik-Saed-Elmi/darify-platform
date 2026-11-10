# All questions closed — rounds 1 to 8

**Date:** 2026-11-07 (Brief 11, section 2)
**Covers:** every entry in `docs/questions/` — `PHASE-0-questions.md` (round 1) and rounds 2 to 8, with their answer files, `PHASE-0-answers-round-7-partial.md` included. Round 8 (from Brief 11, answered through Brief 12) was appended in Brief 12 section E; its R8-2 has no owner answer on file.
**Rule of closure** (the owner's instruction in `BRIEF-11.md`): where the owner answered, that answer is the resolution; where only the agents' default exists, the default is the resolution ("take the recommended option everywhere"); where `ADR-049` (there is no production) removes the reason the question was asked, it is closed as **moot**.
**Status column:** **built** (the resolution is in code or on a branch, named where a file says so), **recorded only** (decided in an ADR, plan or answer file; nothing built yet, or the build is a later step), **moot** (only mattered because production existed; see ADR-049's void and dormant tables, cited as V*n*, D*n*, U*n*).
**Gates:** three round-7 entries are **release gates for the first real data**, not closed work (ADR-049 U10). They are marked GATE in the reason and counted as recorded only.
**Sources for "built":** the answer files, `RUN-DECISIONS.md`, the section reports in `docs/briefs/b8/` and `b9/`, `TIER-2-deltas.md`, and the Brief 11 contract's facts (`spike/p0-boundaries-rehearsal` = `main` + 25 commits; `spike/three-lines-base` adds Tier 2; `spike/b9-integration` `4c4008d` holds Briefs 8 and 9).

---

## The table

| round | id | question (one line) | resolution | one-line reason | status |
|---|---|---|---|---|---|
| 1 | Q0.1 | What the golden-master gate compares | A: server JSON with a governed mask list (cap ten, reasons, reviewed); B (headless PDF render) once at the rehearsal; known bugs reproduced and listed | Owner's answer, ADR-016. The B half and the rehearsal are void (ADR-049 V11); the data-not-bytes rule and the register stand (U1, U2) | built — `spike/golden-master-harness-r4`; ADR-016, ADR-040 |
| 1 | Q0.2 | Hotfixes and the production cutover while Phase 0 runs | B: security fixes deployed first, three-day bake, emergency-only after, one cutover (ADR-017) | Every clause is about a live deployment (ADR-049 V1, V7, V8). The fixes stay as code (U7); "one cutover, rehearsed" returns as D12 at T-UPGRADE | moot |
| 1 | Q0.3 | Whether existing API responses are frozen | A: every endpoint keeps its shape; one named compatibility shim with an explicit Phase 1 exit decision (ADR-018) | Owner's answer; the shim is the Prisma global `omit` (Q4-8) | built — rehearsal `a923c2c`, `FROZEN_RESPONSE_OMIT`; ADR-018 |
| 1 | Q0.4 | Areas for the models no ADR places | A: a seventh area `platform` (Company, User, audit log, messaging); audit references opaque; unit-type catalogue to core; maintenance and expenses in pm provisionally (ADR-019) | Owner's answer. "Platform reads nothing" is revised by the kernel-split decision (R5-B-6, section 5) | built — `spike/architecture-test` `dfd3459`; ADR-019 |
| 1 | Q0.5 | How the architecture test treats mirror link lists | A: ignore mirrors, check stored links and code; snapshot the core-side mirror set and fail on a new one (ADR-020) | Owner's answer | built — architecture test; ADR-020 |
| 1 | Q0.6 | Whether existing collections are renamed with area prefixes | B: keep names, record each collection's area in the register, prefix new collections; A available in Phase 1 on three conditions (ADR-021) | Owner reversed the default on live-database risk. ADR-049 D13: two conditions are trivially true on a fresh system, the restore rehearsal reactivates at T-UPGRADE; a candidate for section 10's simplification survey, changed nothing now | built — area register in the architecture test; ADR-021 |
| 1 | Q0.7 | Whether a Person belongs to one Company, and placeholder emails | A hardened: one Company per Person, no uniqueness on `Person.email`; fabricated emails not carried into Person (ADR-022) | Owner's answer; the fabricated-email leg became the domain report (round 2 Q6) | built — step 5 on the rehearsal; ADR-022 |
| 1 | Q0.8 | Which Units get a Mandate, and the head-office assumption | A: every live Unit gets an open Mandate; Company as Owner where none, marked `origin: backfill_assumed`; head office is a label (ADR-023, ADR-007 amended) | Owner's answer. The Mandate is step 8 | recorded only — ADR-023; built by Brief 11 section 8 |
| 1 | Q0.9 | Owner-occupiers: one Person or two | B on four conditions (system-created, same Company, same email, label); never on a fabricated email; a login with several profiles stays unlinked and logged (ADR-024) | Owner's answer | built — step 5; ADR-024 |
| 1 | Q0.10 | What a change of Owner does to the Mandate | A: the Mandate closes and a new one opens; one closed Mandate per past ownership period; `fees_are_assumed: true` on backfilled ones (ADR-025) | Owner promoted the note to a field | recorded only — ADR-025; built by section 8 |
| 1 | Q0.11 | Where a Person's details live after the backfill | A with the classification (identity to Person, role fields stay on Tenant, login keeps sign-in email); `User.email` and `Person.email` never sync (ADR-026) | Owner's answer | built — step 5 writers on the rehearsal and the port; 58-file reader remainder listed in `STEP-5-remainder.md` |
| 1 | Q0.12 | Existing Companies' Entitlements, and who uses the switches | A: PM Entitlement for every active Company from its creation; platform staff only flip switches; PM-off reuses the read-only lock until Phase 1 (ADR-027) | Owner's answer, reconfirmed in R7-SW-1 | built — Entitlement store, Brief 9 SW (`spike/b9-integration`); PM itself not yet gated or backfilled (SW-1) |
| 1 | held 13 | Does a Unit's Building become optional in Phase 0 | Yes, now; the unit-kind question waits for Phase 3 (ADR-028) | Owner pulled it forward | built — step 3 |
| 1 | held 14 | Does Address become its own core record in Phase 0 | Yes (ADR-029) | Owner: mandate §6 already decided it | built — step 4 |
| 1 | held 15 | Soft-deleted Ownerships, Tenants and Leases in the backfills | Included, deleted flag carried (ADR-030) | Owner's answer; ADR-049 U12 | built — steps 5–7 |
| 1 | held 16 | Implicit Role Assignments for company admins | Phase 1; access stays through login type (ADR-031) | Owner agreed the deferral | recorded only — ADR-031 |
| 1 | held 17 | Which Unit Event types the backfill writes | The minimum set that rebuilds today's API lists, no more (ADR-032) | Owner's rule; refined in Q4-10 | built — step 7 |
| 1 | held 18 | The order of Phase 0 commits | harness → new collections → architecture test → backfills → repointing → field drops → console; the rename leaves Phase 0 (ADR-033) | Owner moved the architecture test earlier | built — the rehearsal follows this order |
| 1 | §4.1 | Does any Owner or Tenant deal with more than one Company today | No: `User.email` is globally unique, so one login is one Company | Answered by the schema (round 2 appendix G2) | recorded only |
| 1 | §4.2 | Do Owner logins have made-up emails with a pattern | No pattern exists; replaced by the domain report (round 2 Q6) | `CODE-ANSWERS-ROUND-1.md` | recorded only — see Q6 |
| 1 | §4.3 | Are Units with no Owner the Company's own | Treat as never entered; every such Mandate carries `backfill_assumed`; the count was to come from production queries | Default stands; the count is void (no production rows) | recorded only — ADR-023 |
| 1 | §4.4 | Does anything outside the repo read collection names | Assume yes; the rename waits for Phase 1 | Default; ADR-049 D13 makes it trivially "no" on a fresh system, and the decision (Q0.6 B) is not reopened by this file | moot |
| 2 | Q1 | Server facts: S1–S7 on the droplet, SSH loss, Vercel, Run now, `skynova.dev` | None needed | The server is the predecessor's (ADR-049 V6) | moot |
| 2 | Q2 | Tier 1 as a hot-fix on the live code | Approved (a), plus outside-observed refusals before the bake clock starts (ADR-036) | No live code to hot-fix (ADR-049 V7); S1, S2, S4, S6 stay as code (U7, contract O-5 checks they are in `main`) | moot |
| 2 | Q3 | A separate baseline cutover before step 1b | Approved (i) by two steps; survey → cutoff → remediation → cutover (code + Tier 2 + S6 + partial indexes) → bake across a month-end (ADR-037) | No droplet to move (ADR-049 V9); the data machinery is dormant (D1–D6); Tier 2 lands on `phase-0/boundaries` after steps 3–7 (ADR-049 open point; contract O-1) | moot |
| 2 | Q4 | Production database access, approver and operator of the anonymiser | None needed | Predecessor's database (ADR-049 V6) | moot |
| 2 | Q5 | Which data-protection law applies; do client contracts allow testing use; who is told after a breach | The strictest regime by default; the snapshot waited on the answer | It gated a snapshot of real client data; no data, no snapshot (ADR-049 V5). **Not fully closed:** it returns at T-IMPORT, and round 6 (R6-H-6) made it a live question about third parties' ID documents — it stays on the owner's list (RUN-DECISIONS AC-10) | moot — as a gate only |
| 2 | Q6 | Placeholder emails: a domain report instead of a pattern | Approved; ADR-022 and ADR-024 condition 3 read "on a domain marked fabricated" (ADR-038) | Owner's answer; the report itself runs on imported owner emails at T-IMPORT (ADR-049 D7); a fresh database has no fabricated emails | recorded only — ADR-038, dormant D7 |
| 2 | Q7 | Approve the anonymisation defaults as one | Approved; one snapshot for Phase 0, key destroyed, no escrow (ADR-039) | Nothing to anonymise (ADR-049 V10, D7) | moot |
| 2 | Q8 | Mask register review and harness questions H1–H10 | Approved R1–R4 and H1–H10; H10 adds Waberi Heights (12 vs 42) to known bugs and step 9 checks every cached count before and after (ADR-040) | Owner's answer. H3 (the rehearsal) is void (V11); the H10 check stands (U5) and is Brief 11 section 7's standing instruction | built — the harness and register; ADR-040 |
| 2 | Q9 | Architecture-test rules (a)–(l) | Approved; (h) P2-1 counted and owned as a named prerequisite; (k) a Phase 1 task with acceptance criteria (ADR-041) | Owner's answer | built — architecture test; P2-1 is Brief 11 section 6; (k) is `PHASE-1-tasks.md` |
| 2 | Q10 | Spec alignment: Owner's Share, Entitlement shape, Unit Event authoriser, ADR-001 | Approved (a)–(d); (d) names four compensating controls (ADR-042, ADR-043, ADR-044, ADR-045) | Owner's answer | built — step 6 `ownerShare`, step 7 `authorisedByPersonId`, SW Entitlement record; ADR-045's controls in part (Brief 8 E, Brief 9 AS reconciliation) |
| 2 | Q11 | Owner money policy for M6 and M10 | Approved; M6-Q3 made configurable by `period_apportionment` on the Mandate, `whole_period` default (ADR-046) | Owner's structural change. The Mandate is section 8; the M6 and M10 fixes are Phase 1 | recorded only — ADR-046; the enum and `ownersForPeriod` are built in core (RUN-DECISIONS B-1) and used by assoc |
| 2 | Q12 | Security and company-access follow-ups (a)–(f) | Approved (a)–(f); (a) rotate the credential, then visibility and access logs; (b) bucket-listing check first; (e) C4 to Tier 2 if confirmed (ADR-047) | (a) stays on the owner's list, not a default (ADR-049 U13); (b) built for title evidence, the all-uploads work is ~9 days (AC-report); (c), (f) Phase 1 (U8); (d) R1/R4 narrowing is void (V14) | recorded only — ADR-047; (b) built in part (`spike/b9-ac-private-acl`) |
| 2 | app L2 | Usage counts to billing | Phase 1: Modules publish to a platform usage snapshot | Deferred in the appendix | recorded only |
| 2 | app L4 | Multi-currency | Data check was Q4's; the decision is Phase 1 | Deferred; the data check is void | recorded only |
| 2 | app T1 | "management fee" wording in the accounting guide | Phase 1, with the UI rename (ADR-002) | Deferred | recorded only |
| 2 | app T2 | "Premium modules" wording | Phase 1, a commercial decision | Deferred | recorded only |
| 2 | app SR-1 | pm → utility crossing not in any ADR | Noted in ADR-011 | Builder action | recorded only — ADR-011 |
| 2 | app SR-2 | Mandate terms; Phase 2 association money | Phase 1 and Phase 2 | Deferred | recorded only |
| 3 | R3-1 | Books writes module records in 10 places: stay on the allowlist? | Yes, tolerated and tagged; P2-1 inverts them first | Default; P2-1 is section 6 (criterion 7) | recorded only — built by section 6 |
| 3 | R3-2 | `JournalLine.ownerId` holds a User id | Repoint at Person in step 5; unchecked and recorded until then | Default; in the step 5 remainder | recorded only |
| 3 | R3-3 | `Company.currentPlan` and `currentMembership` | Phase 1, with subscriptions; step 12 adds Entitlements beside them | Default | recorded only |
| 3 | R3-4 | Which database is production | None | There is none (ADR-049) | moot |
| 3 | R3-5 | M3's number space | A wider format for new numbers only, `INV-YY-NNNNNN`; issued numbers never change | Default | built — Tier 2 M3 (`TIER-2-deltas.md`) |
| 3 | R3-6 | Cutover step one: five stages or one move | Five stages | The cutover is void (ADR-049 V9) | moot |
| 3 | R3-7 | The S2 base: is `04602d2` what is live | Answered by Q1 S6 | Q1 is void (V6) | moot |
| 3 | R3-8 | C4's one-line fix rides with Tier 2? | Yes | Default. The fix is written in `C4-company-isactive.md`; not found in the Tier 2 deltas, so not confirmed built | recorded only |
| 4 | Q4-1 | Delete two obsolete remote branches | The owner deletes them (R5-3: the run may not) | Owner confirmed; one command, still his | recorded only — open owner action |
| 4 | Q4-2 | Tier 2 commit messages point to the deltas doc | Leave the history | Owner's answer | recorded only |
| 4 | Q4-3 | M2/M3 counter floor on first use | Accept; print every floor and flag any over a sanity bound | Owner's addition | built — `scripts/counter-floor-survey.ts` `cdd67f0`; dormant (ADR-049 D4) |
| 4 | Q4-4 | The WaafiPay legacy callback | The bypass closes now: an amount refusal is terminal (`AMOUNT_REFUSED`); retiring the path waits for WaafiPay | Owner rejected the default in part | built — M1 re-cut and RC4 (`spike/tier2-*`) |
| 4 | Q4-5 | WaafiPay overpayments leave only a log line | A durable `PostingFailure`-style row | Owner's answer | built — R5-A3-4 |
| 4 | Q4-6 | The cutoff window accepts any past instant | Refuse a cutoff earlier than the release window | Owner's answer | built — R5-A3-3 `RELEASE_WINDOW_START`; dormant (D1) |
| 4 | Q4-7 | Three ledger items open before release | All three close; condition 5 (a payment counted twice) is not waivable | Owner's answer | built — C5, the reconcile-alarm test, the M3 render check; the release is void, the surveys dormant (D4) |
| 4 | Q4-8 | Two frozen-response shims | The Prisma global `omit`; step 5's list folded in | Owner's answer | built — rehearsal (R5-C-3) |
| 4 | Q4-9 | Units have no address fields | Accept; amend ADR-029 so the dead clause stops misleading | Owner's addition | built — step 4; ADR-029 amended |
| 4 | Q4-10 | Which screen is "Unit History" | The two existing API lists; ADR-032 records "the minimum for today's API, not a history model" | Owner's addition | built — step 7 |
| 4 | Q4-11 | Owner's Share representation | Basis points; thirds by largest remainder with a designated holder, recorded in ADR-004 — split into two rules by R6-C-1 | Owner's addition | built — step 6; joint shares in Brief 9 B1 (`ownerShareParts`, `residualShareHolder`) |
| 4 | Q4-12 | Renewals written as `CORRECTION` | Add `LEASE_RENEWED` | Owner's answer | built — step 7 (definition in R5-C-5) |
| 4 | Q4-13 | Should staff users get a Person | Phase 1, with Role Assignments | Owner's answer | recorded only |
| 4 | Q4-14 | Platform-area writers of user identity need a core port | Measure first → (R5-B-6) ship the port, and the kernel split is decided → Brief 11 section 5 executes the split and retires the port | Owner's chain of answers; the round 4 premise was corrected with evidence (R5-B-6) | built — port `spike/p0-q4-14-port`; the split is section 5 |
| 4 | Q4-15 | Owner-occupier profile email edits | Email stays unsynced (ADR-026) | Owner: follows ADR-026 | built — step 5 |
| 5 | R5-0 | Pre-registered threshold for the Q4-14 measurement | The threshold as written; result R = 6, Q = 8, W = 14 → flip | Owner approved; the count stands, but was not the binding constraint (R5-B-6) | recorded only |
| 5 | R5-1 | Brief 6 names six assignments but contains four | E and F absent; 0 of 0 | Owner: his versioning error; E and F re-issued in Brief 7 | recorded only |
| 5 | R5-2 | Replay onto `phase-0/boundaries` before it can be cut | Rehearse on `spike/p0-boundaries-rehearsal`; cut and cherry-pick unchanged when the gate opens | Owner approved; the gate it waited for is void (ADR-049 V2), section 4 does the cherry-pick | built — `spike/p0-boundaries-rehearsal` `628cf7d`; landed by section 4 |
| 5 | R5-3 | Q4-1 says delete; the run forbids deletions | Not deleted; the command is the owner's | Owner approved | recorded only — open owner action |
| 5 | R5-4 | D's books count was already a prerequisite | Re-count independently; update P2-1 only where it differs | Owner approved | built — `BOOKS-INVERSION-count.md`; P2-1 updated |
| 5 | R5-C-1 | The area register is in `area-register.ts` | (a) leave it there | Owner: moving it would fix his typo by restructuring | built |
| 5 | R5-C-2 | The shim is still in two files | (a) two halves that name each other; the kernel split dissolves it | Owner approved, with the note that it resolves under the split | built — rehearsal; resolves in section 5 |
| 5 | R5-B0 | What counts as one W site | (i) the narrow reading → flip | Owner: correct for the reason given; moot after R5-B-6, the record stands | recorded only |
| 5 | R5-D-1 | The leak is four credentials, not one | (b) rotate all four; tell whoever owns the fourth cluster the same day | Owner approved; ADR-049 U13 keeps it on his list | recorded only — open owner action |
| 5 | R5-D-2 | If the live API logs in as the leaked user | (b) new app user first, prove login, restart by id, then rotate | Owner approved; the droplet mechanics are the predecessor's (ADR-049 V16); rotation itself stands (U13) | moot |
| 5 | R5-D-3 | The runbook disables the four deploy workflows | Disable all four (reversible) | Owner approved; ADR-049 D16: `sukaan-api`/`sukaan-web` workflows stay disabled until there is a target | recorded only — runbook step 9, the owner's |
| 5 | R5-D-4 | How the S1 probe tells old code from new | Two probes, with the `?companyId=runbook-not-an-id` discriminator | Owner approved; the bake is void (V7, V16) | moot |
| 5 | R5-D-5 | Demo logins whose passwords are in the repo | Count them in production; non-zero is same-day, top of night 2 | Owner approved; no production to count in (V16). The passwords are still in `demo-company.ts`, a local-only concern until a deploy exists | moot |
| 5 | R5-D-6 | P2-1's estimate rises; two criteria added | 10.5–18 engineer-days (old figure kept), criteria 6 and 7 | Owner approved; now 12–21 (`BOOKS-INVERSION-count.md`) | built — P2-1 updated; section 6 executes |
| 5 | R5-C-3 | Where the one-shim fold lands | (a) inside step 5's commit; `frozen-responses.ts` never exists | Owner approved | built |
| 5 | R5-C-4 | Step 5–7 hooks made cumulative from step 3 | (a) each hook runs the previous | Owner approved | built |
| 5 | R5-C-5 | What counts as a renewal | (a) a non-terminated lease whose end moves later or becomes open, dated when recorded | Owner approved | built |
| 5 | R5-C-6 | The step 5 remainder is a list, not finished | The list: 58 files, 78–102 hours | Owner approved | recorded only — `STEP-5-remainder.md` |
| 5 | R5-C-7 | The two harness commits get their own golden-master run | Yes | Owner approved | built |
| 5 | R5-A2-1 | C5: no gateway exemption in split corrections | (a) no exemption; the report separates `RENT_OVER_WITHIN_TOTAL` (act now) from `OVER_TOTAL` (awaiting row 11) | Owner approved with the two-group addition | built — `payment-split.c5.test.ts`; groups in Brief 8 A (A-3, A-4) |
| 5 | R5-A2-1a | No partial refund clears an over-total gateway Invoice until Phase 1 | Keep it listed; no partial refund (known-bugs row 11) | Owner approved | recorded only — Phase 1 row 11 |
| 5 | R5-A2-2 | Count pre-C5 double-counted Invoices before the release | (a) survey read-only before the release, beside the A3 and floor surveys | Owner changed the default | built — `scripts/gateway-overpayment-survey.ts`; dormant (ADR-049 D5) |
| 5 | R5-A3-1 | The floor sanity bound | (a) `floor > 2 × count + 10` against every `FinancialPayment` row | Owner approved | built; dormant (D4) |
| 5 | R5-A3-2 | What counts as an explanation; which years block | An `--explanations` JSON off the repo; every year blocks; a moved floor re-flags | Owner approved | built; dormant (D4) |
| 5 | R5-A3-3 | How `indexes-up` learns the release window | (a) `RELEASE_WINDOW_START`, required, no default; write it into plan §7.1 | Owner approved and required the §7.1 line | built; dormant (D1) |
| 5 | R5-A3-4 | Where the overpayment row is written | After the commit, by the finalize that created the payment | Owner approved | built |
| 5 | R5-A3-5 | M3's two extra characters fit? | They fit; fix the `"Inter"` font name in Phase 1; delete the dead `pdfGenerator.ts` | Owner approved with two actions | built — fit check; `pdfGenerator.ts` deleted (Brief 8 A); the font fix is Phase 1 |
| 5 | R5-A1-1 | Does a later signed webhook re-open `AMOUNT_REFUSED` | (a) fully terminal | Owner approved | built |
| 5 | R5-A1-2 | Does the refusal set `completedAt` | (a) left null | Owner approved | built |
| 5 | R5-A1-3 | The web app doesn't know `AMOUNT_REFUSED` | Superseded by the web branch (R5-W-1 to W-4) | Owner's answer file | built — see R5-W-1 |
| 5 | R5-A1-4 | `AMOUNT_REFUSED` in an enum two models share | The existing enum with a schema comment | Owner approved | built |
| 5 | R5-A1-5 | Which statuses move to `AMOUNT_REFUSED` on a mismatch | Superseded by R5-A1-5a (b) | Owner's answer file | built — as R5-A1-5a |
| 5 | R5-A1-6 | Finalize re-reads the status inside its own transaction | Kept | Owner approved | built |
| 5 | R5-B-1 | The flip can't go green without exemptions | (b) stop at step 3, change no rule → decided as (c) the kernel split by R5-B-6 | Owner: stopping was right; the split is the architecture | recorded only — the split is section 5 |
| 5 | R5-B-2 | Where the built-but-red rewrite lives | (c) its own branch | Owner approved | built — `spike/p0-layering-flip-rewrite-held` `454dada`; reused by section 5 |
| 5 | R5-B-3 | The code check can't see relation traversals | (a) a known limit; include-following is P1-T1 | Owner approved | recorded only — P1-T1 (sized by R5-P-12) |
| 5 | R5-B-4 | The first characterisation test leaned on the fake | (b) fixed in a new commit, snapshots recaptured | Owner approved | built — `b23c7ea` |
| 5 | R5-B-5 | ADR-019 and ADR-041 not amended | (b) leave them until the rule is real | Owner approved; amended append-only for the port later (R5-P-10) | recorded only |
| 5 | R5-B-6 | Q4-14 after the flip halted | Ship the port; the kernel split is decided and scheduled before the new modules; the ADR must not overclaim | Owner's decision; the ordering was relaxed by R6-0c; section 5 executes | built — the port; the split is section 5 |
| 5 | R5-C-8 | `BranchUsers.Controller.ts` is unchecked | Map `src/controller/admin/branch/**` to platform; record what it surfaces as a snapshot | Owner rejected the default. The mapping is held (`spike/b8-a-branch-map-held` `d9ff804`, RUN-DECISIONS A-10) and dissolves in the kernel split | recorded only — carried to section 5 |
| 5 | R5-C-9 | The step 7 down script deletes live Unit Events | (a) an `origin` field, and (i) refuse while any event is live | Owner approved | built — `628cf7d` |
| 5 | R5-W-1 | Wording of the `AMOUNT_REFUSED` panel | (b) staff text, and a tenant variant | Owner approved | built — `fix/waafipay-refused-not-paid-served`, sukaan-web |
| 5 | R5-W-2 | "Try again" on a refused amount | (a) Close only | Owner approved | built |
| 5 | R5-W-3 | Show the stored provider message on a refusal | (a) never | Owner approved | built |
| 5 | R5-W-4 | The live web gets the whole change now | (a) the whole change, byte-identical in both repos | Owner approved; the "live" web is the predecessor's, the sukaan-web copy is what counts | built |
| 5 | R5-P-1 | The port's golden master runs without the hook | (a) hookless base and candidate, 28/28 | Owner approved | built |
| 5 | R5-P-2 | Callers of the port are restricted | (a) three named callers, shrink-only | Owner approved | built — `ruled-edges.ts`; retired by section 5 |
| 5 | R5-P-3 | `BranchUsers.Controller.ts` repointed and unmapped | Map it (same answer as R5-C-8) | Owner rejected the default | recorded only — carried to section 5 |
| 5 | R5-P-4 | "The only platform → core edge" with 8 older crossings | (a) the only edge by rule; the 8 frozen in `PRE_PORT_PLATFORM_TO_CORE`; the ADR says what is true | Owner approved with the honesty requirement | built |
| 5 | R5-P-5 | A tenant login moved to another role | (a) release the login so the owner gets a new Person | Owner approved | built |
| 5 | R5-P-6 | Creating a TENANT login with a `tenantId` answers 500 on the fake | Run it on real MongoDB → reproduced: O7 is a live defect (R6-A-1) | Owner rejected "pin it" | recorded only — O7's fix is not built |
| 5 | R5-P-7 | The characterisation test compares timestamps by rank | (a) rank-normalise | Owner approved | built — `3d53378` |
| 5 | R5-P-8 | A hard-deleted login keeps its Person | (a) Person stays, `userId` cleared | Owner approved | built |
| 5 | R5-P-9 | The 6 platform readers not repointed through the port | (a) writers only | Owner approved | built — readers are in the step 5 remainder |
| 5 | R5-P-10 | Docs edits left uncommitted | (a) the orchestrator commits | Owner approved | built — committed |
| 5 | R5-A1-5a | A signed amount refusal binds whatever the status | (b) CANCELLED and FAILED move to `AMOUNT_REFUSED` too | Owner approved (the ledger's mechanism) | built — RC4-2 `132189e` |
| 5 | R5-RC4-1 | "Never 2001 when not COMPLETED": which statuses | (b) withhold by meaning; PENDING/PROCESSING keep 2001 with a waiting state | Owner approved reading intent over wording | built — RC4-3 `7b2dbd0` |
| 5 | R5-D-7 | The leaked password may stay valid on the SHARED path | (a) skip 10S.4 on "don't know"; the Vercel check moves to the pre-flight | Owner approved; the droplet, pm2 and Vercel are the predecessor's (ADR-049 V16) | moot |
| 5 | R5-P-11 | The port's two lists pinned by a decision file | (a) `ruled-edge-decision.ts`, two-way equality | Owner approved | built — `36ed122`; retired by section 5 |
| 5 | R5-P-12 | The include gap measured, not enforced | (a) 23 new keys in 14 files, 3 platform → core; P1-T1 is sized by it | Owner approved | recorded only — P1-T1 |
| 5 | R5-RC5-1 | A stored approval that cancel or stale auto-fail would end | (a) refuse to end it, alarm `WAAFI_APPROVED_NOT_RECORDED`; the initiate-before-reconcile gap goes to `EXISTING-DEFECTS.md` | Owner approved | built — `spike/tier2-rc5-unrecorded-approval-alarm` |
| 6 | R6-0a | Reuse PM's money code from assoc without a Module read | (a) lift the module-neutral part into books or platform; PM calls it, golden master proves PM unchanged | Owner approved | built — `spike/three-lines-integration`, `spike/b9-integration` |
| 6 | R6-0b | `pm.rental_unit` and the Mandate's `period_apportionment` don't exist | (a) a minimal `RentalUnit`; `periodApportionment` on `Association`; the Association copy was to become a fallback once the Mandate exists — replaced by R7-0a (c) | Owner approved; his fallback requirement is superseded | built — Brief 8 F and B; the Mandate is section 8 |
| 6 | R6-0c | Build assoc and sales before the kernel split | (a) build on spike branches; the split moves the same files once | Owner approved and withdrew round 5's ordering claim | built |
| 6 | R6-0d | ADR-041(h): no assoc code merges until P2-1 is done | A spike integration branch complies; nothing assoc reaches `phase-0/boundaries` or `main` until P2-1 closes | Owner approved; contract O-2 keeps it; section 6 executes P2-1 | recorded only — ADR-041(h) |
| 6 | R6-0e | Spike merges against ADR-048 condition 1 | Allowed on `spike/*` names; amend condition 1 to say so | Owner approved the amendment | recorded only — ADR-048 amendment (U3) |
| 6 | R6-0f | Association money and ADR-009 | An opaque `bookRef` on the books models; null means the Company's Book; hidden from frozen responses | Owner approved | built — Brief 8 E |
| 6 | R6-F-1 | Where a sales listing learns a Unit is tenanted | (a) the composition root calls pm's `readTenancyEncumbrance`, hands sales `{ subjectToTenancy, tenancyEndsOn }` with no identities | Owner approved | built — `spike/b8-f-sales-listing` |
| 6 | R6-J-1 | Reverse `Person.userId` into `User.personId` | (a) reverse the link, at the kernel split | Owner approved | recorded only — kernel split design; section 5 |
| 6 | R6-J-2 | A tenancy-key rule for `companyId` | (a) one rule; removing it fails all ten | Owner approved | recorded only — section 5 |
| 6 | R6-I-1 | A handover with unpaid pre-transfer rent | (a) refuse while any pre-transfer Invoice is open, utility-only included | Owner approved | built — Brief 8 I, Brief 9 B1 |
| 6 | R6-I-2 | A buyer must have an owner login | (a) refuse without one, labelled a temporary gate; (c) keying on `personId` is the real fix | Owner approved with the label | built — `BUYER_HAS_NO_OWNER_LOGIN`; (c) waits on R6-J-1 |
| 6 | R6-D-1 | Levy payment order and what a cancellation does | (a) oldest first; no re-application; a reopened levy is marked with its date | Owner approved with the marker addition | built — Brief 9 AS `c352c41` (`LevyReopening`) |
| 6 | R6-D-2 | Overpaying a levy | Manual overpayment refused whole; gateway excess to Owner Credit (liability) with an alarm; credit held, not auto-applied | Owner approved | built — Brief 8 D |
| 6 | R6-D-3 | Assoc documents numbered per association | (a) per association; every receipt and notice names its association, tested | Owner made the naming a requirement | built — Brief 9 AS `levy-printables.ts` |
| 6 | R6-G-1 | Who gets a forfeited sale deposit | (a) the seller, as a payable (2060); never Company income | Owner approved | built — Brief 8 G |
| 6 | R6-A-1 | When to fix O7 (company screen can't create a tenant login) | (a) the next small release, High | Owner approved; "next small release" is now any release of this system | recorded only — O7 open in `EXISTING-DEFECTS.md` |
| 6 | R6-B-1 | What the period's first day decides for a levy | First-day rule as built; refusal stays the default, plus a recorded per-period exclusion with reason and attribution | Owner changed it in part | built — Brief 9 AS (`exclusions`, `excludedMinor`) |
| 6 | R6-C-1 | Who takes the residual cent | Two rules: a levy run rotates; a standing Owner's Share has a recorded `residualShareHolder`, refused without one (ADR-004 amended) | Owner: his ADR conflated two problems | built — Brief 8 C `apportion.ts`; Brief 9 B1 (`SHARES_NOT_LARGEST_REMAINDER`) |
| 6 | R6-C-2 | How an association's levies are accounted for | (a) Dr Levies Receivable / Cr Fund, accrual at period start, Fund a liability; the reconciliation prints all four terms | Owner approved with the print addition | built — Brief 8 E, Brief 9 AS |
| 6 | R6-C-3 | A levy run before the Books Start Date; whose date | (a) refuse; the Company's date; a per-association date is the owner's call | Owner approved; the per-association date stays his (carried to step 8, AS-16) | built; the owner's part open |
| 6 | R6-E-1 | The association's bank Account in PM's pickers | (b) hide it from PM payment pickers and Transfers; the books refusal stays as second line; Company-to-association transfers need ADR-045 control 2, named as a gap | Owner rejected the default | built — Brief 9 AS at integration (`listAccounts` on `COMPANY_BOOK`) |
| 6 | R6-H-1 | How close counts as the same land | A shared prior owner matches whatever the dates (→ R7-H-1, R7-SA-1, R7-SA-8); normalise `3A`/`3-A`; 15 m widened and capped (→ replaced by N-1); the radius and window are the owner's call | Owner changed it in part; the shared-owner rule and the radius were each superseded later | built — as narrowed by R7-SA-1 and N-1 (`spike/b9-integration` `4c4008d`); R7-SA-8 not built |
| 6 | R6-H-2 | The title completeness score's weights | As built (12 checks, 100 points); the weights need a conveyancer | Owner: needs the owner, not him | built; weights open to the owner |
| 6 | R6-H-3 | A Unit with no title chain cannot close | (a) refuse `NO_TITLE_CHAIN`; closing must append the buyer with `addTitleLink` | Owner named the consequence as work | built — Brief 9 SA (`recordSaleOnTitleChain` in `close()`) |
| 6 | R6-H-4 | A plot's own Address | (a) through the title chain; Unit gains no field | Owner approved | built — Brief 8 H |
| 6 | R6-H-5 | Who may clear a double-sale hold | Nobody clears their own: the raiser or owner of the deal may not; two approvers is the owner's call | Owner rejected the default | built — Brief 9 SA `HOLD_SELF_CLEARANCE_REFUSED`; two approvers open (→ R7-SA-3) |
| 6 | R6-H-6 | ID scans stored public-read | (a) on the spike only; (b) private ACL with signed URLs is a release blocker for sales with real data | Owner made it a hard gate | built — `spike/b9-ac-private-acl` for new title evidence (ADR-049 U9); the gate stands (U10) |
| 6 | R6-LR-I-1 | Who gets the move-out damage deduction for pre-sale damage | (a) the Owner at move-out; the handover discloses any active lease with a held deposit to both parties | Owner approved with the disclosure | built — Brief 9 B1 (B1-6, B1-7) |
| 7 | R7-0a | The Mandate fallback in R6-0b cannot be built inside a Module | (c) associations never take a Mandate's setting; one rule, two charges; ADR-046's named gap closes | Owner changed the default | recorded only — section 8 closes the gap in ADR-046 |
| 7 | R7-SW-1 | Who switches a module on for a Company | (a) the platform writes the Entitlement; a company admin grants its own users within it | Owner: the ADRs were right, his brief was wrong | built — Brief 9 SW |
| 7 | R7-H-1 | "Gave up title on both chains" misses the seller who still holds | (a) any shared prior or current owner matches | Owner agreed (partial answers) | built — `spike/b9-integration` |
| 7 | R7-G-1 | Steps 8 and 9 need the production baseline first | G stays unstarted — **superseded by ADR-049 (V17)**: steps 8 and 9 start now | The baseline it waited for will never exist | moot — sections 7 and 8 build them |
| 7 | R7-AC-1 | Who may see a witness's ID scan | (b) sales roles only, landing with the ACL blocker | Owner: role scoping, not module gating. **GATE** for the first real data (ADR-049 U10, gate item 10) | recorded only — GATE |
| 7 | R7-AC-2 | Building and Unit cover images | (a) public by design | Owner approved | built — unchanged |
| 7 | R7-AC-4 | Running the ACL-change script on production | Dry run as a runbook step; `--apply` on approval; `--delete-old` on a second | Owner approved; there is no bucket of ours holding old objects (ADR-049 V13); the script is dormant (D9, T-OBJECTS) | moot |
| 7 | R7-SA-1 | How many sales the double-sale check may hold | (b) match whatever the dates only when the shared owner gave up title on at least one chain | Owner: "your measurement decides this" (partial answers) | built — `spike/b9-sa-sales` `7452248`, integration `9a78505` |
| 7 | R7-SA-8 | The subdivider holds 80 of 120 sales | The shared-owner rule fires only when the two chains are not already distinguished by location or plot identity; (d) kept as a secondary filter; measure hold rates before and after | Owner's answer. **Recorded only, not yet built:** Brief 10 asked for it and Brief 10 never ran; Brief 11 does not carry it | recorded only — NOT BUILT |
| 7 | R7-GU-1 | 37 mapping entries held; 21 hidden hops | (a) hold both; the 21 hops become a named Phase 1 task with a count and an owner | Owner approved | recorded only — held (`spike/b8-a-branch-map-held`, GU-5); Phase 1 task |
| 7 | R7-B1-1 | A handed-over Unit refuses late pre-transfer money | (a) refuse as built, plus (c) hide pre-handover Invoices from the tenant portal; the M6-Q2 correction path stays in step 8 | Owner added (c). (a) is built (Brief 9 B1); (c) was a Brief 10 item and is not built | recorded only — (c) not built |
| 7 | R7-SA-3 | A hold nobody can clear | (a) a user who touched nothing, which means platform staff; never loosen the self-clear rule | Owner approved and named the consequence | built — Brief 9 SA |
| 7 | R7-SA-4 | Correcting a deposit downward when the account cannot cover it | (b) allow with `acknowledgeShortfall` on the DealEvent and a durable alarm row | Owner changed the default; a Brief 10 item, not built | recorded only — NOT BUILT |
| 7 | R7-SA-7 | Forfeiture needs a title chain | (b) forfeiture needs only "no open hold" | Owner changed the default; a Brief 10 item, not built | recorded only — NOT BUILT |
| 7 | R7-SW-2 | A suspended Module's data is hidden against ADR-008 | (a) as built; amend ADR-008: the module is shown locked, its data is not reachable | Owner approved; the ADR-008 amendment is a Brief 10 item, not written | built — Brief 9 SW; ADR-008 amendment outstanding |
| 7 | R7-AS-1 | Who bears an excluded Unit's share | (a) the association; the shortfall appears on the association's own statement | Owner approved with an addition; the statement line was a Brief 10 item, not confirmed built | built — Brief 9 AS; the statement addition outstanding |
| 7 | R7-AS-4 | Association money that is not a levy | (a) levy money only in Phase 0; (b) an association receipt/expense document must land before the module meets real data | Owner: **GATE** (ADR-049 U10, gate item 11) | recorded only — GATE |
| 7 | R7-AS-5 | The shape of the levy notice | (a) one notice per levy, named for its association | Owner approved | built — Brief 9 AS |
| 7 | R7-AS-6 | A mis-keyed budget blocks its months for good | (b) an append-only, attributed budget cancellation releasing the months; refused once a LevyRun exists | Owner changed the default; a Brief 10 item, not built | recorded only — NOT BUILT |
| 7 | R7-SA-11 | The web form must send `coordinateDecimals` | The API takes an explicit `coordinateDecimals`; the web form sends it before any real title data | Owner accepted; **GATE** (ADR-049 U10, gate item 12). API side built (`d8b45aa`), web side not | recorded only — GATE |
| 7 | N-1 | The 7,885 m widened radius | Coordinates are location evidence only at 4+ decimals and accuracy 15 m or better; otherwise the location check is dropped for that chain; the radius is exactly 15 m; a chain placed only by coarse coordinates is held `NO_TITLE_CHAIN` | Owner: "this one is mine" (partial answers) | built — `spike/b9-sa-sales` `1b89aa4`, integration `4c4008d` |
| 7 | N-3 | Two logins for one person | Compare people, not logins | Owner's answer (partial) | built |
| 7 | A3 H-1 | The seller is never compared with the chain's current owner | Closed first: `SELLER_NOT_TITLE_HOLDER`; the buyer's resale closes | Owner: "the single most important defect found this week" | built — `d6ddbfb`, confirmed in `RECHECK-A3-double-sale.md` |
| 8 | R8-1 | Step 9 adds one core → pm crossing (`unit-rental-compat.ts` importing pm's rental-profile service) | (a) ratify the single entry as a held exception with a removal condition; it goes when step 13 shims the 60 response paths and drops the Unit's rental columns | Owner ratified (`PHASE-0-answers-round-8.md`, Brief 12): "That is the discipline working, not eroding." Threshold 1 written before counting; the count was 1 | built — on `phase-0/boundaries` `fcf7f55`; the removal (step 13) is not built |
| 8 | R8-2 | Step 8's D2 fix changes one frozen response (`PUT /ownerships/:id {isActive:true}` beside an active Ownership: was 200 writing two active Ownerships, now 409 `ONE_ACTIVE_MANDATE`, nothing written) | (a) keep the 409 and record it as a deliberate fix of a corrupting path | **Default applied, owner may overturn.** No owner answer is recorded in `PHASE-0-answers-round-8.md`; the agents' default is the resolution under the rule of closure. (b) would restore the 200 and is one branch in the route | built — step 8 `8cd581e` (confirmed 6/6), on `phase-0/boundaries` `fcf7f55`; default applied, owner may overturn |

---

## Superseded answers

An answer the owner gave (or a default he approved) that a later answer or ADR-049 replaced. The later text is the resolution in the table.

| # | superseded | by | why |
|---|---|---|---|
| S1 | R7-G-1 — "G stays unstarted; the baseline is exactly what steps 8 and 9 need" | ADR-049 V17 | The baseline is an anonymised production snapshot; there is no production, so the gate could never open. Sections 7 and 8 build the steps now |
| S2 | Q0.2 / ADR-017 — security fixes deployed, three-day bake, one cutover | ADR-049 V1, V8 | No deployment. The fixes stay as code (U7); "one cutover, rehearsed" returns as D12 at T-UPGRADE |
| S3 | Q2 / ADR-036 — Tier 1 as a hot-fix on `aebf690`, observed from outside | ADR-049 V7 | The live code is the predecessor's |
| S4 | Q3 / ADR-037 — the two-step baseline cutover, bake across a month-end | ADR-049 V9, V12 | No droplet. Tier 2 lands on `phase-0/boundaries` after steps 3–7 instead (ADR-049's recorded default; contract O-1) |
| S5 | Q7 / ADR-039 — one snapshot, key destroyed; Q8 H3 — the rehearsal's frozen instant and chosen Owners | ADR-049 V10, V11 | Nothing to snapshot or rehearse against; the anonymiser is dormant (D7) |
| S6 | Q4-14 (round 4) — "hold the default, measure first; the flip may be cheap" | R5-B-6 — ship the port; the kernel split is the architecture | The measurement disproved the premise (2 User links, 6 `companyId` fields, 33 code dependencies) |
| S7 | R5-B-6 — "the layering gets fixed before the two new modules are written, or the cost triples" | R6-0c answer | New code reaches the machinery through `src/lib/**` as PM does, so the split moves the same files once; the owner withdrew the ordering claim |
| S8 | R5-B0 — the narrow reading of W selects flip | R5-B-6 | Moot once the binding constraint was elsewhere; the record stands as taken |
| S9 | R6-0b (owner's addition) — "when step 8 builds the Mandate the setting moves there and the Association's copy becomes a fallback read only when no Mandate exists" | R7-0a (c) | A Module-to-Module read that cannot be built; and a Mandate governs rent while a levy is the association's own charge: one rule, two charges, no fallback |
| S10 | R6-H-1 (owner's change) — "a shared prior owner who gave up title on both chains is a match, whatever the dates" | R7-H-1 (prior or current) → R7-SA-1 (b) (gave up title on at least one chain) → R7-SA-8 (secondary to location and plot identity) | The wording missed the seller who still holds; then the broad rule held 25–67% of clean sales; then the subdivider showed the rule is a proxy for "same land" |
| S11 | R6-H-1 (left as built) — 15 m widened by the readings' accuracies and capped at 50 m | N-1 | Coarse coordinates are no location evidence, not weak evidence: below 4 decimals or 15 m accuracy the location check is dropped; the radius is exactly 15 m |
| S12 | Q4-11 / ADR-004 — thirds resolved "by the same method as levy apportionment", a designated owner carrying the point every period | R6-C-1 | Two different problems: a periodic levy run rotates; a standing Owner's Share has a recorded `residualShareHolder` |
| S13 | R5-A1-5 (a) — only in-flight transactions move to `AMOUNT_REFUSED` | R5-A1-5a (b) | Whether the mismatch bound the transaction depended on race order (the ledger's condition 2) |
| S14 | R5-A1-3 (a) — change nothing in `sukaan-web`, report it | R5-W-1 to R5-W-4 | The dialog polled forever; the owner approved fixing it rather than reporting it |
| S15 | R5-2's gate — "when the gate opens (Tier 1 deployed), the branch is cut" | ADR-049 V2 | The gate is void; the cherry-pick itself stands and is section 4 |
| S16 | R6-H-6 (a) / R7-AC-4 — the ACL-change script's production dry run and approvals as a precondition of gate item 9 | ADR-049 V13, D9, U10 | No bucket of ours holds old public objects; the script waits for T-OBJECTS; gate item 9 is re-worded as a first-real-data gate |

Sixteen superseded answers. S1–S5, S15 and S16 are superseded by ADR-049; S6–S14 by a later owner answer.

## The three release gates for the first real data

Created by round 7 and kept as gates, not closed (ADR-049 U10; gate items 10–12):

- **R7-AC-1** — witness and owner ID scans visible to sales roles only. Lands with the private-ACL blocker (R6-H-6).
- **R7-AS-4** — an association receipt/expense document for money that is not a levy, with its own posting and reconciliation term.
- **R7-SA-11** — the sukaan-web title form sends `coordinateDecimals` (or coordinates as strings). The API side is built; the web side is the gate.

A fourth first-real-data gate was added by the owner in Brief 12 (not a question row): **P2-1**, the books inversion, is gate item 13; 65 allowlist entries remain after slices 1 to 4.

Round 2's **Q5** (which data-protection law applies) is moot as a snapshot gate but returns at T-IMPORT and as a live question for third parties' identity documents; it stays on the owner's list and is not closed here.

## Recorded only, and nothing in Brief 11 builds it

Brief 10's section B listed the build consequences of round 7. Brief 10 never ran (the repository goes from Brief 9 to Brief 11). Brief 11 carries only R7-0a's gap close (section 8). The rest is decided and unbuilt:

- **R7-SA-8** — the shared-owner rule secondary to location and plot identity (the subdivider).
- **R7-SA-4** — the acknowledged downward deposit correction with an alarm row.
- **R7-SA-7** — forfeiture needs only "no open hold".
- **R7-AS-6** — the attributed budget cancellation.
- **R7-B1-1 (c)** — hide pre-handover Invoices from the tenant portal.
- **R7-AS-1 addition** — the excluded Unit's shortfall on the association's statement.
- **R7-SW-2** — the ADR-008 amendment (shown locked; data not reachable).
- **R7-GU-1** — the Phase 1 task for the 21 hidden hops.

Also decided and unbuilt from earlier rounds: O7 (R5-P-6 / R6-A-1), the C4 one-line fix (R3-8), and the `"Inter"` font fix (R5-A3-5).

---

## Counts

**Questions per round** (rows in the table):

| round | rows | built | recorded only | moot | of which |
|---|---|---|---|---|---|
| R1 | 22 | 14 | 6 | 2 | 12 questions, 6 held-back items, 4 facts for management |
| R2 | 18 | 3 | 9 | 6 | 12 questions, 6 appendix items deferred to Phase 1 or 2 |
| R3 | 8 | 1 | 4 | 3 | |
| R4 | 15 | 12 | 3 | 0 | |
| R5 | 61 | 42 | 15 | 4 | the answer file says 60; R5-A2-1a is a correction to R5-A2-1 and is counted as its own row here |
| R6 | 28 | 23 | 5 | 0 | |
| R7 | 23 | 11 | 10 | 2 | 18 filed entries, R7-SA-11 (appended), R7-SA-8 (raised by the answers), and N-1, N-3 and A3 H-1 from the partial answers |
| R8 | 2 | 2 | 0 | 0 | R8-1 ratified by the owner; R8-2 default applied, owner may overturn |
| **total** | **177** | **108** | **52** | **17** | |

Of the 52 recorded only: three are GATEs for the first real data (R7-AC-1, R7-AS-4, R7-SA-11); eight are Brief 10's unbuilt round-7 consequences; four are open owner actions (Q4-1 / R5-3, R5-D-1, R5-D-3, Q12(a)).

**Superseded answers:** 16 (7 by ADR-049, 9 by a later owner answer).
