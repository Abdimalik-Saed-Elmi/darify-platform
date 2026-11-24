# Brief 8, section J: the kernel split design, and the status page

**Agent:** section J. **Run:** 2026-11-07, 06:25–08:10 EAT. **Mongod:** my own, port 27149, dbpath `C:\dev\sukaan-wt\.mongo-b8-j` (stopped at the end).
**Branch:** `sukaan-api` **`spike/b8-j-kernel-proof`** from `spike/three-lines-base` `9043585`, worktree `C:\dev\sukaan-wt\b8-j`. Pushed with a normal push. Nothing merged, nothing force-pushed, nothing deleted. Every commit is authored and committed as abdimalik, with no co-author line.
**Docs (not committed; the orchestrator commits):**
- `docs/plans/KERNEL-SPLIT-design.md`;
- `scripts/status/generate.mjs` and `scripts/status/README.md`;
- `docs/status/index.html` (generated);
- this file.

## 1. The kernel split: design summary

Full text: `docs/plans/KERNEL-SPLIT-design.md`.

- **Layering:**
  ```
  kernel   → nothing
  core     → kernel
  platform → kernel + core
  modules  → kernel + core + platform
  ```
  Books, stock, hr and the lines keep their other rules and gain kernel.
- **The kernel is 24 files, mapped in place** (no file moves; `src/lib/prisma.ts` alone has 249 importers):
  - the Prisma client and its options;
  - both loggers;
  - `errors.ts` and `errorHandler.ts`;
  - `company-context.ts`;
  - the audit writers: `audit-logger.ts`, plus the new `audit-log-writer.ts`, which holds `createAuditLog` moved verbatim out of a controller;
  - the Spaces client;
  - file validation, sanitise, config and env validation;
  - `money.ts`, `mongo-filters.ts` and `business-timezone.ts`;
  - 7 generic helpers that were unmapped, so unchecked.
  
  **`AuditLog` moves to kernel.** A `src/kernel/**` folder rule exists for new machinery.
- **Not kernel, though A4 calls them machinery:** `pdf-settings.ts`, `company-access.ts` and `company-settings.ts`. They read Company, so they are who-manages and stay platform. So does `counter-floor-survey.ts` (raw pm/books reads).
- **`Ownership.owner` is the same move as ADR-026 and step 6.** Owner identity goes to Person through `Ownership.personId`, and then the relation is dropped. It is the step 5 remainder.
- **`Document.uploadedBy` is a different move.** Uploaders are staff logins with no Person. It becomes an opaque actor id like `createdById`: one `connect` write to rewrite, no readers.
- **There is a third link the brief misses: `Person.userId -> User`**, added in step 5. Default: reverse it to `User.personId`.
- **The 6 `companyId` fields are 10 on this base** (Property, Address, Person and UnitEvent too). One rule covers them all: **the tenancy key**. A field named exactly `companyId` that resolves to `Company` is the kernel's company context, not a link. It is the audit-log pattern as a rule, not 10 opaque-reference entries. A `company Company @relation` is still a link.
- **Port machinery.** It is not on the base. When it lands, the split deletes `ruled-edges.ts`, `ruled-edge-decision.ts`, the code-check exemption, the pins and the 10 Q4-14 tests. The port file stays as an ordinary core service, and its 3 callers make plain downward calls. `PRE_PORT_PLATFORM_TO_CORE` empties itself: all 8 entries go stale.
- **Brief 8's assoc and sales code carries over with no import change,** because the kernel is mapped in place. Its new utils need one map line each: pure math (`apportion`, `calendar-period`, `due-date`) → kernel; money rules (`payment-application`, `statement-lines`) → books, not platform.
- **Review items (i)–(iv)** from contract amendment 1:
  - (i) closed by the machinery-folder assertion;
  - (ii) A4's files are placed as above;
  - (iii) P2-1 still blocks the assoc merge, and the split doesn't touch it;
  - (iv) `bookRef` must stay opaque. A books field named `associationId` would fail as books → assoc, before and after the split.

## 2. The estimate

**About 8 to 14 engineer-days** (design §10). About 1.5 of them are already spent by this proof, so **6.5 to 12 remain**.
- **Basis:** the measured counts on `9043585`, every remaining read read in full, and the cost of the same kinds of work in Revisions 3 and 4.
- **The largest item is K-S1, owner identity to Person, at 2 to 4 days.** It is the step 5 remainder. Counted there instead, the split alone is **5 to 9 days**.
- P1-L said 7 to 11; it predates the third link and the two newer reads.
- **Confidence:** medium. The pm `owner` sites were counted, not read, and the include-following re-count (P1-T1) is not done.

