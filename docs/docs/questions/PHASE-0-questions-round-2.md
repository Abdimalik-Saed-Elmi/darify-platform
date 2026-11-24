# Phase 0 questions, round 2

**Date:** 2026-11-06
**Status:** **answered 2026-11-06** in `PHASE-0-answers-round-2.md`, and recorded as ADR-036 to ADR-047. Q1, Q4, Q5 and Q12(a) wait for the human's infrastructure.

~~For the human. There are 12 questions, and each has a default; if you leave one unanswered, its default stands.~~

**Supersedes** `docs/questions/PHASE-0-questions-round-2-DRAFT.md`. The appendix maps every draft item to where it went.

**Already decided, not asked again:**
- ADR-016 to ADR-035.
- D1 (2026-11-06): the demo seed may be extended, by adding only.
- D2: the area placements stand. Only the one the spec contradicts (Role Assignment, P1) is raised.
- D3: S6 is built and held. It ships with Tier 2 or Phase 1. Tier 1 is S1, S2 and S4.

**Spec citations:** `Plan` = Three-Line Platform Plan, `How` = How The System Works, `Q` = Management Questionnaire, `Review` = System Review and Growth Plan. Line numbers refer to the `pdftotext -layout` extraction.

## At a glance

| Id | Kind | Blocks | Subject |
|---|---|---|---|
| Q1 | CLARIFYING | Tier 1 deploy | Server facts: run DEPLOY-PATH S1–S7, plus four facts from off the server |
| Q2 | RECOMMENDATION | Tier 1 deploy | Hot-fix on the live code (option a), and the deploy details |
| Q3 | RECOMMENDATION | Step 1b; gate item 4 | A separate baseline cutover before step 1b, carrying Tier 2 and S6 |
| Q4 | CLARIFYING | Step 1b; the Q3 pre-checks | Production database access, the approver and the operator |
| Q5 | CLARIFYING | Step 1b (the snapshot) | Which law applies, client contracts, who to tell after a breach |
| Q6 | RECOMMENDATION | Step 1b; step 5 | Placeholder emails: a domain report replaces pattern matching |
| Q7 | RECOMMENDATION | Step 1b; gate item 6 | The anonymisation defaults, approved as one |
| Q8 | RECOMMENDATION | Step 1b; trust in the gate for steps 8 and 9 | Mask register review and the harness questions |
| Q9 | RECOMMENDATION | Merging step 2; steps 11 and 12 | Architecture-test rules |
| Q10 | RECOMMENDATION | Steps 6, 7 and 12 | Spec alignment: the Ownership Share name, the Entitlement shape, a Unit Event authoriser, ADR-001 |
| Q11 | RECOMMENDATION | Non-blocking (Phase 1 fix design) | Owner money policy for M6 and M10 |
| Q12 | RECOMMENDATION | Non-blocking (one urgent action) | Security and company-access follow-ups |

---

## BLOCKING

### Q1 [CLARIFYING] Server facts before any Tier 1 deploy
**Blocks:** the Tier 1 deploy.

**The question.** Run commands S1–S7 in `docs/findings/DEPLOY-PATH.md` (the section "Commands to run on the droplet") and paste the output. All of them are read-only. Then answer four things the server can't tell us:
1. Why has the deploy SSH login failed since 2026-10-06? Was the key rotated on purpose, or lost? Who holds root on the droplet?
2. What serves the web app? Is any API served from Vercel (`vercel.json`)? Every frontend deploy workflow has failed since 2026-06-14.
3. Is the admin **Run now** button how invoicing and reminders run today? Does any runbook, script or bookmark pass `?companyId=`? Does the client believe invoicing and reminders run automatically?
4. Is `skynova.dev` still used?

**Why it matters.**
- The baseline `deploy.sh` restarts `PM2_ID=property-server`, which is pm2 id 11, and that process is stopped. The last successful deploy restarted id 14, named `skysafar-server`. So a Tier 1 deploy could report success and reach no user (DEPLOY-PATH §3).
- S2 is in the frontend, and we don't know what hosts it (DEPLOY-PATH §4).
- With the scheduler off, Run now is the live invoicing path (CODE-ANSWERS-ROUND-1.md).

