# Brief 16 item 2 (persondel): ledger review

**Reviewed:** sukaan-api `spike/b16-persondel` @ 8fde387, `git diff a7a1a5f..8fde387` in full (6 files: 635ae92 tests, 8fde387 fix). Read-only; nothing was run (no vitest, tsc or mongod). Every claim below comes from reading the code. I formed my view from the diff first and read the builder's report afterwards.

**Verdict: ACCEPTED WITH FINDINGS.** The core change is right and should land: `ensureOwnerPerson` no longer carries a login's deleted flag onto a Person that exists, and `deleteOwner` no longer calls the sync that did. The second half has to change before landing: `releaseOwnerLogin` clears `Person.userId` on a soft delete, and that reopens the same cross-module Person loss through the tenant-profile path (F1). Keep the link. The diff writes no money row and changes no posting, amount, allocation or statement.

---

## 1. Who still writes `Person.isDeleted` (or deletes a Person)

There are only three writers of Person `isDeleted` in `src`: `createPerson` (`core/person.service.ts:77`, at creation only), `setPersonDeleted` (`person.service.ts:93`, which has **no caller**), and `pm/person-links.ts:96`. No `person.delete*` exists in `src`. The Person model has no relations, so no cascade can reach it either.

| Path | After the fix | Is a Person with another role lost? |
|---|---|---|
| `OwnerController.deleteOwner` (`OwnerController.ts:439-447`) | Writes `User.isDeleted`, then `clearLoginFromPersons` (userId only). No isDeleted write. | No, not directly. **But see F1:** clearing the link removes the owner-occupier protection. |
| Later lazy `ensureOwnerPerson` (callers: `ownership.service.ts:51`; `OwnerController.ts:270, 365, 545`; `person-links.ts:134`) | It now updates only name and phone (`person.service.ts:159-165`). It creates a born-deleted Person only when no Person holds the login (`:149-157`). | No. Every runtime caller first checks that the login is live (`ensureTenantProfileForOwner` `ownership-creation.service.ts:96-107`; the UnitAssignment and owner screens check `isDeleted: false`). The born-deleted create can only be reached for a *released* login, and then only by a re-run of `scripts/phase0-step5-person-up.ts` (F2). |
| Tenant delete: `TenantController.ts:1060-1063` → `syncTenantPerson` → `person-links.ts:96` | **Unchanged: it soft-deletes the Person** unless `isOwnerPerson` (`:55-60`, `:89`). The same applies to any later sync of an already-deleted profile (`TenantController.ts:570, 685, 850, 951`, `TenantDocumentController.ts:156`, `linkOwnerOccupierProfile`). | **Yes.** A tenant's Person who is also a buyer, seller, title party or levy payer drops out of sales (F3). With this branch, an owner-occupier's shared Person is lost as well (F1). |
| Company users delete (`CompanyUsers.Controller.ts:1041-1044`; the roles include PROPERTY_OWNER, `:41`) | User only; the Person is not touched and keeps its link. It does **not** check Ownerships. | No. |
| Branch users delete (`BranchUsers.Controller.ts:415-418`) | User only. | No. |
| Platform hard delete (`global/user/UserController.ts:337`) | `prisma.user.delete`; the Person is untouched and `userId` is left dangling (R5-P-8 is not built on this line). | No. |
| Company hard delete (`CompanyController.ts:588`) and the purge (`src/prisma/purge-company-data.ts:100-147`) | Neither touches `core_persons`, so the Persons are orphaned. | No (no isDeleted write). |
| `scripts/phase0-step5-person-down.ts:36` | Deletes every `core_persons` row (the rollback). | By design; not runtime. |

## 2. Money

For a Person who is an owner and also a sale party, levy payer or tenant, here is what each read did while the Person was soft-deleted (on a7a1a5f), and what it does after the fix:

