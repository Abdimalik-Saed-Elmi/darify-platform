# Brief 11, section 5: the kernel split, executed

**Agent:** section 5 (Fable; no subagents). **Run:** 2026-11-08 00:45–01:05 and 2026-11-09 19:40–20:05 and 23:45–00:05 EAT, in three sittings separated by API limits. **Mongod:** my own, port 27185, dbpath `C:\dev\sukaan-wt\.mongo-b11-s5`, database `gm_b11s5`; stopped after every run; nothing listened on 27185 when each run started.
**Branch:** `sukaan-api` **`spike/b11-s5-kernel`** from `345758a` (J's proof), worktree `C:\dev\sukaan-wt\b11-s5`. **Tip `244dd72`, pushed** with `git push -u origin spike/b11-s5-kernel`. Three commits, every one authored and committed as abdimalik with no co-author line. Nothing merged, force-pushed, stashed or deleted; no worktree removed.
**Scripts:** `C:\dev\sukaan-wt\.b11-s5-scripts\` only (`gm-s5.sh` refuses any port but 27185; `mongo-s5.sh`; `fresh-edits.sh`; `nulscan.sh`). Evidence files are named in §4.
**Docs:** this file only. Nothing committed to the docs repo.

## 1. What was built

The contract's list (amendment 1, "Section 5") against the branch:

| Item | Where it is | State |
|---|---|---|
| The kernel rules: `kernel → nothing`, `core → kernel`, `platform → kernel + core`, `modules → kernel + core + platform` | `345758a` (`areas.ts`, `ruleInvariantFailures`), the base of this branch | on the branch, unchanged, re-proved (§3) |
| The tenancy key (`companyId` resolving to `Company` is kernel data, not a link) | `345758a` (`areas.ts` `TENANCY_KEY`, `schema-check.ts`) | on the branch; fresh edit (j) shows the ten core `companyId` fields surface without it |
| The `b082dbd` replay of `454dada` (six core → Company relations dropped, Company's core lists rebuilt by `companyId`) | `b082dbd`, in this branch's history, with its characterisation test `356a35f` | on the branch, unchanged; the 8-site characterisation test is in the full vitest run (§4) |
| The audit-writer move (`createAuditLog` verbatim into `src/lib/audit-log-writer.ts`, six core import repoints) | `345758a` | on the branch, unchanged |
| **J-1** (the blanket opaque-model skip removed; `AuditLog.userId` a declared opaque reference) and **J-3** (no dynamic Prisma delegate in a kernel file) from GU's `23c0f2f` | **`a94f403`** | built: a partial cherry-pick, see RUN-DECISION S5-1 |
| **K-S2** `Document.uploadedBy -> User` | **`b7426fd`** | built: relation and `User.uploadedDocuments` mirror dropped; `uploadedById` stays as a plain `@db.ObjectId` (an opaque actor id like `createdById`, resolving to no model); the one nested write, `CompanyController.createCompany`'s `uploadedBy: { connect: { id } }`, is now `uploadedById: id`; there were no readers, as the design said |
| **K-C6** `UnitCompanyController -> model:Company` | **`b7426fd`** + **`244dd72`** | built, "composed at the route": `getCompanyUnitById` is now `makeGetCompanyUnitById({ companyCurrency })`; `UnitCompany.Routes.ts` (a composition root) passes platform's new `activeCompanyCurrency()`, which runs the identical query (`findFirst`, `isDeleted: false`, `select currency`); the response expression `lease currency \|\| company currency \|\| "USD"` is unchanged. `244dd72` makes the golden-master scenario compose the handler the same way |
| Negative tests for the above | `brief9-gu-kernel.test.ts` (6, GU's J-1 and J-3), `brief11-s5-kernel.test.ts` (9, new) | §3 |

**The shrink-only lists, base → tip** (counted from the files at each commit):

| List | `345758a` | `a94f403` | `b7426fd` / `244dd72` | Change |
|---|---|---|---|---|
| Schema allowlist | 20 | 20 | **19** | −1: K-S2 `Document.uploadedBy -> User` |
| Code allowlist | 207 | 207 | **206** | −1: K-C6 `UnitCompanyController.ts -> model:Company` |
| Mirror snapshot | 146 | 146 | **145** | −1: `User.uploadedDocuments` |
| Opaque references | 1 | 2 | 2 | +1 (J-1): `AuditLog.userId`, replacing the blanket model skip, which covered every present and future id field on AuditLog |

Nothing was added to any allowlist or snapshot. **The residue the design named is now 7 entries, not 9:** K-S1 `Ownership.owner -> User`, K-S3 `Person.userId -> User`, and K-C1 to K-C5 (all `model:User` reads from core). A test pins that these are exactly the entries whose basis says "Kernel split residue".

### What was deferred (each recorded in §6)

- **K-S1** (`Ownership.owner`, with K-C2 to K-C5): overlaps `UnitAssignmentController`, `owner-invoice.service` (section 7) and `OwnerFinanceController`, `owner-ledger.service` (section 8). Deferred by the contract; it is the step 5 remainder.
- **K-S3** (`Person.userId` → `User.personId`): deferred by the contract. **`Person.userId` is not dropped, renamed or touched** (`double-sale.ts:794` on b9 reads it).
- **K-C1** (the Q4-14 port inverted): not on the contract's build list for this run; it stays as named residue.
- **J-2** (GU's all-folder unmapped list and hop check): held by R7-GU-1; not taken.
- **Nothing to retire:** the port, `ruled-edges.ts` and the decision file are on no base, as the contract says. Design §8 does not apply on this line.

## 2. The three commits

| Commit | What | tsc | Architecture test | Golden master vs `base-steps` |
|---|---|---|---|---|
| `a94f403` | J-1 and J-3 from `23c0f2f`, without J-2 | clean | **71/71** (65 + 6) | **31/31 identical** (00:57–01:03, 2026-11-08) |
| `b7426fd` | K-S2 and K-C6, with `brief11-s5-kernel.test.ts` (9 tests) | clean | **80/80** | **FAILED to run**: `TypeError: handler is not a function` at `scenario.ts:239` ("unit detail"), before any screen was written. See below |
| **`244dd72`** (tip) | the scenario composes the Unit handler as the route does | clean (plus `golden-master:typecheck`) | **80/80** | **31/31 identical** (19:51–19:53, 2026-11-09), leak check clean |

**The `b7426fd` failure, plainly.** K-C6 turned `getCompanyUnitById` into a factory. I had grepped `src/` for callers and found only the route; `scripts/golden-master/scenario.ts` also calls it, by a dynamic import, and still called the old export. The golden master caught it on the first run after the commit. The fix is in the harness only (`scenario.ts` composes `makeGetCompanyUnitById` with `activeCompanyCurrency`, exactly as the route does); `src/` is unchanged between `b7426fd` and `244dd72`. I did not amend `b7426fd`: it stays in history with a failed gate, and the next commit's gate passes. The reviewer may prefer the two squashed at merge.

## 3. The split is no weaker: the proof

### 3.1 Both of the flip's failure modes still fail

Permanent tests (`architecture-negative.test.ts`, "kernel split", unchanged from `345758a`) and fresh edits on the real tree at `244dd72`, each reverted (`fresh-edits.sh`; log `C:\dev\sukaan-wt\.b11-s5-scripts\fresh-edits-244dd72.txt`; `git status --porcelain` empty after each, and after all):

| Edit | Result (verbatim, trimmed) |
|---|---|
| (a) Facility gains `company Company @relation(...)`, `Company.facilities Facility[]` | ✖ `New cross-area stored link: Facility.company -> Company (core -> platform) at schema.prisma:970. core may not read platform` ✖ `Platform model gained a mirror list not in the snapshot: Company.facilities -> Facility.` |
| (b) `Supplier.probeFacility` stored, `Facility.probeSuppliers` mirror | ✖ `Core model gained a mirror list not in the snapshot: Facility.probeSuppliers -> Supplier. ADR-020` |

### 3.2 The reviewer's adversarial edits are caught

The ARCH-REVIEW-J-F edits, re-applied as fresh edits on `244dd72`, plus the regressions of what this run built:

| Edit | On `345758a` | On `244dd72` |
|---|---|---|
| (c) core `unit-history.service.ts` imports `@/utils/company-settings` | caught | ✖ `unit-history.service.ts:1 (core) imports src/utils/company-settings.ts (platform). core may not read platform.` |
| (d) d3b: `db[model].count({})` in kernel `validators.ts` | **not caught** | ✖ `src/utils/validators.ts:219 (kernel) reaches a Prisma delegate by key … (ARCH-REVIEW-J-F J-3)` |
| (e) J-1: `AuditLog.archRevLeaseId String? @db.ObjectId` | **not caught** | ✖ `New cross-area implied link: AuditLog.archRevLeaseId -> Lease (kernel -> pm) at schema.prisma:2746` |
| (f) K-S2 regression: Document re-acquires `uploadedBy User @relation`, `User.uploadedDocuments` | allowlisted (residue) | ✖ `New cross-area stored link: Document.uploadedBy -> User (core -> platform) at schema.prisma:1359` ✖ `Platform model gained a mirror list not in the snapshot: User.uploadedDocuments -> Document.` |
| (g) K-C6 regression: `UnitCompanyController.ts` reads `prisma.company` again | allowlisted (residue) | ✖ `UnitCompanyController.ts:618 (core) uses the Company model (platform). core may not read platform.` |
| (h) d1: kernel `sanitize.ts` re-exports core | caught | ✖ `src/lib/sanitize.ts:242 (kernel) imports src/areas/core/unit-history.service.ts (core). kernel may not read core.` |
| (i) d4a: a new unmapped `src/utils/archrev-hop.ts` re-exporting pm | caught | ✖ `src/utils/archrev-hop.ts is in a machinery folder but maps to no area, so the code check skips it.` |
| (j) the tenancy-key line removed from `schema-check.ts` | caught | ✖ ten failures, `<Property, Address, Building, UnitType, Unit, Ownership, Facility, Document, UnitEvent, Person>.companyId -> Company (core -> platform)`: the rule is what makes the ten legal |

Not re-run as fresh edits, because they are permanent tests on this branch: d2a (`src/kernel/` re-export of platform: the "kernel code may import nothing outside the kernel" test), d4b (`src/lib/` maps to platform: caught as platform → pm), the review's `AuditLog.tenantId` (J-1 test), and "exactly what the exemption covers" (removing the `AuditLog.userId` opaque line surfaces `userId` and nothing else). **d2b** (a hop through `src/types/`) is J-2's and is still **not caught** on this branch, by decision (R7-GU-1 holds the hop check); that is the one reviewer edit this branch does not close, and it was not caught on `345758a` either, so nothing is weaker.

### 3.3 Every old negative test passes under the new rules

- `345758a`'s 65 tests all pass at `244dd72`, with the two input adjustments GU made (the opaque-reference tests keep the `AuditLog.userId` line; assertions unchanged).
- The total is **80**: 14 main, 51 negative, 6 GU (J-1, J-3), 9 section 5. Each of this run's three commits ran the full architecture test green, except that `b7426fd` and `244dd72` are the same `src/` tree.

## 4. The gates

- **Golden master:** `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts`, `--from-seed` a copy of `three-base/golden-master-out/t2-seed`, compared with `C:\dev\sukaan-wt\three-base\golden-master-out\base-steps`, on 27185, slot taken and released each time (`.gm-slot-1` 00:57–01:03; `.gm-slot-2` 19:44–19:46 and 19:51–19:53). Results in §2. Logs: `C:\dev\sukaan-wt\b11-s5\golden-master-out\s5-c1.log`, `s5-c1.compare.txt`, `s5-c2.log` (the failure), `s5-c3.log`, `s5-c3.compare.txt`.
- **tsc** (`--noEmit`): clean on all three commits; `golden-master:typecheck` clean on the tip.
- **Architecture test:** 71/71, 80/80, 80/80.
- **Mongo suites live** on the tip `244dd72`, my mongod 27185, `TZ=UTC`, with all three variables set (`TIER2_INDEX_TEST_URL`; `TITLE_TEST_URL` and `ASSOC_MONGO_TEST_URL` with `_test` database names). **This base has three `*.mongo.test.ts` files, all gated by `TIER2_INDEX_TEST_URL`; no file on this base reads the other two variables** (the sales and assoc suites are on b9 only). Log: `golden-master-out/s5-c3.mongo.txt`.

| Suite | Gate | Passed | Failed | Skipped |
|---|---|---|---|---|
| `src/lib/counter-floor-survey.mongo.test.ts` | TIER2_INDEX_TEST_URL | 4 | 0 | 0 |
| `src/lib/partial-unique-indexes.mongo.test.ts` | TIER2_INDEX_TEST_URL | 22 | 0 | 0 |
| `src/services/financial/gateway-overpayment-survey.mongo.test.ts` | TIER2_INDEX_TEST_URL | 3 | 0 | 0 |

  Not run per commit: the mongo suites ran on the tip only. The two earlier commits touch no file those suites import.
- **Full vitest** on the tip, without the gate variables: **388 files passed, 0 failed; 1,016 tests passed, 0 failed, 24 skipped.** The 24 skipped are exactly the three mongo files above (4 + 17 + 3 at the describe level), which ran live separately. This includes the 8-site characterisation test from `356a35f`. JSON: `C:\dev\sukaan-wt\.b11-s5-scripts\vitest-full-244dd72.json`.
- **All-NUL scan:** before each commit and before the push, over the staged, modified and untracked files, the 15 committed files and the repo config: 0. **Secrets:** a grep over the branch's diff found none.

## 5. The overlap check (check-without-merge, `git merge-tree --write-tree`)

Run before the final commit and again at 23:50 against the tips the orchestrator named:

| Against | Tip | merge-tree | Files changed by both | Note |
|---|---|---|---|---|
| `spike/b11-s7-step9` (step 9) | `2866520` | **clean**, exit 0 | `prisma/schema.prisma`, `area-register.ts`, `known-code-violations.ts`, `BuildingController.ts`, `BuildingUnitController.ts` | s7 adds `RentalProfile` and one code-allowlist entry; S5 removes one entry and (from `345758a`) repoints the audit-writer import in the two controllers. Different hunks |
| `spike/b11-s8-step8` (step 8) | `f2bc481` | **clean**, exit 0 | `prisma/schema.prisma`, `area-register.ts` | s8 adds `ManagementMandate`, `MandateOrigin`, `PeriodApportionment` |
| `phase-0/boundaries` | `78dfb56` | **clean**, exit 0 | none | merge base `9043585` for all three |

Of the contract's shared-file table for 5 and 7, only `BuildingController`, `BuildingUnitController`, the Unit model (in `schema.prisma`) and `area-register.ts` are touched by both; `UnitCompanyController`, `UnitTypeCompanyController`, `UnitAssignmentController`, `owner-invoice.service` and `code-area-map.ts` are touched by S5 only or by neither (K-S1 would have touched the last three; it is deferred). For 5 and 8: none of `OwnerFinanceController`, `UnitAssignmentController`, `owner-ledger.service` is touched by S5. **What a clean merge-tree does not prove:** the architecture test on the merged tip. s7's new `RentalProfile` and s8's `ManagementMandate` add `companyId` fields (the tenancy key covers them) and pm → core links (legal), so I expect it green, but ADR-041(l)'s stale-entry rule can only be checked on the merged tree at integration.

## 6. RUN-DECISIONS

- **S5-1.** `23c0f2f` is one commit holding J-1, J-2 and J-3, so "cherry-pick J-1 and J-3" was a partial cherry-pick: `git cherry-pick -n`, then J-2's parts dropped: `known-hops.ts`, `unmapped-hops.ts`, `known-unmapped.ts`, the `src/prisma/**` unchecked glob in `code-area-map.ts`, the exported `resolveImport` in `code-check.ts`, and the J-2 block of `brief9-gu-kernel.test.ts`. R7-GU-1 (a) holds both the unmapped list and the hops.
- **S5-2.** K-S2's write is `uploadedById: req.user?.id as string`. When the login is missing, the old `connect: { id: undefined }` and the new scalar both throw a `PrismaClientValidationError` inside the same transaction, so the error path is the same. What is gone is `connect`'s existence check of the User row; the id now behaves as `createdById` does everywhere else, which is the design.
- **S5-3.** K-C6 took "composed at the route" rather than "currency carried in the kernel company context": the JWT's `req.user` has no currency, so carrying it would have meant a platform read in the auth middleware and a stale-value risk. A new platform `activeCompanyCurrency()` runs the controller's exact old query rather than reusing `companyCurrency()`, which uses `findUnique` without `isDeleted: false` and falls back to `"USD"` itself; the response is therefore byte-for-byte what it was, soft-deleted Company included.
- **S5-4.** K-S2 and K-C6 share one commit (`b7426fd`): each is a few lines, and under the memory pressure on this machine (541 MB free at the start; `npm ci` was killed by it) one golden-master run per small change was the cheaper evidence. The brief's "commit early" was weighed against that.
- **S5-5.** The golden-master scenario composes the Unit handler with platform's lookup, as the route does. The harness is a composition root. No alternative keeps `getCompanyUnitById` as a plain export without a platform import in core.
- **S5-6.** The new negative tests are in their own file, `brief11-s5-kernel.test.ts`, not appended to `architecture-negative.test.ts`, so sections 7 and 8 do not conflict with them.
- **S5-7.** Deferred: K-S1 and K-S3 (contract), K-C1 (not on the build list; needs the port's other half), J-2 (R7-GU-1). `Person.userId` untouched. The design's residue goes 9 → 7, every remaining entry named by key and by the move that removes it.
- **S5-8.** `npm ci` in the new worktree died with exit `0xC0000142` (a DLL-init failure under memory pressure) and the background job was then reaped for the same reason. `node_modules` was copied from `C:\dev\sukaan-wt\b8-j` (checked out at the same commit `345758a`, so the same lock file) with robocopy: a copy, not a junction. `npx prisma generate` was re-run after the schema change. tsc, vitest and the golden master all ran on it.
- **S5-9.** `b7426fd` keeps its failed golden-master gate in history rather than being amended (§2).
- **S5-10.** J-3's real-tree assertion ("passes on today's repository") lives in `brief9-gu-kernel.test.ts`, as GU wrote it, and not in `architecture.test.ts`. It runs in every `vitest run src/architecture`.
- **S5-11.** The mongo suites ran once, on the tip, not per commit (§4).
- **S5-12 (added after the review).** **K-S3, the `Person.userId` reversal (R6-J-1), stays deferred.** R6-J-1 says "at the kernel split"; the contract (amendment 1, "Section 5") defers it because it overlaps sections 7 and 8, and b9's `double-sale.ts:794` reads `Person.userId` (R7-SA-3's self-clearance check), so dropping it would break sales when the modules land. It stays as named residue K-S3 with its basis unchanged; the reversal needs its own golden-master hook (contract review error 11). Reconciling R6-J-1 with the contract is the orchestrator's (ARCH-REVIEW-S5 O6).

**No round 8 question.** Nothing here involves money, is irreversible, or contradicts an ADR after ADR-049. The two round 6 candidates J raised (the `Person.userId` reversal; the tenancy-key rule against ADR-041(j)'s letter) are unchanged by this run: the first is deferred with K-S3, the second is built as J built it and still needs the split's ADR to name it.

## 7. For the orchestrator: the split's ADR

J-5 and the design (§5.2) say the residue entries must not land before an ADR names them by key. They are on `345758a` already and this branch shrinks them. The ADR that records the split should say: the four rules; the tenancy key as a rule narrowing ADR-041(j) for the one field name `companyId` resolving to `Company`; `AuditLog` in kernel with `AuditLog.userId` as a declared opaque reference (J-1); the J-3 kernel rule; and the seven remaining residue keys, K-S1, K-S3, K-C1, K-C2, K-C3, K-C4, K-C5, each with the move that removes it (K-S1 with K-C2–K-C5 is the step 5 remainder; K-S3 is the `User.personId` reversal with a hook; K-C1 is the port inverted). It should also record that K-S2 and K-C6 are closed, and that the ADR-019/041 port amendments are superseded unbuilt.

## 8. What in the brief or the contract is wrong, or rests on something else

1. **"Cherry-pick J-1 and J-3 from `23c0f2f`":** `23c0f2f` is a single commit with J-1, J-2 and J-3 together. It can only be taken partially (S5-1). The result is what the contract wanted; the instruction just does not describe a cherry-pick.
2. **Brief §5: "the port and its pinning machinery … are retired by this work."** They are on no base, as the contract review found and amendment 1 says. Nothing was retired, and there was nothing to retire.
3. **Brief §5: "the two new modules … have not yet merged, so the machinery moves once."** Under O-2 the modules stay on b9, so when they land the five b9 utils still need their map lines (design §9: `apportion`, `calendar-period`, `due-date` → kernel; `payment-application`, `statement-lines` → books), and `brief9-gu-kernel.test.ts`, `brief11-s5-kernel.test.ts` and `code-area-map.ts` will meet b9's architecture files. The contract review's `merge-tree 23c0f2f 4c4008d` gave 4 conflicts; mine will be the same four files or fewer (no `known-unmapped.ts` on this branch).
4. **Design §3.4 / my own reading of "the only caller is the route":** the golden-master scenario is a second caller of the core handlers, by dynamic import. Any section that changes a controller's export shape must grep `scripts/` too. The golden master caught it, which is what it is for.
5. **The contract's mongo rule names three variables**; on this base only `TIER2_INDEX_TEST_URL` gates anything. Setting the other two is harmless and I did, but a section on `9043585`-derived bases cannot produce a `TITLE_TEST_URL` or `ASSOC_MONGO_TEST_URL` result, and should say so rather than report "0 skipped" as if those suites existed.
6. **Design §2.4's "the build should extend the unmapped assertion to `src/controller/**` and `src/validation/**`"** is J-2's territory and is held by R7-GU-1; this run did not do it, and the contract did not ask for it. d2b stays open on this line (§3.2).

## 9. Agent-hours

Fable: about 2.0 hours of this agent's time across the three sittings (roughly 0.5 + 0.5 + 0.4 active, plus golden-master and vitest waits), plus about 0.7 hours for the reopening below. Opus: 0. No subagents.

## 10. Reopened after architecture review (`ARCH-REVIEW-S5.md`, 2026-11-10)

The review confirms the split is no weaker and found two defects. Both are fixed in **one new commit, `f864c0d`**, on `spike/b11-s5-kernel`, pushed (`244dd72..f864c0d`). Each fix has a test that fails on `244dd72` and passes after, shown by swapping the one changed file back on the real tree and running the test both ways.

### D1 (medium-high): K-S2 let `deleteUser` hard-delete a login that uploaded Documents

- **What was wrong.** On MongoDB Prisma emulates referential actions, and `Document.uploadedBy`'s required relation defaulted to Restrict. That is what refused `prisma.user.delete` for an uploader (P2014 → the handler's catch → 500 `{ success: false, error: "Failed to delete user" }`). K-S2 dropped the relation, so at `244dd72` the delete went through, left `Document.uploadedById` dangling and answered 200. A frozen-response change (ADR-018) and a widened hard delete; the golden master does not call `deleteUser`, so 31/31 could not see it. My S5-2 named only the lost existence check on the write side, not the delete side.
- **The fix (K-S2 kept).** `UserController.deleteUser` counts the login's Documents, deleted ones included (the relation counted them too), and when there are any, returns the same status and body before deleting; nothing is deleted and no audit row is written, as before. The refusal is explicit and commented. `src/controller/global/user/**` is platform, and platform may read core's `Document`, so no list changes.
- **The test.** `src/controller/global/user/user-delete.mongo.test.ts`, on a live mongod (gated by `TIER2_INDEX_TEST_URL`, own database `b11s5_user_delete_test`, the handler's `@/lib/prisma` proxied to the test's client as the b9 mongo tests do it; `token-blacklist` mocked so the import graph stays off Redis). Case 1: an uploader with one (soft-deleted) Document → 500, the frozen body, the User still there, `uploadedById` intact, no audit row. Case 2: a login with no Documents still deletes (200, audit row), and an unknown id is 404.
- **Red and green, on my mongod 27185 (exact dbpath `C:/dev/sukaan-wt/.mongo-b11-s5` checked before the run):** with `244dd72`'s `UserController.ts` swapped in, `expected 200 to be 500` (1 failed, 1 passed); with the fix, 2/2, and the handler logs `user <id> uploaded 1 document(s); the delete is refused (Document.uploadedById)`.
- **Same class elsewhere (not mine, recorded):** the review notes `b082dbd`'s six dropped core → Company relations have the same effect on any Company hard delete. That commit is on `345758a` and was outside this review; whoever reviews J's replay should check `company.delete` paths the same way.

### D2 (medium): J-3 caught only the literal shapes

- **What was wrong.** `kernel-dynamic-delegate.ts` flagged a Prisma method only when its receiver was itself `x[k]`, or `<client>[k]` by name. The review's E3 `const del = p[m]; del.count({})` and E4 `Reflect.get(p, m).findMany({})` passed 80/80. Not a weakening (J-3 did not exist on `345758a`), but my §3.2 overclaimed "closed"; it narrowed the channel.
- **The fix.** In a kernel file the rule now also fails: `Reflect.get(<expr>, <key>).<prismaMethod>(`; a Prisma method on a name bound from `x[k]` or `Reflect.get(...)` anywhere in the file, through `const a = b` aliases to a fixed point (name-scoped per file, which over-approximates: a false hit is a one-line rename); and `Reflect.get(<client>, k)` with or without a call. Still passes: `o[k] + 1`, a bound record, a non-Prisma `Reflect.get`, and the same code in a pm file. The header comment now says what it still cannot see (a delegate handed in from outside the file, or reached by destructuring).
- **The tests** (`brief11-s5-kernel.test.ts`, describe "D2", four tests): E3; E4 cast and uncast; the two combined (Reflect.get bound, aliased, then called) plus `Reflect.get(prisma, m)`; and the passing controls plus today's repository. **Red and green:** against `244dd72`'s rule the file gives `3 failed | 10 passed`; with the fix 13/13.

### Gates on `f864c0d`

| Gate | Result |
|---|---|
| Golden master vs `base-steps` (steps hook, `t2-seed` copy, 27185, `.gm-slot-1` 00:19–00:23) | **31/31 identical**, leak check clean (`golden-master-out/s5-c4.log`, `s5-c4.compare.txt`) |
| tsc `--noEmit` | clean |
| Architecture test | **84/84** (80 + 4) |
| Mongo suites live (27185, exact dbpath, `TZ=UTC`, all three variables set; `golden-master-out/s5-c4.mongo.txt`) | `user-delete.mongo` **2/2**; `counter-floor-survey.mongo` 4/4; `partial-unique-indexes.mongo` 22/22; `gateway-overpayment-survey.mongo` 3/3; **31 passed, 0 failed, 0 skipped** in 4 files. No file on this base reads `TITLE_TEST_URL` or `ASSOC_MONGO_TEST_URL` |
| All-NUL scan, secrets | 0 over the 4 changed files; none |
| Overlap (`merge-tree --write-tree`) | **clean** against step 9 `2866520` and step 8 `f2bc481` (the tips named), and against their newer tips `a990ba7` (+2) and `e75ea1d` (+3), and `phase-0/boundaries` `78dfb56`. Shared files with s8 now also include `OwnershipController.ts` (S5's audit-writer import repoint from `345758a` vs s8's edit; different hunks) |

My mongod is stopped. The worktree is clean.

### Observations O1–O6, briefly

O1 (string-literal element access unseen by the code check, pre-existing) and O3 (no count pin on the opaque list) are not fixed here: both predate the split and belong with P1-T1 / a later list hardening; recording them is the right outcome of this run. O2: the code residue keys are pinned by label, the schema keys literally; the stale and new rules catch a re-pointed key either way. O4: the handler factory is the first in `src/`, by design. O5: squashing `b7426fd` with `244dd72` at merge keeps every commit green; I have not rewritten history. O6: S5-12 above.

### Addendum: b082dbd's six dropped Company relations, the D1 mechanism applied (2026-11-10)

The review noted that `b082dbd` (J's replay of `454dada`) dropped six core → Company relations, and each dropped relation also drops Prisma's emulated Restrict. Closed in **one new commit, `d924d3b`**, pushed.

**Delete paths.** `grep` over `src/` and `scripts/` for `company.delete` / `company.deleteMany` finds two: `CompanyController.deleteCompany` (`DELETE /global/company/delete/:id`, `src/routes/global/index.ts:51`), a plain `prisma.company.delete` whose catch answers 500 `{ success: false, error: "Failed to delete company" }`; and `src/prisma/purge-company-data.ts:139`, which deletes Ownership, Document, Unit, UnitType, Facility and Building (lines 123–131) before the Company, so the Restrict never fired there, before or after. The six relations are child → Company only, so no other parent delete is affected; deleting a Building, Unit etc. never met these relations.

**Proof, live on 27185 (exact dbpath checked), three generated clients, one probe (`C:\dev\sukaan-wt\.b11-s5-scripts\company-delete-probe.js`, outputs `company-delete-probe.{base,old,new}.txt`).** For each kind: create a Company and one row of that kind, call `company.delete`, read back.

**The orchestrator's instruction named `345758a` as the "before". For these six that is wrong: `345758a` is J's proof tip and already contains `b082dbd`, so under its client all six deletes go through.** The before for the replay is **`9043585`**, the commit under it. I generated a client from each (`prisma generate --schema` on `git show <sha>:prisma/schema.prisma` with an `output` into my scripts folder).

| Relation dropped by `b082dbd` | Delete path | Before (`9043585` client) | After (`345758a` and `f864c0d` clients) | Action (`d924d3b`) |
|---|---|---|---|---|
| `Building.company` | `deleteCompany`; purge script | REFUSED P2014 `'CompanyBuildings'`; Company kept | DELETED; 1 Building left naming the Company | explicit refusal, same 500 body; red/green test |
| `UnitType.company` | same | REFUSED P2014 `'CompanyToUnitType'` | DELETED; 1 UnitType orphaned | same |
| `Unit.company` | same | REFUSED P2014 `'CompanyToUnit'` | DELETED; 1 Unit orphaned | same |
| `Ownership.company` | same | REFUSED P2014 `'CompanyToOwnership'` | DELETED; 1 Ownership orphaned | same (test uses a soft-deleted Ownership: the relation counted those too) |
| `Facility.company` | same | REFUSED P2014 `'CompanyToFacility'` | DELETED; 1 Facility orphaned | same |
| `Document.company` | same | REFUSED P2014 `'CompanyToDocument'` | DELETED; 1 Document orphaned | same |
| (control: a Company with none of the six) | `deleteCompany` | DELETED | DELETED | unchanged: 200 and an audit row |
| any of the six | `purge-company-data.ts` | never refused: the six kinds are deleted first | same | none; evidence is the script's order |

**The fix.** `deleteCompany` counts the six kinds for the Company (all rows, soft-deleted included, as the relation did) in one `Promise.all`, and if any exist answers the same 500 body before deleting, with no audit row, as before. The 65 other required Company relations (Tenant, Lease, Invoice, CompanySettings, …) still carry their Restrict and still refuse as they did; the schema is untouched. Platform reading core needs no list entry.

**The test.** `src/controller/global/company/company-delete.mongo.test.ts` (live, `TIER2_INDEX_TEST_URL`, own database, `@/lib/prisma` proxied; the object store and the mailer mocked off the import graph): one case per kind → 500, frozen body, Company and row still there, no audit row; a bare Company → 200 with its audit row; unknown id → 404. **Red and green on 27185:** with `f864c0d`'s `CompanyController.ts` swapped in, `6 failed | 1 passed`, each `expected 200 to be 500`; with the fix 7/7.

**Gates on `d924d3b`:** golden master **31/31 identical** (steps hook, `t2-seed` copy, 27185, `.gm-slot-1` 00:40–00:41; `golden-master-out/s5-c5.log`, `s5-c5.compare.txt`); tsc clean; architecture **84/84**; mongo suites live on 27185 with the exact-dbpath check (`golden-master-out/s5-c5.mongo.txt`): `company-delete.mongo` **7/7**, `user-delete.mongo` 2/2, `counter-floor-survey` 4/4, `partial-unique-indexes` 22/22, `gateway-overpayment-survey` 3/3 → **38 passed, 0 failed, 0 skipped** in 5 files; all-NUL scan 0, no secrets; mongod stopped afterwards. **Overlap:** merge-tree clean against step 9 `2866520` and `a990ba7`, step 8 `f2bc481` and `5bae99d`, and `phase-0/boundaries` `78dfb56`; shared files unchanged from §10 (`CompanyController.ts` is touched by S5 only).

## Summary of the reopening (4 lines)

1. Three review commits on `spike/b11-s5-kernel`, tip **`d924d3b`**, pushed: `f864c0d` (D1 the uploader delete refusal; D2 J-3 widened to E3/E4 and aliases) and `d924d3b` (the D1 mechanism applied to `b082dbd`'s six dropped Company relations); K-S2, K-C6 and the schema are unchanged.
2. Each fix has a live red/green test on 27185 with the exact-dbpath check: `user-delete.mongo` (red "expected 200 to be 500", green 2/2), D2's three negatives (red 3 failed against the old rule, green), `company-delete.mongo` (red 6 failed | 1 passed at `f864c0d`, green 7/7); the "before" for the six is `9043585`, not `345758a`, which already contains the replay.
3. Gates on the tip: golden master 31/31 identical, architecture 84/84, tsc clean, mongo live 5 files 38/38 with 0 skipped; merge-tree clean against step 9 `2866520`/`a990ba7`, step 8 `f2bc481`/`5bae99d` and `phase-0/boundaries` `78dfb56`.
4. RUN-DECISION S5-12: K-S3 (`Person.userId` reversal, R6-J-1) stays deferred per the contract (`double-sale.ts:794` on b9 reads it); the purge script never met the Restrict and is unchanged; O1 and O3 are recorded as pre-existing for P1-T1.

## Summary (8 lines)

1. `spike/b11-s5-kernel` @ `244dd72` is pushed: `345758a` (J's proof) + J-1 and J-3 from GU (`a94f403`, without J-2) + K-S2 and K-C6 (`b7426fd`) + the harness composing the Unit handler as the route does (`244dd72`).
2. The kernel rules, the tenancy key, the `b082dbd` replay and the audit-writer move are on the branch as J built them; K-S2 drops `Document.uploadedBy` and its mirror with one write rewritten; K-C6 injects platform's currency lookup at the route with the identical query.
3. Lists only shrank: schema allowlist 20 → 19, code 207 → 206, mirror snapshot 146 → 145; opaque references 1 → 2 (J-1's `AuditLog.userId`, replacing a blanket skip). Residue 9 → 7, all named by key.
4. Deferred, recorded: K-S1, K-S3 (overlap sections 7 and 8), K-C1, J-2 (R7-GU-1). `Person.userId` is untouched. Nothing to retire.
5. No weaker: both flip failure modes fail; ten fresh edits on the real tree (the reviewer's d1, d3a-type, d3b, d4a, J-1, the two K regressions, the tenancy-key removal) all caught and reverted; all 65 old tests pass; 80/80 in total.
6. Gates: golden master 31/31 identical on `a94f403` and `244dd72`; **`b7426fd`'s golden master failed** on the harness still calling the old export (fixed in `244dd72`, `src/` unchanged); tsc clean; mongo suites live 3 files 29/29 0 skipped; full vitest 1,016 passed, 0 failed, 24 skipped (the mongo files without the gate).
7. Overlap: merge-tree clean against step 9 `2866520`, step 8 `f2bc481` and `phase-0/boundaries` `78dfb56`; shared files are `schema.prisma`, `area-register.ts`, and with s7 also `known-code-violations.ts` and the two Building controllers, all in different hunks. The merged tip's architecture test is still owed at integration.
8. Wrong in the brief: `23c0f2f` is one commit (a partial cherry-pick, not a cherry-pick); there was no port to retire; the modules' map lines move again when b9 lands; only `TIER2_INDEX_TEST_URL` gates anything on this base. Architecture review by Opus is next; my mongod is stopped.
