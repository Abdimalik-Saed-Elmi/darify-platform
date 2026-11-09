# Brief 11: architecture review of section 5 (the kernel split)

**Reviewer:** architecture reviewer (Opus; no subagents). **Reviewed:** `spike/b11-s5-kernel` @ `244dd72` (base `345758a`), against `S5-report.md` and `KERNEL-SPLIT-design.md`.
**Worktree:** `C:\dev\sukaan-wt\b11-arch-s5`, detached. `npm ci` completed (exit 0), then `npx prisma generate`. Left at `244dd72`, clean, client regenerated from the tip schema.
**Mongod:** port 27196, dbpath `C:\dev\sukaan-wt\.mongo-b11-arch` (I checked the exact path first; nothing was listening on 27196). It was used once for the K-S2 probe and then stopped. I confirmed afterwards that nothing listens on 27196. I did not run the golden master. I read S5's `s5-c3.compare.txt`, which says "31/31 files identical".
**Read in full:** ADR-041, `S5-report.md`, the full `345758a..244dd72` diff, the design's §3.2 and K-C6 rows, and `BRIEF-11-contracts.md` §"Section 5". **Searched, not read in full:** CONTEXT.md, the other ADRs, ALL-QUESTIONS-CLOSED and RUN-DECISIONS, for kernel, tenancy, J-1/J-3 and R6-J. This review is narrow, as the brief asked.

## Verdicts

| Q | Question | Verdict |
|---|---|---|
| 1 | Non-weakening (ADR-041) | **CONFIRMED** (80/80; nothing is weaker than `345758a`) |
| 1 | J-1: the blanket skip is gone; only `AuditLog.userId` is exempt | **CONFIRMED** |
| 1 | J-3: dynamic delegates refused in kernel files | **WRONG (partial)**: two one-line variants pass (D2) |
| 2 | The lists only shrink; opaque refs 1 -> 2 is justified | **CONFIRMED** |
| 3 | K-S2 is safe | **WRONG**: dropping the relation changes what a User delete does (D1) |
| 3 | Nothing reads the `User.uploadedDocuments` mirror | **CONFIRMED** |
| 3 | K-C6 keeps the response identical | **CONFIRMED** |
| 4 | Deferrals correct; each of the 7 residue keys pinned | **CONFIRMED**, with one weakness: the 5 code keys are pinned by label, not by key (O2) |
| 5 | Merges cleanly with steps 8 and 9 onto `78dfb56`; the stale rule holds on the merged tree | **CONFIRMED** |

## Defects (most severe first)

### D1 (medium-high). K-S2 lets `deleteUser` hard-delete a User who uploaded Documents. Before, Prisma refused the delete.

- **Where:** `prisma/schema.prisma:1335-1336` (`Document.uploadedById`, relation removed) and `src/controller/global/user/UserController.ts:325` (`prisma.user.delete`), route `DELETE /global/user/delete/:id` (`src/routes/global/index.ts:64`).
- **Mechanism:** on MongoDB, Prisma emulates referential actions. A required relation with no `onDelete` defaults to `Restrict`. With `uploadedBy User @relation(...)` present, deleting a User who has Documents throws P2014. With the relation dropped, the delete succeeds and leaves `Document.uploadedById` pointing at nothing.
- **Proven live** on my mongod 27196. The probe created a User and a Document with that `uploadedById`, then called `user.delete`:
  - client from the `244dd72` schema: `DELETE OK: user deleted, document uploadedById now dangling: 1`
  - client from the `345758a` schema: `DELETE REFUSED: P2014 The change you are trying to make would violate the required relation 'UserUploadedDocuments' between the Document and User models.`
- **Failure scenario:** a platform admin creates a Company with custom documents (`CompanyController.createCompany` writes `uploadedById: req.user.id`). The admin's login is later deleted from global user management.
  - Before: the response is 500 "Failed to delete user" and nothing is deleted.
  - Now: the response is 200, the User row is hard-deleted, and that Company's Documents name an uploader that no longer exists.
- **Why it matters:**
  - It is a frozen-response change (ADR-018).
  - It widens a hard delete.
  - The golden master does not exercise `deleteUser`, so 31/31 identical cannot catch it.
- **What the report and design say instead:**
  - S5-2 says only that the `connect` existence check is gone.
  - Design §3.2 says "no readers" and costs it as one nested write.
  - Neither mentions the delete-side integrity the relation gave.
- **Same class elsewhere:** `b082dbd`'s six dropped core -> Company relations have the same effect on any Company hard delete. That commit is on `345758a` and is outside this review, but whoever reviews it should check the same thing.

### D2 (medium). J-3 only catches the literal shapes. A trivial rewrite of the review's d3b passes.