## 3. The proof result

| Commit | What | Golden master | Architecture test |
|---|---|---|---|
| `aa611ae` | cherry-pick of `cda1f63` (test only) | — | 55/55 |
| `356a35f` | cherry-pick of `b23c7ea` (test only); the 8-site characterisation is 7/7 **on the base code** | — | 55/55 |
| `b082dbd` | cherry-pick of **`454dada`**, reused as written, 3 conflicts resolved (design §6.1) | see next row | 54/55 under the old rules (the same 3 known platform → core reads as on `454dada`) |
| **`345758a`** (tip, pushed) | the kernel layering: rules, map, tenancy key, AuditLog → kernel, the audit writer moved, 9 named residue entries, 8 stale entries removed, 10 new tests | **31/31 identical** to the orchestrator's `base-steps` (`phase0-through-step7.ts` hook, `t2-seed`, my mongod) | **65/65** |

- **Of the 33 dependencies, 29 become legal with zero exemptions:**
  - Prisma client 9, logger 6, company context 6 and Spaces 2, by map lines alone;
  - audit writer 6, after the verbatim move.
- **These remain**, recorded as named residue entries on the shrink-only lists, each with its removal move:
  - **4 of the 33**: 3 `User` model reads and 1 `Company` read;
  - **2 newer reads** from steps 5 and 7 (`User`);
  - **3 schema links**: `Ownership.owner`, `Document.uploadedBy` and `Person.userId`.

  That is 9 entries against round 5's 41, all one cause apart from the currency read.
- **The lists, from the base to the tip:**
  - schema 19 → 20 (−2 stale, +3 residue);
  - code 207 → 207 (−6 stale, +6 residue);
  - mirror snapshot 152 → 146;
  - opaque 1 → 1.
- **Both failure modes the flip proved** (Revision 3, edits (a) and (b)) fail as they should under the kernel rules. They are permanent negative tests and fresh real-tree edits (§3.1). The flip's edit (c), a platform → core link, now passes, by design.
- **The proofs are by the author. ADR-041 wants a re-proof by someone else**, and the architecture reviewer should do it with their own edits.

### 3.1 Fresh edits on the real tree (each reverted with `git checkout`)

Run through the real `architecture.test.ts` (`--reporter=json`, messages copied from `failureMessages`). After each edit, `git status --porcelain` was empty. After all six edits: **65/65**.

| Edit | Result (verbatim) |
|---|---|
| (a) Facility gains `company Company @relation(...)` and `Company.facilities` | ✖ `New cross-area stored link: Facility.company -> Company (core -> platform) at schema.prisma:971. core may not read platform …` ✖ `Platform model gained a mirror list not in the snapshot: Company.facilities -> Facility. ADR-020, ADR-041(i) …` |
| (b) `Supplier.probeFacility` stored, mirror `Facility.probeSuppliers` | ✖ `Core model gained a mirror list not in the snapshot: Facility.probeSuppliers -> Supplier. ADR-020 …` |
| (c) `areas/core/unit-history.service.ts` imports `@/utils/company-settings` | ✖ `New cross-area code dependency: src/areas/core/unit-history.service.ts:1 (core) imports src/utils/company-settings.ts (platform). core may not read platform.` |
| (d) `src/utils/money.ts` (kernel) imports `@/utils/company-settings` | ✖ `… src/utils/money.ts:1 (kernel) imports src/utils/company-settings.ts (platform). kernel may not read platform.` |
| (e) the tenancy-key line removed from `schema-check.ts` | ✖ ten failures: `New cross-area implied link: <Property, Address, Building, UnitType, Unit, Ownership, Facility, Document, UnitEvent, Person>.companyId -> Company (core -> platform)`. So the rule is what makes the 10 legal; without it they would need 10 list entries |
| (f) a new `src/utils/probe-lift.ts`, unmapped, re-exporting pm's `occupancy.ts` | ✖ `src/utils/probe-lift.ts is in a machinery folder but maps to no area, so the code check skips it.` The code check alone passes this laundering path; the new assertion catches it |

## 4. The status page