- **Deal list and detail:** these return the Deal row with its raw `buyerPersonId`/`sellerPersonId` and do no Person read, so amounts and deposits were not dropped. But `deal.service.ts:139` `findPerson` (`isDeleted: false`) refused any new deal naming the Person. `title-chain.service.ts:40` refused it as a title party. The handover (`ownership.service.ts:199,209`) refused `BUYER_NOT_FOUND`, so the sale could not complete and the deposit stayed held as a liability: stuck, not lost or mis-attributed. **After:** all of these accept the Person.
- **Levy arrears** (`levy-arrears.service.ts:73`), **association member list** (`association.service.ts:250`), **association owner statement** (`owner-statement.service.ts:91`), **levy payments** (`levy-payments.service.ts:173`) and **printables** (`levy-printables.ts:84`) apply no `isDeleted` filter on Person. They were unaffected before and are unaffected after.
- **Double-sale:** `double-sale.ts:219-220, 401-402, 865, 876` select `isDeleted` but never filter on it, and `sameHuman` (`:150`) ignores it. Unaffected.
- **PM owner statement, owner ledger, owner invoices, journals:** all are keyed on the User (`ownerId`), not the Person. Unaffected in both states.
- **The diff** touches no posting, amount, account, allocation, journal or statement code. Confirmed: none.

## 3. Clear the link or leave it

These are the reads keyed on `Person.userId`, and what each does in the two designs (A = clear, as built; B = leave the link on the deleted login):

| Read | A: clear | B: leave |
|---|---|---|
| `isOwnerPerson` (`person-links.ts:55-60`), which guards `:89-96` | **Protection lost.** The owner-occupier profile's next sync writes the profile's email onto the Person (against ADR-026), and deleting that profile soft-deletes the shared Person (`:96`). | Still protected: the role check ignores `User.isDeleted`. |
| Step 5 reconcile `gatherReconcileFacts` (`scripts/phase0-step5-person-up.ts:216-242`) | `ownerUsersWithoutExactlyOnePerson` goes up by 1 for each owner delete. `tenantsLinkedToOwner` and `distinctTenantPersonIds` shift. A re-run of the up script creates a second, born-deleted `BACKFILL_OWNER_USER` Person, because `personByLogin` keys on userId (`person-backfill-rules.ts:115`). | Balanced: still exactly one Person. |
| `ensureOwnerPerson` lookup by userId (`person.service.ts:148`) | No Person found, so it would create a duplicate (unreachable at runtime today; reachable via the script). | Finds the same Person and no longer deletes it. |
| `readLoginLinks` → Persons endpoint `hasLogin` (`person-directory.service.ts:71-73`) | `false` (accurate). | `true` for a dead login. This is inaccurate, but it is exactly what the company-users delete already produces today (F4). |
| `giveOwnerLogin` (`owner-login.service.ts:91-99`), when a login is later given to the same Person | No login held, so it creates one on the same Person. | The held login is deleted, so it is replaced on the same Person (`:97`, `setPersonLogin` `:126`). Same outcome. |
| Handover gate R6-I-2 (`ownership.service.ts:210-219`) while the login is deleted | `BUYER_HAS_NO_OWNER_LOGIN`, `login: null`. | `BUYER_HAS_NO_OWNER_LOGIN`, `login: {isDeleted: true}`. Both refuse. After a new login, both pass. |
| Owner portal and owner ledger | Keyed on `User.id` / `Ownership.ownerId`; neutral. | Neutral. |
| Actor attribution `findPersonIdByLogin` (`deal.service.ts:431,471`; `double-sale.ts:865,905`; `TitleController.ts:65`) | A deleted login cannot act; neutral. | Neutral. |
| One fact, two screens | The owner screen clears the link and the company-users screen keeps it: two states for "owner login deleted". | One state. |

**Recommendation: B, leave the link.** The deciding reason is the first row. Clearing `userId` turns an owner-occupier's shared Person (ADR-024) into an ordinary tenant Person, so the next tenant-profile delete erases it. That is the exact loss this item exists to close. The rule R5-P-8 cited for clearing is about **hard** deletes, where the link would dangle. A soft-deleted login row still exists, so nothing dangles.

**`OWNER_LOGIN_OF_EXISTING_PERSON` should stay removed under B.** It existed only because the sync deleted the Person, and with the core change that no longer happens. Its message ("would also delete X's record") would now be false.

## 4. Frozen responses

