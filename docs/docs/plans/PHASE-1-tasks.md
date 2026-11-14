> **Note 2026-11-07 (ADR-049):** "Phase 1 starts after the Phase 0 cutover has baked" is void; there is no production and no cutover. Phase 1 starts when `phase-0/boundaries` holds steps 3–13 and the owner has tested the system. Every task below stands (ADR-049 U8).

# Phase 1 tasks (scheduled, with estimates, an order and acceptance criteria)

Each task here is scheduled work for Phase 1. It is not a reminder.

**Revision 2 (2026-11-06, brief 5).** Revision 1 held only P1-T1. This revision adds every item Phase 1 currently owns, with an estimate, its dependencies and an order. **The estimates are rough** (engineer-days, build plus tests, excluding review). Each was made from the defect reports and the counted call sites in `docs/conventions/*`, `EXISTING-DEFECTS.md` and `M6-M10-owner-money-defects.md`. None comes from a site-by-site reading of the code. Each one is re-estimated when its task is picked up, and the *Confidence* column says how far to trust it.

## Order at a glance

Phase 1 starts after the Phase 0 cutover has baked (ADR-017). The order follows three rules:
1. **What Phase 0 left half-done comes first,** because Phase 0 changed structure and these items are where it changes behaviour.
2. **Money is fixed only where the period lock already holds** (P1-M5 first). Otherwise every correction fix rewrites history, the defect it is meant to stop.
3. **Anything the client must be told is batched** into one announced release (the S3 manager-scope tightening and the ADR-008 Wind-down).

| Order | Task | Item | Estimate (days) | Confidence | Depends on |
|---|---|---|---|---|---|
| 0 | P1-T0 | Collection rename (conditional, first commit) | 2–3 + rehearsal | Medium | The three conditions in ADR-021 |
| 1 | P1-T1 | Surfaces teams forget: routes, reports, exports, jobs | 8–12 | Low | Step 10/11 checks exist |
| 1 | P1-S3 | Manager scope on about 14 controllers | 4–6 | Medium | P1-T1 route enumeration; the client notice |
| 1 | P1-T2 | Unlinked-login admin screen | 3–4 | Medium | Step 5 logs |
| 2 | P1-SEC | Token blacklist shared across processes (F2, R7, R9) | 2–3 | Medium | Q1 (Tier 2 if more than one API instance) |
| 2 | P1-S5 | One sanitisation path for JSON and multipart | 3–5 + data survey | Low | A survey of stored `&amp;` values |
| 2 | P1-S2R | S2 residuals R5 (token validity) and R6 (route glue test) | 1–2 | High | A frontend test runner |
| 2 | P1-C | Company access: C2 audit + Wind-down (ADR-008), C5 trigger, F3 404 | 6–9 | Low | P1-T1 criterion 5 |
| 3 | P1-M5 | Period lock and immutable owner statements | 10–15 | Low | — |
| 4 | P1-M4 | Posting made transactional; catch-up covers every document | 6–9 | Medium | Tier 2 M4 alarm; P2-1's shape agreed |
| 4 | P1-M6 | Corrections use the Invoice's period, not today's settings | 5–8 | Medium | P1-M5; the Mandate (step 8); the policy questions in the M6 finding |
| 4 | P1-M10 | Rounding once; a FIXED fee once per Invoice | 4–6 | Medium | P1-M5; the ADR-010 decision |
| 4 | P1-M7 | Utility charges released when their Invoice dies | 2–3 | High | P1-M5 |
| 4 | P1-M8 | Partial WaafiPay refunds | 3–4 | Medium | The gateway supports partial reversal (to confirm) |
| 5 | P1-M11 | One currency per Company | 4–6 | Medium | A data survey of the three sources |
| 6 | P1-ADR010 | Money in integer minor units | sized after P1-M11 | — | P1-M10, P1-M11 |

**Total, excluding P1-ADR010:** about 63–95 engineer-days, roughly three to four months for two engineers before review. The range is wide because of the Low-confidence rows. It narrows once P1-T1 and P1-M5 have been read site by site.

**Backlog with no order yet (1–3 days each):**
- O2: hard deletes orphan data, and the purge misses about 14 models.
- O3: upload errors return 500.
- O4: money audit rows are invisible, and lease audit rows have no actor.
- O5: the tenant list stops at 100, and read-only mode is invisible.
- O6: the broken migration script and `db:migrate`.
- The hygiene list in `EXISTING-DEFECTS.md` §4.

