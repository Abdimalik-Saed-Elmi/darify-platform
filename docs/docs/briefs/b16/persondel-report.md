# Brief 16, item 2: the delete cascade (a Person is never deleted by a login deletion)

**Branch:** sukaan-api `spike/b16-persondel`, tip **59f5b3a**, cut from `phase-0/boundaries` @ a7a1a5f. Pushed.
**Worktree:** `C:\dev\sukaan-wt\b16-persondel` (no node_modules).
**State:** code and tests written and committed. **NO GATE HAS RUN:** no tsc, no vitest, no architecture tests, no mongo, no golden master. Every "fails on the parent" below is by reading, not by a run.

This revision follows the ledger review (`persondel-ledger-review.md`, ACCEPTED WITH FINDINGS on 8fde387).

## 1. Commits

| Commit | What |
|---|---|
| 635ae92 | First round: the failing test first. |
| 8fde387 | First round: the fix as first built (it cleared `Person.userId`; reviewed). |
| 06a63e4 | F1/F2/F5 tests first: the link is kept; the sequence case; the mongo case through the real handlers. |
| aae114b | F1/F2 fix: `deleteOwner` no longer clears the link. |
| 8c71199 | **F3** tests first. |
| 73bc72c | **F3** fix. |

**To revert F3 alone:** revert 73bc72c and 8c71199 together. They touch only `src/areas/pm/person-links.ts` (one line and a comment), `src/areas/pm/person-backfill-rules.ts`, `scripts/phase0-step5-person-up.ts`, the new `src/areas/pm/person-links.b16.test.ts`, and one added `it` in `owner-login.mongo.test.ts`. Reverting only 73bc72c leaves the F3 tests red.

## 2. The net change against a7a1a5f

**Owner login delete (F1/F2 applied):**
- `src/areas/core/person.service.ts`: `ensureOwnerPerson` no longer writes `isDeleted` onto a Person that exists. It still carries name and phone. A Person it creates for an already-deleted login is still born deleted (ADR-030).
- `src/controller/admin/owner/OwnerController.ts`: the Brief 15 refusal block is removed. The delete still calls `syncOwnerPerson`, exactly as on a7a1a5f; only the comment changed. `Person.userId` keeps naming the soft-deleted login, as after a company-users delete.
- `src/areas/platform/owner-login/owner-login.service.ts`: `ownerLoginDeletionRefusal` and `OWNER_LOGIN_OF_EXISTING_PERSON` removed.
- `releaseOwnerLogin` is gone (nothing else used it). The audit key `releasedPersonId` is gone: stored audit data is as on a7a1a5f, asserted with `toEqual`.

**Tenant profile delete (F3):**
- `src/areas/pm/person-links.ts`, `syncTenantPerson`: the line that wrote `isDeleted: t.isDeleted` onto the existing Person now runs only when the profile is live (it writes `isDeleted: false`, as before for a live profile). A deleted profile writes no deleted flag. The create path still passes `isDeleted: t.isDeleted`.
- **Why it is unconditional and not "only when the Person holds another role":** pm may not read sales or association records (the architecture test), so pm cannot ask whether the Person is a buyer or a levy payer. Not deleting at all is the only version that follows the structure, and it is what R10-B4 (a) says ("a Person is deleted on its own").
- **Consequence:** a Person whose ONLY role was the deleted profile stays live and stays in the Persons search. No path on the line deletes a Person on its own yet.

**The step 5 reconcile, exactly what changed:**
- New pure function `isDeletedFlagMismatch({ tenantDeleted, personDeleted })` in `src/areas/pm/person-backfill-rules.ts`.
- `scripts/phase0-step5-person-up.ts:242` calls it in place of `person?.isDeleted !== tenant.isDeleted`.
- Before: any difference counted. Now: "deleted Tenant, live Person" is NOT counted. Still counted: a live Tenant with a deleted Person, and a Tenant whose Person is missing.
- **What this gives up:** a backfill that wrongly created a deleted Tenant's Person live is no longer caught by the reconcile. The plan-level test in `person-backfill-rules.test.ts` ("carries every deleted flag") still pins it. `reconcilePersonCounts` and its test are untouched.

**Frozen responses:** DELETE owner 200/400/404 and DELETE tenant 200 bodies are unchanged and asserted exactly. The only removed response is Brief 15's 409.

## 3. Tests

