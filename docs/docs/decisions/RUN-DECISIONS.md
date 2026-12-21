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
- AC-11. Every chain view is signed inside `loadTitleChainViews`, the double-sale bulk read included; a signing failure gives null and cannot block a close.
- AC-12. The public-document check sits in `TitleController` (AC's lines), not in `addTitleEvidence` (SA's), to avoid colliding with SA's A3 fixes; `recordDocument`'s `TITLE_*` guard is the second line. Integration may move it into `addTitleEvidence`.
- AC-13. One fixture line in SA's `TitleController.test.ts`: the Document attached as evidence is now created `PRIVATE`, because a public one is refused by design.
- AC-14. `src/lib/private-acl-plan.ts` is mapped platform with an explicit line; test files are not scanned by the checker.

### Section GU (guards, unmapped files, kernel proof)
- GU-1. `src/prisma/**` (seed, purge, backfill) joins the composition-root globs, decided before counting; nothing may import it.
- GU-2. The composition root may import any area's exported symbols, middleware included (`Manager.Routes.ts` -> `requireManagerScope`). R1 (never a hop), R2 (no re-export) and R3 (no Prisma delegate in `src/routes/**`) are what is enforced.
- GU-3. Tests are not checked files; a test importing a route table does not break R1.
- GU-4. The occupancy guard reads a same-file `const` select as if inline and fails anything it cannot read. One residual, a `where` fragment a function returns, is pinned by a test rather than closed.
- GU-5. The mapping of the 60 unmapped files is held: 37 entries against a threshold of 20 written before the count. The files are listed shrink-only, and an unmapped file now fails.
- GU-6. The branch folder stays held (`spike/b8-a-branch-map-held`).
- GU-7. The hop check is committed on the kernel proof (J-2, `spike/b9-gu-kernel`) and held on the guards branch.
- GU-8. J-3 (`db[model]`) applies to kernel files only; widened to every area it would surface one books entry.
- GU-9. Two old kernel tests had their inputs adjusted (assertions unchanged) to keep `AuditLog.userId`, now the one declared opaque reference in place of the blanket skip.
- GU-10. Other sections' `code-area-map.ts` lines go in their own blocks above GU's, which comes last.
- GU-11. (Orchestrator) Incident: a shared-scratchpad `gm.sh` sent one GU golden-master run to B1's mongod (27170) and dropped `gm_b9b1` once (13:01–13:07). The result was discarded and re-run on 27173; every section's scripts now sit in a per-section folder and refuse other ports. B1 was told to re-run anything from that window.
- GU-12. (Orchestrator) R7-GU-1 (the held mapping) and R7-GU-2 (the 21 hidden crossings) are one decision and are merged into R7-GU-1.

### Section B1 (handover money)
- B1-1. Joint buyers must give `parts`; bare basis points are refused (`SHARES_NOT_LARGEST_REMAINDER`). Taking basis points as their own parts would accept a record that contradicts itself. No inference.
- B1-2. Ties beyond the holder go by Person id, ascending. It arises only with two or more leftover points among four or more tied Owners.
- B1-3. `ownerShareParts` is recorded beside `residualShareHolder`, so the set is reproducible from the record.
- B1-4. Unposted pre-handover Invoices heal to the period's Owner; late pre-handover rent Payments and Owner Charges are refused (round 6's policy (7)).
- B1-5. The period's Owner is taken WHOLE_PERIOD (the Owner on the period's first business day): pm has no Mandate, so ADR-046 M6-Q3's default applies.
- B1-6. The disclosure reader also returns `subjectToTenancy`; without it `leaseEndsOn: null` cannot tell open-ended from no tenancy. A boolean, no identity.
- B1-7. The disclosure is recorded even when there is nothing to disclose (false/false/null), so the record proves the check ran.
- B1-8. One commit for the section (`e006b52`), then one per re-review pair (`3cd4643`, `00e9024`), each gated.
- B1-9. N3 refuses a WaafiPay initiation whenever the Invoice carries rent, even if only a utility share is unpaid; initiation does not know the allocation, and over-refusing is the smaller safe option.
- B1-10. N1: an unreadable `paymentMonth` is refused only on a Unit that has a handover; PM validation stays `z.string().min(1)`, so the golden master cannot move.
- B1-11. N2 (D2): the handover looked for is the first after the earlier of the Payment's period start and its paid day.
- B1-12. (Orchestrator) The handover mongo suite was 14/14 red at `9fad621` (a Deal fixture drift; mongo-gated files skip without `TIER2_INDEX_TEST_URL`), so I's D1–D6 had no running proof between integration and B1. Repaired as a fixture; integration must set the variable (AS found the same).
- B1-13. (Orchestrator) R7-B1-5 (the tenant portal still offers a pre-handover Invoice) is merged into R7-B1-1.
- B1-14. (Orchestrator filter) R7-B1-2, Person-id order for ties among four or more tied Owners, is not filed. It follows ADR-004 (one holder per set), differs by one basis point, and is recorded on every row (B1-2, B1-3).
- B1-15. (Orchestrator filter) R7-B1-3, supply usage charged to the live Owner at `usedAt` across a handover (`stock/supply-usage.service.ts:113-115`), is not filed as a question: round 6's policy (7) already answers it (refuse). It is a known money gap carried to integration; the fix is one call to `dayOwnerAcrossHandover(…, businessDay(input.usedAt))` and a refusal before `postOwnerLedgerEntry`.
- B1-16. (Orchestrator filter) R7-B1-4, the disclosure recorded at the handover rather than at the Deal close, is not filed. The handover is where the Ownership changes; SA's close can call the same pm reader through `Sales.Routes.ts` later, as R6-F-1 does.