The DELETE owner 200 (`{success:true, message:"Owner deleted successfully"}`), 400 (live Ownerships, with `data.activeOwnershipCount`) and 404 bodies are untouched in the handler and asserted with `toEqual` in the test: byte-identical. The only removed response is Brief 15's 409. It is post-baseline, so it is not frozen under ADR-018, and the builder reports sukaan-web does not reference it. `releasedPersonId` exists only in stored `AuditLog.metadata`. The golden-master scenario has no `DELETE /admin/owners` call and no audit-log read (checked `scripts/golden-master/scenario.ts`), so no frozen or golden-master output shows it. Under B, the key should be renamed to `personId` (or dropped), because nothing is released.

## 5. Tests

`owner-delete.b16.test.ts`, read against a7a1a5f:
- **Case 1 fails on the parent.** Person and login `createdAt` are equal, so the old refusal returns null (`createdAt >= login.createdAt`), and the old sync then writes `isDeleted: true`.
- **Case 2 fails on the parent:** there is no `releasedPersonId`.
- **Case 3 fails on the parent:** the Person (2025-02-01) is older than the login (2025-06-01), so the old code returns 409.
- **Case 4 fails on the parent:** the flag is carried.
- **Cases 5 and 6 pass on both.** They are regression guards, not fail-first tests, and that is fine.

The real-mongod case is sound in what it checks, with three limits:
- Its `deleteOwnerLogin` helper re-implements the controller's two writes rather than calling `deleteOwner`.
- It sits under `describe.skipIf(!local)`, so it proves nothing unless a local mongod is set.
- It asserts `userId: null`, `hasLogin: false` and the `releaseOwnerLogin` return, so it changes under B.

**Untested:**
- Owner delete followed by a tenant-profile delete or edit on the shared Person. This is the case that would have caught F1.
- The step-5 reconcile after an owner delete.
- No gate has run at all: no tsc, no vitest, no architecture tests.

## 6. Tenant-profile delete (`person-links.ts:96`)

The one-line fix: stop writing `isDeleted` onto an existing Person at `:96`. Keep `isDeleted: t.isDeleted` on creation at `:86`.

- **Money reads:** none change. The levy readers do not filter Person `isDeleted`, tenant money is keyed on tenant, lease and invoice ids, and PM owner money is keyed on the User. The only change is that sales and title reads (`deal.service.ts:139`, `title-chain.service.ts:40`, the handover) keep accepting the Person, which is correct.
- **ADR-030 is not contradicted.** ADR-030 is about **backfills** ("each record it creates carries the source row's deleted flag"), and the create path still does that. It says nothing about a runtime delete reaching an existing shared Person. The R10-B4 default even says "a Person is deleted on its own and refused while it holds any role".
- **Side effects:** the reconcile's `deletedFlagMismatches` (`phase0-step5-person-up.ts:241`) would count runtime tenant deletes and must be read as a cutover-time check or adjusted. A Person whose only role was the deleted profile would stay pickable in the Persons search. No recycle-bin restore of tenants exists on the line, so nothing depends on the flag being carried back.

---

## Findings

