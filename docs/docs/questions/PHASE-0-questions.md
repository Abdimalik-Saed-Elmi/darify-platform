# Phase 0 questions — round 1

**Date:** 2026-11-06
**Scope:** Phase 0 only (mandate §2.5 and §6, as interpreted by ADR-001 to ADR-015). No Phase 1, 2 or 3 business rules are asked here.
**Prepared by:** `interrogator`, run non-interactively. Each question carries its own default, so no work waits on an answer.

**Sources.** I read `SUKAAN-BUILD-PROMPT.md`, `CONTEXT.md`, ADR-001 to ADR-015, the five reports in `docs/conventions/`, and the code where a claim needed checking.

**The specification is missing.** `docs/spec/` does not exist, so none of the five PDFs the mandate names could be read or cited. Some answers below may already be in the plan PDF (`Sukaan-Three-Line-Platform-Plan.pdf`). Those questions say so. If the plan answers one, reply with the page reference and it will be recorded as an ADR without further discussion.

**Nothing here re-opens a decision.** Each question asks only what an ADR leaves open, and names that ADR.

## Ranked index

| Rank | ID | Title | Group | Kind |
|---|---|---|---|---|
| 1 | Q0.1 | What the golden-master gate actually compares | Blocking | Recommendation |
| 2 | Q0.2 | Hotfixes and the production cutover while Phase 0 runs | Blocking | Clarifying |
| 3 | Q0.3 | Whether existing API responses are frozen | Blocking | Recommendation |
| 4 | Q0.4 | Areas for the models no ADR places | Blocking | Recommendation |
| 5 | Q0.5 | How the architecture test treats "mirror" link lists | Blocking | Recommendation |
| 6 | Q0.6 | Whether existing collections are renamed with area prefixes | Blocking | Recommendation |
| 7 | Q0.7 | Whether a Person belongs to one Company, and placeholder emails | Blocking | Clarifying |
| 8 | Q0.8 | Which Units get a Mandate, and the head-office assumption | Non-blocking | Clarifying |
| 9 | Q0.9 | Owner-occupiers: one Person or two | Non-blocking | Clarifying |
| 10 | Q0.10 | What a change of Owner does to the Mandate | Non-blocking | Recommendation |
| 11 | Q0.11 | Where a Person's details live after the backfill | Non-blocking | Recommendation |
| 12 | Q0.12 | Existing Companies' Entitlements, and who uses the switches | Non-blocking | Clarifying |

---

## Blocking

These stop the first commits of Phase 0: the characterisation harness, the first schema change and the architecture test. Each still has a default and a date after which work proceeds on it.

### Clarifying questions (only management can answer)

### Q0.2 — Hotfixes and the production cutover while Phase 0 runs

**Blocks:** cutting the Phase 0 branch, and the release plan.
**Why it matters:** "Nothing else in flight" could mean that production gets no fixes at all for the length of Phase 0, yet the code review found live security problems. Examples: a company administrator can run invoice generation and tenant reminders against another company, and an image-fetching endpoint can be used without logging in to fetch any web address.

**Options**
- **A.** Freeze production code completely until Phase 0 merges. — Simplest, and the golden master never moves, but the known security problems stay live for the whole of Phase 0.
- **B.** Before the branch is cut, fix only the short security list and deploy. After that, allow emergency fixes only. Each emergency fix goes to production, is merged straight into the Phase 0 branch, and the baseline output is captured again before and after it. — The security problems close first, and the gate stays meaningful.
- **C.** Allow normal fixes throughout. — Breaks "one pass" and makes the byte-identical comparison hard to trust.

Separately: Phase 0 goes to production as **one cutover**, after the rehearsal ADR-013 describes, not commit by commit. Commits stay separate so they can be reverted, but they are deployed together.