---

## P1-T0. Collection rename (ADR-021). Conditional, and the first commit if it happens

**Scope:** existing collections are renamed to `<area>_<snake_case_plural>`, and the four maintenance scripts change in the same commit.
**Estimate:** 2–3 days, plus one full restore-from-backup rehearsal.
**Go/no-go:** this happens only if all three conditions hold:
- the human confirms nothing outside the repo reads collection names (answers file §4.4);
- the scripts change in the same commit;
- the rehearsal passes.

**If any condition fails, it is dropped, not deferred again.**
**Acceptance:** the golden master is unchanged; the area register maps each renamed collection to its old area; the rehearsal log is attached.

---

## P1-T1. Check the surfaces teams forget: routes, reports, exports and jobs (ADR-041 (k))

**Why:** the specification calls reports, exports and jobs "the surfaces teams forget" (Plan:1101). Phase 0 leaves them unchecked, which is defensible only because Phase 0 changes no behaviour. Phase 1 changes access (service-layer role checks, Entitlements), so these surfaces must be checked by then.
**Owner:** abdimalik (accountable). Built by backend, alongside the Phase 1 service-layer role checks. Reviewed by the independent reviewer.
**Scheduled:** in the same Phase 1 milestone as the service-layer role checks (ADR-015, ADR-031, ADR-034 S3), and before any Entitlement can switch a Module off for a client.
**Scope, counted 2026-11-06** (146 of 460 production files are unchecked; the full list is in `ARCHITECTURE-TEST-report.md` revision 2):

| Group | Files |
|---|---|
| `src/routes/**` and `src/index.ts` (composition roots) | 80 |
| `src/services/report/**` | 27 |
| Admin controllers: automation, three branch controllers, dashboard, two report controllers | 7 |
| Global controllers: dashboard, report, reports | 3 |
| `src/services/jobs/**`: registry, runner, scheduler, types | 4 |
| Utils, prisma, types, validation, ai | 25 |
| **Of which, exports producing Excel, CSV or PDF** | 8 (3 unmapped: `utils/pdfGenerator.ts`, `AdminCommunicationReportController.ts`, `global/reports/ReportsController.ts`) |

**Acceptance criteria:**
1. **Every production file is either mapped to an area or listed as a composition root**, with a one-line reason. The architecture test fails on an unmapped file. Today 66 are unmapped; the target is 0.
2. **Reports and exports have a declared convention.** A report may read across areas only through a named read port of each area it reads, never through another area's Prisma delegates. The code check enforces this for `services/report/**` and every export producer. Any remaining crossings go on the shrink-only allowlist, with a basis.
3. **Every route carries both an access check and an Entitlement check.** A test enumerates every mounted route (from the Express router stack) and fails if one lacks either of these:
   - the service-layer role check, or a declared public/platform exemption;
   - the layer-1 Entitlement check through the platform current-use function (ADR-043), or a declared exemption.
4. **Jobs are checked the same way.** Each registered job declares its scope (one Company, or platform-wide with a platform-staff trigger only, ADR-047 C5). A test fails if a Company-triggered job can touch another Company. That is the S1 class, made structural.
5. **Exports respect Current Use.** A test proves that a Company whose Module is `read_only` can still export, and one that is `suspended` or `archived` can't. The archived export path is the exception, if ADR-043's retention allows it.
6. **Mirror use in code is checked outside core.** The code check's mirror-use rule is extended to platform and books files (ADR-041 (i) covered only the schema). It uses type-aware matching instead of name matching, so it doesn't raise a flood of false alarms on Company's 72 mirrors.
7. Both architecture-test failure modes are re-proved with fresh edits after the change (ADR-041, the non-weakening rule).

---

## P1-S3. Manager scope on the controllers the manager router reaches (ADR-034 Tier 3)

**Scope:** the controllers listed in `backend-http.md` Observations #5:
- `LeaseDocumentController`, `TenantDocumentController`, `LeaseTenantController`;
- `OwnerController`, `OwnerFinanceController`;
- `FacilityCompanyController`, `UnitTypeCompanyController`, `PosController`, `ProductController`, `SupplierController`;
- the financial `AccountController`, `PaymentMethodController`, `BankDepositController` and `WaafiPayInvoiceController`.