`src/controller/admin/owner/owner-delete.b16.test.ts` (FakePrisma, the real `deleteOwner` handler), 7 cases:
1. Person also a seller, a buyer and a tenant profile's Person: after the delete the Person document is byte-identical (live, `userId` still the deleted login); sales read finds it; deal and tenant rows identical. Fails on a7a1a5f (Person deleted) and on 8fde387 (`userId` null).
2. Audit metadata exactly as before. Fails on 8fde387.
3. A login given to a Person recorded before it: 200, Person live, link kept. Fails on a7a1a5f (409) and 8fde387.
4. A login deleted on the company users screen, then an owner sync: Person live. Fails on a7a1a5f.
5. **The reviewer's sequence:** Ownership deleted, owner deleted, his own tenant profile deleted: the Person, also a buyer and a seller, stays live and its email is not overwritten. Fails on 8fde387. It passes with or without F3, because the kept link is what protects it.
6, 7. Guards that pass everywhere: name and phone still sync, email never; the 400 and 404 refusals.

`src/areas/pm/person-links.b16.test.ts` (F3), 8 cases: three marked FAILS (a tenant who is also a buyer; a Person with two profiles; a later write to a deleted profile), two guards (a live profile still syncs identity; a live profile still revives its Person), three on `isDeletedFlagMismatch`.

`src/areas/platform/owner-login/owner-login.mongo.test.ts` (real mongod, skipped without `TIER2_INDEX_TEST_URL`):
- **F5 done:** the brief 16 case now calls the real `deleteOwner` and `deleteTenant` handlers through a small `http` helper. It works because this file already routes `@/lib/prisma` to its own client. `AuditLog` was added to the cleared collections.
- The one write still made directly is the Ownership soft-delete in the sequence (`ownership.updateMany`), because the real Ownership delete runs the ownership-change transaction and its listeners, which is a different subject.
- **Risk I could not check:** this file now imports `OwnerController` and `TenantController`, which pull in many services. If an import has a side effect at load, the file fails to load. Unit cases for the tenant path therefore reproduce `deleteTenant`'s two writes instead of importing the controller.
- New F3 case: a recorded buyer with a tenant profile; real `deleteTenant`; Person live; login given; handover completes.

## 4. Every path found (state at 73bc72c)

| # | Path | State |
|---|---|---|
| 1 | Owner delete: `OwnerController.deleteOwner` -> `syncOwnerPerson` -> `ensureOwnerPerson` | **FIXED.** Person stays live; link kept. |
| 2 | Lazy carry: a later `ensureOwnerPerson` for an owner login deleted elsewhere | **FIXED** (same core change). |
| 3 | Tenant profile delete: `TenantController.deleteTenant` -> `syncTenantPerson` | **FIXED (F3, separate commits).** |
| 4 | Later writes to an already-deleted profile (`updateTenant`, `uploadTenantDocument`, `createTenantUser`, `importTenantsBulk`, `linkOwnerOccupierProfile`) | **FIXED (F3).** |
| 5 | Company users delete, `CompanyUsers.Controller.ts:1041` | Never deleted a Person. Unchanged; leaves the link on the deleted login. |
| 6 | Branch users delete, `BranchUsers.Controller.ts:415` | Same as 5. Unchanged. |
| 7 | Platform user HARD delete, `global/user/UserController.ts:337` | Never deleted a Person; leaves `Person.userId` dangling. **Not fixed.** R5-P-8 is not on the line (built only on `spike/p0-q4-14-port`, commit 15cb0f4). |
| 8 | Utility company users | No Person involved. |
| 9 | Company hard delete; `src/prisma/purge-company-data.ts` | Persons orphaned, not deleted. Not fixed. |
| 10 | Platform role change and activate toggle | No Person write. |
| 11 | `scripts/phase0-step5-person-down.ts` | Rollback script, by design. |

After this branch the only writers of `Person.isDeleted: true` are the two create paths (a Person born deleted for an already-deleted login or profile). `setPersonDeleted` exists in core and has no caller.

## 5. Money

- Records that point at such a Person: `Deal.buyerPersonId` / `sellerPersonId` (deposits), levy charges and payments, `TitleLink.ownerPersonId`, `Ownership.personId`. Login-keyed: `JournalLine.ownerId`, owner invoices, owner invoice payments, owner ledger.
- Before and after, neither delete writes a money row. The branch touches no posting, amount, account or statement code. The reviewer confirmed this for the owner path and for the F3 line.
- The F3 fix commit (73bc72c) was written after the review. It is the reviewer's own one-line fix with the "live profile" half kept, plus the reconcile predicate. Whether that needs a re-look is the orchestrator's call.