- **Command:** `node scripts/status/generate.mjs`, from `C:\dev\sukaan property`.
  - Plain Node 22, no dependencies, no server.
  - It writes `docs/status/index.html`, about 30 KB.
  - It reads the docs, plus read-only `git for-each-ref`, `log` and `rev-list` on the api and web checkouts it finds: `sukaan-wt\three-base` first for sukaan-api (its refs are the freshest), then Backend; Frontend; `sukaan-wt\live-api`; `sukaan-wt\live-web`.
  - It never prints a remote URL.
- **Coping.** The command is documented at the top of the page and in `scripts/status/README.md`. Two cases were tested:
  - with every checkout absent (`STATUS_*_REPO=none`), it shows "unknown" and doesn't crash;
  - with an empty docs folder (`STATUS_DOCS`, test only), every fact shows "unparsed: <file>", and the alarm reads "DEPLOY STATE UNKNOWN".
- **The alarm**, at the top, in red, computed from the docs:
  - "DEPLOYS HAVE BEEN FAILING SINCE 2026-10-06: 32 DAYS";
  - "Production last changed on 2026-10-01 (`aebf690`), 37 days ago. 4 later deploys failed, the last with `ssh: handshake failed: unable to authenticate`… Nothing built since 2026-10-01 has reached users";
  - "No Tier 1 fix is live (0 of 8 after-probes in the bake log)";
  - your next runbook step.

  Every number is parsed from the source docs: the DEPLOY-PATH Actions table, the bake log's §3 table and the runbook checklist. None of it is a fixed sentence.

| Field | Source | Parsed? |
|---|---|---|
| Deploy alarm: failing since, last success, count, reason | `findings/DEPLOY-PATH.md` Actions table | parsed |
| No Tier 1 fix live, bake clock not started | `plans/TIER-1-bake-log.md` §3 "Observed" column and "Bake clock start" | parsed |
| Deployed versus built, and **the date they last agreed** (API 2026-10-01 until `282d61a`, committed 10-04; first failed deploy 10-06; web `72fd83c` hand-built 10-10) | DEPLOY-PATH, WEB-APP-HOSTING, plus git refs of `server-skyproperty`, `fr-skyproperty` and `sukaan-api` | parsed; git rows show "unknown" without a checkout |
| Waiting on you, in runbook order (22 rows, done or not) | `ops/DROPLET-RUNBOOK.md` checklist table | parsed (☐/☑ is the done flag) |
| Phase 0 steps 1–13 with golden-master and architecture results | `PHASE-0-plan.md` steps and gate tables; `SPIKE-steps-5-7.md` rehearsal table (steps 2–7); `PHASE-0-harness-proof.md` (step 1) | parsed; steps 8–13 "none recorded" |
| Tier 1: S1, S4, S2, S6 with branch, ledger verdict and release state | `TIER-1-fixes.md` tables and the S6 section; bake log; git refs | parsed. The ledger verdict is "none recorded" (no ledger review exists for Tier 1) |
| Tier 2: M4, M1, M3, M2, M9, A-3, C5, A-1, RC4, RC5, RC6, P1 with branch and latest ledger verdict; release state with the AT-RELEASE list | `TIER-2-deltas.md`: the Summary table, every "Verdict" table, `### Verdict:` headings, the latest release-verdict table | parsed. RC1–RC3 have no section heading of their own (they sit under "Release conditions 1-3"), so they are not separate rows |
| Brief 8 sections A–J: report present or draft, branch on origin, first "wrong in the brief" items (contract amendment note: F found module switches and entitlements did not exist) | `briefs/BRIEF-8.md` section headings; `briefs/b8/<X>-report.md` `**Branch:**` line and the section whose heading contains "wrong"; git refs | parsed; a missing report shows "no report yet" |
| Open questions, rounds 1–6, and who owes each (35 open) | the questions files plus answers files, rounds 1, 2, 4 and 5; "Who answers what", "Still waiting on the human" and "What is still his alone" | parsed. Round 3 has no answers file, so all 8 are listed as open. Round 6 shows R6-0a to R6-0f and handles a missing file |

**Parsed by assumption, said here so it is not hidden:**
- "Who owes" is "owner" for every open item, because every questions file is addressed to the human.
- An item counts as answered when its id appears in that round's answers file.
- Round 1 §4's four management facts are shown as open with their defaults. No later file answers them by id.

## 5. RUN-DECISIONS