**Recommendation:** B, with a single cutover. The security fixes are small and sit outside the moved structures, and closing them before the baseline means they never have to be merged mid-flight.
**Default if unanswered:** A, with an emergency exception that works as in B, and a single cutover. I stop waiting when the characterisation harness is ready to take its first baseline.

### Q0.7 — Whether a Person belongs to one Company, and placeholder emails

**Blocks:** the Person collection and its backfill.
**Why it matters:** Today every Tenant and every Owner login belongs to exactly one client Company. If a Person can be shared across Companies, then two competing management companies would see the same person's record. Separately, the system requires a unique email for every Owner login, so staff may have made up emails for Owners who have none, and copying those into Person would carry fake data into the core identity.

Please also confirm two facts:
1. Does any real Owner or Tenant deal with **more than one** client Company on Sukaan today?
2. Do some Owner logins have **made-up emails**? If so, is there a recognisable pattern, such as a shared domain or a phone number used as the email?

**Options**
- **A.** A Person belongs to one Company. The same human at two Companies is two Persons. Email and phone are not unique on a Person. — This matches how Tenants already work, and no data crosses between Companies.
- **B.** A Person is shared across the platform and matched between Companies. — Needs consent and privacy rules, and needs the matching ADR-003 put off.

**Recommendation:** A. It changes nothing anyone can see, and B can be added later as an explicit link between Persons.
**Default if unanswered:** A. Every email is copied to Person exactly as it is, and Person has no uniqueness rule on email. If you give a placeholder pattern, matching emails are left blank on the Person and stay on the login. I stop waiting when the Person schema commit is written.

### Recommendations (second opinion wanted)

### Q0.1 — What the golden-master gate actually compares

**Blocks:** the characterisation harness, which is the first step of Phase 0.
**Why it matters:** ADR-013 says the gate compares "JSON and PDF bytes". However, every PDF in the system is drawn **in the user's browser** (the page is captured as an image and wrapped in a PDF), and the owner statement and trial balance have no PDF at all. A browser-made PDF also stamps its creation time, so its bytes differ on every run even when nothing has changed.

Some outputs also change on every run because of existing bugs, which the mandate says not to fix in Phase 0. Examples: invoice numbers are random, invoice status is worked out from the current time, and generated keys and the order of rows with the same timestamp vary between runs.

**Options**
- **A.** The gate compares the server's outputs as JSON. For the four critical paths, that is the data each screen and PDF is drawn from. Volatile fields are masked, and every mask is listed in the harness with the reason for it. Known bugs are **reproduced, not fixed**: if a Phase 0 change makes a bug's output differ, that counts as a failure. The harness runs one request at a time, so race bugs such as duplicate receipt numbers can't make it flaky. — This is exact, repeatable and cheap to run. If the frontend is untouched (Q0.3 A), the same data produces the same PDF.
- **B.** A, plus a headless browser that renders the four PDF templates before and after, compared as images rather than bytes. — Gives extra assurance about the printed output, but it is slow and font rendering makes it flaky. The headless browser is already a frontend dependency, so nothing new is added.
- **C.** Literal PDF byte comparison. — Not achievable without changing how PDFs are made, which would itself be a change of behaviour.

**Recommendation:** A in CI on every commit, and B once at the cutover rehearsal only. That gets most of the assurance for the least ongoing cost.
**Default if unanswered:** A. ADR-013 gets an amendment note that says "PDF bytes" means the data each PDF is drawn from. I stop waiting when the harness's first commit is ready.

### Q0.3 — Whether existing API responses are frozen

**Blocks:** how the `backend` and `frontend` work is split.
**Why it matters:** Rents and the Management Charge rate move off the Unit (ADR-005), and identity moves to Person. About fifteen frontend files read these fields straight from a Unit, and the existing unit create and edit forms send them. The work is very different depending on whether the server keeps answering in the old shape, or the screens are changed to read a new one.

