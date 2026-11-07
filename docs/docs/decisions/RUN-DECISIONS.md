# Run decisions

The standing rule (Brief 8): when the choice is between two safe options and one is smaller, the smaller is taken and recorded here in one line. Anything touching money, the client's real data, anything irreversible, anything contradicting an accepted ADR, or a difference a user would notice goes to the round 6 file instead.

## Brief 8 (2026-11-07)

### Orchestrator
- O-1. One base for all ten sections: merge the rehearsal (628cf7d) and the Tier 2 tip (a083872) into `spike/three-lines-base`, rather than ten sections each picking a base. Source branches unmoved.
- O-2. `DocumentNumberCounter` registered `books` (AT-1's throwaway tree had `pm`; never committed), so assoc and sales can number documents without reading pm.
- O-3. The port branch is left out of the base (it sits on the pre-rehearsal step line; merging it would replay steps 3–7 twice). Only section A touches it.
- O-4. Sections do not write the shared decision, questions or progress files; the orchestrator files them from each section's report, so the round 6 filter is applied once.

### Section F (sales role table, listing)
- F-1. Role periods are half-open `[effectiveFrom, effectiveTo)`; a detach and the next attach may share a date. Smaller than inclusive end dates, which need a day arithmetic convention.
- F-2. The role rules and the attach/detach Unit Event are one core service with the Module's table writes passed as callbacks, so pm, sales and assoc share one implementation and core names no module table.
- F-3. One open listing per inventory item; an inventory item with an open listing cannot be detached. Smaller than cascading a withdraw.
- F-4. Listing states DRAFT/LISTED/UNDER_OFFER/WITHDRAWN/SOLD, with staff moves and deal moves separated; staff cannot withdraw a listing UNDER_OFFER.
- F-5. Asking price is frozen while UNDER_OFFER or SOLD.
- F-6. The listing stores the Company's currency at creation beside `askingPriceMinor`, so a later currency change cannot silently re-denominate a price.
- F-7. The API takes the price as integer cents (`askingPriceMinor`) and rejects decimals with 400; no float conversion on the way in.
- F-8. `Listing.salesInventoryItemId` is a plain scalar with no `@relation`, even within sales, to follow A3 to the letter and add no mirror list anywhere.
- F-9. The module switch is an operator setting, `ENABLED_MODULES` (default: every new Module off), behind `requireModule("sales")`; step 12 swaps `isModuleEnabled` for the Entitlement without touching routes. Smaller than a schema field on CompanySettings, which would also touch a platform model in the golden master.
- F-10. Audit rows use `createAuditLog` (platform-mapped, `src/controller/global/audit/`), not `src/lib/audit-logger.ts` named in A4, because the lib writer leaves `AuditLog.companyId` empty (it puts it in metadata only), so sales rows would vanish from the company's audit screen. The same writer the core Ownership controller uses.
- F-11. Possession is computed at read time, never stored on the listing (no stale copy).
- F-12. An owner-occupier's active lease is not a tenancy encumbrance for a sale (the seller is the occupier): possession reads VACANT_POSSESSION.
- F-13. (Orchestrator filter) R6-F-2, which existing Units get a `RentalUnit` row and from when, is **not** filed in round 6. Nothing is backfilled tonight; it is a step 9 decision, carried with F's recommendation (a) into Brief 9.

### Section J (kernel split design, status page)
- J-1: Took the orchestrator's base golden master (`base-steps`, `t2-seed`) instead of my own. I stopped my own base run when the message came.
- J-2: The proof keeps `454dada` as its own commit, red under the old rules (54/55, exactly as on the held branch). The kernel commit turns it green. One squashed commit would have been green on every commit, but would have hidden the "reused unchanged" evidence.
- J-3: The audit writer's verbatim move (1 new file and 6 import lines) is the only product change beyond `454dada`. It is what lets the proof show 29 legal rather than 23.
- J-4: The kernel is mapped in place, with no file moves (smaller and reversible).
- J-5: Residue is recorded as 9 named allowlist entries in marked blocks. The alternative was leaving the architecture test red, which the brief forbids.
- J-6: `pdfGenerator.ts` (section A deletes it) is mapped to platform, so the "no unmapped util" assertion holds on this branch.
- J-7: The generic unmapped helpers go to kernel, because they have no model and no import.
- J-8: The status page treats "owner" as who owes every open question (see §4).

### Section I (unit handover)
- I-1. Refuse a future-dated transfer. Opening the buyer's Ownership makes it active at once, which would credit them with rent for the seller's days. The alternative, scheduling a deferred handover, is larger.
- I-2. A sale with no recorded seller (no active Ownership) is refused (`NO_RECORDED_SELLER`). Inventing the Company as seller is not done.
- I-3. The transfer date is a UTC day. The seller's Ownership ends on it, exclusive, and the buyer's starts on it: the shape `openOwnership` already writes, and the day rule of `ownersForPeriod`.
- I-4. The PM target CONTINUES an already-open RentalUnit (let while for sale) rather than closing and reopening it. The per-Owner record is the Mandate (ADR-025), not the role.
- I-5. The assoc target CONTINUES an existing membership. A Unit new to the Association needs the caller's full new quota schedule, which B's `changeMembership` validates. Section I invents no quota.
- I-6. The pm guard counts any open Invoice, utility-only ones included, as blocking. It errs toward refusing.
- I-7. ADR-012's per-role visibility is not applied to `GET /units/:unitId/history`. The route is ADMIN-only, as all of `/admin` is.
- I-8. The handover records `authorisedByPersonId` as null. Staff Users have no Person yet, as in step 7.
- I-9. `effectiveTo: null` is written explicitly on role and quota rows in my stubs of F's and B's code, so `effectiveTo: null` filters match them (see "wrong in the brief").
- I-10. (Orchestrator filter) A back-dated handover is refused until the ADR-046 M6-Q2 correction is built. That follows the ADR, so it is not a round 6 question.
- I-11. (Orchestrator filter) Joint buyers into PM are refused, because ADR-004 has joint ownership off in Phase 0 (they are allowed into an association). That follows the ADR.
- I-12. (Orchestrator) Role-event facts gain an opaque `scopeRef` (the associationId for ASSOC_UNIT) at integration, so the history names *which* Association with the Module switched off (ADR-012). This is the smaller fix, and it overrides I's 'leave it'.

### Section D (levy collections)
- D-1. **Gateway:** manual (cash, bank, mobile money) levy payments tonight. The gateway is the interface `recordGatewayLevyPayment(input & { gatewayReference })`, which nothing calls. **The gap:** `WaafiPayTransaction` requires a pm Invoice and Tenant, so a WaafiPay levy flow needs a module-neutral transaction link first (A5).
- D-2. **Tolerance:** levy money is integer minor units, so the M1 refusal and the C5 check compare exactly (`LEVY_TOLERANCE_MINOR = 0`). PM's 0.02 absorbs Float noise, and integer minor units have none.
- D-3. **Excess:** the excess is stored on `LevyPayment.overpaymentMinor`, not as an allocation row. `LevyAllocation.levyId` stays required, as in the contract.
- D-4. **No typed receipt numbers** for levy payments: the counter only.
- D-5. **One account:** a levy payment lands only in the association's own money Account (`Association.moneyAccountId`, else E's `bankAccountId`), and any other account is refused. This keeps E's three-way reconciliation whole.
- D-6. **Cancelling a gateway levy payment is refused**, as PM refuses it (refund instead).
- D-7. **A cancelled payment's allocations are kept** and stop counting. Later payments are not re-applied (see round 6 candidate 4).
- D-8. **Naming levies:** a request that names levies is refused if any named levy is fully paid. This is PM's "Cannot record payment on … fully paid invoice".
- D-9. **The gateway overpayment alarm reuses `WAAFI_OVERPAYMENT`**, with the same row shape. Its message says the excess is held as Owner Credit, not "on rent".
- D-10. **The reminder** is a manual trigger only (`POST …/arrears/send-reminders`): no cron, no dedupe, SMS only. Its template is a constant in the platform placeholder syntax, as PM's reminder SMS is.
- D-11. **The assoc switch** is F's, taken verbatim: `requireModule("assoc")` on every levy route (403 `MODULE_DISABLED`), and `isModuleEnabled("assoc", …)` in the reminder. `ENABLED_MODULES` unset means off. The levy router is mounted at `/associations/:associationId` with the gate on it, so with assoc off it also answers 403 for B's `/associations/:id/...` paths that reach it. B gates the same module, so the behaviour is the same.
- D-12. **Paths:** the routes are mounted at `/admin/associations/:associationId/...`, beside B's.
- D-13. **Journal source:** `LEVY_PAYMENT` is defined in assoc (`LEVY_JOURNAL_SOURCE`), not added to books' `JOURNAL_SOURCE`, because `JournalSourceType` accepts any string.

