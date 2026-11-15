# Brief 15 section B: the handover dead end (Person slice 1)

**Status:** all the code is written and pushed. **No gate has run.** I was made to hand back while I was waiting for the slot, so this branch has had no tsc, no architecture test, no vitest, no live mongo run, no golden master, no web build and no click-through. Nothing here is proven yet.

## Branches
- API: sukaan-api `spike/b15-person` @ `6ef886f`, cut from `ee28fae`, pushed.
- Web: sukaan-web `spike/b15-person-web` @ `b26d729`, cut from `5809c60`, pushed.
- Demo worktree (local only, not pushed): `C:\dev\sukaan-wt\b15-person-demo`, detached. It is `spike/b15-person` merged with `origin/spike/b13-guide-seed-2`, plus `role-logins.ts`, plus a guide-extras variant that is never committed (Sucaad recorded as a Person with no login).

## The module copied
The platform module-access module: `user-module-access.service.ts`, `entitlement.controller.ts` and `ModuleAccess.Routes.ts`. From it I took:
- a rule-error class with `code` and `statusCode`;
- zod in the controller and the rules in the service;
- the audit entry in the controller.

The transaction sits in the controller, as `UnitHandoverController` holds it.

## What was built
1. **One reader of the link.** `readLoginLinks(db, companyId, personIds)` in `src/areas/core/person.service.ts` reads `Person.userId`. **User.personId was not added:** the slice works without it. Nothing new writes the link; the cure uses the existing `setPersonLogin`.
2. **The Company's Persons (core).** `src/areas/core/person-directory.{service,controller}.ts`, mounted at `/admin/persons`:
   - `GET` searches by name, phone, ID or passport number, or email;
   - `GET /:id` reads one Person;
   - `POST` records an individual or an organisation Person with no login.

   Every query is scoped by `companyId`. Each service checks that the caller is the Company's admin. R10-B11 (a) applies: a name, plus a phone or an email. R10-B10 (a) applies: a likely duplicate (same phone, ID or passport number) comes back as a warning and never blocks.
3. **Give this Person an owner login (platform).** `src/areas/platform/owner-login/owner-login.{service,controller}.ts`, at `POST /admin/persons/:personId/owner-login {email, password}`.
   - It creates a `PROPERTY_OWNER` login with the Person's name and phone, then links it to the **existing** Person. No new Person is created.
   - It refuses: a Person who holds a **live** login (R10-B2: the link is still the single `Person.userId`), the Company's own Person, a Person in another Company, a non-admin caller, and an email already registered.
   - A Person whose only login was **deleted** gets a new one. The deleted login row is kept and is named in the audit entry.
   - No staff seat is taken (R10-B13 (a)).
4. **Web.** `GiveOwnerLoginDialog.tsx` is new, and `HandoverDialog.tsx` gets +25 lines.
   - On `BUYER_HAS_NO_OWNER_LOGIN`, the dialog shows the inline red block (FeedbackBlock, copied locally) with the API's sentence and "Give the buyer an owner login".
   - That button opens a nested AlertDialog (the BulkAssignConflictsDialog confirm-then-resend pattern) with Email and Password, in the owners/new field rules.
   - "Create login and hand over" gives the login, then re-sends the handover.
   - `npm run guard` will flag `HandoverDialog.tsx`: it is not on the allowlist, and only the orchestrator edits the allowlist.

## The warning (deleting a login deletes its Person)
- **It is already reachable today: a defect, not fixed.** Delete an owner's Ownership rows, then delete the owner. `deleteOwner` then calls `syncOwnerPerson`, which soft-deletes a Person that may still be a deal seller or buyer, a title-chain party, or the Person shared with an owner-occupier's tenant profile.
- **My slice would have opened a new path.** A deal-only buyer given a login, whose login is then deleted before the handover, would lose their Person.
- **What closes that path.** `deleteOwner` now refuses with `OWNER_LOGIN_OF_EXISTING_PERSON` (409) when the login's Person was recorded before the login. Every other owner login's Person is created after its login, so for those logins the change does nothing.
- `plot19-check.js` checks that claim on the demo data.

## The brief's premise does not match the seed
In the seed's `guide-extras.ts`, Sucaad already has a live owner login, so Plot 19's handover would pass.
- To see the refusal, I used the local seed variant.
- On the real demo, the refusal is likely if her login was deleted on the company-users screen. That screen leaves `Person.userId` naming the dead login, and the slice now cures that case.
- If her login was deleted on the owners screen instead, her Person is soft-deleted and the handover answers `BUYER_NOT_FOUND`. The slice does not cure that case.

## To run, with the slot (nothing has run yet)
1. Take `C:\dev\sukaan-wt\.b13-run-slot`.
2. Run `bash C:\dev\sukaan-wt\.b15-person-scripts\stage-api.sh`. It copies node_modules, then runs prisma generate, tsc, the architecture test, `npm test`, mongod on 27252, every live mongo suite (`owner-login.mongo.test.ts` included) and the golden master. The golden master is expected 31/31 unchanged.
3. Run `bash C:\dev\sukaan-wt\.b15-person-scripts\stage-web-demo.sh`. It runs web tsc, next build and the guard, then the demo on 27252/4252/3252, the click-through (`manifest-b15.json`, shots into `.b15-person-scripts\shots`) and the Plot 19 database check, and then stops everything.
4. Release the slot.

## Needs
- No money code changed, so no ledger review is needed.
- Orchestrator, at landing: the guard allowlist entry for `HandoverDialog.tsx`.