**Options**
- **A.** Freeze every existing endpoint. Each one returns the same shape and values as before, and accepts the same input. The server reads and writes the moved fields in their new homes and puts the old shape back together. The frontend changes only to add the new admin console. — The JSON golden master (Q0.1) then proves "no screen changed" directly, and the frontend diff for existing screens is zero.
- **B.** Let responses take the new shape and update the screens to match. — More files change, and the only proof that nothing changed is the screens looking the same.

**Recommendation:** A. It is what mandate §2.4 already implies ("never change the meaning of an API response"), and it keeps Phase 0 a backend-only change apart from the console.
**Default if unanswered:** A. I stop waiting when the first field-move commit is written.

### Q0.4 — Areas for the models no ADR places

**Blocks:** the architecture test, which needs every model assigned to exactly one area.
**Why it matters:** The ADRs place core, `pm`, `books`, `billing` (subscriptions only), `utility`, `shop`, `stock` and `hr`. A large group is still unassigned, and almost everything depends on it:
- the Company itself and its settings and branding
- User (logins)
- the audit log
- notifications, SMS, WhatsApp and email
- maintenance requests
- expenses and expense categories
- the unit-type catalogue

The plan PDF's module-boundary section may already settle this.

**Options**
- **A.** Add a seventh area, `platform`, for the Company, its settings, User, the audit log and the messaging machinery. Every area may read it, and it reads nothing. Maintenance requests and expenses go to `pm`, because they link to Leases, Tenants and Owner charges today. The unit-type catalogue goes to core, without its Management Charge rate, which ADR-005 already sends to `pm`. — Core stays exactly the mandate's list, and Association Management can build its own maintenance in Phase 2.
- **B.** Put the Company, its settings and User in core, and leave everything else as in A. — No new area is needed, but core then holds things that aren't property records, against the mandate's core list.
- **C.** Put maintenance and expenses in a shared area now, like `stock`. — This decides a Phase 2 question early.

Only `Document` holds stored links from core into `pm` (its Tenant and Lease links), and ADR-014 already settles those. Every other core-to-`pm` link is a mirror list, which Q0.5 covers.

**Recommendation:** A. A Company and a login are neither a property record nor a module, and a named area makes that explicit instead of stretching core.
**Default if unanswered:** A. I stop waiting when the architecture test's area register is written.

### Q0.5 — How the architecture test treats "mirror" link lists

**Blocks:** the architecture test.
**Why it matters:** The data-access library requires every link to be declared on both ends. When a Lease points at its Unit, which is allowed because `pm` reads core, the Unit's definition must also list "its Leases", even though nothing is stored on the Unit. A test that reads the schema literally would find hundreds of core-to-`pm` "references" that are only these mirror lists, and would fail on day one.

**Options**
- **A.** The test ignores mirror lists in the schema and checks only stored link fields. It also checks the code: core code may not use a mirror list to load module records, and may not import module code. — This enforces the real rule without rewriting any existing queries.
- **B.** Remove the declared links from the `pm` side and keep plain id fields, so no mirror lists exist. — Every query that loads a Unit or Building together with its Leases or Invoices must be rewritten, which is hundreds of places in the riskiest part of Phase 0.

**Recommendation:** A. The mirrors store nothing, and the code check catches the one way they could be misused.
**Default if unanswered:** A. I stop waiting when the architecture test is written.

### Q0.6 — Whether existing collections are renamed with area prefixes

**Blocks:** the first schema commit.
**Why it matters:** ADR-001 says a module area is a set of collections with a naming prefix, but it doesn't say whether the existing collections get renamed. Today they are named after their models (`Unit`, `Lease`, `OwnerLedgerTransaction`), with six exceptions in lower case with underscores (`company_waafipay_settings`). Renaming costs little in MongoDB and the code doesn't notice, but backups, any external reporting tools, and four maintenance scripts refer to the old names.