**Default if unanswered.**
- We assume the API is pm2 id 14, running `/root/server-skyproperty` at `aebf690`, with the scheduler off.
- **No process is restarted until the S3 and S4 output confirms it.**
- The S2 wildcard and `skynova.dev` stay allowed (TIER-1 R1, R4).

**Unblocks:** Q2; narrowing S2 to exact hosts; the bake watch-list.

### Q2 [RECOMMENDATION] Tier 1 goes out as a hot-fix on the live code
**Blocks:** the Tier 1 deploy (gate item 3), which starts the ADR-017 clock.

**The proposal: option (a).**
- **Port the fixes.** Cherry-pick S1 and S4 onto the droplet's actual HEAD (expected to be `aebf690`) in `aksitsinc/server-skyproperty`. Re-cut S1's `membership-expiry` pair, because that code is different at `aebf690`, and re-run the tests there.
- **Restart the right process.** Restart the process Q1 identifies, by **id**.
- **Deploy S2** wherever Q1 says the web app is served.
- **Keep the new repos out of the deploy.** Add no deploy secrets to `sukaan-api` or `sukaan-web`, and disable their deploy workflows until Q3 is settled. With secrets in place, a push would `git pull` the droplet's own origin and ship `aksitsinc` `main`, not the fix (DEPLOY-PATH §5).
- **Confirm S1 as built.**
  - `?companyId=` is **ignored for everyone**, because `/admin` is ADMIN-only and no platform path used it.
  - `membership-expiry` Run now only processes the caller's own Company.
- Who deploys, and when?

**Why it matters.** Option (b), cutting over now, ships six weeks of money code inside the "security" bake: the books engine, and 11 new unique indexes through `prisma db push`. That is what ADR-017's clean bake exists to avoid (DEPLOY-PATH §2, "The cutover").

**Default if unanswered.**
- Option (a), deployed by the root holder on the first working day after the Q1 output arrives.
- Not between the 1st and the 3rd of a month, when Run now invoicing is likely to be in use.
- The bake clock starts when the later of the API and web deploys lands. Smoke tests are as in TIER-1-fixes.md.

**Unblocks:** gate item 3; the three-working-day bake.

### Q3 [RECOMMENDATION] The baseline code gets its own cutover before step 1b
**Blocks:** step 1b; gate item 4 (Tier 2); when S6 ships (D3).

**The question.** Nobody has decided when `bb33179` (sukaan-api) reaches production. There are two options:
- **(i) A separate baseline cutover.** It happens after the Tier 1 bake and before the snapshot, and it carries `bb33179`, Tier 1, S6 and Tier 2.
- **(ii) Fold it into the Phase 0 cutover.**

**Why it matters.**
- The harness and every Phase 0 step are built and compared on `bb33179`. Production runs `aebf690`, which is 218 files and 79 → 96 models behind (DEPLOY-PATH §2).
- Under (ii), the step 1b golden master would prove the code "unchanged from code users never ran". The one cutover (ADR-017) would also carry the books engine, the `db push` of 11 unique indexes and Phase 0 all at once.
- A snapshot of `aebf690` data may also hold no Book postings at all [inference], so the rehearsal's trial balance would be trivial.

**Default if unanswered: (i).**
1. A fresh clone of sukaan-api on the droplet, not a `git pull`, because the histories are unrelated.
2. `PM2_ID` set to the real process.
3. **Before `db push`:** the M2/M3 duplicate survey, and a duplicate check for every one of the 11 new unique indexes (Q4).
4. The books catch-up is run, followed by the health check.
5. A bake that spans **one month-end invoicing run**.

Tier 2 (ADR-034: M1, M2, M3, M9 and the M4 alarm) is **approved** and lands in this cutover with S6. The step 1b snapshot is taken after that bake.

*Alternative:* Tier 2 bakes separately after the cutover. That is cleaner, but later.

**Unblocks:** step 1b; gate item 4; shipping S6; two masks removed (M2, M3).

### Q4 [CLARIFYING] Production database access, and who runs the anonymiser
**Blocks:** step 1b; Q3's checks before `db push`.