- J-1: Took the orchestrator's base golden master (`base-steps`, `t2-seed`) instead of my own. I stopped my own base run when the message came.
- J-2: The proof keeps `454dada` as its own commit, red under the old rules (54/55, exactly as on the held branch). The kernel commit turns it green. One squashed commit would have been green on every commit, but would have hidden the "reused unchanged" evidence.
- J-3: The audit writer's verbatim move (1 new file and 6 import lines) is the only product change beyond `454dada`. It is what lets the proof show 29 legal rather than 23.
- J-4: The kernel is mapped in place, with no file moves (smaller and reversible).
- J-5: Residue is recorded as 9 named allowlist entries in marked blocks. The alternative was leaving the architecture test red, which the brief forbids.
- J-6: `pdfGenerator.ts` (section A deletes it) is mapped to platform, so the "no unmapped util" assertion holds on this branch.
- J-7: The generic unmapped helpers go to kernel, because they have no model and no import.
- J-8: The status page treats "owner" as who owes every open question (see §4).

## 6. Round 6 candidates (only per the standing rule)

1. **`Person.userId` reversal** (design §3.3). It involves the client's real data: a backfill and an index move on production.
   - Question: reverse the login link to `User.personId`, or keep `Person.userId` as named residue until Phase 1?
   - Options: (a) reverse it in the split; (b) keep it as residue.
   - Default followed: (a).
   - If wrong: residue K-S3 stays, and nothing else changes.
2. **The tenancy-key rule** (design §4). It narrows ADR-041(j)'s letter for one field name, which contradicts an accepted ADR.
   - Options: the rule, or 10–11 opaque-reference entries.
   - Default followed: the rule, named in the split's ADR.
   - If wrong: the opaque entries replace it, with the same test outcomes.

## 7. What in the brief is wrong

1. **"The 2 User links"**: there are 3. `Person.userId` (step 5) is a core → platform link under the kernel rules.
2. **"The 6 `companyId` fields"**: there are 10 on the base, because steps 3–7 added 4 core models.
3. **"The 33 dependencies become legal"**: 29 do. 4 are not machinery (owner identity, currency), and 2 more of the same kind arrived with steps 5 and 7.
4. **"Remove the port machinery"**: the port is not on `spike/three-lines-base`. The split removes it only if section A's port branch lands first; otherwise there is nothing to remove.
5. **A4 lists `pdf-settings.ts` and `company-*.ts` as machinery.** They read Company, so they are platform, not kernel. Modules may still read them.

## 8. Ten-line summary

1. The kernel split is designed in `docs/plans/KERNEL-SPLIT-design.md`: 24 machinery files mapped in place to `kernel`, plus AuditLog. The rules are kernel → nothing, core → kernel, platform → kernel + core.
2. The proof branch `spike/b8-j-kernel-proof` @ `345758a` is pushed. It reuses `454dada` as written (3 conflicts from steps 3–7 resolved). The golden master is 31/31 identical to base-steps, and the architecture test (new form) passes 65/65.
3. Of the 33 core → platform dependencies, 29 become legal with zero exemptions. 4 remain (3 `User` reads, 1 `Company`), and steps 5 and 7 added 2 more `User` reads.
4. There are 3 schema links to User, not 2. `Person.userId` (step 5) is the one the brief misses. `Ownership.owner` is the ADR-026/step 6 move; `Document.uploadedBy` is not (uploaders have no Person).
5. The `companyId` fields are 10, not 6. One tenancy-key rule covers them instead of 10 opaque entries, and fresh edit (e) shows the rule is what does it.
6. The residue is 9 named entries (3 schema, 6 code), all from owner identity on User, apart from one currency read, against round 5's 41 exemptions. 8 pre-port entries go stale.
7. Both failure modes the flip proved fail as they should under the kernel rules, as permanent tests and as fresh real-tree edits. A re-proof by someone other than the author is still owed.
8. Estimate: 8–14 engineer-days in total, about 6.5–12 left after the proof, or 5–9 if the owner-identity move is counted under step 5. Confidence medium.
9. The status page is generated by `node scripts/status/generate.mjs`. It opens with "DEPLOYS HAVE BEEN FAILING SINCE 2026-10-06: 32 DAYS", every figure computed from DEPLOY-PATH, the bake log and the runbook. It copes with missing checkouts and with unparsable docs.
10. Round 6 candidates: the `Person.userId` reversal (real data) and the tenancy-key rule (ADR-041(j)). Nothing is committed to the docs repo, and my mongod is stopped.