### Section SA (sales: A3 defects, closing, deposit correction)
- SA-1. The deposit correction is a DealEvent kind (`DEPOSIT_CORRECTED`), not a new model; no schema change, so no `FROZEN_RESPONSE_OMIT` question.
- SA-2. H-3 replays the Unit History facts already written on each edit, rather than a new append-only table or refusing edits.
- SA-3. At closing the seller's link gets `relinquishedOn` only when it has none (set-once); a recorded date is never changed.
- SA-4. H-4: forfeiture runs the full double-sale check, not only "no open hold". Consequence: a deal with no title chain cannot be forfeited (R7-SA-7).
- SA-5. R6-H-5's "raised or owns" is read as the user who opened the deal, any user who moved it, and the user the hold was raised by, plus the buyer's and seller's Persons. Only CLEARED is restricted; UPHELD is open to anyone.
- SA-6. H-7: a name match needs two words after Somali normalisation and is overruled by different identity numbers; a name alone or a phone alone is "cannot be ruled out".
- SA-7. H-10: two genuinely different districts still veto a plot-number match (R6-H-1's "leave as built"); only the transliteration case (P9) was fixed.
- SA-8. H-11: within one Building, plot numbers are not compared either (flats share one); owners are, except the developer pair (owner 1 on both chains).
- SA-9. H-9: the rounding-error widening sits on top of the capped radius; the radius rule is untouched.
- SA-10. H-9: the country box is enforced only for a Company whose `country` is Somalia; other countries are unchecked.
- SA-11. H-12: a document used by more than one item of evidence backs none of them (order-independent, so the score is deterministic).
- SA-12. Layer 4: a service caller with no `scope` acts Company-wide; the controllers always pass one. Cross-Company stays a 404.
- SA-13. Layer 4's refusal type and AC's deal-paper interface are marked STUBs with the real signatures; integration deletes them and imports SW's and AC's. Then AC's one-line `"SALES_"` prefix goes in.
- SA-14. Two files zeroed by the 11:30 crash (`DealController.ts`, `Deal.Routes.ts`) were restored from git and the edits re-applied.
- SA-15. (Orchestrator) R7-SA-1 was filed before SA's report. SA's option, no hold when the shared owner's other link was itself recorded by a closed system sale, is added to it as (d).
- SA-16. (Orchestrator filter) R7-SA-2, the two-word name minimum, is not filed: it follows round 6's "a false match costs a phone call" and SA-6, and its hold volume is decided under R7-SA-1.
- SA-17. (Orchestrator filter) R7-SA-5, the district veto, is not filed: R6-H-1 said "leave as built", and A3's "never veto" would hold every same-numbered plot across a city.
- SA-18. (Orchestrator filter) R7-SA-6, the Somalia country box, is not filed: no Company holds land outside its country in Phase 0, other countries are unchecked, and it is one constant if wrong.

### Section SW (per-Company module switch)
- SW-1. Step 12's Entitlement store is built early, on this spike. PM is neither gated nor backfilled: `pm` is in the catalogue with `switched: false`, and `setEntitlement` refuses it.
- SW-2. Brief 8's `ENABLED_MODULES` stays as layer 0 (has the deployment released the Module at all). Unset keeps every new Module off; it answers with layer 1's code.
- SW-3. ADR-043's "override" is an Entitlement with `source: manual_override`, not a separate field.
- SW-4. With no `UserModuleAccess` row, the Company's ADMIN users may enter a Module and every other user may not; a row decides either way. Grants go to ADMIN and MANAGER logins only.
- SW-5. The Company admin's module-access API is ungated, so it answers while a Module is off.
- SW-6. "Reaches no data" extends to traces in platform records and books-by-id when Current Use is none; they show again in read_only. The Module is listed locked, not hidden (see R7-SW-2).
- SW-7. A read is GET, HEAD or OPTIONS; everything else is a write.
- SW-8. Layer 3 reuses `authorize()`'s `INSUFFICIENT_PERMISSIONS`, still distinct from the other layers' codes.
- SW-9. `SmsMessage.relatedEntityType` is added at the end of the model, hidden in `FROZEN_RESPONSE_OMIT`.
- SW-10. The characterisation mocks `child_process.execSync` (the WhatsApp Web connect path's PowerShell spawn outran the 20 s timeout under load); the proof's two static scans get 120 s.
- SW-11. One `code-area-map.ts` line, `src/test-support/express-routes.ts -> platform`, for the record.
- SW-12. One code commit (`a6b5f86`) for the feature, gated once.
- SW-13. (Orchestrator) SW's lettered candidates: (a) is filed as R7-SW-2; (b) to (f) are filtered below. The check-without-merge against GU answers 106, not 102, because SW adds four architecture tests.
- SW-14. (Orchestrator filter) R7-SW-b, layer 0 above the store, is SW-2 and Brief 8's F-9: visible only to the operator, and removable once the PM backfill exists (cf. B-13).
- SW-15. (Orchestrator filter) R7-SW-c, the arrears reminder job checking the deployment and not the Company's Entitlement (`levy-arrears.service.ts:126`), is an integration item, not a question: the one-line move to `isModuleUsable("assoc", companyId, "write")` in AS's file is made at integration, so no suspended Company's owners get reminders.
- SW-16. (Orchestrator filter) R7-SW-d, who writes `trial`, `past_due`, `suspended` and `archived`, and whether `past_due`'s warning surfaces, is billing's when it lands. Phase 0 writes only `active` and `read_only` (SW-1).
- SW-17. (Orchestrator filter) R7-SW-e, PM's by-id books screens answering 404 rather than a module refusal for a switched-off Module's rows, follows Plan p.27 (the record simply does not appear).
- SW-18. (Orchestrator filter) R7-SW-f, the Cash & Bank list residual, is closed by AS's R6-E-1 (`listAccounts` filtered on `COMPANY_BOOK`) at integration, where SW's tripwire test inverts.

### Section AS (association money)
- AS-1. An exclusion's reason is at least 10 characters (sales' hold note asks 20). A reason, not an essay.
- AS-2. The excluded amount is levied on nobody and posted nowhere, shown on the run's record; spreading it over the other owners bills them for a flat they do not own (R7-AS-1).
- AS-3. `IN_PROGRESS` answers HTTP 202 ("being issued by another request; nothing was changed"); 200 "already issued" was C-9's defect.
- AS-4. The Books Start Date refusal is not on the preview (a frozen PM response, ADR-018); it names the count and date when the change is attempted.
- AS-5. E-6: the replacement's posting is dated no earlier than the reversal (`max(paidAt, cancelledAt)`), rather than the reversal re-dated into the past, which would move every closed balance between. The receipt keeps `paidAt`.
- AS-6. The CASH tie sums `AccountTransaction` rows, not `Account.balance` (a float updated in place).
- AS-7. A mismatch resolution needs a later MATCHED run; resolving by assertion alone would be the silent clear E-10 forbids.
- AS-8. `utc-period.ts` wraps PM's period helpers rather than re-implementing them.
- AS-9. `findAssociationAccounts` is new beside `ensureAssociationAccounts`: a control reads, a posting ensures.
- AS-10. The record-scope refusal is a marked stub of SW's (`RECORD_SCOPE_STUB`, 404 `RECORD_OUT_OF_SCOPE`, 404 so nothing is revealed); integration replaces it.
- AS-11. C's deleted stub's two tests were rewritten on core, with a third for what the stub never saw.
- AS-12. Web: vitest added as a dev dependency, scoped to `lib/**` and `components/**`; the lockfile was re-sorted by npm 11.2.0.
- AS-13. C-6's fund rule is all-or-none per association entry (a pre-brief-9 payment's reversal carries none and must still post); the two production writers always stamp it.
- AS-14. The fund ref is `assoc:<associationId>:fund`, an opaque string like `bookRef`; the Fund is a dimension, not an account.
- AS-15. (Orchestrator) C's `period-apportionment.ts` stub is deleted and the run uses core `ownersForPeriod`. Eleven of fourteen probe cases differ, each difference being the C-2 defect; "identical" is not claimed (contract amendment 1).
- AS-16. (Orchestrator filter) R7-AS-2, a later Books Start Date move refused while association entries predate it, is not filed: no association entries exist outside harnesses (R6-0d), the refusal names count and date, and R6-C-3 owns the per-association start date in step 8.
- AS-17. (Orchestrator filter) R7-AS-3, a correction's replacement booked at `max(paidAt, cancelledAt)` while its receipt says `paidAt`, is not filed: it is A2 E-6's fix (AS-5), the receipt keeps the owner's date, and the statement labels the line.
- AS-18. (Orchestrator filter) R7-AS-7, which roles may record an exclusion, resolve a mismatch or cancel a payment, is not filed: every assoc route is ADMIN-only today (SW-4), so the answer is Company admins until layer 3 is split by role.
- AS-19. (Orchestrator filter) R7-AS-8, `fundRef` not yet required on every association line, is not filed: no association lines exist outside harnesses, so the order is backfill (AS's one-shot script, unrun) then require, with the `FUND_DIMENSION` check added at that point. Carried to integration or the next brief.

### Item Z ticket 06, question 5's answer (2026-11-21)

- Z6-1. The owner-password rule reads BOTH the role the login has and the role the request assigns.
  Reading only one leaves a one-call exception (`{ role: ADMIN, password }` on an owner, or
  `{ role: PROPERTY_OWNER, password }` on a tenant), and a rule with an exception nobody can state is
  not a rule.
- Z6-2. The guard sits in the handler, not on the `/admin` route, because `CompanyUsers.Routes` is
  mounted under `/admin` and `/manager` and the handler is the only thing both share.
- Z6-3. 403 with a `code`, following `MANAGER_ADMIN_ROLE_FORBIDDEN` in the same file, and the message
  names the invitation. Smaller than a new refusal vocabulary, and a refusal that does not say what to
  do instead reads as a broken screen.
- Z6-4. A refused attempt writes `action: "REFUSED"` to the audit log as well as a log line, and the
  audit write is best-effort: `createAuditLog` rethrows, so an awaited failure would answer the caller
  500 instead of 403. The record must never replace the refusal.
- Z6-5. Not extended to HRM (`PUT /admin/hrm/staff/:employeeId`) or to the four creation paths. Both
  remove a working capability, so both went to the owner (questions 6 and 7) rather than being taken
  as the smaller option. Neither is reachable for an owner created by the owners sheet.
- Z6-6. No plant for the guard's position in the handler: a plant is one substitution and a move is
  two places. Proved by hand instead - moved back below the e-mail check, the case failed 400, file
  restored byte-identical - and that is recorded in the plant runner rather than left implicit.

### U, and the four points before the item (2026-11-21)

- U-1. A whole-suite run is made with `--reporter=default --reporter=json`, both. The JSON reporter
  alone prints nothing but "JSON report written", so an unhandled error is invisible; the default
  reporter prints the `Unhandled Errors` block and counts it. The verdict still comes from the JSON
  plus the exit code - no verdict is read from human output - but a disagreement now arrives named.
  A procedure note, not a tooling change: any gate script written now would rest on a decision the
  owner has not made (TO-OWNER section 4).
- U-2. The remedy is NOT taken unilaterally. Sharding is recommended, patching vitest's hardcoded
  60s RPC timeout is possible, and ruling that an internal RPC timeout is infrastructure rather than
  a failure would change what ruling 7 means - so all three went to the owner. What WAS done without
  asking is the measurement, because a decision with no cost attached is not ready to be decided.
- U-3. `scripts/status/generate.mjs` gained a section read from FROM-OWNER.md listing each message
  and its rulings with the date, and deliberately does NOT try to match a ruling to a question id.
  The ids share no vocabulary, and a wrong "answered" hides a real open decision - worse than the
  fault being fixed. Smaller than building an id map nobody asked for.
- U-4. `STATUS-2026-11-19.pdf` is kept, with a note beside it, rather than deleted. It is the record
  of what was actually sent to the owner; git holds it either way, and deleting a document he has
  read is not reversible from his side.
- U-5. The finished 18 Nov 15:25 edition moved from QUEUE.md to QUEUE-ARCHIVE.md, and the 20-21 Nov
  cycles from TO-OWNER.md to TO-OWNER-ARCHIVE.md. Condensed and archived, never deleted, under the
  06:40 ~25KB resume rule. The loop's `queue-has-next.ps1` was re-run and its four-case self-test
  re-proved afterwards, because moving text past a declared boundary is exactly how that boundary
  gets broken silently.

## 21 November 2026 - item U: the gate shards (the owner's two rulings)

**U-6. The gate shards.** He ruled "shard it" - option (b) of the four put to him. Built as
`scripts/suite-shards.js`: shards run one at a time, each with `--reporter=default` AND
`--reporter=json`, and **his two-way rule applied per shard**. Nothing patched, no verdict relaxed.
Option (c), patching vitest's hardcoded 60s RPC timeout, and option (d), ruling an internal RPC
timeout to be infrastructure, were not taken - they change what a green gate MEANS and ruling 7
exists to stop that.

**U-7. The partition is the gate's own, not vitest's `--shard`.** Decided AFTER the measurement, not
before it: `--shard=i/n` balances by file COUNT, and the fault is COST in one file. Four shards left
shard 3 red; eight shards left shard 5 red; both were the shard holding
`src/architecture/detached-promises.test.ts`. The fault followed the file across two partitions, so
the gate asks vitest for the file list and partitions it itself.

**U-8. `detached-promises.test.ts` gets a run to itself** - his second ruling, "give detached-promises
its own shard". It re-scans all 705 source files once per case, ten cases: 108.1s of its shard's 148s
while every other shard totalled about 30s. **Isolated, its own assertion time falls to 41s** - the
contention was inflating it 2.6 times, so the file was both the cause and a victim of the starvation.
`OWN_SHARD` is a declared list, a file earns a place on it by measurement, and the gate prints the
slowest file in every shard so the evidence for the next entry is produced without anyone looking.

**U-9. A coverage check is part of the gate, not an extra.** A sharded gate can go green by RUNNING
LESS - the same bug as the golden-master test that matched no glob. The gate requires the files the
shards report having run to equal vitest's own list exactly: nothing missing, nothing twice, nothing
foreign. Now that the partition is the gate's own work, this check is what proves the partition, and
it is proved by a plant in the gate itself.

**U-10. The proving hatch can never produce a pass.** `--only=<text>` narrows the suite so the proof
costs seconds instead of eight minutes, and the gate forces `pass: false` whenever it is used. A
hatch that narrows the suite can only make this gate stricter, never kinder.

**U-11. `npm test` now runs the sharded gate.** Leaving it on the plain `vitest run` would have left
the default path exiting 1 while reporting everything green - the lie reachable by default. The
single un-sharded run is kept as `npm run test:one-run`.

**U-12. `fail()` no longer clobbers the detailed verdict.** Found by the gate's own first proof run:
the thin `{ pass, reason }` object was landing on top of the full report, so the machine-readable
channel went vaguer exactly when it failed.

**U-13. My second explanation of U is refuted, and recorded struck rather than deleted.** The finding
said the suspicion had moved from "how many workers" to "how long one run lasts". Wrong: shard 5 of 8
failed in **65 seconds** while seven shards of the same size and duration were clean. Two of my
explanations of U have now been overturned by measurement - the parallelism remedy, and run length.

## 21 November 2026 - what the order's third step turned out to be

**L-1. Nothing was landed, and the reason is not the gate.** The gate is green. B, R and O/P's API
half are **~2,500 lines of uncommitted working-tree changes** in `C:/dev/sukaan-wt/b15-int` on
`spike/b19-int` - 39 files modified, 13 new - and the green gate ran on `spike/b23-excel`, which
contains none of them. A gate clears the tree it ran on. Full account in
`docs/findings/B-R-and-OP-are-uncommitted-and-the-gate-never-saw-them.md`.

**L-2. A correction to my own reporting.** TO-OWNER has said for days that the spike is "259 commits
ahead of `phase-0/boundaries` @ `fcf7f55`". That was measured against a **stale local ref** sitting
245 commits behind `origin/phase-0/boundaries`. Measured against the real landing target the spike is
**15 commits ahead**, and fast-forwardable. The web figure had the same fault: 87, not 115.

**L-3. The uncommitted work was not touched.** No commit, no stash, no move, no push. `git status`,
`git diff --stat` and three file headers, nothing else. Committing another worktree's work under my
name and landing it on a shared branch is not a mechanical step, and it was not what was authorised.

## 21 November 2026 - his answer to decision 1, and what the commits turned out to be

**L-4. His word: option (a), "commit it in three commits and run the gate there".** Taken as given.
The uncommitted work in `C:/dev/sukaan-wt/b15-int` is now committed on `spike/b19-int`, which is also
pushed to `origin` for the first time - 16 commits of work that until today existed on one machine only.

**L-5. It is FIVE commits, not three, because the tree held four items' work plus a formatter run.**
`9549a89` prisma format (no item), `4087f9d` B, `8190022` R, `84ccf20` O/P, `19124bb` C's leftover.
C's tail was in there: the schema comment on `tookRemainder` still carried the wording his 20:15
ruling overturned, left stale by C's own commit `dd207bb`. Giving it its own commit was the only
alternative to mislabelling it, and the three he named are the three middle commits, in his order.

**L-6. The formatter churn belongs to no item and is committed alone.** 148 lines realigned into 154
across models no item here touches. `git diff -w` over that commit leaves exactly six blank lines,
which is how the claim was checked. Attaching it to an item would have multiplied that item's diff.

**L-7. The split of the two multi-item files is proved, not asserted.** `prisma/schema.prisma` held B,
R and C at once; the route fixture held R and O/P. Each cumulative state was rebuilt from a fixed base
plus a chosen subset of hunks and the last state required to equal the working file byte for byte.
Then every one of the 52 files in `HEAD` was checked identical to what was found, the commits checked
to touch exactly those 52, and the worktree checked clean.

**L-8. My first attempt at the split was silently wrong, and the verification is what caught it.**
Hunks were classified by their index in `git diff`, which is taken against `HEAD` - so the first
commit shifted every later index and **B's commit swallowed R's and C's schema changes**. The final
tree was correct and the worktree clean, so nothing looked wrong; only the attribution was broken.
Reset and redone against a fixed base, with the states precomputed to disk so no later step re-parses
a diff.

**L-9. `git status` is not an authority on whether a file matches HEAD.** The O/P fixture hunk swaps
`#000000` for `#2563eb` - the same length - so the file size never moved and a fast write left the
mtime inside the tick the index had recorded. `git add` staged nothing and `git status` reported clean
while `git hash-object` and `git rev-parse HEAD:<file>` plainly differed. **`git update-index
--really-refresh` did not fix it**; moving the mtime did. Same family as the gate that could not
answer: a tool reporting from a cache instead of from the content.

**L-10. Two alarms of my own that measurement cleared.** (1) The `-U0` diff appeared to DELETE
`@@unique([companyId, buildingId, openSlot])` from all three attachment models - a dropped uniqueness
guarantee. It did not: the base has four such constraints, the result has five, every original one
surviving and `PmBuildingOwner` adding its own; the lines were relocated past a comment insertion.
(2) My byte-for-byte check flagged four files as differing between `HEAD` and the worktree. They do
not differ - `core.autocrlf=true` stores LF whoever commits and those four working copies are CRLF,
the sizes differing by exactly the line count. The comparison was wrong, not the commits.

**L-11. The gate had to be put on the branch before it could run there.** `spike/b19-int` carried no
gate: its `npm test` was still the plain `vitest run` that item U made unanswerable. `ae2ad5a` was
cherry-picked as `fd21032` - tooling only, four files, no `src/`. **The 99 sheet-engine plants cannot
run on this branch at all**, because the sheet engine does not exist here; that gate is item Z's.

**L-12. The gate is green on the tree that holds the three items, and proved able to fail on it.**
tsc 0; the sharded suite `pass: true` with 308/308 files, 3262 tests and all five shards agreeing in
both channels; business-day 0 in both zones; and the both-ways proof caught 3 of 3 plants here,
U's signature included, with every victim restored byte-identically.

**L-13. The green does not cover the mongo suites, and that is said rather than glossed.**
`TIER2_INDEX_TEST_URL` is unset and this worktree has no `.env`, so all 30 `*.mongo.test.ts` files
skip - four of them files in these very commits, including the suites written to prove B's redaction
and R's single-writer behaviour against a real mongod.

**L-14. NOTHING LANDED ON `phase-0/boundaries`, and it is a decision rather than a refusal.** The
target is untouched at `f596ce6`. `spike/b19-int` is **16 commits** ahead of it and only three are the
items ordered; the other thirteen include items **C** and **H** and eight more commits that predate
this work and were never part of this order. Pushing the branch would land all sixteen under a verdict
that cleared a different question, and a push to the shared landing branch cannot be undone.

**L-15. B's third answer is not in this repository.** The queue's answer 2 - *"This is an offer, not a
reservation; the unit may be taken until your deposit is recorded"* - appears nowhere in the API. The
SMS body carries a sentence of its own, *"This link reserves nothing until the deposit is paid"*: the
same promise in different words, not his wording. The line was always the web's, and the web half is
not in this tree.

**L-16. O/P's deletion landed without W, and no guard refused it.** `ThemeColors.Controller.ts` is
deleted in `84ccf20`. It was dead - nothing imported it, which was checked - and
`company-theme-audit.test.ts` now asserts the file does not exist, so it cannot come back quietly. No
guard stopped the commit because there is no git hook or repo-level guard in this environment; W's
ruling concerns the guard that refuses an **agent's** deletion of a pinned file, and this deletion was
already in the tree when I found it. W remains authorised and unbuilt.

**L-17. THE WHOLE BRANCH LANDED, on his word and on nothing else.** *"land the whole branch"* answered
L-14's decision with option (a). `spike/b19-int` was fast-forwarded onto `origin/phase-0/boundaries`:
`f596ce6..fd21032`, **16 commits, 88 files, 10,015 insertions, 630 deletions**, no force and no merge
commit. Before pushing: the fetch was fresh, the target was confirmed a direct ancestor, the worktree
was clean, and all sixteen commit messages were checked to carry his name alone with zero attribution
lines. After pushing, the remote was asked directly with `git ls-remote` rather than trusted from a
cached ref.

**The verdict transfers because the tree is the same object.** `origin/phase-0/boundaries^{tree}` and
`fd21032^{tree}` are both `871be50e`. The gate was therefore **not** re-run on the target: re-running
it would have tested the same tree a second time and proved nothing the hash does not already say.
This is the one case where not re-running a gate is the stronger claim, and the reason is written down
so it is not mistaken for a shortcut.

**What landed on his word rather than on a condition of its own: items C and H.** He did not name them
in ruling 1; he named the branch. The costs were set out before the push (TO-OWNER 21 Nov, decision 1
option (a)) and he chose it, so this is recorded as his decision and not as an assumption of mine.

**L-18. The landing diverged `spike/b23-excel`, which is item Z's branch.** It was 15 ahead of
`f596ce6` and fast-forwardable; it is now **16 ahead and 16 behind**, because the gate reached the
target as `fd21032` (a cherry-pick) rather than as its own `ae2ad5a`. Measured by patch-id,
`git cherry` recognises exactly **one** of its commits as already applied - the gate - and calls the
other **fifteen genuinely new**, so a rebase onto the new target should drop the duplicate and keep Z's
work. It was **not** rebased: that branch is pushed, somebody may be tracking it, and rebasing a shared
ref is not a tidy-up. Cost of the rebase: not measured; `prisma/schema.prisma` is touched on both sides.

**L-19. The local `phase-0/boundaries` ref is now 261 commits behind origin, up from 245.** Still
`fcf7f55`, still with a dirty worktree in `C:/dev/sukaan-wt/b11-s4`. The landing made the staleness
worse, not better, and it is still not safe to reset.

**L-20. THE LANDED WORK WAS RUN, not just gated, and all three items answered live.** API from
`b15-int` at `fd21032` (the landed commit) on `127.0.0.1:5055` against the local mongod, web from
`b13-land-web` on `127.0.0.1:3000`. Logged in as the seeded company administrator of Hamar Homes.

- **R** refused in three different ways before it allowed anything: `MODULE_DISABLED` with pm off,
  then `OWNER_REQUIRED` carrying his own sentence, then `OWNER_AMBIGUOUS` for a person and "this
  company owns it" at once, then `UNIT_LET_OUTSIDE_PROPERTY_MANAGEMENT` naming all twelve let units.
  Attached with "this company owns it": one attachment, `ownerOrigin: RECORDED`, one owner row.
  Changed the owner from 1 July: the old row closed on that day, a new one opened on it, and the
  closed row's `openSlot` holds its own id while the open one holds `OPEN` - which is how the unique
  index makes two open periods impossible rather than merely unlikely.
- **O/P** holds its boundary live. With `#fffde0` (near-white) stored as the company's `primaryColor`
  by a direct write - item V, the API still does not measure contrast - and no explicit document
  colour on record, `effective.brandColor` came back `#2563eb`, the safe default. Before `84ccf20`
  that same read returned `company.primaryColor`, so the AMOUNT DUE line would have printed
  near-white on white paper.
- **B** keeps a marker, proved by comparing the two sides. The provider was handed
  `.../reservation-link/315bc56b...18e3`; `SmsMessage.body` and its `OutboundMessage` mirror both
  hold `.../reservation-link/[one-time link, not kept in this log]`, and the link row stores only
  `tokenHash`. Nothing left this machine: the provider was a local stub on `127.0.0.1:9099` written
  for the run, because the real path posts to Hormuud and the recipient number is a real shape.
- **B's answer 2 renders from the uncommitted web half**, and the page is client-rendered, so this was
  checked in two pieces rather than claimed from one: the sentence is at line 148 of
  `app/reservation-link/[token]/page.tsx` (a working-tree change, not a commit), and the public
  endpoint it calls answers unauthenticated with the unit, the terms and `Africa/Mogadishu` local
  expiry, while a tampered token gets `RESERVATION_LINK_NOT_VALID`.

**L-21. A CORRECTION: `b15-int` DOES have a `.env`, and a mongod is already running here.** TO-OWNER
said "no `TIER2_INDEX_TEST_URL`, no `.env`". The first half was right and the second was wrong: the
file exists, is gitignored, and simply has no `TIER2_INDEX_TEST_URL` line. A mongod is listening on
`127.0.0.1:27017` as replica set `rs0`, primary - which is exactly what the 30 skipped suites need.
**Decision 2 is therefore one line and one gate run, not a setup**, and it was reported dearer than
it is. Corrected in TO-OWNER.

**L-22. I damaged test data with one careless write and repaired it.** Hunting for where the document
colours were stored, an `updateMany({}, {$set: {pdfBrandColor: null, pdfAccentColor: null}})` over
every collection matching `/pdf|setting/i` added those two fields to **42 documents in four
collections that do not declare them** - `UnitFeeSettings` (39), `CompanySettings`, `BooksSettings`,
`PlatformIntegrationSettings`. Checked against the schema: only `CompanyPdfSettings` and
`UtilityCompanyPdfSettings` declare the fields and both are empty, so the write created foreign nulls
and destroyed no value. `$unset` removed all 42 and a sweep of every other collection confirms none
remain. **The lesson is the shape of the command, not the outcome: a `{}` filter with a regex-chosen
collection list is a write whose blast radius is not known until after it lands.**

**L-23. THE WEB HALF IS COMMITTED, ON HIS WORD, AND IT IS SPLIT BY ITEM.** Decision 3 answered
"commit the web half too". Three commits on `spike/b21-ui`, all author-only, zero attribution lines:

- **`1e388c7` R's web half** - 8 files, 506 +, 8 −: the required owner field, `OWNER_ON_FORM` (the one
  map that decides rendered/refused/sent together), "This company owns it", and the association and
  Real Estate entry doors.