**The questions.**
- Where is production MongoDB hosted (Atlas or self-managed, and in which region)? Which version is it, and is there a secondary?
- Who creates a temporary read-only user?
- Can you provide production API logs for `P2002` errors on `Invoice_companyId_invoiceNumber_key`?
- Who **approves** an anonymisation run, and who **operates** it? Is there a second person for the spot-check?
- Do you confirm that AI agents never run the anonymiser, and never see raw data or the key?
- Are membership rows edited directly in the database, or through a billing UI outside `Frontend/`?

**Why it matters.**
- The only credential on this machine points at a development database: 1 Company, 2 Invoices.
- The anonymisation procedure can't start without these answers (ANONYMISATION-procedure.md §7: Q-A2, Q-A3, Q-A6, Q-A13).
- These read-only queries are queued and waiting for access:
  - the M2/M3 survey;
  - S6 Q1–Q4;
  - scheduler Q1–Q6;
  - M6-E1..E3 and M10-E1;
  - the L4 check (does any Company hold two currencies?);
  - the answers-file §4.3 count of Units with no Owner.

**Default if unanswered.**
- You approve. One named Sukaan engineer operates, and you do the spot-check.
- **Agents never connect to production.** The operator runs the queued queries and pastes back only aggregate output.
- The dump is taken from a secondary on the isolated host (procedure §2).

**Unblocks:** the anonymisation run; the M2/M3 survey; L4; the Q3 index pre-check.

### Q5 [CLARIFYING] Law and client contracts for the snapshot
**Blocks:** step 1b (taking the snapshot).

**The questions.**
- Which data-protection law applies: Somalia's Data Protection Act 2023, Somaliland's law, or GDPR (for diaspora residents)?
- Do client contracts allow their data to be used for testing once anonymised, or must clients be told first?
- After a breach, who must be told besides you?

**Why it matters.** The procedure treats this as a precondition (ANONYMISATION-procedure.md §7: Q-A1, Q-A12). The spec doesn't cover it.

**Default if unanswered.**
- The strictest plausible regime: no raw copy exists outside production and the isolated host.
- **This is the only default that waits.** No snapshot is taken until you confirm the contracts allow it, or that clients have been told. Step 1a work continues on the demo seed in the meantime.
- After a breach, you are told the same day.

**Unblocks:** the snapshot and the rehearsal.

### Q6 [RECOMMENDATION] Placeholder emails: a domain report instead of a pattern
**Blocks:** step 1b (anonymiser question Q-A7 was the hard stop); step 5 (the Person backfill).

**The proposal.**
- Drop the "placeholder pattern" predicate. Instead, the operator produces in production a count of Owner User emails **grouped by domain**, and you mark the fabricated domains.
- Amend ADR-022 and ADR-024 condition 3: "matches a placeholder pattern" becomes "is on a domain marked fabricated".
- The anonymiser keeps public webmail domains as they are and pseudonymises the rest consistently, so the grouping survives.

**Why it matters.**
- No pattern exists in the code. Staff typed the addresses by hand, because `User.email` is globally `@unique` and owner creation made an email compulsory (CODE-ANSWERS-ROUND-1.md).
- ADR-022, ADR-024 and the procedure all assume a pattern that doesn't exist.

**Default if unanswered.**
- The domain report, as proposed.
- Until the domains are marked, emails are copied as they are and the Persons are flagged for review (the ADR-022 fallback). If you mark a domain later, nothing already on it is linked.
- Q-A7 is answered "no pattern; domain list instead", so the anonymiser may start.

**Unblocks:** the anonymisation run; step 5 amendments (b) and (c).

### Q7 [RECOMMENDATION] Approve the anonymisation defaults as one
**Blocks:** step 1b; gate item 6 (the procedure approved).

**The proposal.** Accept the procedure's defaults (ANONYMISATION-procedure.md §7):
- **The key:** the HMAC key is destroyed at the end of the run, with no escrow (Q-A4).
- **The archive:** one encrypted object in a Sukaan-controlled bucket that only you can decrypt. It is kept until the cutover plus 30 days, and is restored only to a cloud replica set, never to a laptop (Q-A5).
- **Message and log collections:** AuditLog and the messaging collections are **scrubbed and kept** (Q-A8, Q-A9). ADR-024 condition 1 is read from the owner-occupied label, which only `ensureTenantProfileForOwner` writes, so AuditLog *could* be excluded if you prefer safety to fidelity.
- **HR and payroll** are included, pseudonymised, because payroll feeds the trial balance (Q-A9).
- **Client Companies:** their names, domains and contacts are pseudonymised (Q-A10).
- **Collections not in the schema** (for example `RentPayment`) are excluded (Q-A11).