- **Where:** `src/architecture/kernel-dynamic-delegate.ts:42-47`. A call is flagged only when the receiver of a Prisma method is itself an element access, or when the indexed object is named `prisma`, `tx`, `db`, `client`, `trx` or `prismaClient`.
- **My edits, appended to kernel `src/utils/validators.ts`; the full `vitest run src/architecture` passes 80/80 on each:**
  - E3: `export const archRevA = (p: any, m: string) => { const del = p[m]; return del.count({}); };`
  - E4: `export const archRevB = (p: any, m: string) => (Reflect.get(p, m) as any).findMany({});`
- **Failure scenario:** this is J-F's J-3 scenario again. A sales file calls `archRevA(prisma, "lease")` and reads pm, and the code check sees only a legal sales -> kernel import.
- **Not a weakening:** on `345758a` the same E3 passes 65/65, because J-3 did not exist there.
- **The overclaim:** S5 §3.2 and the GU test title present J-3 as closing the channel. It narrows it.

## Observations (not counted as defects)

- **O1 (pre-existing, `345758a` too). The code check does not see a string-literal element access.** I appended `export const archRevC = () => prisma["company"].findFirst(...)` to core `UnitCompanyController.ts`. It passes 80/80 at `244dd72` and 14/14 at `345758a`. So the K-C6 crossing that was just removed could come back in that spelling unseen. `kernel-dynamic-delegate.ts`'s header comment admits this for kernel files only. This belongs with P1-T1, or with widening J-3 (GU-8).
- **O2. The residue pin is literal for the 2 schema keys and by label for the 5 code keys** (`brief11-s5-kernel.test.ts`, the last `it`). The code test matches `/K-C\d/` in `basis`, not the key text. If a key is re-pointed, the new/stale rules still catch it, so this works in practice. It is still not "a test pins each key", which is what the brief asked for.
- **O3. No list has a count pin.** I added `Unit.archRevUserId String? @db.ObjectId` together with an `opaque-references.ts` line for it (E7). It passes 80/80. The control without the line (E7a) fails with `Unit.archRevUserId -> User (core -> platform)`. The opaque list is as review-guarded as the allowlists, and no more. The opaque-field code is unchanged in this diff, so this is pre-existing. It matters a little more now that J-1 relies on that list.
- **O4. A new code shape.** `makeGetCompanyUnitById` is the first handler factory in `src/`. The design allows it ("compose the field at the route"), and the composition-root pattern is already decided (R6-F-1, GU-2). Noted for consistency only.
- **O5. A red commit stays in history.** `b7426fd`'s golden master fails (`handler is not a function`). S5 records this. Squashing `b7426fd` with `244dd72` at merge would keep every commit green.
- **O6. K-S3 timing.** R6-J-1 (owner-approved) says to reverse the link "at the kernel split". The contract (`BRIEF-11-contracts.md:105`) defers it for overlap reasons. S5 followed the contract correctly. Reconciling the two is the orchestrator's job, not S5's.

## Evidence

### Q1. Non-weakening

- `npx vitest run src/architecture` at `244dd72`: **4 files, 80/80 passed**.
- **My adversarial edits.** I applied each to the real tree, ran the architecture test, and reverted it with `git checkout -- .`. `git status` was empty after every revert. Scripts are in the session scratchpad (`probes.sh`, `probes3.sh`).

| # | Edit | Result at `244dd72` |
|---|---|---|
| E1 | AuditLog gains a declared relation `archLease Lease? @relation(...)` plus a `Lease.archAudits` mirror | CAUGHT: `AuditLog.archLease declares a relation to Lease ... (ADR-019)` and `New cross-area stored link: AuditLog.archLease -> Lease (kernel -> pm)` |
| E2 | `Unit.archCompany Company @relation(fields: [companyId])` (the tenancy-key field backing a relation) plus a `Company.archUnits` mirror | CAUGHT: `New cross-area stored link: Unit.archCompany -> Company (core -> platform)` and `Platform model gained a mirror list ...: Company.archUnits -> Unit`. The tenancy key cannot be abused through a declared relation |
| E3 | Kernel `const del = p[m]; del.count({})` | **NOT CAUGHT** (D2); also not caught at `345758a` |
| E4 | Kernel `Reflect.get(p, m).findMany({})` | **NOT CAUGHT** (D2) |
| E5 | Core `prisma["company"].findFirst(...)` in `UnitCompanyController.ts` | **NOT CAUGHT** (O1); also not caught at `345758a` |
| E6 | Core `UnitCompanyController.ts` imports `activeCompanyCurrency` from `@/services/company-currency` | CAUGHT: `UnitCompanyController.ts:618 (core) imports src/services/company-currency.ts (platform)` |
| E7 | A new core -> platform id field plus a matching opaque-reference line | NOT CAUGHT, by design (O3); E7a without the line is caught |
| E8 | `AuditLog.leaseId String? @db.ObjectId` (exact-name id field, kernel -> pm) | CAUGHT: `New cross-area implied link: AuditLog.leaseId -> Lease (kernel -> pm)`. Under the old blanket skip this passed |