**Options**
- **A.** Rename every collection in Phase 0 to `<area>_<snake_case_plural>`, such as `core_units`, `pm_leases` and `books_journal_entries`, through the schema's name mapping. Model names in code stay unchanged, and the rename can be reversed. — The split is visible in the database itself, and it is the cheapest it will ever be.
- **B.** Keep existing names, record each collection's area in a register that the architecture test reads, and prefix only new collections. — Less risk at cutover, but the database never shows the split, and there are two naming styles for good.

The plan PDF may name a convention.

**Recommendation:** A, as its own commit at the end of Phase 0, so it can be reverted alone. Please also say whether anything outside this repo reads the database by collection name, such as reports, BI or backup scripts.
**Default if unanswered:** A, with the format above. I stop waiting when the first schema commit is written. If you say external tools depend on the names, I switch to B.

---

## Non-blocking

Work proceeds on the default. Answers change only backfill details, and each backfill is a separate commit that can be reverted.

### Clarifying questions (only management can answer)

### Q0.8 — Which Units get a Mandate, and the head-office assumption

**Blocks:** nothing — proceeding on the default.
**Why it matters:** ADR-007 says a Lease may start only while the Unit has a Mandate. Any existing Unit left without one after the backfill could no longer be let, which would be a change of behaviour in Phase 0. ADR-007 also assumes head-office buildings are owned by the Company. In the system, though, "head office" is only a label on one building per Company, and the demo company's head office is a residential block whose flats have private Owners.

Please confirm:
1. Are Units with **no Owner recorded** really the Company's own, or were their Owners just never entered?
2. Does "head office" mean anything about ownership?

**Options**
- **A.** Every Unit that hasn't been deleted gets an open Mandate:
  - The Representative Owner is the current Owner. Where there is none, it is the Company (as a Person).
  - The start date is the earliest Ownership or Lease date. For a Unit that has never had either, it is the date the Unit was entered in the system.
  - Head office is ignored for this purpose.
  - Units created during Phase 0 get a Mandate automatically, as do Units at cutover.

  — Every Unit that can be let today can still be let, and only real ownership drives who the Owner is.
- **B.** Only Units with an Owner or a Lease get a Mandate, and the rest get one on their first Lease. — Leaves Units that look like nobody manages them, and the rule "a Lease needs a Mandate" is enforced only in name.

**Recommendation:** A. It is the only option that keeps behaviour identical, and it corrects a factual assumption in ADR-007 without overturning the decision.
**Default if unanswered:** A, with a note added to ADR-007 about head office.

### Q0.9 — Owner-occupiers: one Person or two

**Blocks:** nothing — proceeding on the default.
**Why it matters:** When an Owner lives in their own Unit, the system creates a separate tenant profile for them, with no link to their login, matched only by email and labelled "Owner-occupied profile for <name>". Under ADR-003's "one Person per Tenant and per Owner, no merging", these people become two unrelated Persons, so their Unit History shows the Owner and the Tenant as different people.

Also, one tenant login can be linked to several tenant profiles. That breaks "a User belongs to at most one Person".

**Options**
- **A.** Follow ADR-003 literally and keep two Persons. Merging is a later admin action. A login linked to several profiles is linked to the most recently active one. — Nothing is guessed, but the duplicates are known and certain.
- **B.** Link the two only where the system itself created the tenant profile for that Owner (same Company, same email, owner-occupied label). Everything else stays as in A. — One Person where the system already treats them as one. It is a rule-based link, not a fuzzy merge.

**Recommendation:** B, provided you read ADR-003's ban as covering guessed duplicates only. Please confirm that reading.
**Default if unanswered:** A. The migration log lists every candidate pair, so a later merge has its worklist ready.

### Q0.12 — Existing Companies' Entitlements, and who uses the switches

**Blocks:** nothing — proceeding on the default.
**Why it matters:** Phase 0 adds the Entitlement store and the switches. Every existing Company therefore needs an Entitlement record, and someone has to be allowed to change it. Some Companies are recorded as "Real Estate" or "Developer" businesses, but they all use the same Property Management product today. The plan PDF's entitlement and packaging section may answer this.