- **`16388bb` B's web half** - 1 file, 6 +, 5 −: answer 2 in the paragraph the previous author had
  marked "LEFT EMPTY ON PURPOSE" pending his ruling.
- **`94cbed3` mine, kept separate on purpose** - two comments corrected (below).

**The split needed no hunk surgery, and that is a fact rather than luck:** B and R are file-disjoint
here, unlike the API side where two files carried hunks from more than one item. Whole files were
staged, so the error that bit the API split - hunks numbered against `HEAD`, so the first commit
shifts every later number - could not occur. Verified anyway: a manifest of all 13 entries' blob
hashes taken before the first commit, compared against `HEAD` after the last. Eleven match byte for
byte; the two that differ are exactly the two files `94cbed3` touches, and at `1e388c7` - before that
commit - both still carried their inherited blobs `d3d379a9` and `1eac775c`. **So the inherited work
entered history unaltered and my own change is isolated in its own commit.**

**L-24. FOUR OF THE "13 UNCOMMITTED ENTRIES" WERE NOT CHANGES AT ALL.** `git status` listed eight
modified files; `git diff` listed four. The other four - `PersonSelect.tsx`, `businesses-parts.tsx`,
`businesses-types.ts`, `buildings/new/page.tsx` - are **byte-identical to `HEAD`** once `core.autocrlf`
normalisation is applied, and `git hash-object` on each returns exactly the `HEAD` blob. They are
line-ending noise held open by stale stat info. The real work was **9 files, not 13**, and TO-OWNER had
been counting the noise. **This is the same family as the entry already recorded** - `git status` is
not an authority on whether a file matches `HEAD` - but the opposite direction: there it reported
clean while the bytes differed, here it reports modified while they do not.

**L-25. TWO COMMENTS DESCRIBED A THIRD DOOR THAT DOES NOT EXIST, and I corrected them rather than
committing them as written.** `BuildingFormWizard.tsx` and `BusinessesStep.tsx` both named three
entry points: the association's page, Real Estate's, and `?for=pm|assoc|sales on this page`. The
first two are built. The third is built nowhere - `buildings/new/page.tsx` renders the wizard with no
door, and a search for `searchParams` across the buildings folder returns the two comments and no
code. Fixed in `94cbed3`, **a separate commit after the two item commits**, so that what was inherited
is in the history exactly as its author wrote it and the change of mine is attributable. Proved
comment-only by filtering the diff to lines that are neither comments nor blank: empty.