**Default if unanswered:** all approved as listed.

**Unblocks:** gate item 6.

### Q8 [RECOMMENDATION] Mask register review and harness questions
**Blocks:** step 1b (the ADR-016 review); trusting the gate for steps 8 and 9.

**The proposal.**
- **H1. The mask register.** Approve entries R1–R4, which are 4 of the 10 allowed (PHASE-0-mask-register.md). At the rehearsal, R2 ranks only the stamps the harness wrote, and real `createdAt` values from the snapshot are compared raw.
- **H2. Invoice and receipt numbers.**
  - They stay **compared, not masked**, as built.
  - Any new `crypto.randomInt` caller gets its own stream in a reviewed harness commit, **never a mask**.
  - Tier 2 (Q3) removes this dependency.
- **H3. The rehearsal.**
  - Its frozen instant is the snapshot's newest write plus one day.
  - The ledger agent proposes the Owners and the period from aggregate counts, by pseudonym: the last closed month, the five most active Owners, and every Owner with a change of Owner in that month.
  - You approve the list.
- **H4. Backfills.** Every Phase 0 backfill runs inside the harness through `GM_BEFORE_EXERCISE`, both in CI and at the rehearsal.
- **H5. Coverage.**
  - The seed and scenario gaps are closed by harness revision 3 (`docs/plans/PHASE-0-harness-proof.md`).
  - Middleware and manager scope are covered by step 11's tests for each route group.
  - Concurrency is out of the golden master's scope; it belongs with M2 in Tier 2.

- **From harness revision 3:**
  - **H6. Deleted fee settings mean no fee.** If fee settings are soft-deleted, the Unit charges no fee. Should step 8's Mandate keep that rule? The default is yes. The Mandate records the deleted fee as history with `fees_are_assumed=false`, and it charges nothing.
  - **H7. The kept part of a partial WaafiPay refund.** Known-bugs row 11: today it is booked as the Company's Other Income. The default is to pin it as it is, with the correct treatment (it stays against the Invoice and the Owner) decided in Phase 1.
  - **H8. Document counts in the manifest.** These counts make the gate fail on any extra or missing document in a collection the outputs reference. The default is to keep them; that is stricter, and the NOTE line explains why the diff looks large.
  - **H9. Probing M1.** M1 is a webhook amount that differs from the transaction's. The default is yes: add the probe now as a known bug, and its output flips when Tier 2 fixes M1.
  - **H10. A seed fix that changes an existing record.** The CLI text says "40 Units", and Waberi Heights stores `totalUnits: 12`. The default is no: leave both until the human says otherwise, because D1 allows adding only.

**Why it matters.** ADR-016 requires your review before the first baseline.

**Default if unanswered:** all of the above.

**Unblocks:** step 1b; the ledger sign-off for steps 8 and 9.

### Q9 [RECOMMENDATION] Architecture-test rules
**Blocks:** merging step 2 into `phase-0/boundaries`; steps 11 and 12.