- **J-1:**
  - `schema-check.ts:196-198`: the `opaqueModels` skip has been removed from the implied-link loop.
  - `OPAQUE_REFERENCE_MODELS` survives only in rule 3, which forbids declared relations on AuditLog. That is a tightening, and E1 shows it working.
  - `AuditLog.userId` is the only AuditLog entry in `opaque-references.ts`, and the GU test proves that removing it surfaces exactly that one field.
  - `AuditLog.companyId` passes through the tenancy key (R6-J-2, owner-approved), not through the opaque list.
- **J-3:** the rule is wired into `brief9-gu-kernel.test.ts` only, not into `architecture.test.ts` (S5-10). It runs in every `vitest run src/architecture`. Its coverage is partial (D2).

### Q2. The lists

Counted from the files at each commit:

| List | `345758a` | `244dd72` |
|---|---|---|
| Schema allowlist | 20 | 19 |
| Code allowlist | 207 | 206 |
| Mirror snapshot | 146 | 145 |
| Opaque references | 1 | 2 |

- The removed entries are exactly `Document.uploadedBy -> User`, `UnitCompanyController.ts -> model:Company` and `User.uploadedDocuments`.
- The one opaque addition, `AuditLog.userId`, replaces a model-wide exemption that covered every id field on AuditLog, present and future, with a single field. E8 caught at `244dd72` is what the old skip let through. So the growth is a narrowing, as J-F J-1 asked.

### Q3. K-S2 and K-C6

**K-S2.**
- `grep` over `src/` and `scripts/` finds no `uploadedDocuments`, no `include`/`select` of `uploadedBy`, and no `connect`. The 13 remaining `uploadedBy:` hits are storage metadata or audit payload keys (e.g. `BuildingController.ts:1193`, an `uploadFile` metadata argument).
- tsc on the merged tree (below) is clean, which confirms no typed readers.
- The write is `CompanyController.ts:260`, `uploadedById: req.user?.id as string`.
- Safety fails on the delete side (D1).

**K-C6.**
- The old code was `prisma.company.findFirst({ where: { id: companyId, isDeleted: false }, select: { currency: true } })` inside the same `Promise.all`, then `currentLease?.currency || company?.currency || "USD"`.
- The new `activeCompanyCurrency` (`src/services/company-currency.ts:21-30`) runs the identical query and returns `company?.currency`. The handler computes `currentLease?.currency || companyCurrencyCode || "USD"`.
- The two agree for every input: a missing or soft-deleted Company, a null currency, and an empty string all fall through to `"USD"` the same way.
- The route `UnitCompany.Routes.ts:30` and the harness `scenario.ts:84` compose it identically. S5's `s5-c3.compare.txt` reports 31/31 identical, including `units-and-owner-units.json`.

### Q4. The deferred items

- **K-S1 and K-S3:** deferred by `BRIEF-11-contracts.md:105`. `Person.userId` is untouched (its schema line and allowlist entry are unchanged).
- **K-C1:** not on the contract's build list (line 104).
- **J-2:** `known-hops.ts`, `unmapped-hops.ts` and `known-unmapped.ts` are absent from the branch. R7-GU-1 holds them.
- **The 7 residue keys:** pinned by `brief11-s5-kernel.test.ts`, "names exactly K-S1 and K-S3 ... and K-C1 to K-C5". The schema keys are pinned literally and the code keys by label (O2).

### Q5. Merge readiness

- **Pairwise `git merge-tree --write-tree`:** each of s5 `244dd72`, s7 `2866520` and s8 `f2bc481` merges onto `78dfb56` with exit 0. The pairs s5+s7, s5+s8 and s7+s8 are also exit 0.
- **The three together:** an actual octopus merge in my worktree, uncommitted (checkout `78dfb56` detached, then `git merge --no-commit --no-ff` of all three). Git reported "Automatic merge went well". 75 files, 4810 insertions, 324 deletions.
- **On the merged tree:**
  - `vitest run src/architecture`: **4 files, 80/80**. That includes the ADR-041(l) stale-entry assertions in `architecture.test.ts` for the schema allowlist, code allowlist, mirror snapshot and opaque list, so no stale entries and no new violations.
  - `prisma generate` and then `tsc --noEmit`: **exit 0**.
  - Lists: schema 19, code **207** (206 plus s7's one `unit-rental-compat.ts -> rental-profile.service.ts` entry, which is s7's to justify), mirror 145, opaque 2.
- Then `git merge --abort`, a checkout back to `244dd72`, and a fresh `prisma generate`.