**L-26. THE NEW WEB TEST WAS PROVED BOTH WAYS BEFORE IT WAS COMMITTED.** `lib/building-owner.test.ts`,
7 cases, green. Green alone shows nothing, so: with `ownerGiven` forced to `true` (the field stops
being required) the suite goes red; with `OWNER_ON_FORM.assoc` flipped on (the door starts sending a
key its API refuses by design) it goes red. Both restored, and the file's blob is `c8b21ca` before and
after. It is in `lib/` because that is what `vitest.config.ts` includes - `lib/**` and `components/**`
only - so a test written anywhere else in this repo would not have run at all.

**L-27. THE WEB GATES, AND ONE THAT CANNOT ANSWER.** The guard (`harness/diff-guard.mjs`, baseline
`origin/phase-0/screens` @ `980bfa1`) says **`diff-guard: OK`**, exit 0, colour-layer self-test 30/30,
0 refused. The suite is **125/125, 46/46 suites, `success: true` and exit 0 - both channels agreeing**.

**But `npx tsc --noEmit` exits 2 on a clean tree, and the allowlist says that hole is closed when it
is not.** Next 16.2.1 regenerates the gitignored `next-env.d.ts` containing
`import "./.next/dev/types/routes.d.ts";`, and that generated file uses syntax tsc 5.9.3 cannot parse -
hundreds of TS1005. The declared remedy in `harness/allowlist.json` is `tsconfig.json`'s
`exclude: [".next"]`, with the reason *"any dev server could break the gate"*. **`exclude` only filters
`include` globs; it cannot keep out a file that is imported**, and `tsc --explainFiles` says in as many
words: *"Imported via "./.next/dev/types/routes.d.ts" from file 'next-env.d.ts'"*. So any `next dev`
run still breaks the web typecheck, and the entry asserting otherwise is the dangerous part. Measured
honestly: **0 errors in source** when the generated path is filtered out, and that filtering is mine,
not the gate's. **Another member of the family he named: a gate that cannot answer.** Found, not fixed -
the remedy touches a file the guard holds under a declared reason that would have to change with it.

**L-28. "LANDED" IS ALREADY TRUE FOR THE WEB, BUT NOTHING IS BACKED UP.** By this project's own rule
web work lands by staying on its work branch - `origin/phase-0/screens` is the guard's fixed point and
must never be pushed to - so these three commits *are* the landing and **B is no longer half-landed**.
What is new and worth his word: **`spike/b21-ui` has no upstream and does not exist on `origin` at
all.** 90 commits of web work, including today's three, exist only on this machine. The API side was
pushed; this is not, and I did not create a remote branch on my own judgement.

---

# 23 November 2026 — the week's list, worked

**L-29. THE WEB BRANCH IS PUBLISHED (his decision 3, "push it, today, before anything else").**
`spike/b21-ui` had no upstream and did not exist on `origin` at all. Pushed as a new remote branch;
confirmed by asking the remote with `git ls-remote`, not a cached ref. **`origin/phase-0/screens` is
still `980bfa1`, byte for byte** — checked before and after, because the guard's whole value is that
its fixed point does not move. Ninety commits of web work stopped living on one disk. Later the same
day, S and W went up on top (`5618306`, `56b6567`), each verified against the remote tip.

**L-30. "A SUITE THAT SKIPS IS NOT A SUITE THAT PASSED" — and what it found is worth more than the
rule.** His decision 2. Measured before changing anything, on one skipped file:

```
success: true | total 3 | passed 0 | pending 3 | failed 0 | file status: "passed"
```

**Both channels of the two-way rule said green about a file that tested nothing.** The reporter has no
word for "ran none of its tests": it writes `passed` on the file and files the tests under
`numPendingTests`, which no rule read. So the gate now counts, per FILE, how many assertions actually
ran; a file that ran none is a fault, named. Per file and not per shard, because a shard total cannot
say which file was hollow and the refusal has to name it. `--no-mongo` is the only way past, and a
declared run cannot be mistaken for a full one — `noMongo` and `wholeSuiteTested` go in the verdict,
every excused file is listed, and the pass line says in words that it was not the whole suite. The
declaration is not a hatch: a hollow NON-mongo file is refused whatever is declared, and a plant
proves it.

**THE GATE'S FIRST MESSAGE BLAMED THE WRONG VARIABLE.** It said "TIER2_INDEX_TEST_URL is set but did
not match 127.0.0.1" — true of 26 of the 30 mongo suites and false of four: the three `assoc` ones
read `ASSOC_MONGO_TEST_URL` (and want a URL carrying a `<name>_test?` database) and `double-sale`
reads `TITLE_TEST_URL`. **A gate that guesses a cause is worse than one that reports only what it
measured, because the guess is what gets acted on.** It points at the file's own header now.

**AND IT STOPPED ITS OWN PROOF, correctly.** `prove-suite-shards.js` runs `--only=src/lib`, which
contains a mongo suite, so its BASELINE became unclean the instant the rule existed — and it refused
to judge four plants against a baseline that already had a fault in it. The proof declares
`--no-mongo` now, with the reason written beside it: setting a database URL there instead would make
the gate's own proof need a database to answer.

**L-31. FOUR DEFECTS IN SUITES THAT HAD NEVER ONCE RUN, and one of them was R's, landed yesterday.**
With all three URLs set against one dedicated mongod (`127.0.0.1:27144`, replica set `rs0`, its own
dbpath, nothing else sharing it), every one of the 30 mongo suites ran — **193 real tests that had
never executed** — and they were not green.

- **The seller was stored with a STRING `companyId`.** `Person.companyId` is `String @db.ObjectId`:
  Prisma queries it as an ObjectId while the fixture writes through the RAW driver, which stores
  exactly what it is handed — and it was handed the hex string, where every neighbouring insert in the
  same block used the ObjectId. So `livePerson` matched nothing and **every sales tick died on
  OWNER_NOT_FOUND**. The fixture's own comment says the seller became "required with the tick since
  the owner's ruling of 18 November 2026", so **this broke the day R was built and nothing saw it.**
  In the concurrent file it wore the most misleading face available: both ticks lost, so the round
  reported `won: 0`, which reads exactly like a locking bug and was nothing of the kind.
- **A test named after an index never reached the index.** "The index is the last word" built its row
  by spreading `base`, the SERVICE's argument object, which carries `actor` — not a column. Prisma
  refused the create on its own input validation and **the write never reached mongo**, so the unique
  index the case exists to prove was never exercised once.
- **Three suites shared one database and each dropped it in `beforeEach`.** All three `assoc` suites
  pointed Prisma at the database named in `ASSOC_MONGO_TEST_URL`; two landed in the same shard, where
  vitest runs files in parallel, so one dropped the database out from under the other mid-test. The
  failures read like product bugs — "Building not found", "Unit(s) not found in your company", a
  transaction aborted, an empty array where three ids belonged. **Proved both ways: the two
  co-sharded files run together FAIL and run with `--no-file-parallelism` PASS, same code, same
  mongod.** The third assoc suite was alone in its shard and passed, which was the control. Each now
  derives its own database, as every TIER2 suite always has — these three were the exception.
  **The finding worth more than the fix: the suite's verdict depended on which files happened to
  share a shard.** Same family as a gate that answers differently on two machines; here it answered
  differently on two shard arithmetics.
- **A sharp edge recorded because it cost time:** `const URL = process.env.ASSOC_MONGO_TEST_URL`
  SHADOWS the global `URL` constructor in those modules, so `new URL(...)` threw "URL is not a
  constructor". It is `new globalThis.URL(...)`.

**AFTER: `pass: true` and exit 0 — both channels — `wholeSuiteTested: true`, 308/308 files, 3285
tests, 0 hollow, 0 declared skips, 0 partly skipped, 9.9 minutes.** The 3262 of yesterday against
3285 today is the 23 tests that had never run. Committed as `6e1e18c` (the rule) and `696cf23` (what
it found), kept separate so the findings are legible.

**L-32. A VERDICT I NEARLY READ FROM THE WRONG CHANNEL, twice in one run.** The first mongod gate run
was reported by the harness as "exit code 0" while its verdict said `pass: false` — because my command
ended `; echo "GATE_EXIT=$?"`, and the **echo's** exit code is what the harness saw. The gate's own
code was 1, in the output. Later, `npx tsc ... | grep -c 'error TS'` returned `0` and **grep exits 1
when the count is zero**, which broke an `&&` chain so vitest never ran at all — and the "exit=1" I
printed was grep's, not the suite's. Both times the authoritative channel (verdict.json, then a
re-run with the JSON reporter) settled it. **The house rule is not only "never grep a verdict from
human output"; it is also "never read a verdict from the exit code of a pipeline you appended
something to."**

**L-33. ITEM S: THE RULE IS NOT THE EXIT CODE, IT IS THE MACHINE.** His queue wording is sharper than
the symptom — "a gate must not be able to answer differently on two machines with the same code" —
and his 16:50 note adds "a gate that cannot answer must say so and fail... Correct the allowlist entry
in the same commit."

**Where the fix could NOT go: `tsconfig.json`, because NEXT EDITS THAT FILE ITSELF** and re-adds its
own include entries, so any fix written there is one the framework can undo unnoticed. So that file is
left exactly as Next wants it, and the gate reads a new `tsconfig.gate.json` whose inputs are
committed files only, with `harness/gate-env.d.ts` supplying the two reference directives the
generated `next-env.d.ts` actually contributes. `include` is listed wholesale because `extends` merges
`compilerOptions` but **not** `include`/`exclude`.

`harness/typecheck-gate.mjs` exits 0 or 1, never 2, and **refuses rather than reporting diagnostics**
when either declared rule breaks: no input may come from `.next/`, and every committed `.ts`/`.tsx`
must be in the program — because a directory added and forgotten would shrink the check silently,
which is green-by-checking-less.

**The declaration was the dangerous half, and correcting it taught the proof something.** The allowlist
claimed `exclude: [".next"]` closed the hole. **My first plant added the glob `.next/dev/types/**` to
`include` — and the gate did not fire, correctly: `exclude` really does filter include GLOBS.** The
leak only ever comes through an IMPORT, which `exclude` cannot touch. So the plant now adds
`next-env.d.ts`, which is what `tsconfig.json` does. **I made, inside the proof, the same mistake the
allowlist entry made** — and it is written beside the plant rather than quietly corrected. 3 of 3
caught; 1170 files checked, 0 from `.next/`, 0 errors, with the generated file present on disk and a
dev server running.

**L-34. ITEM W: A DECLARATION THAT EXPIRES BY CONSTRUCTION.** Authorised 19 November 06:30. The
`deleted` list answers only a `D`, needs a real sentence, and **a stale declaration fails the guard** —
an entry that answered no deletion in this diff is a refusal, because otherwise the list becomes a
standing permission to delete those paths, which is the same "lie in the pin list" he refused one
level up.

**And the deletion it was built for is done:** `contexts/ThemeContext.tsx`, dead for days with the
colour guard's own advice on it unfollowable. Not merely dead but a trap — it exported a hook named
`useCompanyTheme`, **the same name as the real one**, and threw unless its provider was mounted, so an
auto-import is one keystroke and the natural fix for the error it throws is to mount a second writer
of the company's colour. Its two PINNED entries left `colour-layers.mjs` in the same commit, because
that check fails an entry with no reference — **so the deletion and the pin removal cannot come
apart**, which is the property that made it safe to do at all. 4 pinned now where there were 6,
self-test 30/30.

**4 of 4 plants behaved as declared. One thing the proof taught, now a comment on the victim: the
victim must exist AT THE MERGE BASE.** The first one chosen was a file this branch had added, so
deleting it was absent on both sides, produced no `D`, and **every plant looked like a stale
declaration — a failure indistinguishable from a broken guard.**

**L-35. §10.5 WAS ALREADY MET, and the queue did not know.** "The association list grouped by
building" is built in `AssociationDetailView.tsx` — units grouped under their building, sorted by
name, **Plots last** ("buildings first, then plots"), names resolved through `useBuildingsById`. It is
commit `62fda63` and it is **already on `origin/phase-0/screens`**, i.e. in the guard's own baseline.
It is also better than the section asked for: the building is kept as a COLUMN as well as a group
header, citing his 18 November item 4 — "grouping is navigation, the column is the fact". Nothing to
build; the row should be closed.