**The proposal.**
- **(a) P1:** Role Assignment goes in **platform**. StaffAssignment stays in pm until step 11 backfills it. The spec says "Modules may read the shared core. They may never read each other" (Plan:1184), and "Move this unit…" belongs to the core (Plan:1132).
- **(b) P2 and draft item D2:** the **Entitlement store goes in platform**, and the plan catalogue stays in billing. Billing writes Entitlements, and Modules read them. The plan-limit check becomes a platform port. The spec says the check runs "in the service layer inside each module" and "must give one answer" (Plan:1090, 1162).
- **(c) P5:** add **empty `assoc` and `sales` areas** now, with their rules: each reads platform, core and books, and they don't read each other (Plan:1315).
- **(d) Draft item D1:** Modules, utility and shop **may read stock and hr**, and the 6 schema and 19 code allowlist entries this costs are deleted. CONTEXT.md says any Module may use a Shared Capability. Stock and hr may not read Modules.
- **(e) D4:** the SmsBatch and SmsMessage reference to a Building becomes opaque, the same rule as for the audit log (platform reads nothing).
- **(f) D5:** `User.utilityCompany` and `User.utilityCompanyIds` stay on the allowlist and move in Phase 1.
- **(g) D6:** journal-line dimensions that point at core (Unit, Owner) stay typed. Those that point at a Module or a Shared Capability (`supplierId`) become opaque, like `sourceId`.
- **(h) D7:** books' 107 read-only reconciliation reads of Source Documents are tolerated on the shrink-only allowlist. They are inverted before any `assoc` code arrives in Phase 2.
- **(i) D8:** the mirror snapshot also covers platform and books models.
- **(j) D9:** an id-named `@db.ObjectId` field with no declared relation counts as a stored link, as built.
- **(k) D10:** routes, reports and exports stay unchecked in Phase 0 and are recorded as a gap. Phase 1 adds checks for them alongside the service-layer role checks. The spec calls these "the surfaces teams forget" (Plan:1101).
- **(l) D11:** stale allowlist and snapshot entries **fail the build**, as built.

**Why it matters.** (a) and (b) are where the design contradicts the spec (SPEC-RECONCILIATION P1, P2). (d) and (l) are rules the builder already chose without a decision.

**Default if unanswered:** (a) to (l) as stated.

**Unblocks:** merging step 2; the homes for steps 11 and 12.

### Q10 [RECOMMENDATION] Spec alignment before steps 6, 7 and 12
**Blocks:** step 6 (a field name), step 7 (the Unit Event shape) and step 12 (the Entitlement shape).

**The proposal.**
- **(a) P4: one name for two things.**
  - Ours becomes **Owner's Share** (field `ownerShare`): the fraction of a Unit that one Owner holds.
  - The spec's slice per building (Plan:303-305) becomes **Participation Quota**, and it arrives with associations in Phase 2.
  - Not "Unit Entitlement", because that clashes with **Entitlement**.
  - CONTEXT.md is updated before step 6.
- **(b) P3 and L3: the Entitlement record.**
  - It gets a `source`: plan, add-on, trial, manual override or grandfathered.
  - An append-only `EntitlementChange` log records the actor, the reason and an optional payment reference, and there is a derived current-use state.
  - Its status can *hold* trial, active, past due, read-only, suspended and archived (Plan:1041-1067). Phase 0 uses only on and read-only.
  - ADR-008 stands: the locked state is shown, not hidden (Plan:1098).
- **(c) A Unit Event authoriser:** an optional `authorisedByPersonId` on Unit Event, left null in the backfill (Plan:943). ADR-032 limits event *types*, not fields.
- **(d) L1: amend ADR-001 now.** Runtime money rules, such as ring-fenced association accounts (Plan:456-457, 1354-1356), are enforced in the posting service inside a transaction, not by an index or a build test. They are built in Phase 2.

**Why it matters.** Each of these is cheap while the field or model is new, and costly to retrofit (SPEC-RECONCILIATION).

**Default if unanswered:** (a) to (d) as stated.

**Unblocks:** steps 6, 7 and 12.

---

## NON-BLOCKING

### Q11 [RECOMMENDATION] Owner money policy for the Phase 1 M6 and M10 fixes
**Blocks:** nothing in Phase 0, which reproduces both bugs (known-bugs rows 9 and 10). It fixes the design of the Phase 1 tests (M6-T1..T3, M10-T1..T4).

**The proposal.**
- **M6-Q1.** Rent for a period before a change of Owner, collected after the change, goes to the Owner whose Ownership covers the rent period, at that Management Mandate's Service Fee. If a sale assigns arrears to the buyer, that is recorded explicitly on the new Mandate and never inferred.
- **M6-Q2.** A back-dated change of Owner is allowed only as a correction.
  - It reverses and re-posts the Owner side of the open Invoices it covers.
  - If covered rent has already been paid out, it is refused until an Owner-to-Owner transfer is recorded.
  - The February Management Charges are re-issued under the same rule.
- **M6-Q3.** When a change of Owner splits a period, the whole period goes to the Owner holding the Unit on its first day. This matches today's Management Charge rule.
- **M10-Q1.** A FIXED Service Fee is charged per rent period.
  - It is accrued in proportion to the rent collected and computed cumulatively, so it is exact to the cent once the period is fully paid.
  - This fits the spec's "commission on collection" (How:253-262) and "a fixed amount per unit" (Q:126).
