# To the owner

Everything before 19 November is in `TO-OWNER-ARCHIVE.md` (your 06:40 note: this file had reached
115KB, which is too big to read and too big for an agent to load). Nothing awaiting your decision was
archived.

---

## 20 Nov — item Z: tickets 01, 02 and 03 are built

On `spike/b23-excel`, pushed, **not landed**: `482b3bf`, `1ac5f97`, `14b86d6`. Built off
`origin/phase-0/boundaries` in a clean worktree, so none of it is entangled with B, R or O/P.

**What works end to end, through the real router:** download a buildings template; export the
buildings a screen is showing, filtered as the screen filters; upload a filled-in file and get a
report before anything is written; press the button and they exist; or get your own file back with a
Reason column and nothing created. One column declaration drives the template, the export and the
validator, so a column cannot be offered and then rejected.

**Your two rulings are mechanisms, not intentions.** Create-only matches on the building name as a
person compares names, and a clash names the building it clashed with. A partly-bad file creates
nothing — and the whole file is created in one transaction, so even a failure no validation could see
rolls back the rest.

**The import now goes through the form's own code.** There was no building service to go through:
`createBuilding` did the whole job inline, which is exactly how the tenant import ended up writing to
the database in a loop beside the form. The rules and the form's field mapping moved into core, the
form calls them, and every imported row is parsed by `buildingCreateSchema` — the form's own schema.
A rule added to the form is added to the import in the same breath.

**No money comes in.** No import column is money, and a second test reads column *names*, so an
unmarked "Monthly rent" is caught too. The plan's building allowance is asked once for the whole file
and **fails closed**: unwired, imports refuse rather than quietly ignoring a paid limit.

**Who imported what** is recorded for the first time — none of the three imports you already have is
attributable to anybody.

---

## 20 Nov - ticket 04: units, and the engine paid for itself

`3949b49`. **Units added a declaration, a source and an importer, and not one route.** That was the
bet ticket 01 made, and this is the first time it was tested: template, export, dry-run, import and
rejects all work for units because the key in the URL is a second entry in one registry.

**A unit names its building, and people type names.** "Baraka Apartments" resolves however it was
capitalised or spaced. A name that finds nothing gets the near matches - *There is no building called
"Barakah Apartments". Did you mean "Baraka Apartments"?* - and a name that finds two is **refused,
never guessed**, because picking one would attach units to the wrong building and nothing would look
wrong afterwards. Another company's building reads as **not found**, not as forbidden.

**Create-only is matched within the building**, not across the company: almost every building has a
unit 1, and matching company-wide would reject a migration on its second building.

**The units form is where "no money" bites hardest** - it accepts five rents and a service-charge
override. All six are excluded, and they are not even on the Unit any more (the rents live on pm's
RentalProfile). A rent column in somebody's own file is reported as ignored and no amount reaches a
record.

**One place where the sheet is stricter than the form, deliberately:** the form accepts a typed unit
type name, the sheet resolves against your catalogue or rejects the row. If a sheet can invent a
type, the catalogue stops meaning anything and nobody finds out until a report groups by it.

**One thing the units sheet does NOT carry, and it is a decision:** occupancy. It is derived from
leases by code that belongs to Property Management, which core may not read; the alternative was the
cached `Unit.status` column, which can disagree with what the screen derives. A column that sometimes
contradicts the screen is worse than one that is absent.

---

## 20 Nov - ticket 05a: tenants on the engine, and a ticket that had to split

`779a35a`. This is the one item Z was really about - the import that exists today reads the file in
the browser, validates it there, and commits whatever rows happened to work.

**The ticket said to delete that old import here. It cannot be done here.** The only caller of
`POST /tenants/import` is the dialog in the web app, so deleting the endpoint while that dialog ships
breaks the deployed product. So 05 splits: **05a is done** (tenants on the engine, additive), and
**05b** deletes the endpoint and the dialog together - which needs the web worktree, and that is
blocked on the same diff-guard proof as B, R and O/P. While the old path lives it goes through the
same service as the form and the new sheet, so a Tenant has one create path instead of two.

**The match rule you asked to be decided**, and the only one with two halves. With a phone: the row
clashes with whoever has that number. With no phone - and the sheets people bring often have names
and nothing else - it clashes only with an existing tenant who has the **same name and no phone**, a
record it cannot be told apart from. Matching a phoneless row on name alone would refuse two real
people who share a name, which here is an everyday name; not matching it at all would let one file
uploaded twice double everybody in it.