**L-36. DECISION 1, THE MERGE: NO CONFLICTS, AND I CHECKED THAT CLAIM RATHER THAN TOOK IT.** A builder
merged `fd21032` into `spike/b23-excel` and reported **zero** conflicts, against both his expectation
and mine. Re-derived independently from git: block names and normalised body lines parsed from the
base, both sides and the result. **229 blocks on each side's union, 229 in the merged file; nothing
lost, nothing extra, nothing dropped from the base, and 0 body lines present on a side but missing
from the result.** The two sides added disjoint blocks — `ImportRun`/`ImportRunOutcome` on Z's side,
`ReservationLink`/`PmBuildingOwner`/`BuildingOwnerOrigin` on the other — which is why git coped. A
true merge commit, `de227fa`, two parents, author-only.

**Z's gate then failed on exactly the four defects of L-31**, because they came in WITH `fd21032` and
the fixes are the two commits after it. Not a Z fault. `spike/b19-int` merged in; re-running.

**L-37. AA IS BUILT AND IS NOT COMMITTED, and the reason is his own stop rule.** The occupancy ruling
collapses `Occupancy` to `OCCUPIED | VACANT`, and the measurement he asked for came back **ZERO**:
across every database on this machine, 0 rows with `occupancyType: OWNER_OCCUPIED` and 0 ACTIVE leases
with `occupantType: OWNER`. **By his own test — "if the answer is zero, there is no migration" — there
is no migration.** (Honest limit: that is every database I can see on this machine; there is no
production database here.)

**What the ruling removes is bigger than an enum.** On the lease validator, owner-occupied carried
**two exemptions nothing else had: no tenant was required, and the rent was excused from the
positivity check.** So "owner-occupied" was not a kind of occupancy; it was a discount with a flag on
it — exactly his "two sets of money rules, and the second one is always the under-tested one". Both
exemptions are gone, every lease needs a tenant, and **rent at zero is now legitimate, which means the
guard that used to catch a mistyped 0 cannot stay** — it is named in the code rather than buried.

**Three things stop it being committed, and one of them is fatal as built:**
1. **Nothing creates the owner's Tenant profile.** The validator says "put his Person in `tenants`",
   but `tenants` takes Tenant-PROFILE ids, and the only code that made a profile for an owner and
   linked it to his existing Person now has no caller. **So the owner-occupier case — the case the
   ruling exists to serve — is currently unrecordable**, and a hand-made profile risks the second
   Person that ADR-024 exists to prevent.
2. **Frozen responses lose keys (ADR-018).** `ownerOccupied` leaves the building, admin and manager
   dashboards, the owner summary and the unit-assignment meta; two characterisation fixtures and
   possibly the golden master must be re-recorded. The precedent (S8-13) is that a deliberate
   ADR-018 change gets a recorded decision, so this is recorded rather than smuggled.
3. **A seller who is his own tenant at zero rent now stays on under the buyer**, because the handover
   guard that refused an owner-occupier lease is gone. That is the ruling's own consequence and also a
   new money rule nobody has stated.

**A fault of mine inside it, caught by the builder and worth keeping:** I wrote the refusals with
zod's `errorMap`, which **zod 4.3.6 silently ignores** — the message falls back to "Invalid input:
expected \"TENANT\"". Proved at runtime on the installed version rather than read off the typings.
Silently is the part that matters: the refusal would have existed and said nothing useful, which is
the very fault the refusal was written to prevent.

**L-38. I STARVED MY OWN GATE, AND IT TOOK THREE ROUNDS TO SAY SO OUT LOUD.** Z's gate was run four
times on the merged tree. Round three came back with failures in four shards plus the own-shard, a
hollow non-mongo file, and a wall time of **19.3 minutes against 11.5** for the round before it.
Classified rather than retried: **five of the six failures were timeouts**, and the sixth was
`Transaction already closed: a commit cannot be executed on an expired transaction`, which is the
same starvation wearing a database's words. Each failing file passed on its own afterwards -
`sheet-rules.test.ts` 14 of 14, `building-create.service.test.ts` 5 of 5.

**The cause was me.** While that gate ran I had the web suite, two typecheck gates, several targeted
vitest runs and two builder agents' own test runs going on the same machine. **That is item U's
lesson applied to my orchestration rather than to a test file**, and it is the same rule as the
owner's one-mongod-per-agent finding: a verdict produced under contention is a measurement of the
machine. The fourth round was run with nothing else going.

**Two real faults did fall out of the noise, and both are the same shape:**

- **`src/areas/core/building-create.service.test.ts`** walks all of `src/` synchronously, takes ~1.9 s
  alone, and declared **no timeout** - so the 5-second default applied. Every sibling scan in
  `src/architecture/` (detached-promises, composition-root, money-writers, architecture-negative,
  brief9-gu-kernel, entitlement-change-append-only) already declares `{ timeout: 120_000 }`. **It was
  the exception and it was the one that flaked.** Its failure arrived as vitest's bare
  `STACK_TRACE_ERROR`, which names nothing and reads like a broken assertion rather than a deadline.
- **`src/routes/admin/sheets/sheet-rules.test.ts`** does its wiring by importing the whole router
  graph in `beforeAll`, with no timeout. **A `beforeAll` that times out does not fail loudly - it
  marks every test in the file SKIPPED**, so this reported fourteen skipped tests and, before today,
  would have reported nothing at all. **The new skip rule is what surfaced it**, on a file nobody
  suspected: "a suite that skips is not a suite that passed" earning itself back a second time, in a
  repository it was not written for.

In both cases the deadline moved and no assertion did.

**L-39. DECISION 4 IS BUILT, AND THE ORDER OF ITS TWO CHECKS IS THE WHOLE DESIGN.** "Stop returning
the invitation link in the response. When platform e-mail cannot send, the invitation fails loudly and
says platform e-mail is not configured."

The route used to answer **200 with the link in `data.link`** when the e-mail failed - my judgement,
which the file itself offered to him as reversible in one line. He reversed it, so the line is written
into the file where the behaviour is.

**Readiness is asked BEFORE anything is issued, and that is not tidiness: issuing an invitation CLOSES
the previous one.** "Issue, then discover there is no e-mail" would destroy a link that might have
been working and replace it with one nobody can deliver - the holder ends up worse off than before
anyone pressed the button. So: not ready → **503 `PLATFORM_EMAIL_NOT_CONFIGURED`, nothing written at
all**; ready but the provider then refuses → **502 `INVITATION_EMAIL_FAILED`**, reported as a failure
rather than dressed up as a 200, because the row exists and the previous link is already closed.

Four tests, and the assertion that is really the ruling **scans the whole serialised body** for the
token and for `/auth/invitation/` rather than checking the key that used to carry it - a renamed key
would slip past a check for `data.link`.

**The company-create path never returned the link** (checked across all 41 of its `res.json` sites);
it only ever passed it to the e-mail. But **a comment there still says the re-invite route is "where
the link is handed over"**, which decision 4 makes false. Not fixed yet only because another agent was
editing that file; it is named in TO-OWNER.

**L-40. THE V/X DRIFT JOIN WAS ONE-SIDED, WHICH IS NOT A JOIN.** His ruling: "the recipe lives once
per repo and a drift test joins them... If the two copies part, a test reddens by name." The API half
pinned its figures **against the web's file**, so a change to the web would have reddened only the
API's suite - and nobody runs both repositories' suites on one keystroke. **A tripwire pointing one
way.** The web side now pins the same literals: the two thresholds, the sentence word for word, the
**truncating** formatter (4.499 must not print as 4.50 and then be judged as passing), the refusal
sentence built from its parts, and the two boundary colours (`#707070` passes, `#717171` does not).
Proved by planting `AA_TEXT = 4.4`: the web suite reddens, and the file restores byte-identically.

It reads no file and skips under no condition - every value is a literal - which is the same rule item
S applied to the typecheck gate, and the reason the API's own drift test was forbidden from skipping.

**Also corrected: the web recipe's header named the wrong file.** It said the API carries the sentence
in `dashboardColour` in `CompanyProfileController.ts`; it moved today into
`src/areas/platform/company-colours.ts`, and more than the sentence is now mirrored. **A
cross-reference that names the wrong file is item W's fault in miniature.**

**L-41. MY OWN PROSE NEARLY BROKE THE DURABLE LOOP, FOR EVER.** After registering the task I wrote the
DONE detail into QUEUE.md's **status** column. `queue-has-next.ps1` reads that third cell and matches
`/\bnext\b/i` - and "`.next/`" and "Next edits that file itself" both match, with word boundaries, so
it counted **J and S as outstanding** and reported 11 items where 9 were live. The loop would have
re-invoked on finished work indefinitely. The status cells are short now and the detail sits in the
rulings column, which that script deliberately ignores **for exactly this reason** - its own header
says the word "next" appears all over that column, which is why only the status cell is read. The
instrument was built correctly and I fed it badly.

**L-42. AB WAS REVIEWED BY SOMEBODY WHO DID NOT WRITE IT, AND IT EARNED ITS KEEP IN ONE LINE.** The
owner's rule for the money lane. The reviewer's verdict was that the API half is fit to commit — the
rule is genuinely enforced on every path, `.strict()` is genuinely intact, the response change is
genuinely additive, and the builder's "17 tests fail against the old code" claim is **true to the
number, reproduced independently** by extracting the `HEAD` copies into a scratchpad config rather
than by trusting it. But **AB was not finished**, and what was missing is the kind of thing only a
second pair of eyes finds:

**THE HEAD OWNER WAS CAPTURED AND SHOWN NOWHERE.** The map I flipped has **four** consumers on the
two doors that already worked — rendered, refused, sent, and **shown as a `Detail` row** — and my own
commit message said it had three. So the association door demanded a head owner, stored it with
`ownerOrigin: RECORDED`, and **no screen in the product ever displayed who it was**: choose the wrong
"Hodan Y." out of a company-wide search of 900 persons and nothing could tell you, the PATCH cannot
correct it, and the assoc owner is undated so there is no history either. **Write-only.** The API side
had already built the data for exactly this and cited the section beside it — §10.4, "record them,
SHOW them". One line, in the place sales and pm have had theirs all along.

**The lesson is about the sentence I wrote, not the line I missed.** "Three halves" was my own count,
written confidently into a commit message, and it is what made the omission invisible to me — I
checked the three I had named. A map with four consumers described as having three is the same family
as a comment that describes code that no longer exists: the words were the thing that failed.

**Two smaller findings, both taken:**

- **The ADR-018 guard on that endpoint was WEAKER AFTER the change that added four keys than before
  it.** Every assertion was a `toMatchObject`, where pm and sales both pin the full object *and* the
  sorted key set — so a later rename of `ownerName`, or a dropped `associationName`, would have left
  the whole assoc suite green. A key-set assertion is added; the item that adds four keys is the
  right place for it.
- **"A pre-ruling row still reads `NOT_ASKED`" is proved only for rows that STORE it.** The test seeds
  the field explicitly; every real pre-ruling document has **no `ownerOrigin` key at all**, so the
  claim rests on Prisma's MongoDB default-on-read for an absent field and **nothing in this repository
  tests that, for any of the three doors.** If it does not hold, the key drops out of the JSON and the
  screen says nothing where it should say "Not recorded (this period predates the owner field)" — the
  one distinction the field exists for, failing silently on precisely the rows it was built for. It
  needs one case against a real mongod with the row written through the raw driver.

**And one structural note, left as a note rather than changed:** core owns the owner rules but **not
their order**. Three doors sequence the same three checks by hand, so "no owner named, and a building
belonging to another company" answers `OWNER_REQUIRED` at the sales door and `BUILDING_NOT_FOUND` at
the association one. The assoc order is the better choice and says so in a comment — it preserves a
404 that endpoint already answered — but nothing compares the three doors' answers.

**What the reviewer told me NOT to fix, which is as useful as the defects:** the assoc PATCH omits the
owner keys *deliberately*, so an attempt to change the head owner is refused rather than ignored —
adding the keys without also writing them would be the asked-and-dropped fault itself. The assoc block
is edit-mode only and must stay that way: the assoc attach is never called on create, so rendering it
there would draw a red-asterisked "Head owner *" whose answer was thrown away. And `ownerOrigin` is a
hard-coded constant here rather than pm's parameter, honestly, because this create cannot be reached
without an owner.