- **M10-Q2.** Historical over-charges are refunded in Phase 1 as dated correction documents, counted by M10-E1, never by recomputing old rows.

**Why it matters.**
- Rent is silently credited to the wrong Owner, and the health check reports 0 mismatches.
- A FIXED fee is charged in full on every part-payment (M6-M10-owner-money-defects.md).

**Default if unanswered:** all of the above.

**Unblocks:** the Phase 1 fix design. It also confirms that step 8's Mandate must carry an addressable fee basis.

### Q12 [RECOMMENDATION] Security and company-access follow-ups
**Blocks:** nothing in the Phase 0 gate, but item (a) is urgent anyway.

**The proposal.**
- **(a) Do this today.** `copyData.js` holds a hard-coded `mongodb+srv` credential, both in the history and at `main` of `aksitsinc/server-skyproperty` (DEPLOY-PATH §1).
  - Rotate that database user now and treat it as compromised.
  - Check the repo's visibility.
  - Once the credential is rotated, no history rewrite is needed.
- **(b) F1:** every upload is `public-read` (`lib/digitalocean-spaces.ts:295`), including tenant ID scans. This moves to **Tier 2**:
  - New uploads become private and are served by signed URL.
  - Existing objects other than logos are switched to private in one batch.
- **(c) F2, R7, R9:** the token blacklist is held per process, and `blacklistAllUserTokens` revokes nothing. This is for Phase 1, or Tier 2 if Q1 shows more than one API instance.
- **(d) The S2 residual risks:**
  - R1 and R4 are narrowed once Q1 is answered.
  - R2 (an unbounded body read) and R3 (no upstream timeout) go to Tier 2.
  - R5 and R6 go to Phase 1.
- **(e) Memberships and the company switch:**
  - **C1.** Confirm S6's policy: a cancelled membership keeps access until its end date, and immediate revocation stays `Company.isActive=false`.
  - **C2.** A switched-off Company stays read-only, with login allowed, until ADR-008 in Phase 1. Its missing audit log is added then.
  - **C4.** `CompanyController.ts:513` may disable a Company whenever an update leaves out `isActive`. Investigate it now as a defect, against what the edit page sends.
  - **C5.** A platform-staff trigger for `membership-expiry`, in Phase 1.
- **(f) F3:** the utility portal's Automation page returns 404. It goes on the Phase 1 backlog.

**Default if unanswered:** (a) to (f) as stated.

**Unblocks:** the Tier 2 scope; the Phase 1 backlog.

---

## Appendix: folded, deferred or dropped