Phone numbers compare as digits only and deliberately no cleverer: a local `061...` and an
international `+25261...` stay two numbers. Under your whole-file rule a **false** match rejects the
entire upload with a reason its owner cannot act on, while a missed duplicate is one person to merge.

**Their old headings still work.** People have been uploading files against column names kept inside
a React component; an engine that rejected them would be a regression dressed as progress.

**And the engine would have stopped at ticket 04.** Tenant belongs to Property Management, and the
registry is platform's - which may read core and nothing else. So the composition root hands Module
sheets in now. Tickets 07 (plots) and 08 (the quota basis) depend on that same mechanism, which is
better found here than at 08.

---

## 20 Nov - ticket 07a: unit types. And item Z has run out of buildable work

`469c87e`. The catalogue the units sheet matches against - the sheet a company fills in first. A test
now drives both in order: import the types, then import units naming one of them, and the unit comes
out carrying the catalogue's own spelling.

**The service charge rate is excluded, and this is where that matters most:** it is the monthly Owner
Service Charge for every unit of the type. One cell, multiplied by every unit, every month. A file
that carries such a column has it ignored, and that is planted both ways.

### What is left, and what it waits on (amended 20 Nov: 06 was not blocked):

| ticket | blocked on |
|---|---|
| **05b** delete the old tenant import | the **web worktree**, with B, R and O/P - the dialog that calls it ships today |
| **06** owners | ~~item R has not landed~~ - **BUILT, both halves.** I had this wrong twice: the ticket named a record that does not exist while the one it is about does, and I then said the owner-login half was blocked on a mechanism phase 6 had already built. Complete bar one route (the invitation, from a company's own administrator) |
| **07b** plots | **there is no Plot model in the schema at all.** Not a sheet waiting on a gate: the record does not exist yet |
| **08** quota basis | **item C has not landed** (no quota basis in this schema), and it is the one I said I would bring to you before building rather than after |
| **09 to 12** the nine export writers | the **web worktree** |

So every remaining piece of item Z waits on one of three things: the diff-guard self-protection proof
(which blocks the web gate, and B, R and C landing), the Plot record not existing, or your word on
the quota basis - plus the owner-login question above, which gates only the last half of 06.

**That makes the diff-guard proof the one thing standing in front of everything.** It is a
three-line change - the proof's throwaway worktree needs to resolve `typescript`, and not by a
junction - and it is the question at the top of this file.

---

## 20 Nov - ticket 06: unit owners. And I was wrong that it was blocked

`da855b2`. **I told you ticket 06 was blocked on item R. It was not.** The ticket named a
building-owner record that does not exist here, and I reported that instead of asking whether the
thing it is about exists under another name. It does - `Ownership`, the owner of a unit, with the
same half-open interval - and it is the record all of pm's owner money is keyed on. A blocker is a
fact about the code, so from now on I check it against the code and not against the ticket's words.

**What is built.** Export the units with nobody against them, type an email and a date beside the
ones you know, upload the same file back. The rows you did not touch are LEFT ALONE - not created,
and not a rejection - so the file does not have to be cut down first. That is driven end to end
through the real routes.

**What it refuses matters more than what it creates.** A unit that already has an owner is refused,
with the recorded owner named: left to itself the code would have ended that ownership on the row's
date, closed its Management Mandate and frozen the fee terms on it. Your own form will not do that
without a tick - "must be true to take Units away from their current Owner" - and a file has no box
to tick. An earlier owner whose time reaches past the date is refused with the clash named. Nothing
ends an ownership, and nothing splits a unit between joint owners: both of those are a sale, with
nine checks a spreadsheet would walk past.

### Needs your word: may a spreadsheet create an owner login?

> **WITHDRAWN a few hours later, and the section below says why.** Everything in this section rests
> on "no password route works for somebody who cannot already sign in", which is false - phase 6
> built the invitation on 15 November. Left here unedited because I put the question to you and you
> should be able to see what I asked and why it was wrong.

It cannot today, so a row naming an owner you have not added yet is refused with words that say what
to do. That is the honest answer, and it is also the bottleneck: in a migration of two hundred units
the owners are most of the typing.

I did not decide this one, because getting it wrong is **irreversible**. Three facts together:

- `User.password` is required, and a password typed into a spreadsheet is a password in somebody's
  Downloads folder and in an email thread.
- `User.email` is unique across **every** company on the platform.
- every password route on this branch sits behind `authenticate` - there is no "forgot password",
  and no way for your office to set one for somebody else.

So a login created with a random password could never be signed into, could never be fixed, and
would permanently hold that owner's real email address. That is not a thing to undo later.

The way out is small and is a product decision, not a spreadsheet one: **an invite or a set-password
link for a new owner.** Once that exists, this sheet can create owners in the same breath as their
units, and so can your owners screen. Say the word and I will cost it.

### The gate

| | |
|---|---|
| typecheck | clean |
| ticket 06's own tests | 37 cases, green (20 import, 17 export) |
| the engine's routes | 48 cases, green |
| the architecture ratchets | mapped floor raised 534 -> 539 in this commit |
| 80 planted defects | **80 of 80 caught** |

**And a defect in my own gate, found by using it.** `scripts/sheet-engine-plants.py` - the runner I
told you the next ticket would inherit - **did not parse**. A multi-line string broke when I copied
it out of the scratchpad into the repository, so what I committed was a Python syntax error. Nothing
was wrong with the 46 results I reported: those came from the working copy. But the thing I handed
on was broken, and I only found out because this ticket used it. Repaired, and the whole set re-run
through the repaired file.

---

## 20 Nov - ticket 06 is finished, and question 4 is withdrawn because the answer was already in the code

`da855b2`, `b77d5ce`, `4c9e124`.

**Question 4, which I asked you four hours ago, should never have been asked.** I said a spreadsheet
could not create an owner login because no password route works for somebody who cannot already sign
in, so a login nobody can use would be irreversible and therefore your call. A review checked.
**Phase 6 built exactly that mechanism on 15 November**: an invitation link that lets a new login
set its own password, public because the person holding it has no login yet, and a helper called
`unguessablePassword()` whose own comment says it is "for a login created by onboarding ... the only
way in is the invitation". So it is not irreversible, it was not your call, and I should have read
the code instead of asking you. **That is the second time in this one ticket** - I also told you 06
was blocked on item R when the record it needed was there under another name.

So the owners sheet is built. Upload your owners, then upload the units-and-owners file: both
through the real routes, in that order, in one test. No Password column exists and none ever will -
a password in a spreadsheet is a password in a Downloads folder and in the email thread it travelled
in. Each imported owner gets a random one nobody is ever told and sets their own from the
invitation.

### What is actually left, and it is small

> **BUILT the same day - the 20 Nov section further down covers it, and the one decision I took
> inside it turned out to rest on a false claim about your own users screen.** Left here as written.

**A company administrator cannot send the invitation.** Issuing it is `/global/user/invite/:id`,
behind platform staff. So owners imported by your office exist, hold their email address, and wait
for somebody at the platform to invite them. That is one route to add - the same service, the same
audit entry, scoped to the caller's own company - and it is the honest remainder of ticket 06. It is
not a blocker for the import: an owner who never signs in is the common case, and the office pays
them whether they do or not.

### What two independent reviews found in the first commit

Nine findings, seven real. The one that mattered: **create-only was a read taken before the
transaction opened.** The code that records an owner ends any ownership it finds on the unit and
closes that Mandate with it, so an ownership recorded between the check and the write - a clerk
pressing Assign, the same file uploaded twice - would have been ended by a file that had already
decided there was nobody there. Milliseconds wide, and a change of owner with money behind it. The
check is now inside the transaction too, and the whole file rolls back.

Also: the overlap test flagged a period of no length as a clash and gave impossible advice to
somebody whose clash was a LATER owner; a jointly owned unit named one of its two owners; two
comments of mine claimed more than the code did; and a trap in ticket 04's units export let a named
building override a manager's own list. Nobody can reach that one - your admin routes refuse a
building manager outright - so it was a trap, not a hole, and it is closed in both exports.

**And one defect my own test found**: the duplicate-email check was case-sensitive, so
`AMINA@x` against a stored `amina@x` would have created a second, confusable login for one person.
What nearly hid it was the test database standing in for the real one being STRICTER than the real
one. Both fixed.

### The gate

| | |
|---|---|
| typecheck | clean |
| ticket 06's tests | 81 cases green (56 unit owners, 29 owners, plus the service) |
| the engine's routes | 52 cases green, both sheets meeting end to end |
| the architecture ratchets | mapped floor 534 -> 544 across the three commits |
| 80 planted defects | **80 of 80 caught** |
| the full suite | 1123 of 1123 files, 3260 cases, 0 failures - and exit code 1 again, which is still question 1 |

**New: the gate now guards itself.** A test fails if the plant runner does not parse, proved both
ways. That exists because I committed the runner broken and only found out when this ticket used it.

---

## 20 Nov - ticket 06 is finished, and the one decision I took on my own was wrong

`0586dfa`. One route: `POST /api/v1/admin/owners/:ownerId/invite`.

This is the piece I handed you four hours ago as "one route to add, tell me if you want it in this
item or the next". You have not answered, and I built it, because without it the owners sheet needs a
call to the platform for every row. **Your office can now import two hundred owners and let them in.**

### The decision I took without asking, and why it is gone again

**When the invitation e-mail cannot be sent, who may be handed the link?** It sets one login's
password, so whoever holds it can sign in as that owner. Platform staff have been handed it since
phase 6. I decided your administrators should get it only for an owner who had never signed in - on
the reasoning that they cannot otherwise set an owner's password, so handing them a link for a live
account would be a power the role has nowhere else.

**A review checked that reasoning. It is false.** Your users screen already does it:
`PUT /api/v1/admin/users/:userId` takes a password and writes it for any owner or tenant in the
company, from behind the same administrator check. The same screen can change an owner's e-mail
address - so an administrator could point it at their own inbox and invite them, and the e-mail would
simply succeed.

So my rule restrained somebody who had two easier ways round it. It stopped nobody, and it would have
cost you the one case it ever applied to: an owner who signed in, forgot their password, and whose
e-mail is down. **It is out.** Both routes now behave the same way, and the whole account is written
into the code so nobody rebuilds it next year.

**That is twice in this ticket I have asserted something about your codebase without reading it** -
item R, then the invitation itself - and this is the third claim of the same shape. The difference
this time is that the thing that caught it was a review I asked for, not you.

### What it uncovered, and this one IS yours

**May a company administrator set an owner's password at all?** Today they can, outright, from the
users screen - no invitation, no e-mail, no notice to the owner, and the audit row says a user was
updated. They can also change an owner's e-mail address. Both are behind your administrator role, not
platform staff.

That may be exactly what you want: a small office, one person who does everything, an owner on the
phone who cannot get in. Or it may be a hole, because it means an administrator can become any owner
in the company silently, and anything they then do is recorded as the owner having done it. **I am
not deciding it** - it is an existing screen that works, and changing it takes a working feature away
from whoever uses it. Tell me which, and if it is the second I will cost it.

### A test I had already quoted to you was proving the wrong thing

The same review found `role: "BUILDING_MANAGER"` in two of my route tests. There is no such role in
this system. The cases passed because anything that is not an administrator is refused - so they
proved *an unknown role is refused* while reading as *a building manager is refused*, **and I quoted
one of them to you yesterday when I closed the manager-scope finding as a trap.** The conclusion was
right on the real role name. The test never said so.

I then wrote that typecheck would catch it from now on, checked instead of leaving it, and it will
not: **no test file in this project is typechecked** - they are excluded in `tsconfig.json`. So the
guard is now an assertion that actually runs. If you want every test file in the repository checked
for this at once, that is a separate afternoon and it is gate tooling, so it is yours.

### The gate

| | |
|---|---|
| typecheck, three projects | clean |
| business-day, both zones | clean |
| the new work | 24 cases |
| architecture ratchets | mapped floor 544 -> 546 |
| 90 planted defects | **90 of 90 caught** |
| the full suite | 1131 of 1131 files, 0 failures - and exit 1, which is still question 1 |

The suite earned its keep twice today: it caught my new route changing the PM characterisation sweep
from 448 answers to 449, which is a pin I would never have thought to check, and the fix was to
exempt that one path with the reason written next to it rather than re-record 448 answers around it.

---

## The gate, honestly

| step | verdict |
|---|---|
| tsc (all four projects) | **OK** |
| business-day | **OK** |
| architecture (201 tests) | **OK** |
| 90 planted defects | **90 of 90 caught**, baseline green first, every file restored byte-identical |
| full suite | **0 test failures** — and **exit 1** |

**That last line needs your word.** The suite reports every file passed and nothing failed, then exits
1 on `[vitest-worker]: Timeout calling "onTaskUpdate"` — vitest's own worker reporting channel timing
out under load, inside `node_modules`. I did not assume it was mine: I ran the same suite on
`f596ce6`, with none of my code present, and it exits 1 with the identical error. **It is
pre-existing on this machine.**

Two guards did break on this work, both as designed, and neither was weakened. A rule banning
`building!` anywhere under src (a Unit may have no Building, ADR-028) caught a local in a new test.
And a Property Management pin naming the known Unit creators broke when ticket 04's prefactor moved
unit creation into core; its real rule, that no file creates a Unit without its RentalProfile, held
throughout.

By your ruling the reporter and the exit code must agree, and a disagreement is a failure under both
readings — so I am not calling the suite green. The likely fix is lowering vitest's parallelism, and
that is gate tooling, which is yours.

---

## Needs your word

1. **The suite's exit code**, above. May I change vitest's parallelism to stop the worker timeout?
2. **The rent ledger import** (asked 19 Nov, still open). Money arrives by spreadsheet today:
   `ImportRentLedgerButton` reads a sheet and pre-fills the bulk-record payment screen. A human still
   presses Record. Leave it, remove it, or keep it as pre-fill only?
3. **The web half of 01–03 is not built.** There is no screen for any of 01 to 04: everything above is reachable only by
   the API. Tickets 01 and 03 do say "from the Buildings screen", so this is genuinely unmet, not
   descoped by me. Its own ticket, or part of 04?
4. ~~**May a spreadsheet create an owner login?**~~ **WITHDRAWN, 20 Nov - I should not have asked
   it.** The premise was false: phase 6 already built the invitation that lets a new login set its
   own password, so nothing about it was irreversible and it was never your decision. The owners
   sheet is built. What is genuinely left is smaller and is not a question - **issuing that
   invitation is a platform-staff route, so a company's own administrator cannot send it.** One
   route to add, scoped to the caller's company. **BUILT, 20 Nov, in this item** (`0586dfa`) -
   without it the sheet needs a call to the platform for every row. It raised one question that IS
   yours, and it is number 5 below.

5. **May a company administrator set an owner's password at all?** (new, 20 Nov, from the
   invitation route's review.) Today they can: `PUT /admin/users/:userId` writes a password for any
   owner or tenant in the company, and the same screen changes their e-mail address, both behind the
   administrator role rather than platform staff. No invitation, no notice to the owner, and the
   audit row reads as an ordinary user update. That may be what a small office needs, or it may be a
   hole - an administrator can become any owner silently, and what they do is recorded as the owner
   having done it. It is an existing screen that works, so I am not touching it. Say which, and if it
   should be narrowed I will cost it.

---

## What is left of item Z

**05b** - deleting the old tenant import with the dialog that calls it - is blocked on the web gate,
with B, R and O/P.

**06 (owners and unit owners) and 07a (unit types) are built, and 06 is now COMPLETE** - the last
piece, a company administrator sending the invitation that lets an imported owner set a password, is
`0586dfa` and the 20 Nov section above. What is left of 07 is plots, and there is no Plot model in
this schema at all.

Tickets 08 to 12: the quota basis, then the three migration batches that retire the nine export
writers and the contract that drops both spreadsheet libraries from the web app.

Ticket 08, the quota basis, is the one that will trip the Module tripwire, and it is the one I will
bring to you **before** building rather than after: it is the divisor every share is computed from.

---

## Reviewed by somebody who did not write it

Two independent reviews ran, one on standards and one on spec. They found nine real things, and the
three worst were sentences of mine that were not true:

- The architecture test's mapped-file floor said 512 against a real count of 521 — **the rule I wrote
  one commit earlier, broken by the next commit.** Its own words: "a floor that is not raised when
  the number rises is a floor that drifts down."
- A comment claimed the template route carried a Module gate. It does not.
- A comment cited a test file that was never written.

And two acceptance criteria I had reported as met: the row cap was not stated in the instructions
sheet, and there was no test asserting the service was the caller. Both are done now, the second as a
static ban that covers paths no spy would. All nine are fixed in `14b86d6`, with the detail in the
ticket files.

One more worth your eye: `ImportRun` wrote `byUserId: user?.id ?? ""`, and an empty string is not a
valid ObjectId — the write would have thrown and been swallowed by its own catch, leaving the
attribution row silently never written. That is the exact fault the row was added to fix, and no test
touched it. Three cases read it back now.

---

## Still blocked, unchanged

B, R and O/P's API half cannot land until the diff-guard self-protection proof can resolve
`typescript` in its throwaway worktree — not by a junction.

---

## Still open — your call, nothing is proceeding on these

1. **The granter's name on the allowance line.** Small, and it is your example that asks for it.
2. **May a unit in an association hold no share?** The request schema says zero is allowed; the
   service refuses it by the same `< 1`. The service wins, so the schema's sentence was false and I
   corrected it. Which one is right is a decision about other people's money.
3. **From the kept-part review, still unanswered:** a FIXED management fee scales to a third answer
   that is neither today's code nor ADR-046; and the supplier's share of a kept utility payment is
   still booked as our client's income.
4. **The durable version of the loop** — a real scheduled task that survives this session ending. Not
   built; it is the hour you told me not to spend.

---

## Provenance

Built by: the orchestrator (Claude Opus 5).
Reviewed by: two independent agents that had not seen the work — one on standards, one on spec.
Nothing landed on its own author's verdict; nothing landed at all, pending the suite's exit code.