### Section H (title evidence chain, double-sale detection)
- H-1. Golden-master baseline is the orchestrator's `base-steps` and `t2-seed`; H stopped its own base run.
- H-2. One title chain per Unit (`@@unique unitId`); a second is refused (409).
- H-3. Links and evidence are append-only, with no edit or delete endpoints. A change to the plot's identification is allowed and recorded before and after in Unit History.
- H-4. The double-sale hold is written outside the caller's transaction (global client), so a rolled-back close still leaves it.
- H-5. A hold's identity is (deal, sha256 of sorted match keys), `@@unique`; a retry or a concurrent close reuses it.
- H-6. Counterparts are every other chain of the Company, read in one batched pass and compared in memory. No geo index (Phase 1, if a Company has thousands of chains).
- H-7. The G stub's `state` is a String; unknown states count as live.
- H-8. Holds are not numbered (no `SALES_*` counter kind); the hold id is the reference.
- H-9. No PDF: printable text plus the structured record (the API has no PDF route; templates are in sukaan-web).
- H-10. The module switch is F's `ENABLED_MODULES` gate, copied byte-identically.
- H-11. No AuditLog row: the hold (attributed and dated) and the Unit Events are the record.
- H-12. A new core Document service (`recordDocument`, `findCompanyDocument`); the existing inline Unit upload handlers are not repointed.
- H-13. National ID and passport number are compared as one set of identity numbers; values under 4 characters and placeholders (N/A, NONE, 0000…) are ignored.
- H-14. The Company's own Person (`isCompanySelf`) is excluded from the shared-owner check.
- H-15. A resolution note is at least 20 characters; its date is not in the future and not more than a day before the hold.
- H-16. UPHELD blocks that deal permanently; CLEARED clears exactly its match keys for that deal.
- H-17. Evidence counts toward the score only when backed by a stored, undeleted Document. A witness counts only with an identity number on their Person and a stored identity document.
- H-18. A hold blocks unless it is RESOLVED and CLEARED (fail closed on any missing field).
- H-19. (Orchestrator) H's candidates R6-H-1, -2, -5 and -10 are merged into one entry (R6-H-1, matching thresholds), and R6-H-7 and -9 into R6-H-5 (hold resolution).
- H-20. (Orchestrator filter) H's note that PM's bulk payment fails a row on the 20 s interactive-transaction timeout under load is a pre-existing defect, not a question. It belongs in `EXISTING-DEFECTS.md`. A, B and C hit the same timeout in golden-master runs.