Some may be company-wide by design (catalogues). That is decided per controller and written down.
**Estimate:** 4–6 days.
**Ships with:** step 10's service-layer role checks and P1-T1 criterion 3. **The client is told before release** that manager scope is tightening.
**Acceptance:**
1. Every manager-reachable route is either scoped to the manager's buildings or listed as company-wide with a reason. P1-T1's route test enforces this.
2. One test per route group proves a manager of building A can't read or change building B's leases, tenant documents, owners or owner finance.
3. A before-and-after access matrix is produced for the client notice.

## P1-T2. The unlinked-login admin screen (ADR-024)

**Scope:** step 5 leaves some logins without a Person (a login with several tenant profiles), and it logs the owner-occupier candidate pairs. The screen shows each candidate and lets staff choose. Every choice is audited, and nothing is linked automatically.
**Estimate:** 3–4 days (an API and one page built from existing components).
**Acceptance:** after resolving, a fixture Company's unlinked-login log is empty; each link records who made it and when; a wrong link can be undone.

## P1-SEC. A shared token blacklist (ADR-047 (c): F2, R7, R9)

**Scope:** the blacklist moves from process memory to a shared store, and `blacklistAllUserTokens` really revokes.
**Estimate:** 2–3 days. **It becomes Tier 2** if Q1 shows more than one API instance.
**Acceptance:** a token revoked on one process is refused by another (a two-process test); "log out everywhere" refuses every earlier token of that user.

## P1-S5. One sanitisation path (S5)

**Scope:** multipart text fields get the same handling as JSON, and output escaping replaces input escaping.
**Estimate:** 3–5 days, plus a survey of stored values (records holding `&amp;` and similar), because this changes what is stored from then on.
**Acceptance:** `A & B` is stored the same way through JSON and multipart. The survey says how many stored values are double-escaped, and whether they are corrected (a separate, reversible data operation) or left as they are.

## P1-S2R. The S2 residuals R5 and R6 (ADR-047 (d))

**Scope:**
- **R5:** the proxy accepts any `auth_token` cookie that is present. It is checked against the backend, or replaced by the NextAuth session.
- **R6:** the route glue gets an automated test. That needs a frontend test runner, and there is none today.

**Estimate:** 1–2 days.
**Acceptance:** a revoked backend token with a live NextAuth session is refused; the 413, 415 and redirect-loop paths are tested.

## P1-C. Company access follow-ups (ADR-047 (e), (f); ADR-008)

**Scope:**
- **C2:** the Company switch's audit log, and the full ADR-008 Wind-down that replaces the whole-Company read-only lock.
- **C5:** a platform-staff trigger for `membership-expiry`.
- **F3:** the utility portal's Automation page returns 404.

**Estimate:** 6–9 days, most of it the Wind-down.
**Acceptance:**
- A switched-off Module follows ADR-008 on a fixture Company, with exports allowed in `read_only` (P1-T1 criterion 5).
- Every switch writes an `EntitlementChange` row and an audit row.
- Only platform staff can trigger `membership-expiry`.
- F3's page loads.

## P1-M5. Period lock and immutable owner statements (M5)