Please confirm:
1. Do all existing Companies get Property Management, dated from when they joined?
2. Who flips the switches: Sukaan's own platform staff only, or each Company's administrator as well?

**Options**
- **A.** Every active Company gets a PM Entitlement dated from its creation, whatever its recorded business type. Only platform staff see the switches. In Phase 0, switching PM off reuses the existing whole-company read-only lock, and the full ADR-008 wind-down comes with Phase 1. — Nobody loses access, and no new enforcement path is built before it is needed.
- **B.** As A, but build the full ADR-008 wind-down enforcement in the service layer during Phase 0. — Closer to the end state, but it touches every PM service in a phase that is meant to change no behaviour.

**Recommendation:** A, because switching off the only module is the same as the read-only lock that already exists.
**Default if unanswered:** A.

### Recommendations (second opinion wanted)

### Q0.10 — What a change of Owner does to the Mandate

**Blocks:** nothing — proceeding on the default.
**Why it matters:** The Mandate holds the Representative Owner and the fees (ADR-007). When a Unit changes hands today, the old Ownership is ended and a new one begins. If the Mandate simply changes its Owner in place, the system can no longer say who represented the Unit on a given date.

**Options**
- **A.** A change of Owner ends the current Mandate and opens a new one, copying the fees across. The backfill creates one closed Mandate for each past ownership period, plus the open one. — Who represented the Unit is dated history, consistent with "roles are effective-dated", and today's fees carry over unchanged.
- **B.** Keep one continuous Mandate and update its Representative Owner in place. — Simpler, but it loses history. ADR-007 rejected the same loss for fees.

Past fee values were never recorded, so backfilled closed Mandates carry today's fees, with a note saying so.

**Recommendation:** A, because it is the only option that keeps payouts traceable to the right Owner across a sale.
**Default if unanswered:** A.

### Q0.11 — Where a Person's details live after the backfill

**Blocks:** nothing — proceeding on the default.
**Why it matters:** Tenant profiles hold names, phones, ID numbers, nationality and so on, and Owner logins hold name, email and phone. If these are copied into Person and also kept where they are, the two copies will drift apart the first time someone edits one of them.

**Options**
- **A.** Move the identity details to Person, using ADR-005's sequence: copy, repoint readers and writers, prove the move, then drop the old fields in a separate commit. The fields are classified as follows:
  - **Identity, so they go to Person:** name, title, gender, email, phone, ID type and number, passport, nationality, birth date, photo.
  - **Tenant role, so they stay on Tenant:** emergency contact, references, occupation, employer, notes.
  - **The login keeps:** its email and name, for sign-in only.
- **B.** Copy the details to Person and keep the old fields as the source, syncing them on every edit. — Two sources of truth.
- **C.** Person is only a link record in Phase 0, and the details stay where they are. — This puts off the move the mandate wants done now.

**Recommendation:** A, with the classification above. It mirrors ADR-005 exactly, and it is the shape the combined owner statement needs later.
**Default if unanswered:** A, with that classification.

---

## Held back (ranked, for round 2)

13. Whether a Unit's Building becomes optional in Phase 0, or only in Phase 3 when Plots arrive, and what kind (apartment, shop and so on) existing Units are given.
14. Whether Address becomes its own core record in Phase 0, or stays as fields on Property and Person.
15. Whether soft-deleted Ownerships, Tenants and Leases get Persons and Unit Events in the backfills, and how those are marked.
16. Whether existing company administrators get implicit Role Assignments, or keep all access through their login type.
17. The exact set of Unit Event types the Phase 0 backfill writes, for example whether Lease ended and Mandate began are included.
18. The order of Phase 0 commits. This is a builder's decision, recorded here for review: harness, then new collections, then backfills, then repointing, then field drops, then the architecture test, then the console, then the rename.