**L-43. REGISTERING J PUT A SECOND CLAUDE SESSION ON THE SAME FOUR WORKTREES, AND I DID NOT SEE IT
COMING.** The task fired at 18:18:18 as designed, `queue-has-next.ps1` answered nine items, and
`run-cycle.ps1` did exactly what it says it does: `Start-Process claude -p <prompt>`. **So from
18:19:02 a second session was working the same queue, in the same repositories, while this one was
mid-flight** - and it ran for about forty minutes.

**Two harms, one of which had already cost three gate rounds.** It was a CPU consumer I had not
counted when I diagnosed the starvation in L-38 - I blamed the web suite, the typecheck gates and two
builder agents, and there was a fourth. And far worse in prospect: **two writers on one tree.** Both
sessions read the same `QUEUE.md`, and the queue was telling both of them that AA, AB, V and X were
next. Checked immediately: it had written **nothing** - `b15-int` and `b23-excel` clean at my commits,
`b13-land-web` showing only the known line-ending noise, the docs repo showing only my three
uncommitted files. It was still reading when it was stopped.

**What I did, and why it is not the off switch.** `Stop-ScheduledTask` ended the running firing and
**left the task armed** for 19:18. I did not use `Disable-ScheduledTask`, because he asked for the
loop to exist and a disabled loop is not one - and the next firing will meet a queue that is true and
a session that has finished, which is the state the loop was designed for. Rule 7 is in the script's
own header: *"THIS IS NOT CONTINUITY. It is a timer that re-asks a question."* The thing it is not
designed for is being asked the question while somebody is already answering it.

**Named for him rather than settled by me:** whether the loop should refuse to start a cycle when
another is already working - a lock file, or a check for a dirty worktree - is a change to the loop,
and the loop is his. It would have been invisible until two sessions committed the same item twice.

**L-44. Z'S SUITE GATE IS GREEN ON THE MERGE, which is what decision 1 asked for.** On a quiet
machine: `pass: true`, exit 0, **`wholeSuiteTested: true`, 333/333 files, 3638 tests, 0 hollow, 0
declared skips, 9.9 minutes.** The same tree had failed in four shards at **19.3 minutes** while I was
loading the machine, so the difference between the two runs is forty percent of the wall clock and
six failures, none of them in the code. 3638 against the API branch's 3285 is the sheet engine's own
353 tests.

Two real faults did come out of the noisy round, both the same shape and both now fixed: a scan of all
of `src/` with **no explicit timeout** where every sibling declares 120 s, and a `beforeAll` that
imports the whole router graph with none - **and a `beforeAll` that times out does not fail loudly, it
marks every test in the file SKIPPED.** That second one was surfaced by the skip rule written this
morning, in a repository it was not written for.

**The 99 sheet-engine plants are the other half of Z's gate and are running now.** Until they answer,
decision 1 is not finished, and I will not call it finished.

**L-45. THE LOOP'S OWN CYCLE RAN, STOPPED ITSELF CORRECTLY, AND GOT ITS EVIDENCE WRONG ON ONE POINT.**
The 19:18 firing read FROM-OWNER, found no ruling newer than 17:00 (hashed against `HEAD` rather than
read off `git status` — the right instinct), saw that the first `next` item was AA, which is blocked
on four owner answers one of which is a money rule, and **stopped without building. It touched no
worktree and ran no gate.** That is rule 1 and the money-lane stop working exactly as written, from a
session that knew nothing an hour after the loop was registered.

**But its concurrency evidence was a misreading, and the misreading is the interesting part.** It
reported that `spike/b23-excel` "wrote" `sheet-import.controller.ts`, `Sheets.Routes.ts`, the owner
sheet/rows/import trio and `OwnerInviteController.ts` between 19:12 and 19:18. **I never touched any
of those files.** What ran in that window was the 99-plant sheet-engine harness, which breaks each
guard, runs the one test that should notice, and **restores the file byte for byte** — asserting the
sha before and after. Checked: every one of those files is byte-identical to `HEAD`, the worktree is
clean, and their mtimes are 19:06:04, 19:09:31 and 19:13:23, all inside the plant run.

**So an mtime moved and nothing was written.** The loop inferred a writer from a timestamp, and a
harness whose whole discipline is restoring content exactly will move every timestamp it touches
while changing nothing.

**This is the family the owner named, again: a tool answering from something other than the content.**
It is the exact twin of the entry already in this ledger — `git status` reporting a file modified, or
clean, on stat information while the bytes say otherwise. The remedy is the same one that entry
reaches for: compare `git hash-object` against `git rev-parse HEAD:<file>`, not a date.

**Its conclusion was right anyway**, which is worth saying plainly rather than letting the correction
imply otherwise: a second session *was* writing — `spike/b21-ui` at 19:23 was my decision-6 commit,
and that one it had right. Stopping was correct. Only one of its two pieces of evidence was.

**And it could not reach the off switch.** `Disable-ScheduledTask` was refused by its harness as a
destructive action, so **the task is still armed for 20:18** and it said so rather than working
around the refusal — which is the behaviour the stop exists to protect. I have not disabled it either:
he asked for the loop to exist, and turning it off an hour after registering it is his call, not
mine. I stop each firing that collides with live work and leave the task armed.

**L-46. DECISION 6, AND THE GATE CAUGHT ME MISSING A THIRD OF IT.** The rent-ledger import is out —
**three files, 1,314 lines**: the button and dialog, the matcher that decided which open invoice each
row paid and how an amount split across rent, deposit and utility charges, and the parser that turned
a workbook into money and dates. `BulkRecordPayment.tsx` loses both render sites, the handler, the
type import and three helper imports; the empty state stops offering an Excel sheet. **Recording money
by hand is untouched; only the spreadsheet door is gone.** Deleted rather than hidden, because a
control kept and not offered is the same lie as a dead file kept in the pin list — his own objection
in item W, one decision earlier.

**This is item W's second use, on the item it was not built for.** All three files exist at the
baseline, so all three are real `D`s the guard refuses by default; each is declared with his words on
it. **Without W, decision 6 could not have been carried out without editing the guard.**

**I NEARLY LEFT THE PARSER.** My search for the import was case-sensitive and spelled `rentLedger`,
which matches neither `parseRentLedgerExcel` nor `RentLedger`, so after deleting the first two I
believed it was done. **The typecheck gate built this morning refused**: "2 committed source file(s)
are in the repository but NOT in the gate's program" — because `fs.rmSync` had taken the files off
disk while they were still in git's index. Staging the deletions cleared that and left the counts one
short of the truth, which is how the third file surfaced. **A gate written to refuse a shrunken check
found, on its first day, the thing a grep missed** — and the rule that caught it is the one I had to
argue myself into (every committed source file must be in the program), not the obvious one about
generated inputs.

A note is in the `guardChange` block for whoever lands the branch: all four `deleted` entries are live
only while these deletions are in the diff against the baseline. **The moment it lands they answer no
`D` and the guard refuses them as stale, by design.** Remove the block then; that refusal is the
mechanism working, not a fault.

**L-47. Z'S GATE IS COMPLETE AND GREEN ON THE MERGE, which finishes decision 1.** The suite:
`pass: true`, exit 0, `wholeSuiteTested: true`, 333/333 files, 3638 tests, 0 hollow, 9.9 minutes. The
99 sheet-engine plants: **99 of 99 caught, every file restored byte-identical, exit 0.** Both halves,
on a quiet machine, on the tree that carries `fd21032`.

**L-48. THE API BRANCH IS GATE-GREEN AND FAST-FORWARDABLE, AND I DID NOT LAND IT.** `spike/b19-int` @
`c657691`, six commits ahead of `origin/phase-0/boundaries`, which is a **direct ancestor** — so it
would fast-forward. The whole suite on that exact tree:

```
pass: true   exit 0   wholeSuiteTested: true
313/313 files   3356 tests   0 hollow   0 declared skips   0 partly skipped
missing 0   duplicated 0   not-in-suite 0      8.5 minutes
```

**The verdict applies to the committed tree, not to something near it:** the worktree was clean when
the gate ran, so `HEAD^{tree}` is `5d2134df` and that is the tree the gate measured. 313 files against
this morning's 308, and 3356 tests against 3285, are the new files from decision 4, V and X, and AB.

**Why it is not landed.** Landing is a push to a shared ref, and the one thing this project has never
done on my own judgement is that. His order for the week listed the push of the web branch, the mongod
run, the merge, AA and AB, then S, W, V/X, J, I and §10.5, then D — **it did not list landing the API
work**, and L-17 records that the last landing happened on his explicit words and nothing less.
"Everything is ruled" covers the items; it does not convert six unlanded commits into an instruction.

**What I did instead:** pushed `spike/b19-int` to its own already-published upstream, which existed at
`fd21032` and now reads `c657691`. That is a routine update of a work branch, not a landing — and it
takes six commits of gate-cleared work off one disk, which is the reasoning he himself accepted for
decision 3. Asked the remote directly afterwards: `origin/phase-0/boundaries` is still `fd21032`,
untouched.

**So the landing is one word, and the evidence for it is already measured.**

**L-49. WHAT IS STILL RUNNING ON THIS MACHINE, named rather than left for someone to find.** A
dedicated `mongod` on **127.0.0.1:27144**, replica set `rs0`, its own dbpath under this session's
scratchpad, holding only throwaway test databases. It exists because his decision 2 asked for "one
mongod to that run alone", and every gate run since has used it. **Not killed**, because the next gate
run needs it and because killing a database nobody asked me to kill is not a tidy-up — the same
reading as port 8080. It will disappear when the scratchpad is cleared, and nothing depends on its
contents.

Also still up from yesterday's demonstration: the API on 5055 and the web on 3000, from `b15-int` and
`b13-land-web`. The API one has respawned onto today's committed code, so it is now enforcing the
required head owner on the association door.

**L-50. THE SECOND SESSION DID WRITE, AND MY CHECK FOR IT WAS THE INCOMPLETE PART.** When I stopped
the 18:18 firing I reported that it had written nothing. I had checked the docs repo, `b15-int`,
`b23-excel` and `b13-land-web` — **four worktrees, chosen from memory.** `git worktree list` prints
**109**. The one I did not check is `C:/dev/sukaan-wt/b24-occ`, which is where AA lives.

It wrote there between **18:48 and 19:01**: `src/services/owner-tenant-profile.service.ts` (149
lines), `src/services/owner-tenant-profile.mongo.test.ts` (306), a rewrite of `person-links.ts`, a new
route `POST /admin/owners/:ownerId/tenant-profile`, and a dependency install. **Its own 19:25 log
entry reads "No worktree touched, no gate run."**

**Swept properly afterwards, which is the only way that sentence becomes worth anything:** of all 109
worktrees, twelve are dirty, and the newest uncommitted file in every one of them except `b24-occ`
dates from **6 to 15 November** — `b11-s4`'s 318 entries are from the 7th. **So `b24-occ` is the only
worktree it touched**, and that is now measured rather than assumed, which is the opposite of what I
did the first time.

**The code is good, and I have adopted it.** It builds precisely the thing I had written down as AA's
fatal gap — the owner's Tenant profile — and it argues the design better than my own note did: the
profile is a **deliberate, idempotent act** behind its own route, not something a Lease create invents,
"because a create that invents its own counterparty is how the first path came to have two sets of
rules". It links the profile to the owner's EXISTING Person, which is ADR-024's whole point. After a
clean reinstall (its own install was partial — 1,491 missing-module errors, because I stopped the task
mid-flight) the tree typechecks at **0 errors**. It goes for an independent review before it is
committed, like the rest of AA.

**What I will not leave standing is the claim, not the code.** A log line that says nothing was
touched is worse than no log line, because it is believed — which is the owner's own rule about
"reviewed twice", arriving from a direction nobody predicted: **a tool's self-report about its own
side effects.** Same family as the mtime, the stat cache and the grepped verdict: something other than
the content answering the question.