### Section B (assoc role table, owners register)
- B-1. `PeriodApportionment` and `ownersForPeriod` live in core, not assoc, so step 8's Mandate (pm) uses the same enum and function.
- B-2. The period convention is pm's: both days inclusive, UTC day key, and an Ownership ending on a day belongs to the next Owner.
- B-3. A null `ownerShare` (not yet backfilled) counts as 10000, the value step 6 backfills.
- B-4. Overlapping Ownerships whose shares do not sum to 10000 are reported (`SHARES_NOT_WHOLE`), not resolved by pm's "latest wins".
- B-5. A quota is a whole number of basis points from 1 to 10000 (no zero quotas).
- B-6. Every membership or quota change writes a complete new schedule version. Old rows are closed once by `effectiveTo` and never otherwise edited.
- B-7. Changes only move forward. A same-day replacement is allowed and leaves a zero-length closed schedule in history.
- B-8. A Unit is in at most one Association at a time (F's core role rule, applied across Associations). If the Association has a Property, its Units must be on it.
- B-9. Effective dates are stored as the UTC midnight of the day given.
- B-10. The module gate is F's `requireModule("assoc")`. B deleted its own per-Company gate, so H's report of "two switches at integration" is out of date.
- B-11. No delete endpoint.
- B-12. (Orchestrator) B's candidates 1 and 2 are merged with C's R6-C-4 into R6-B-1 (what the period's first day decides).
- B-13. (Orchestrator filter) B's candidate 3, that the assoc switch is deployment-wide and not per Company, is not filed. F-9 already records it, nothing is deployed with assoc on, and step 12 swaps in the Entitlement inside `isModuleEnabled`, which already receives `companyId`.

### Section C (budget, levy run)
- C-1. One budget per association per period, created once, with no edit (a unique index).
- C-2. A zero-amount Levy is not created. A zero budget records a LevyRun with 0 Levies and posts nothing.
- C-3. The Levy number is `LVY-<year of periodStart>-<5 digits>`. PM uses the issue year; the period's year makes a re-run deterministic.
- C-4. Membership and quota are taken on the period's first day; a quota change mid-period applies from the next period (see R6-B-1).
- C-5. An Ownership with `ownerShare` unset counts as 10000. An Owner with no `personId` refuses the run, naming the Units.
- C-6. The due date is the Company's existing Invoice Due Day of the period's first month, through the lifted rule. No separate levy due day.
- C-7. Levy has no `status` field; paid or unpaid is D's, derived from allocations.
- C-8. The run issues each Levy in its own transaction and resumes from its stored plan. A single transaction ran past 20 s on the real mongod.
- C-9. `nextDocumentNumber`'s default format is the bare sequence; every real caller passes `format` and `isTaken` (A6).
- C-10. The assoc switch is F's `requireModule("assoc")`, as an identical copy; C's own env switch was dropped.
- C-11. The `bookRef` fields and their omit lines are stubs of E's A7 work. `postJournalEntry` gained an optional `bookRef`, written only when given.
- C-12. (Orchestrator) C's R6-C-3 (numbering per association) is a line on R6-D-3, not a new entry. C's R6-C-2 is merged with E's R6-E-2 and R6-E-3 into R6-C-2, and C's R6-C-5 with LEDGER-REVIEW-D's check I-3 into R6-C-3.
- C-13. (Orchestrator filter) C's R6-C-6, two stages (Units by quota, then Owners) rather than one, is not filed. A Participation Quota belongs to the Unit, so a Unit's levy not depending on who owns it is what the quota means, and the one-stage alternative differs by at most a cent per owner.

### Section A (round 5's build consequences)
- A-1. The R5-A2-2 survey already existed (`fd7d692`). It was extended (R5-A2-2's own count, and the over-total-with-rent-taken-twice count) instead of written a second time.
- A-2. `pdfkit` and `@types/pdfkit` stay after their only importer is deleted; removing them changes `package-lock.json` and is a separate change.
- A-3. The split report gains fields only (`group`, `excess`, `overWithinTotal`, `groupReason`). The array, its order and older fields are unchanged, so an old web build still works.
- A-4. The act-now group (`RENT_OVER_WITHIN_TOTAL`) holds any charge over within the total, a deposit chosen twice included, because the deciding property is "a re-split clears it". Round 5's name is kept.
- A-5. The A7 survey goes in cutover plan §2 beside the A3 and counter-floor surveys. The runbook names the three but does not copy their blocks.
- A-6. The runbook pre-flight sits before step 1 (the runbook has no step 0).
- A-7. Demo logins are switched off with `isActive: false` (reversible, no delete) through a 6-hour scoped database user. The live UI has no platform-level deactivate, and the company-level one needs the leaked demo password.
- A-8. The R5-P-6 evidence is a committed, skip-by-default mongo test on `spike/b8-a-p6`, not a one-off script.
- A-9. The web half of the split report is on its own sukaan-web branch from `main`.
- A-10. (Orchestrator filter) A's candidate 1, whether to land the branch-folder mapping (`d9ff804`, held), is not filed. The default (held) follows ADR-019/041's frozen 8, and the decided kernel split (R5-B-6) removes the port and makes platform → core legal, so the question dissolves there. Carried to the kernel split.
- A-11. (Orchestrator filter) Candidate 3, letting a re-split clear the mis-split part of an OVER_TOTAL Invoice, is not filed. R5-A2-1 (a) already decided the overpay rule stays; the amount is shown in red and counted before the release.
- A-12. (Orchestrator filter) Candidate 4, how `deploy.sh` gives `indexes-up` its `DATABASE_URL`, is not filed. It fails closed (exit 2 before `pm2 restart`), and it is flagged in cutover plan §7.1 for the release review, which owns it.

### Section E (owner statements, fund, three-way reconciliation)
- E-1. Association Ledger Accounts have no account code (`code: null`), like a Cash & Bank Ledger Account.
- E-2. `ensureAssociationAccounts` takes `moneyAccountId` and `associationName` as inputs, because books may not read Association. The assoc-side `associationAccounts(db, { companyId, associationId })` reads them; C and D call that.
- E-3. Posting dates for C and D: a levy on `Levy.periodStart`, a payment on `paidAt`, and credit applied to a later levy on that levy's `periodStart`. The reconciliation's document side uses the same dates.
- E-4. The reconciliation runs on demand (API, or per period across a Company). No cron job and no period-close gate, because no period close exists.
- E-5. The reconciliation alarm reuses `PostingFailure` and the `[BOOKS_POSTING_FAILED]` tag, under a new operation `ASSOC_RECONCILIATION_MISMATCH`.
- E-6. Statement and reconciliation periods are whole UTC days, not the business timezone.
- E-7. Assoc routes are mounted at `/admin/associations` behind a stub of F's `requireModule("assoc")`.
- E-8. The web branch is based on `origin/main`; no other web spike touches the same files.
- E-9. A7's escape clause: only the Company-level chokepoints are filtered, not all ~70 reads.
- E-10. (Orchestrator filter) E's R6-E-1, filtering the Company Book at the chokepoints only, is not filed. A7's escape clause allows it, Company totals go through `getLedgerTotals`, and LEDGER-REVIEW-D's integration check I-2 (Company TB, chart, journal list and Cash & Bank list byte-identical) tests it.
- E-11. (Orchestrator filter) R6-E-4, the bank side read from the books rather than a bank statement, is not filed. No bank-statement import exists to choose; it is a known limit, not a choice.
- E-12. (Orchestrator filter) R6-E-6, "a difference blocks the period close", is not filed. It follows ADR-045, and no period close exists yet. When one is built, it reads the latest `AssocReconciliation` and refuses unless MATCHED.

## Brief 9 (2026-11-07)

### Orchestrator
- O9-1. The A reviews ran before the contract was written. They review existing code, so they need no contract.
- O9-2. The contract was reviewed before any section branched (24 errors, all accepted as amendment 1).
- O9-3. The runbook fixes from A4 went to a docs-only fixer and were re-checked by the A4 reviewer (14/15 fixed). The orchestrator closed R-4 and N-1 by rewording them.
- O9-4. G was not started (R7-G-1, ADR-048).

### Section AC (private ACL)
- AC-1. A public `documentId` offered as evidence is refused (422 `DOCUMENT_NOT_PRIVATE`), not re-ACLed. Flipping a PM document's ACL would break its PM link, and wouldn't recall copies already handed out.
- AC-2. Title evidence stays in the Unit documents list, signed (ADR-014).
- AC-3. `Document.visibility` is a String field (`"PRIVATE"` or null), hidden from frozen responses. AC chose it over an enum or the key prefix.
- AC-4. Signed URLs expire after 300 s. If signing fails, the read gets null, never the raw URL. *(Filter: R7-AC-3, the expiry against usability, is a smaller safe option, not a question.)*
- AC-5. Private key layout `private/{context}/{owner}/{nanoid}{ext}`. No filename and no document type appear in the key, and the `original-name` and `document-type` metadata are dropped.
- AC-6. Deal papers are in scope. AC handed SA the interface; SA applies it in `deal.service.ts`.
- AC-7. The ACL-change script defaults to a dry run. `--apply --confirm-bucket`, `--rekey` and `--delete-old` are separate flags.
- AC-8. *(Filter)* R7-AC-5 (one signing point or per-site signing) is a design choice for the all-uploads work, recorded in the estimate. It is not a question.
- AC-9. *(Filter)* R7-AC-6 (platform staff seeing title-evidence rows): their URLs are dead now, so nothing leaks. Not a question.
- AC-10. *(Filter)* R7-AC-7 is round 2's Q5 (which data-protection law applies), already open and owned by the human. It is not duplicated here.