- **F1 (High, must change before landing).** Clearing `Person.userId` on the owner soft delete (`person-links.ts:151-155`, called at `OwnerController.ts:447`) removes the `isOwnerPerson` guard (`person-links.ts:55-60, 89-96`). The sequence "delete Ownership → delete owner → delete tenant profile (no active lease)" then soft-deletes the owner-occupier's shared Person, which may be a seller, buyer or levy payer, and any profile edit overwrites that Person's email (ADR-026). Fix: do not clear the link. Drop `releaseOwnerLogin` from `deleteOwner`; calling nothing, or `syncOwnerPerson` as before, is now harmless. Update test cases 1 and 3 and the mongo case to expect `userId` = the deleted login, and add the owner-delete-then-tenant-delete case.
- **F2 (Medium, resolved by F1's fix).** Under clearing, the step-5 reconcile stops balancing after any owner delete, and a re-run of the up script creates a duplicate born-deleted owner Person.
- **F3 (Medium, open, pre-existing; needs an owner ruling or inclusion).** The tenant-profile delete (`person-links.ts:96`) still soft-deletes a Person with other roles. The one-line fix changes no money read and does not contradict ADR-030. Adjust the reconcile's `deletedFlagMismatches` with it.
- **F4 (Low).** Under B, the Persons endpoint shows `hasLogin: true` for a deleted login, as it already does after a company-users delete. `giveOwnerLogin` handles it correctly. Follow-up: have `hasLogin` treat a deleted login as none.
- **F5 (Low).** Test gaps (section 5): the mongo case bypasses the handler and is skipped without a local mongod, and nothing has been run.
- **F6 (Low, pre-existing).** `deleteOwner` writes the User and the Person link outside one transaction.
- **F7 (Info).** Persons already soft-deleted by past owner deletes on non-production data are not repaired. R5-P-8 is a hard-delete ruling and is not built on this line, so it is not authority for clearing on a soft delete.

---

## Re-review @ 73bc72c

**Reviewed:** `git diff 8fde387..73bc72c`:
- 06a63e4: tests for F1, F2 and F5.
- aae114b: the F1/F2 fix.
- 8c71199: tests for F3.
- 73bc72c: the F3 fix.

Read-only; nothing was run.

**Verdict: ACCEPTED WITH FINDINGS.** F1, F2, F3 and F5 are closed. One new finding (RR1) should be fixed in this branch before it lands. It is a one-line guard and one test assertion.

### 1. F1, F2 and F5 are closed

**F1 and F2:**
- `deleteOwner` calls `syncOwnerPerson` again (`OwnerController.ts:449`). Since 8fde387, `ensureOwnerPerson` writes only name and phone (`person.service.ts:159-165`), so the Person keeps `userId` = the deleted login.
- `releaseOwnerLogin` and `releasedPersonId` are gone. The audit metadata is now asserted `toEqual` to the a7a1a5f shape.
- `isOwnerPerson` (`person-links.ts:55-60`) still sees a PROPERTY_OWNER login, so the owner-occupier guard holds.
- The reconcile's "exactly one Person per owner User" check balances again.
- The imports `clearLoginFromPersons` and `findPersonIdByLogin` are still used by `relinkTenantLogin`, so nothing is left dead.

**The new F1 case** (`owner-delete.b16.test.ts`: Ownership deleted, then the owner, then his tenant profile) fails on both parents:
- On 8fde387 the link is cleared, so `isOwnerPerson` is false. The else-branch then writes the profile's email (`profile-only@...`) onto the Person and sets `isDeleted: true`. Both assertions fail.
- On a7a1a5f, `deleteOwner`'s sync has already soft-deleted the Person, so `isDeleted: false` fails.

At 73bc72c, the email assertion can pass only through the link. That makes it a true F1 guard, not one the F3 fix could satisfy on its own.

**F5:** the mongo cases now call the real `deleteOwner` and `deleteTenant` handlers through an `http()` shim (the `req`/`res` stub). The cases are still `skipIf(!local)`, so they prove nothing until a local mongod run.

### 2. The broader F3 fix: a "ghost" live Person

What changed: `person-links.ts:96` now writes `isDeleted: false` for a live profile and writes nothing for a deleted one. The create path (`:81-87`) still creates a deleted profile's Person deleted (ADR-030).

**Money:** no money read changes.
- Levy arrears, the association member list, the owner statement, levy payments and printables (`levy-arrears.service.ts:73`, `association.service.ts:250`, `owner-statement.service.ts:91`, `levy-payments.service.ts:173`, `levy-printables.ts:84`) start from Ownerships or levy charges and only look the Person up by id. A Person whose only role was a deleted tenant profile has none of those, so it cannot appear in arrears or statements.
- Tenant money is keyed on tenant, lease and invoice ids, never on the Person.
- PM owner money is keyed on the User.

**Pickers:** these reads used Person `isDeleted` and now see the ghost as live:
- `pickable` (`person-directory.service.ts:77`): search, `readPerson` and the likely-duplicate warning.
- `deal.service.ts:139` `findPerson`: the ghost can be picked as a buyer or seller.
- `title-chain.service.ts:40`.
- The handover gate (`ownership.service.ts:209`).
- `giveOwnerLogin` (`owner-login.service.ts:84`): the ghost can be given an owner login.

All of these are identity pickers. Under ADR-003 a Person is a human known once to the Company, so a former tenant being pickable as a buyer is correct, not a leak. No read used Person `isDeleted` to hide a deleted tenant from a tenant or money screen: those read Tenant rows.

**Two consequences for the owner to know (RR2, Low):**
- **Inconsistent visibility.** Tenants deleted before the cutover have Persons the backfill created deleted, so they stay hidden. Tenants deleted at runtime stay visible.
- **Privacy.** A deleted tenant's ID number and phone stay searchable in the Persons directory.

Neither touches money.

### 3. The reconcile (`isDeletedFlagMismatch`, `person-backfill-rules.ts:247-251`; `phase0-step5-person-up.ts:243`)

- **No longer counted:** "deleted Tenant, live Person".
- **Still counted:** "live Tenant, deleted Person", and a missing Person (identical to before for `undefined`).

On a fresh system, the dropped half only ever caught a backfill bug that created a deleted Tenant's Person live. `planPersonBackfill`'s own test pins that the flag is carried, and nothing at runtime depended on the dropped half. The weakening is real but narrow: the reconcile can no longer tell a backfill fault from a runtime delete in that one direction. **Acceptable** (RR3, Info). The half that guards something real, a live role whose Person is hidden from sales, is kept.

### 4. Identity blanking on the delete path: RR1 (Medium, should fix before landing)

`syncTenantPerson` still calls `updatePersonIdentity` **before** the new guard, and it does so on the delete path too:
- `person-links.ts:95`, else-branch: the whole identity.
- `person-links.ts:93`, owner-person branch: everything except email.

`pickIdentity` (`person.service.ts:60-66`) drops only `undefined`, so a sparse profile's `null`s overwrite the Person's `nationalId`, `idType`, `passportNumber`, `email` and the rest.

**This is reachable on the delete path, and the branch's own test proves it.** In the new F3 mongo case, the buyer Sucaad is recorded with `idType: "NATIONAL_ID", nationalId: "SOM-ID-7720-3841"` (`owner-login.mongo.test.ts:153-156`). Her tenant profile is created with only a name and a phone. `deleteTenant` then writes `nationalId: null` and `idType: null` (and `email: null`) onto her live Person. The test asserts only `isDeleted` and `name`, so it passes while the ID number is erased.

**Why it matters for money:** the double-sale check (`double-sale.ts:150-175`, `identityKeys`) and title matching use ID numbers. A blanked ID number lets a second sale of the same human through on a name or phone mismatch.

**Pre-existing or new:** the write itself is pre-existing; it is the same code on a7a1a5f and fires on every profile edit as well. On a7a1a5f, the delete also deleted the Person, so the blanked record was hidden (and lost). After F3 it stays live and in use with its ID number gone. So the exposure is pre-existing, but F3 makes it visible on the delete path.

**Fix:** in `syncTenantPerson`, when `t.isDeleted` and a Person already exists, write no identity and no flag; only relink the login. This is safe because a soft delete changes no identity field, so the write carries no new information. Add `nationalId`, `idType` and `email` to the F3 mongo assertion. The same blanking on a live-profile **edit** stays open as a separate pre-existing item, tied to R10-B7 (which record wins for identity).

### 5. Anything not what its commit says

Nothing material:
- `owner-login.service.ts` changes a comment only.
- `syncOwnerPerson` keeps its signature.
- The owner-delete fixture's tenant email was changed to `profile-only@example.test` so that the ADR-026 overwrite is detectable. That is deliberate and correct.
- The person-links.b16 "FAILS on the parent" cases do fail on aae114b: the old `:96` wrote `isDeleted: true`.
- The cases "a live profile revives a deleted Person" and the live-profile identity write behave as before.

### Findings at 73bc72c

- **RR1 (Medium, fix before landing).** The delete path still blanks a shared Person's identity (ID number, email) from a sparse profile, as shown above. Fix: skip the identity write for a deleted profile, and assert those fields in the test.
- **RR2 (Low, owner to note).** A live "ghost" Person survives a runtime tenant delete: pickable as a party and searchable by ID number. It has no money effect. Tenants deleted before the cutover stay hidden, so visibility is inconsistent.
- **RR3 (Info).** The reconcile no longer catches a backfill that creates a deleted Tenant's Person live. That is covered by the planner's test.

**May land once the gates pass (tsc, vitest, architecture tests, the local-mongod cases, golden master) and RR1's guard is in.**