**And the lesson that is mine rather than the loop's:** when asking "did anything else write here", ask
git for the list of places something could have written. Four from memory out of 109 is not a check,
it is a sample — and I presented it as a check.

**L-51. AA'S FIRST GATE RUN: TWELVE FAILURES, AND NOT ONE OF THEM WHERE I EXPECTED.** 309 files, 3291
tests, 8.6 minutes, five shards red. Classified rather than retried, because three of the four groups
turned out to be somebody else's and one was mine:

- **FOUR are the inherited fixture defects I fixed this morning.** `sales/building-attachment.mongo`
  and its concurrent sibling fail here exactly as they failed on the API branch — the seller stored
  with a string `companyId`, and the create that never reached the index. AA is based on `fd21032`,
  and the fixes are the commits *after* it. Nothing new; the branch needs `spike/b19-int` merged in,
  which it cannot take until AA itself is committed because the schema file is dirty on both sides.
- **TWO are the characterisation fixtures, which I had already accepted would need re-recording.**
  `pm-routes-characterisation` compares every PM route against what was recorded at `9fad621`, and
  `ownerOccupied` has left those bodies by my own decision. Predicted, declared, and still work.
- **FIVE are the architecture gate, and only ONE of those is author 3's.** This is the part I had
  wrong when I wrote that its code "is good": **I had verified typecheck and nothing else.**
  - `src/services/owner-tenant-profile.service.ts` **maps to no area**, and the refusal says what
    that costs: *"maps to no area, so the code check would skip it."* **An unmapped file is not
    checked at all** — the same shape as everything else today, a thing that looks covered and is
    not. `src/services/**` is "otherwise unmapped" by design here: each file outside `src/areas/**`
    needs its own line in `code-area-map.ts`.
  - **The other four are the fan-out's and mine to answer for.** A real new violation:
    `src/validation/admin/unit/OwnershipValidation.ts` is **core** and now imports
    `OwnerFinanceValidation.ts`, which is **pm** — and *core may not read pm* (ADR-020 runs the other
    way). The builder reported that line as "Reuses `occupancyTypeSchema`" and it is an area breach.
  - And two **shrink-only** entries in `known-code-violations.ts` for
    `ownership-creation.service.ts` → `model:User` and `model:Tenant` **no longer exist**, because the
    fan-out removed the code that caused them. The list may only shrink, so they must be deleted. That
    is the gate reporting an improvement and demanding the record catch up — the same instrument that
    refuses a stale `deleted` declaration in the web guard.

**ONE failure is author 3's own test, red.** `owner-tenant-profile.mongo.test.ts` — "the step 5
reconcile still reconciles with an owner holding both roles". So the unreviewed work is not green by
its own measure either, and that is now in front of the reviewer rather than discovered later.

**The correction I owe my own earlier line:** I wrote that author 3's code "is good and I have adopted
it after verifying it". What I verified was `tsc --noEmit` at 0 errors after a clean reinstall. **A
typecheck is not a verdict**, which is a sentence this project has written about four different
instruments today, and I still managed to lean on one. The design argument in that file is good; the
work is not finished.

**Also measured, because the old gate hid it:** AA's tree reports `wholeSuiteTested: undefined` — it
is based on `fd21032` and therefore carries the gate *without* the skip refusal. So AA has never yet
been judged by the rule written this morning, and will not be until `spike/b19-int` is merged into it.

**L-52. AA WENT TO A REVIEWER WHO DID NOT WRITE IT AND CAME BACK A NO — AND IT REVERSED ONE OF MY OWN
DECISIONS WITH A BETTER ARGUMENT THAN I HAD.** This is the money lane working as the owner designed
it, and the single most valuable hour of the run.

**THE RULING IS SOUNDLY IMPLEMENTED AND THE MONEY WALK IS CLEAN.** Checked line by line rather than
taken: `owner-ledger.service.ts:169` returns before the Ownership read, the fee-settings read and
ruling K's `feeShare`, so a zero-rent lease posts no RENT_INCOME, no SERVICE_FEE, no OTHER_FEE. **The
fee does answer itself.** And the reviewer found why that is load-bearing in a way nobody had said:
`computeFeeAmount` returns the flat value for a **FIXED** fee *regardless of rent*, so a FIXED fee on
a zero-rent lease would have billed in full — the early return is the only thing holding that shut.
Nobody may "tidy" it.

**WHAT I HAD WRONG, AND I AM REVERSING IT.** My "Taken on the recommendation" entry 2 said AA's frozen
response keys must go, because "you cannot report a concept you withdrew". The reviewer's answer is
better on my own evidence:

- **`ownerOccupied` has ALWAYS emitted `0`** — my own measurement found zero owner-occupied rows
  anywhere. So **keeping the key at `0` makes the JSON byte-identical on all real data**: no fixture
  re-record, no broken screen, nothing. Removing it buys tidiness and pays with the freeze.
- **ADR-018's whole argument is that identical JSON is the proof no screen changed**, with the shim as
  the designated home for a dead shape and the key's removal scheduled with the frontend cutover.
- **And the change had already made the opposite call twice, for the right reason both times**:
  `Ownership.occupancyType` keeps `RENTAL` because "renaming it would rewrite every row to say the
  same thing", and the counts key keeps the name `rented`. The per-unit wire word should keep
  `RENTED` on the same reasoning. The internal type can stay `OCCUPIED | VACANT`; only the response
  word needs the legacy spelling until the web app moves.

**AND I NEVER CHECKED THE SCREENS, WHICH IS THE REAL FAULT.** I reviewed the API and reasoned about
ADR-018 as an abstraction. The reviewer opened the web app and found **five live breakages** from my
decision: `owners/[id]/page.tsx:170` computes `units.rented + units.ownerOccupied` → **`NaN`**
rendered in a StatCard; `OwnerOverviewTab` draws a bar at `width: NaN%`; a branch report prints
"undefined owner-occupied"; a unit-assignments card goes blank; and `lib/occupancy.ts` has no
`OCCUPIED` member, so every occupancy badge renders empty **and `floor-utils.ts` increments a key
outside its `Record`, undercounting every occupied unit and reading `occupiedCount` as 0** on the
floors view. **Fifteen frozen responses change, not "several"** — the reviewer enumerated the 452-route
fixture — plus a sixteenth outside it in the utility units response.

**THE MONEY DEFECT, which is the owner's to rule (D3).** The handover guard is gone, and the harm it
prevented was never a kind of lease: after a handover of a unit the seller occupies at zero rent, the
**buyer is billed the flat Management Charge every period** (billed by Ownership with no occupancy
condition), **receives no rent**, and the seller lives there free — and `readTenancyDisclosure`
deliberately discloses no rent (ADR-012), so the buyer is told a tenancy exists and not what it costs
him. `ownerChangeBlockers`, the function that exists to stop money surprises at a change of owner, no
longer has anything to say about it. **My recorded decision — the buyer inherits — is right about
inheritance and incomplete about disclosure.** The ruling-consistent answer is a FIGURE, not a kind,
which is the ruling's own preference: refuse, or require an acknowledgement, where an inherited lease
carries `rentAmount = 0` — or carry the rent in the disclosure.

**FOUR MORE THAT ARE NOT MINE AND MUST BE FIXED BEFORE IT LANDS:**

- **The new route is on a mount that is NEVER gated.** `POST /owners/:ownerId/tenant-profile` sits
  under `/owners`, which `pm-write-gate.ts` lists in `NEVER_GATED_MOUNTS` — justified in its own
  comment as "**/owners writes User, which is platform's**". This route writes **pm's `Tenant`**. So a
  company with no PM entitlement can create PM tenant profiles here, while `POST /admin/tenants`
  refuses them. The gate's test judges by mount, so it cannot catch it.
- **The idempotency the route's docstring promises is asserted, not enforced.** Check-then-act
  (`findFirst` → `create`) with **no unique constraint** on `(companyId, personId)`, so two concurrent
  requests both find nothing and both create — **two profiles sharing one Person**, the exact
  duplicate-identity outcome ADR-024 exists to prevent. The docstring says a double-submit "cannot"
  do that. And `tx` defaults to `prisma`, so called from the route the create and the link are two
  non-atomic steps: a failure between them leaves a profile with no `personId`, which the next call
  will not find and will duplicate.
- **Occupancy is still derived from the column the schema calls inert.**
  `ownership-occupancy.service.ts` infers "has an active lease" from `activeLeaseOccupantType` being
  non-empty. Drop that column, as the schema comment says is a separate change, and those responses
  report **VACANT for an occupied unit**.
- **A 500-unit batch now 400s on a word that was always ignored.** `occupancyTypeSchema` is reused by
  the unit-assignment and bulk-assign bodies, where the word was accepted and ignored for *every*
  value before the ruling — and the live web app still sends it. Refusing it there fixes an older,
  unrelated grievance inside a money-lane change.

**And the gap in the tests is exactly where the change's heart is:** no test parses
`leaseCreateSchema`/`leaseUpdateSchema`, so the by-name refusals and the removal of the rent-positivity
guard are unpinned, and nothing proves zero rent → zero fee end to end. The reviewer probed the
validators by hand and they behave as documented — **but a hand-run is not a gate.**

**Nine things it told me NOT to fix** are as useful as the defects, and the sharpest is the one above
about the FIXED fee. Another: removing the forced `securityDeposit = 0` on an occupancy edit is a
compliance improvement, not a simplification — that branch could silently zero a **held deposit
liability** with no reversal document.

**AA stays uncommitted.** That is the safe state and it costs nothing: nothing depends on it, and D
waits behind it either way.

**L-53. TICKETS 01-04 ARE BUILT ON THE WEB, AND ONE THING ABOUT THEM IS WORTH MORE THAN THE FEATURE.**
His decision 7 said build them after decision 1 lands, "from the Buildings screen as the tickets say".
Decision 1 landed, so they are built: a Template / Export / Import control on the Buildings screen and
the same component on the Units screen, four new files and three small edits.

**The dry run is the whole design and it is ticket 03's own sentence:** choosing a file does not import
it. It asks `/dry-run`, which writes nothing, and shows what the server says. The Create button
appears only when the server says `wouldCreate`; when it does not, the way forward is the rejects file
— the user's own sheet handed back with a Reason column — not a retry. **The verdict text is the
server's, verbatim**, because its own comment says it is phrased that way "because 'willCreate: 12,
rejected: 1' has caught people out before", and a screen that re-words a refusal is how the two come
to disagree.

**TICKET 02 SAID "WITH FILTERS APPLIED", so the mapping is a pure function in `lib/` with tests, not
three lines in a component.** `vitest.config.ts` includes `lib/**` and `components/**` only, so the
mapping would otherwise have been covered by nothing. And it maps onto the SERVER's parser rather than
inventing a contract: that parser keeps `search`, `buildingKind` and `isActive`, so **an unknown
filter is dropped here rather than guessed** — a fourth filter added to that screen reddens a test
instead of quietly producing an export wider than the list. Both statuses chosen is the same set as
neither, so nothing is sent. The units twin is deliberately a separate file: two different server
contracts, and one mapper taking a key set as an argument would let one screen's filter be translated
with the other's keys.

**WHAT I WILL NOT CLAIM: none of it has been run against a live engine.** The five routes live on
`spike/b23-excel` and are not on `phase-0/boundaries`, so every call answers 404 against the API this
app is pointed at. The server side is covered by the engine's 99 plants; this screen is covered by a
typecheck, a suite and the eight-plus-eight mapping tests. **It is unexercised end to end, it says so
in its own header and in the allowlist entry, and it will stay unexercised until the engine lands.**

**And the guard made me say what I was doing twice.** The Buildings mount point is a baseline file with
no entry, so it took one — declared. The Units mount point already had an entry whose rule is about
every on-screen "Apartment" reading "Unit", which says nothing about an import control: the guard
matches by path and would have accepted the change under a sentence that does not describe it, so the
entry gained a sentence and **no path was added**. That is the third time today the allowlist's
match-by-path rule has caught a true-but-irrelevant reason, and each time the remedy was a sentence
rather than a new permission.