**Why it comes first among the money fixes:** M6, M7 and M10 correct records. Without a lock, every correction rewrites a statement someone already holds, which is M5 itself.
**Scope:**
- A period close per Company.
- Owner ledger rows are never edited after their period closes. Corrections post as contra rows in an open period.
- The running-balance race is removed (backend-money #19).
- The owner ledger gets a business date (#9).
- The statement GET stops writing (#35).

**Estimate:** 10–15 days.
**Acceptance:**
1. A printed statement for a closed period reproduces byte for byte after a later correction.
2. Two concurrent postings never fork the running balance (a concurrency test).
3. A back-dated payment lands on its business date.
4. The statement read performs no write.
5. The golden master changes only as a reviewed delta describes (the Tier 2 discipline, ADR-048).

## P1-M4. Posting made whole (M4 proper)

**Scope:** Tier 2 only makes a failed posting raise an alarm. This task goes further:
- Invoice creation and its posting become one transaction.
- Catch-up covers deposit settlements, refunds, the part kept from a partial refund, and advance entries.
- The per-lease keys on settlement and refund entries are replaced, so that a second settlement or refund posts (backend-money #24–26).

**Estimate:** 6–9 days.
**Acceptance:**
- Fault injection: a posting failure either rolls back the invoice, or leaves an alarm row that catch-up clears.
- With a failure forced for each document type, every type posts after catch-up on the demo seed.
- A second settlement on one lease posts.

## P1-M6. Corrections use the Invoice's period (M6)

**Scope:** a Payment's Owner and Service Fee are resolved from the Invoice's rent period and the Owner it was posted to, using the step-8 Mandate history. Split corrections and catch-up do the same, and arrears follow `expectedAmount`.
**Estimate:** 5–8 days. The policy questions in `M6-M10-owner-money-defects.md` must be answered first.
**Acceptance:** harness P09 and P19 change exactly as the finding's "correct behaviour" says; the known-bugs row 9 pin flips; the finding's suggested tests pass.

## P1-M10. Rounding once, and a FIXED fee charged once (M10)

**Scope:**
- There is one rounding point (ADR-010) and one tolerance.
- WaafiPay rounds rather than truncates.
- A negative charge is refused with an error instead of clamped to 0.
- A FIXED Service Fee is charged once per Invoice, not once per part-payment.

**Estimate:** 4–6 days.
**Acceptance:** harness P20 and P21 show Mohamed charged 25.00 once; the known-bugs row 10 pin flips; a negative-charge test fails loudly.

## P1-M7. Utility charges released when their Invoice is cancelled or deleted (M7)

**Estimate:** 2–3 days.
**Acceptance:** cancelling an invoice makes its utility charges pending again, and the overlap check lets them be billed again. A read-only report lists the charges stranded today.

## P1-M8. Partial WaafiPay refunds (M8)

**Scope:** the refunded amount is sent to the gateway. For the part that wasn't refunded, the refunded payment stays in `recomputeInvoiceTotals`.
**Estimate:** 3–4 days. **First confirm the gateway supports a partial reversal.** If it doesn't, partial refunds are refused, not faked.
**Acceptance:** a partial refund reverses only that amount at the (simulated) gateway, and the invoice reopens only by that amount.

## P1-M11. One currency per Company (M11)

**Scope:** the three sources (Company, WaafiPay settings, `Lease.currency`) and the hard-coded `$` become one Company currency (ADR-010).
**Estimate:** 4–6 days, plus a read-only survey of the sources that disagree in production.
**Acceptance:** PDFs, shop rules and audit text use the Company's currency. A Company whose sources disagree is listed by the survey and decided by the human, not guessed.

## P1-L. Revisit the platform/core layering (Q4-14; ADR-019 and ADR-041 amendments)

**Added 2026-11-07 (brief 6).** It isn't in "Order at a glance" above, because this file is appended to and not edited. **Proposed order: 1**, with P1-T1, because both are about what the architecture test can see, and the count below should be re-taken with the include-following that P1-T1 adds.

**Why it exists.** Phase 0 ships Q4-14 as one named platform -> core port (`src/areas/core/person-identity.port.ts`, `sukaan-api` `spike/p0-q4-14-port`), asserted by the architecture test to be the only platform -> core edge. Round 4 Q4-14 named the risk: an exception that exists because the layering is wrong doesn't stay single. This task decides, with the numbers, whether the layering is wrong.

**The count, as measured in Phase 0:**
- **Pre-registered (R5-0), for the Company relations of core models:** **R = 6** core models declare a Company relation, **Q = 8** queries traverse them, **W = 14** response sites read them. Q + 2·W = 36 ≤ 60 and R ≤ 12, so the rule selected *flip* (`docs/findings/Q4-14-company-relation-count.md`, confirmed by the ledger agent; R5-B0 records the W definition).
- **What the count didn't measure (R5-B-1, `ARCHITECTURE-TEST-report.md` Revision 3):** core also depends on platform through **2 stored links to User** (`Ownership.owner`, `Document.uploadedBy`) and **33 code dependencies in 9 core files** on platform machinery: the Prisma client (9), the logger (6), `createAuditLog` (6), `company-context` (6), the `User` model (3), the Spaces client (2) and the `Company` model (1). With the 6 `companyId` fields becoming implied links, the flip needs about **41 exemptions**.
- **Held work that this task can reuse:** `spike/p0-layering-flip` `b23c7ea` (the characterisation tests for the 8 sites) and `spike/p0-layering-flip-rewrite-held` `454dada` (the 8 sites rewritten as explicit queries, proven byte-identical on real MongoDB).
- **The blind spot (R5-B-3):** the code check doesn't follow Prisma `include`, which hid 3 platform -> core reads and 1 billing -> core read. Counts taken without include-following understate.

**The work.**
1. Re-take the counts on the then-current tip, with include-following (P1-T1): R, Q, W, the User links and the core -> platform code dependencies.
2. Decide between (a) keeping the port, and (b) a "kernel" area for the shared machinery (Prisma client, logger, errors, company context, the audit writer, the Spaces client), read by every area, after which platform is only "who manages" (Company, User) and the flip becomes possible. Record it as an ADR amending ADR-019 and ADR-041.
3. If (b): move the machinery to the kernel; make `Document.uploadedBy` opaque and resolve `Ownership.owner` (opaque, or owner identity on Person, ADR-026's direction); declare the 6 `companyId` fields opaque or drop the relations; apply `454dada`; flip the two rows of `areas.ts` and `ruleInvariantFailures`; delete the ruled edge; repoint the port's three callers to call core directly.
4. If (a): nothing structural; the frozen pre-port crossings (`PRE_PORT_PLATFORM_TO_CORE`, 8 today) each get a removal step or a recorded reason.

**Estimate:** **7 to 11 engineer-days** for (b): 1.5–2 kernel design and rules revision with both failure modes re-proved; 1–2 re-mapping the 33 code dependencies (9 files, mostly map and import changes); 0.5 `Document.uploadedBy`; 0.5 (opaque) to 3 (Person) for `Ownership.owner`; 0.5 the `companyId` fields; 0.5 applying `454dada` with its tests; 0.5 removing the port; 1 golden-master and characterisation runs; plus the step 1 re-count, 0.5–1. **(a) is 1 to 2 days** (the re-count and the decision). **Confidence:** Low. The 33 dependencies were counted, not read for how hard each move is.

**Acceptance:**
1. An ADR records the choice, citing the re-taken counts by number, and says what would make the other choice right.
2. **If (b):** `RULED_EDGES` is empty and the test still fails on any platform -> core edge it no longer allows; no allowlist, snapshot or opaque entry is added except entries the ADR names by key; `ruleInvariantFailures` encodes "core reads nothing" (or "core reads only kernel"); both failure modes are re-proved with fresh edits by someone other than the author, and the allowlist diff is recorded.
3. **If (a):** the ruled edge is unchanged, still the only one, and still fails on a second; every entry left in `PRE_PORT_PLATFORM_TO_CORE` has a removal step or a recorded reason.
4. Either way: the golden master is identical to its base, and the user-writer characterisation test (`user-identity-writers.characterisation.test.ts`) and the 8-site characterisation tests pass unchanged.

## P1-PDF-FONT. The PDFs ask for "Inter" by a name that matches nothing (round 5 R5-A3-5)

**Added 2026-11-07 (brief 8 A).** It isn't in "Order at a glance", because this file is appended to and not edited. **Proposed order: with the template work** (the PDF template changes in Phase 1). It doesn't stand alone.

**The finding.** The `sukaan-web` PDF templates ask for the font by its literal name: `'"Inter", system-ui, -apple-system, "Segoe UI", Roboto, …'`. The templates are `components/pdf-html/InvoicePdfTemplate.tsx:101`, `PaymentReceiptPdfTemplate.tsx:59`, `BillPdfTemplate.tsx:84`, `OwnerInvoicePdfTemplate.tsx:32`, `OwnerReceiptPdfTemplate.tsx:76` and `UnitUtilityStatementPdfTemplate.tsx:79`, at `spike/tier2-m9-no-hard-delete`. But `app/layout.tsx` loads Inter through `next/font/google` with `variable: "--font-inter"`, which registers it under a **generated** family name. So `"Inter"` matches nothing unless Inter happens to be installed on the user's machine. **Every invoice and receipt PDF the client has received has therefore rendered in a fallback font** (Segoe UI on Windows). No number is wrong. It has simply looked wrong for a long time, and nobody saw it. Evidence: `TIER-2-deltas.md` §A-3 (the renders used the fallback, and Verdana as the wide worst case).

**The fix.** One line per template, best done as one shared constant: put the registered family first, `var(--font-inter), "Inter", system-ui, …`, so the loaded font is used and the rest of the stack stays as the fallback.

**Estimate:** under half a day, inside the template work.
**Acceptance:**
1. A rendered invoice and a rendered receipt show Inter. Check it in the browser's computed font, not by eye.
2. `INV-YY-NNNNNN` and the receipt number still fit on one line in every template (re-run the R5-A3-5 fit check with the real font).
3. The golden master is unchanged: the API doesn't render PDFs.

**Related, done in brief 8 A:** `src/utils/pdfGenerator.ts` (the dead pdfkit booking/ticket invoice generator, with no callers) is deleted from `sukaan-api` (`spike/b8-a-round5`). Nobody can reuse it by mistake now.

## P1-L update (brief 8 A)

Step 2 of P1-L is **decided: (b), the kernel split** (round 5 answers, R5-B-6), and it is scheduled before any `assoc` or `sales` code. ADR-019 and ADR-041 are amended to say so: the port and its ruled-edge machinery are removed by that task, and the two-file ADR-018 shim dissolves with it (R5-C-2). The design is brief 8 section J.

## P1-HOPS. The 21 crossings hidden behind unmapped files (round 7 R7-GU-1; Brief 9 GU)

**What:** Brief 9's GU built a check that follows imports through unmapped files. It found **21 existing crossings that no check could see**:
- **9 are core reading pm.** `BuildingController` and `UnitCompanyController` reach `Lease`, `Invoice`, `RentSchedule`, `Expense` and `FinancialPayment` through the unmapped report services.
- **The rest are books reading stock or shop.**

They predate Phase 0, and they break ADR-020, ADR-019 and ADR-041(d).

**Why it is a task, not a snapshot:** the owner ruled that these are findings to fix, not entries to hold (round 7). The hop check and its 21-entry shrink-only snapshot exist on the kernel proof (`spike/b9-gu-kernel`). This task brings each crossing to zero by repointing it through a lawful reader, and lands the hop check on the main line.

**Count:** 21. **Owner:** the Phase 1 architecture task owner, the same as P1-T1. **Acceptance:** the hop check runs on the main line with an empty snapshot.

## P1-LINT. The web app's lint cannot run (Brief 13 decision 18)

**What:** In sukaan-web, `npm run lint` calls `next lint`, which Next.js 16 removed, and the eslint config crashes when it is run directly. This is the case on the base branch, before any Brief 13 change. The web app therefore has no working lint.
**Fix:** migrate to an `eslint.config.mjs` flat config built on `eslint-config-next`, point the `lint` script at `eslint .`, fix or baseline the findings, and make lint a gate again. Brief 13's sections used a substitute flat config (kept in `C:\dev\sukaan-wt\.b13-s2-scripts\`), which is a starting point.
**Acceptance:** `npm run lint` exits 0 on the web line.

## P1-R9-24. Expense categories behind a Property Management port (round 9 R9-24; owner's ruling of 13 November 2026, evening)

**Ruling:** not built in Phase 0. "It closes 2 of 11 entries for a day and a half; the value is better spent elsewhere before real data arrives. Move it to Phase 1 WITH THE MEASURED NUMBER recorded, so nobody estimates it a third time."

**The measured number: 9 engineer-hours, range 7 to 13** (measured on `65a58c3` by reading every site, `docs/briefs/b17/p21s7-report.md`). Do not estimate it again; re-measure only if the sites below have changed.

**What:** default (a) of R9-24. Property Management keeps the expense category and its link to a Ledger Account; the books are told. It removes the books' last two allowlisted reaches into the category (2 of the 11 books-to-module code entries).

**The sites (5 writes, 6 reads):** `accounting.service.ts` `createLedgerAccount` (two writes, one read), `updateLedgerAccount` (one write), `getChartOfAccounts` (one read); `books.service.ts` `linkExpenseCategory`, `ensureExpenseCategoriesLinked` (two writes, three reads) and `resolveRef`, the `category:` kind (one read: the posting step).

**Why it is 9 hours and not 2, the three facts that decide the size:**
1. Two of the four producers of a category line are stock (a Supplier Bill debits its category's account), and stock may not read Property Management. So the `category:` reference stays in the books and is resolved through a Property Management port, inside the posting transaction, for every Expense and every Supplier Bill.
2. No "renamed" event exists. The books never rename a category. The real events are: created, linked, switched on, switched off.
3. The chart of accounts ends by linking categories. Behind a port that throws when unregistered, every test that reaches the chart must register the module ports: 15 test files found by search, probably 25 to 40.

**Money risk:** it is the line that picks the debit account of every Expense and every Supplier Bill. **Needs:** an independent ledger review; the golden master line for line.

**Acceptance:** the two allowlist entries are gone (11 to 9); an Expense and a Supplier Bill debit the same account as before, proven by the golden master; tests for created, linked, switched on, switched off, and the posting.

## P1-PHOTO-REMOVE. A saved gallery photograph cannot be removed (owner's ruling of 13 November 2026, evening: record as a defect, do not fix now)

**The defect:** no screen and no API route can remove a saved gallery photograph of a building. The form offers "Remove" only on a photograph just chosen, before saving. Once saved, it stays.

**How it was met:** in the demo, photographs saved before a fix were broken images and could not be taken off the building page. The whole demo was rebuilt from nothing to be rid of them.

**Why it matters (the owner's words):** "The first client who uploads the wrong photograph will hit the same wall, and the answer cannot be 'rebuild the database'."

**What it needs:** a remove control on each saved gallery photograph on the building form; an API route (or the existing building update accepting a list of photographs to drop) that removes the link and the stored file; the same for a unit's photographs and for replacing a cover photograph; a record of who removed what. The API response of the building stays as it is. **Size:** not measured.

**It is one instance of a family.** The owner named the family on 14 November 2026: *the system can record, but it cannot un-record.* This task is DEF-1a; DEF-1b (an entry in a unit's history) and DEF-1c (a recorded person) are the same wall and are `P1-UNRECORD` below. See `docs/spec/WHAT-WAS-SOLVED.md`, DEF-1.

## P1-UNRECORD. A mistake in live data cannot be taken out (owner's ruling of 14 November 2026: record as one family, do not fix now)

**The defect, in the owner's words:** "The system can record, but it cannot un-record. A mistake entered into live data has no correction and no removal. Today the only cure was to rebuild the database."

**The three known instances:** DEF-1a a saved gallery photograph (`P1-PHOTO-REMOVE` above); DEF-1b an entry in a unit's history — including the CORRECTION entries that a trial of "change start date" leaves behind — cannot be corrected or deleted; DEF-1c a recorded person cannot be deleted, by any route.

**How it was met:** four trial entries and one test person on the demo could not be cleared. The demo was rebuilt from nothing: 25 minutes. On a client's data there is no rebuild.

**What it needs:** a decision first, not code — for each kind of record, is the answer a correction (a new entry that supersedes, with who and why, as "change start date" now does), a soft removal that a reader can see was removed, or a hard delete restricted to platform staff. History and money records should get corrections, not deletions. Then one pattern applied to the three instances, and a rule that a new kind of record is not added until its un-recording is answered. **Size:** not measured.

## P1-MANDATE-ROLE. Units carrying an open mandate and no Property Management role (owner's ruling E of 14 November 2026, corrected)

**What is true**, measured on `5340557` (`docs/briefs/b17/mandate-money-read.md`), not assumed: every live unit gets an open mandate (ADR-023), so a unit can carry an open mandate while its building has no Property Management role for it — on the demo, six flats do. **And the Service Fee on rent is taken through the mandate:** `postOwnerRentCollection` (`src/services/owner-ledger.service.ts:185`) reaches the fee terms through `feeSettingsForUnit` (`src/areas/pm/mandate/mandate.service.ts:188-198`), which accepts a fee row only under the unit's open mandate. The mandate's own fields decide no amount — the rate lives on `UnitFeeSettings` — but whether the mandate exists decides whether the fee is taken at all.

**The earlier wording was wrong.** The sentence "nothing reads the mandate for money" was the condition the owner attached to deferring this item; it did not survive the check. The two live gaps it hid were closed on 14 November 2026 (the hand-entered rent payment and the fee-settings write now check the unit's role).

**What is left for Phase 1:** the mandate and the Property Management role are two records of the same fact and can disagree. Decide which is the truth and make the other follow it — either a unit outside the role carries no open mandate, or the mandate is kept and every money path asks the role (see the one-gate measurement, `docs/briefs/b17/one-gate-measurement.md`). Until then: no rent row and no fee row on a unit outside Property Management. **Size:** not measured.