| Item | Disposition |
|---|---|
| A1 Spec PDFs | Dropped: answered. The PDFs are in place, and gate item 2 passes (SPEC-RECONCILIATION) |
| A2 Placeholder pattern | Merged into Q6 |
| A3 Approver, operator and agents | Merged into Q4 |
| A4 Production Mongo hosting and read-only user | Merged into Q4 |
| A5 Data-protection law and contracts | Merged into Q5 |
| A6 Key and archive handling | Merged into Q7 |
| A7 Spaces endpoint and `skynova.dev` | Merged into Q1 (S7 and item 4); the follow-up is in Q12(d) |
| A8 Tier 1 go-ahead, who and when | Merged into Q2 |
| B1–B5 | Merged into Q1; superseded by DEPLOY-PATH S1–S5 |
| B6 Vercel | Merged into Q1 (item 2) |
| B7 What the client believes about automation | Merged into Q1 (item 3) |
| B8 Where the 08-18 → 11-06 commits are | Dropped: answered by DEPLOY-PATH §1 and §6 (`337d6fc`, 2026-09-02) |
| C1 Cancel policy | Merged into Q12(e) |
| C2 `isActive` keeps login | Merged into Q12(e); the behaviour change is deferred to Phase 1 (ADR-008) |
| C3 Billing UI or direct database edits | Merged into Q4 |
| C4 `CompanyController:513` | Merged into Q12(e) |
| C5 Platform trigger for `membership-expiry` | Merged into Q12(e); deferred to Phase 1 |
| D1 Modules reading stock and hr | Merged into Q9(d) |
| D2 Plan-limit port | Merged into Q9(b), with P2 |
| D3 Role Assignment area | Merged into Q9(a), with P1 |
| D4 SmsBatch Building reference | Merged into Q9(e) |
| D5 `User.utilityCompany` | Merged into Q9(f) |
| D6 Journal-line dimensions | Merged into Q9(g) |
| D7 Books reading Source Documents | Merged into Q9(h) |
| D8 Mirror snapshot for platform and books | Merged into Q9(i) |
| D9 Implied ids as links | Merged into Q9(j) |
| D10 Reports and routes unchecked | Merged into Q9(k) |
| D11 Stale entries fail the build | Merged into Q9(l) |
| D12 Judgement-call placements | Dropped: answered by D2 (they stand; only P1 is raised) |
| E1 AuditLog and ADR-024 condition 1 | Merged into Q7 |
| E2 Excluding logs; HR included | Merged into Q7 |
| E3 Pseudonymising Companies | Merged into Q7 |
| E4 Excluding unmapped collections | Merged into Q7 |
| E5 Breach notification | Merged into Q5 |
| F1 Public-read uploads | Merged into Q12(b) |
| F2 Per-process blacklist; revoke does nothing | Merged into Q12(c) |
| F3 Utility Automation page 404 | Merged into Q12(f) |
| F4 `copyData.js` credential | Merged into Q12(a) |
| G1 Read-only production user and logs | Merged into Q4 |
| G2 §4.1 | Dropped: answered by the schema (`User.email` is globally `@unique`) |
| G2 §4.3 | Default stands (ADR-023 `backfill_assumed`); counted through the Q4 queries |
| G2 §4.4 | Deferred to Phase 1, because it matters only for the collection rename (ADR-021) |
| H1–H5 | Merged into Q8 |
| Harness revision 3 questions 1–5 | Merged into Q8 as H6–H10 |
| I1 Build S6 | Dropped: answered by D3 (held; ships in the Q3 cutover) |
| I2 S1: ignore the parameter, or allow GLOBAL_ADMIN; callers passing `companyId` | Merged into Q2 (confirm) and Q1 (item 3) |
| I3 Amend ADR-022 and ADR-024 to the domain report | Merged into Q6 |
| I "Scheduler" row | Merged into Q1; superseded by DEPLOY-PATH §6 |
| I "Fact 4.1" row and "Collection names" row | Dropped: answered |
| P1, P2, P5 | Merged into Q9(a), (b) and (c) |
| P3, P4 | Merged into Q10(b) and (a) |
| L1 | Merged into Q10(d); built in Phase 2 |
| L2 Usage counts to billing | Deferred to Phase 1 (subscriptions): Modules publish to a platform usage snapshot |
| L3 Entitlement states | Merged into Q10(b) |
| L4 Multi-currency | The data check is merged into Q4; the decision is deferred to Phase 1 |
| T1 "management fee" in the accounting guide | Deferred to Phase 1, with the UI rename (ADR-002) |
| T2 "Premium modules" wording | Deferred to Phase 1, as a commercial decision; no code impact |
| M6-Q1..Q3, M10-Q1..Q2 | Merged into Q11 |
| DEPLOY-PATH: cutover choice, `PM2_ID`, frontend host, SSH credential loss, workflows deploying the wrong origin | Merged into Q1 and Q2 |
| TIER-1 questions 1–5 and residual risks R1–R9 | Merged into Q1, Q12(c), (d), (e) and (f). R8 is dropped (dead code, already logged) |
| Anonymisation Q-A1 to Q-A14 | A1 and A12 → Q5; A2, A3, A6 and A13 → Q4; A4, A5 and A8 to A11 → Q7; A7 → Q6; A14 → Q12(b) |
| S6 finding questions 1–3 | Merged into Q12(e) and Q4 |
| ADR-034 Tier 2 decision (gate item 4) | Merged into Q3 |
| SPEC-RECONCILIATION: pm → utility crossing not in any ADR | Builder action: note it in ADR-011 |
| SPEC-RECONCILIATION: Mandate terms; Phase 2 association money | Deferred to Phase 1 and Phase 2 |