**L-54. THE LOOP IS DISABLED, on his word.** `Disable-ScheduledTask -TaskName "sukaan-owner-loop"` →
**Disabled**, with the definition intact so `Enable-ScheduledTask` brings it back unchanged. I had
tried to stop the 20:18 firing earlier and the harness refused it as destructive — the same refusal
the loop's own session reported hitting with the same command — and I did not work around it; I swept
all 109 worktrees instead and reported that nothing had been written. He then said disable it, and it
is disabled.

**L-55. AA'S SEVEN, ANSWERED. The one that matters is the one that reversed me.**

**1. Architecture.** `owner-tenant-profile.service.ts` **mapped to no area**, and the refusal says
what that costs: "so the code check would skip it" — it had never been judged by the area rules at
all. Mapped to pm, where the record it writes lives. Two **shrink-only** entries in
`known-code-violations.ts` no longer existed, because the fan-out removed the code that caused them,
so they are deleted — and **K-C5 is closed out BY NAME** in `brief11-s5-kernel.test.ts` rather than
silently dropped: the work it named (read from Person, ADR-026) is what the replacement does. And a
real new violation the fan-out introduced: `OwnershipValidation.ts` is **core** and imported
`OwnerFinanceValidation` (**pm**) — core may not read pm. The schema now lives in core, where the
column lives, and pm imports it.

**2. ADR-018, and this is the reversal.** I had taken "the frozen keys go". The key has **always**
emitted `0`, so keeping it makes the JSON byte-identical on real data, and removing it broke **five
live screens**. `ownerOccupied: 0` stays; the **wire word stays `RENTED`** while the internal type is
`OCCUPIED | VACANT` — which is the same call this change already made twice, for
`Ownership.occupancyType` keeping `RENTAL` and the counts key keeping `rented`.

**And then I measured it instead of asserting it.** Recorded the live answers, diffed them against the
452-route fixture **using the test's own canonicalisation**, and got **ZERO changed bodies**. One route
added, none removed, nothing else moved. My own first diff said "20 changed" — all of them **key order
only**, which that test ignores; reading a plain `JSON.stringify` as the verdict would have sent me
re-recording twenty bodies that had not changed. The fixture gained **one key** and every other
recorded value was left untouched, so a real body change elsewhere still fails it.

**3. The money one.** `RENT_FREE_LEASE_INHERITED` refuses a handover where the buyer would inherit a
lease at zero rent — because he is billed the flat Management Charge every period, receives no rent,
and **ADR-012 stops the disclosure telling him the rent**. Tested on `rentAmount <= 0` and **not** on
"is the seller the tenant", which is the ruling's own preference: "the distinction it carried is a
figure, not a kind". **A blocker and not a disclosure**, because ADR-012 decides what a buyer may be
told and overriding an ADR is not mine to do. It is last of the five refusals, behind the four about
money already in the books.

**4. The new route.** It sat under `/owners`, which is **never gated** for a stated reason — "/owners
writes User, which is platform's" — and it writes **pm's `Tenant`**, so a company without the module
could create PM tenant profiles while `POST /admin/tenants` refused them. Now in `PM_GATED_MOUNTS`,
where longest-match beats `/owners`, **and the frozen fixture now records that route as `403
MODULE_DISABLED`** — the gate, captured in the record rather than claimed. Its idempotency was
asserted and not enforced: `ONE_OWNER_TENANT_PROFILE_INDEX` is a **partial** unique index on
`(companyId, personId)`, partial because most profiles carry no Person at all; the `tx` is required so
the create and the Person link cannot be two steps; and `linkTenantToOwnerPerson` takes a `companyId`
instead of trusting whoever calls it. The docstring that said a double-submit "cannot" duplicate now
says what the database holds — **a claim the database does not hold is a sentence standing in for a
constraint.**

**5. A 500-unit batch.** `occupancyType` was accepted and ignored for **every** value on the assignment
and ownership bodies long before the ruling, and the live web app still sends it. Refusing it there
fixed an older, unrelated grievance inside a money change. Accepted and ignored again; the by-name
refusal stays on the **lease**, where the word used to choose a behaviour.

**6. The tests.** Nothing in the repository parsed `leaseCreateSchema` or `leaseUpdateSchema`, so the
two exemptions at the heart of this rested on a hand-run. `src/areas/pm/one-occupancy-path.test.ts`
pins both, and the fee claim with them — including the part that is easy to miss: **a FIXED fee WOULD
bill in full on zero rent**, so the early return in `owner-ledger.service.ts` is the whole claim, not a
tidy guard. Proved with a `tx` that throws on any access, so "it posted nothing" means it never
reached the database. **One of my own cases was wrong about the code** — `Math.abs` means `-12` is
collected as 12, not returned early — and that is written where the case sits rather than quietly
removed.

**7. The retired column.** `inferOccupancyType` inferred "there is an active lease" from
`Lease.occupantType` being non-empty, while the schema tells the next reader that column is inert and
that dropping it is a separate change. Drop it and those responses would report **VACANT for an
occupied unit**. It takes the lease now, and the query selects `id` only, because existence is the
whole answer.

**AA is committed on its own branch and NOT landed, and it has not been re-reviewed since these
fixes.** The reviewer's verdict was NO on the state it saw; seven things changed, three of them
structural, so the next step is its gate and then a second look — not my word that I did what I was
told.

**L-56. I WROTE A SENTENCE STANDING IN FOR A CONSTRAINT, IN THE PARAGRAPH THAT NAMED THAT FAULT.**

The first AA review found the owner-tenant-profile endpoint claiming a double-submit "cannot" duplicate
a profile while nothing in the database stopped it. I corrected it by adding
`ONE_OWNER_TENANT_PROFILE_INDEX`, a partial unique index on `(companyId, personId)`, and wrote beside
it: *"A claim the database does not hold is a sentence standing in for a constraint."*

A second reviewer, which had seen none of the work, took it apart three ways, and all three hold:

1. **Nothing called it.** No up script, no down script, no mongo test, no runtime call. The precedent I
   cited, `ONE_ACTIVE_MANDATE_INDEX`, is created by the step 8 up script and proven by
   `mandate.mongo.test.ts`. So the sentence announcing that the database now held the promise **was
   itself the false sentence** — the same fault, one layer up, in the commit that named it.
2. **It could not have worked.** Its `listIndexes` read copied `mandate-index.ts`, whose filter is plain
   equality. `src/areas/utility/bill-index.ts` documents in twenty lines that **Prisma cannot deserialise
   a `listIndexes` reply describing a `$type` partial filter** — it throws `Unknown tagged value`. So the
   second `ensure` call throws and the drop is unreachable. The reviewer proved it against the live
   mongod. **The one precedent that applied was the one I did not read**, and it was in the same
   codebase, written for this exact trap.
3. **It asserted an invariant the system denies.** ADR-024: *"A login linked to several tenant profiles
   is left unlinked, and logged."* Several profiles per Person is a state the design contemplates. The
   service I wrote **in the same commit** says so in its own words. The index would have rejected
   legitimate data and broken re-creating a profile after a soft delete, since its filter ignored
   `isDeleted`.

**Deleted, not wired up.** The docstring now states what is true and what is not guaranteed. Whether
one-profile-per-Person is a rule at all is ADR-024's question and the owner's, not the endpoint's.

**The lesson, and it is not "read the precedents".** I reached for a constraint because the complaint
was "unenforced", without first asking whether the thing was supposed to be enforced. A constraint is an
assertion about every row that will ever exist; I added one without checking the ADR that governs those
rows, and the file I was editing contradicted me in plain English.

**L-57. THE SECOND MONEY REFUSAL HAD TWO DEFECTS IN ONE LINE, AND NO TEST.**

`RENT_FREE_LEASE_INHERITED` shipped with no test, in the change set whose own argument is that a
hand-run is not a gate. Both defects were in the status filter, `notIn: ["PENDING", "CANCELLED"]`:

- **It refused handovers on leases already over.** Terminating sets `terminatedAt` and **leaves
  `endDate` alone**; I selected neither. A zero-rent lease terminated in June with a contract to 2027
  refused a September sale, telling the operator to end a lease that had ended — escapable only by
  falsifying a historical record or deferring the sale a year. **The sibling query twelve lines above
  honours `terminatedAt`.** Five blockers in one function, four reading the same fact, and the fifth
  inventing its own rule.
- **It missed the harm it was written for**, by excluding `PENDING` — the **schema default**. A
  zero-rent lease left pending and sold activated under the buyer with no blocker fired. **The guard I
  deleted read `status: { in: ["ACTIVE", "PENDING"] }`**: the information was in the code I removed.

Now asked of the dates, not the status word. Six mongo cases, both defects planted. One evasion named
rather than hidden: `0.01` passes, because `MONEY_EPSILON` is `0.005`, and where a real rent begins is
the owner's to rule.

Also from that review: the refusal sat **fourth of five** while its comment said "LAST of the refusals
on purpose", and the order made the one refusal with no remedy built hide behind the answerable one.
And the characterisation fixture — the thing I had been pleased to measure — was committed at indent 2
while the recorder writes indent 1, so the diff was **17,228 lines of reindentation** and the "zero
changed bodies" claim could not be checked by reading. Re-written: **10 added, 0 removed**.

**L-58. L-50 AGAIN, WORD FOR WORD, IN A SECURITY CLAIM ABOUT THE OWNER'S OWN ITEM.**

His item: *"the owner's e-mail writable by an administrator — close it."* I swept the API, found
`ownerUpdateSchema` has no `email` field and `updateOwner` writes only name/phone/isActive, concluded
the owner's address was **not** writable, closed a different route, and wrote in a commit message that
**"exactly ONE"** route writes an address.

**It was open the whole time.** `PUT /api/v1/admin/users/:userId`, behind `authorize(UserRole.ADMIN)`,
scoped by `companyUsersWhere` to `TENANT_ROLES` — which includes `PROPERTY_OWNER`. One request moved a
property owner's login address. Through the manager mount the same handler serves
`MANAGER_CREATABLE_ROLES`, which also includes `PROPERTY_OWNER`, so a **building manager** could too. I
verified the route, the guard and the role list myself before accepting the finding.

**How the sweep missed it.** I searched `user.update` data blocks for an `email` key **anchored at line
start**. The write is `...(email !== undefined && { email: ... })` — `email:` sits mid-line after
`&& {`. A sibling route hands a whole validated body to Prisma as `data`, where no literal `email`
appears at all. Then I called it "all 34 call sites".

**L-50 said it already:** *"Four from memory out of 109 is not a check, it is a sample — and I presented
it as a check."* **A regex over source is a sample too.** The rule I am adding: a security claim about
"nothing else can do X" is not reportable without a test at each door that X would pass through. Both
routes now have one, twelve cases, each refusal RED against its handler as it stood.

**And a second defect the reviewer found in my own fix:** it normalised only the **sent** address and I
justified that by asserting the column is stored lower-cased. It is not — `User.email` is a plain
`@unique` column and live routes wrote whatever case was typed. A stored `Ahmed@WaterCo.test` would
have failed the comparison against its own pre-filled self and answered 409, **locking that user out of
every future edit**. The failure the fix was shaped to avoid, reintroduced through the other side. Both
comparisons now normalise both sides, with a mixed-case planted case — the one branch neither test
covered, which is where the bug was.

**What I am no longer claiming:** this does not close account takeover. The same handler still accepts a
password for another user, so an administrator can set one and sign in — one request, no e-mail. And the
chain I described needs platform staff: there is no unauthenticated reset flow in this API, and the
invitation button is `GLOBAL_ADMIN` only. "Closes the other end" was too strong.

## 21 December 2026 - deleting a platform login is soft, so its 409 for an uploader is gone

`DELETE /api/v1/global/user/delete/:id` marks the login deleted and switched off; the row stays. The frozen answer
409 `USER_HAS_UPLOADED_DOCUMENTS` (ADR-018) existed only because the row was removed while Documents still named it.
With the row kept, a login that uploaded Documents is deleted like any other (200), and the Documents still name it.
The route refuses the signed-in login itself (400) and the last live platform administrator (409 `LAST_PLATFORM_ADMIN`).
