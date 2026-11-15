# Phase 6, part one: no password is ever e-mailed again

What was built on 15 November 2026 against `docs/plans/PHASE-6-onboarding-measured.md`. The measured
survey is on that page; this one is what changed. **The one question — who starts a sign-up, us or
the company — is still yours, and nothing here depends on the answer.**

## 1. The password

**Before:** platform staff typed the new administrator's password into the registration form, and
the system **e-mailed it to them in plain text**. Two people and an e-mail provider's log knew an
administrator's password before the administrator did.

**Now:** the login is created, an **invitation** is issued, and the e-mail carries a **link**. The
person opens it, sets their own password, and nobody at Sukaan — including me — can see it. The
e-mail template that used to print the password now prints the sentence *"Set by you, from the link
below"*, so **even a company whose template was saved before today stops leaking**.

**And nobody types one either.** The registration form no longer asks for a password at all: the
account is created with one generated in the browser, which is never shown, never sent and never
used. Before this, platform staff typed the password **and could sign in as that administrator with
it** until the invitation was accepted - which made "nobody here knows the password" untrue exactly
while it mattered most. Now it is true from the first second.

### Why it is a record and not the OTP the system already had

`src/services/otpService.ts` keeps its codes in a module-level array. They are lost when the process
restarts and invisible to a second process. That is fine for "change my password while I am sitting
here"; an invitation has to survive until somebody opens their e-mail tomorrow. So it is one new
collection, `UserInvitation` (`platform_user_invitations`), and it holds a **SHA-256 hash** of the
token — never the token. **A reader of the database cannot accept an invitation.**

### The four rules, each with a test

| Rule | How it is kept |
|---|---|
| The token is never stored | the row holds its hash; a test asserts the token appears nowhere in the row |
| One open invitation per login | issuing a new one expires the earlier ones, so a forwarded old e-mail is dead |
| It expires | 72 hours — long enough for a weekend, short enough that a stale link is stale |
| It is used once | accepting is a compare-and-set on `acceptedAt`: two clicks of the same link race, and the second changes no row and is refused. The password is **not** written twice |

And one rule about what a stranger is told: a token that never existed, one that expired and one
already used are three different facts in the service and **one sentence** at the route — *"This
invitation link is no longer valid."* Telling them apart would let somebody with a list of guesses
learn which of them were ever real.

## 2. The audit row that claimed a building was created

The registration wrote an audit row saying *"Created default head-office building for company: X"*
while every field of that building was commented out. **No building was created.** A record of
something that never happened is worse than a missing record, and it is gone.

## 3. The plan step that was never there

R10-F16's decided sequence is *company, then plan, then entitlements, then integrations, then the
invitation*. The wizard already had company → branding → administrator → review. **It now has the
plan**, and the plan is assigned the moment the company exists, through
`POST /global/companies/:id/assign-plan`, which already existed and which somebody had to remember
to use from a different screen. Choosing nothing is still allowed and says so — that is what
happened to every company before this step.

## 4. The company's own first run

A new company opens a dashboard of empty tables, and nothing on any of them says which to fill
first. The admin's dashboard now leads with a **Start here** card: *add your first building*, then
*add your first unit* — the two of your five outcomes that a new company still has to do itself
(the administrator is already "one person who can sign in"). It reads counts the dashboard already
fetches, so there is no new request, it never shows for a manager, and **it disappears when both are
done**: it is the state of the company, not a tour to dismiss.

## 4a. One frozen response I did NOT change

My first version of this put the invitation - whether it was e-mailed, and the link when it was
not - into the company create's response. **A characterisation test caught it in a minute:** that
response is frozen (ADR-018) and snapshotted, and the snapshot changed. So it is unchanged, and the
screen asks a **new** route for a fresh invitation when `emails.credentialsSent` is false -
`POST /global/user/invite/:id`, which has no frozen shape because it did not exist yesterday.
The frozen-response rule did its job on me, exactly as the money-writer check did earlier today.

## 5. One thing I corrected rather than built

R10-F16 listed *"no Entitlement row is written for a new company, contrary to ADR-027"* as a defect
and proposed writing a **PM** entitlement at creation. **The code refuses that by name:** only
`assoc` and `sales` are switched capabilities, and `setEntitlement` throws
`CAPABILITY_NOT_SWITCHED` for `pm` — *"Property Management is not switched in Phase 0 (ADR-027)."* A
company with no rows reads as Current Use `none` for the two modules it has not bought, which is
right. **I did not build to the question; I wrote down why.**

## 5a. The live-Mongo gate earned its keep, and the fake lied again

Every unit test of the invitation passed on the FakePrisma. The **live-Mongo** suite then refused
the very first accept with "this invitation has already been used", and killed no stale link on a
re-invitation. One cause for both:

> `acceptedAt` is optional and is not written when the row is created, so in the document it is
> **missing, not null** - and Prisma on MongoDB does not match a missing field with
> `{ acceptedAt: null }`. The fake matched it; mongod did not.

Fixed with the shape this codebase already uses for exactly this trap
(`alarm-feed.service.ts` does it for `companyId`): `OR: [{ acceptedAt: null },
{ acceptedAt: { isSet: false } }]`, named `STILL_OPEN` and commented where it sits.

**This is the second time the fake has been kinder than the database** (the first was a missing
`db.defaults` making an idempotency read find nothing, in Phase 1). The fake could be made to match
Prisma's MongoDB semantics for `null`, which would turn this class of bug into a unit-test failure
instead of a gate failure. **Not measured and not done here** - it would change what every existing
fake-backed test means, and that is its own piece of work.

## 6. What was run

| Gate | Result |
|---|---|
| `npx tsc --noEmit`, and the two project configs | **clean** |
| the architecture suite | **174 tests pass** |
| `src/areas/platform/onboarding/user-invitation.service.test.ts` | **7 tests**, the four rules and the generated password |
| the full suite, live Mongo and the golden master | run as the phase's gate; see the run log |
| web `tsc`, `vitest`, `npm run guard` | clean, 15 tests, and the one expected allowlist violation |

## 7. What is left of this phase

1. **Your one question** (section 5 of the measured page): staff-created companies, or a public
   sign-up.
2. **It works without e-mail, and that was my judgement rather than your ruling.** I first left
   this open, then built it, because without it a company whose platform has no e-mail configured
   has an administrator who can **never sign in**. The rule: when the e-mail **was sent**, no link
   is returned to anybody - it exists only in that inbox. When the e-mail **could not be sent**,
   the response carries the link, the wizard stops instead of redirecting, and shows it with a copy
   button. That is weaker than "the link only ever exists in an inbox" and far stronger than the
   password we used to e-mail. **It is one line to reverse** (`UserInvitationController.ts`, where
   the judgement is written out in full), and it is yours to reverse if you disagree.
3. **The acceptance walk**, clicked end to end on a landed build: from an empty database, a company
   is created, a plan chosen, the administrator sets their own password, signs in, and adds a
   building and a unit. That is your sentence for this phase, and until it is clicked this phase is
   not done.