## 6. Named findings left unfixed, as instructed

- **F4:** the Persons endpoint shows `hasLogin: true` for a Person whose login is soft-deleted (owner delete now, company-users delete already). `giveOwnerLogin` replaces the dead login correctly. Follow-up: `hasLogin` should treat a deleted login as none.
- **F6:** `deleteOwner` writes the User and runs the Person sync outside one transaction (pre-existing).
- **F7:** Persons already soft-deleted by past owner or tenant deletes are not repaired. No script written.

## 7. Seen while doing this, not changed

- `syncTenantPerson` writes the profile's whole identity onto the Person, nulls included. Deleting or editing a sparse tenant profile on a shared Person blanks that Person's ID number, email and other details (in the new mongo F3 case, the buyer's national ID is blanked by her profile's delete). Existing behaviour, R10-B7 territory.
- For an owner-occupier's shared Person the same sync overwrites the owner Person's name and phone from the profile (email is spared).

## 8. Disagreements with the review

None on substance. Two notes:
- The review says to adjust `deletedFlagMismatches`; I narrowed it and that loses one backfill check (section 2). The alternative is to leave the check strict and document it as valid only at cutover.
- The instruction said the tenant delete "must not soft-delete a Person who holds any other role". What is built is broader: it never soft-deletes an existing Person. The narrower rule cannot be built in pm without cross-module reads.

## 9. For the slot run

- `npx vitest run src/controller/admin/owner/owner-delete.b16.test.ts src/areas/pm/person-links.b16.test.ts` (no database).
- `TIER2_INDEX_TEST_URL=... npx vitest run src/areas/platform/owner-login` for the mongo cases; watch for a load failure from the controller imports.
- Then tsc, architecture, full vitest, live mongo, golden master (expected 28/31; the scenario has no owner or tenant delete per the review and my grep of `scripts/`). The route fixture is untouched.
- Fail-first evidence, if wanted: 635ae92 for a7a1a5f's behaviour, 06a63e4 for the cleared link, 8c71199 for F3.

## 10. Re-review RR1 (added at 59f5b3a)

**Commits:** 20bc1e8 (tests first), 59f5b3a (fix). Nothing has been run.

**RR1 fixed.** `syncTenantPerson` (`src/areas/pm/person-links.ts:89-95`) has a new first branch: when the profile is deleted and its Person exists, it writes nothing to the Person, neither identity fields nor the deleted flag. This covers the ordinary Person and the owner-occupier's shared Person. The login relink (`:105`) still runs. The create path and the live-profile path are as on a7a1a5f.

**Tests (fail on 73bc72c by reading):**
- `person-links.b16.test.ts`: two new cases. A sparse profile (explicit nulls) is deleted; the Person's `nationalId`, `idType`, `passportNumber`, `email`, name and phone survive and the Person document is byte-identical. The same for an owner-occupier's shared Person.
- `owner-login.mongo.test.ts`, the F3 case: the profile now has a different name and an email of its own; after the real `deleteTenant` the Person equals its earlier self, with `SOM-ID-7720-3841`, `NATIONAL_ID` and a null email.

**F3 is now four commits.** To revert F3 alone, revert 59f5b3a, 20bc1e8, 73bc72c and 8c71199, in that order. Section 1's two-commit instruction is superseded.

**Named, unfixed (as instructed): the edit path.** A LIVE profile's sync still writes the profile's whole identity, blanks included, onto a shared Person:
- `src/areas/pm/person-links.ts:102` (`updatePersonIdentity(db, personId, identity)`): every field, email included.
- `src/areas/pm/person-links.ts:99-100`: for an owner-occupier's Person, every field but email.
- Reached from `TenantController.updateTenant` (`:850`), `createTenantUser` (`:951`), `TenantDocumentController.uploadTenantDocument` (`:156`) and `linkOwnerOccupierProfile`.
- Effect: editing a sparse tenant profile blanks the shared Person's ID number, which the double-sale and title checks match on. This is R10-B7 territory.

**Also for the owner (the reviewer's RR2, not changed):** tenants deleted before the cutover have hidden Persons, tenants deleted at runtime stay visible in the Persons search with their ID number and phone.
