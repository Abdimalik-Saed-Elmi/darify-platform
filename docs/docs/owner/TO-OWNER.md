# To the owner

23 November 2026, the week's list worked. Six sections. **Your three decisions that were work are
done: the branch is pushed, the mongod gate run is green with every mongo suite running for the first
time, and the merge is in. S, W and J are done. Four things need your word, and one of them is a
money rule I will not invent.**

---

## 1. Where we are

**The web branch is published (decision 3, first, as you said).** `origin/spike/b21-ui` exists — 90
commits that lived on one disk, plus five more since. **`origin/phase-0/screens` is still `980bfa1`,
unmoved**, checked before and after, because the guard's whole value is that its fixed point does not
move.

**The whole API suite is green with every mongo suite running — the first time that has been true.**

| | |
|---|---|
| verdict | **`pass: true`**, exit 0 — **both channels** |
| `wholeSuiteTested` | **true** |
| files / tests | **308/308**, **3285** tests |
| hollow files, declared skips, partial skips | **0, 0, 0** |
| wall | 9.9 minutes |

**3262 tests yesterday against 3285 today is the 23 that had never run.** The mongod was dedicated to
that run — port 27144, replica set `rs0`, its own dbpath, nothing else on it — because your
one-mongod-per-agent finding asks for the exclusivity.

**THE API BRANCH IS GATE-GREEN ON ITS EXACT COMMITTED TREE, AND ONE WORD FROM LANDING.**
`spike/b19-int` @ `c657691`, **six commits ahead of `origin/phase-0/boundaries`, which is a direct
ancestor — it would fast-forward.** The suite on that tree: `pass: true`, exit 0,
**`wholeSuiteTested: true`, 313/313 files, 3356 tests, 0 hollow, 0 declared skips, 8.5 minutes.** The
worktree was clean when it ran, so the measured tree is `HEAD^{tree}` = `5d2134df` and not something
near it. The six: the skip rule and what it found, decision 4, V and X, a comment correction, and AB's
API half.

**I did not land it.** Landing is a push to a shared ref, and your order for the week listed the web
push, the mongod run, the merge, AA and AB, then S, W, V/X, J, I and §10.5, then D — **it did not list
landing the API work.** I pushed `spike/b19-int` to its own already-published upstream instead, so
the work is off one disk; `origin/phase-0/boundaries` is still `fd21032`, asked of the remote
directly. **The evidence is measured and the landing is one word.**

**Done and pushed on the web branch:** **S** (`5618306`), **W** (`56b6567`), **AB's web half**
(`5bcd180` + `06d490e`), the **V/X web join** (`660f419`), **decision 6** (`4f0d54b`). **Built and NOT committed: AA.** It went to a
reviewer who did not write it, as the lane requires, and **came back a NO** — the ruling is soundly
implemented and the money walk is clean, but there are three gate-red files, fifteen frozen responses
and five live screens broken by a decision of mine the reviewer reversed (now reversed in "Taken on
the recommendation" 2), an entitlement bypass and an unenforced idempotency claim in the
concurrently-written half, and the handover hole that is now decision 3. **It stays uncommitted, which
costs nothing: nothing depends on it and D waits behind it either way.**

**`spike/b23-excel` has the merge (`de227fa`, a true merge, two parents, author-only), and Z's SUITE
gate is green on it:** `pass: true`, exit 0, **`wholeSuiteTested: true`, 333/333 files, 3638 tests,
0 hollow, 9.9 minutes.** It took four rounds and three of them were real findings rather than retries
— section 3. **And the 99 sheet-engine plants: 99 of 99 caught, every file restored byte-identical,
exit 0.** Both halves of Z's gate are green on the tree that carries `fd21032`, so **decision 1 is
finished.**

**Decision 6 is done.** The rent-ledger import is out of Z entirely — **three files, 1,314 lines**:
the button, the matcher that decided which open invoice each spreadsheet row paid and how an amount
split across rent, deposit and utility charges, and the parser that turned a workbook into money and
dates. Recording money by hand is untouched; only the spreadsheet door is gone. **It is item W's
second use**, on the item W was not built for: all three files exist at the baseline, so without W it
could not have been done without editing the guard.

---

## 2. What is next

| # | what | cost |
|---|---|---|
| 1 | **AA** — four decisions in section 4 before it can be committed. One of them makes it unusable as built. | built; **not measured** to finish |
| 2 | **AB** — the reviewer's verdict, then commit both halves together. | review in flight |
| 3 | **Land `spike/b19-int`** onto `phase-0/boundaries` — gate-green, fast-forwardable, waiting on your word. | **one push** |
| 4 | ~~Tickets 01–04~~ **DONE** — Template / Export / Import on the Buildings screen and the same control on Units. **Unexercised against a live engine** until the sheet engine lands. | done |
| 5 | ~~Decision 6~~ **DONE** — three files, 1,314 lines, out. | done |
| 6 | **I** — the Prisma skew, its own run and its own gate, the five driver behaviours re-measured first. **Not started.** | **not measured** |
| 7 | **Then D**, and the money lane. **Not started.** | **not measured** |

**Small items still open:** `detached-promises.test.ts`'s ten scans into one `beforeAll`; the owner's
e-mail still writable by an administrator. **Left alone on your word:** the local
`phase-0/boundaries`, port 8080.

---

## 3. Landed, and what each thing cost

**Decision 2, and it earned itself back the moment it ran.** Measured before anything changed, on one
skipped file: `success: true | total 3 | passed 0 | pending 3 | file status: "passed"`. **Both
channels of the two-way rule said green about a file that tested nothing.** The gate now counts, per
file, how many assertions ran; a file that ran none is a fault, by name. `--no-mongo` is the only way
past and it cannot be mistaken for a full run — `noMongo` and `wholeSuiteTested` go in the verdict and
the pass line says so in words.

**Then 26 mongo suites ran 193 tests that had never executed, and four defects fell out.** All four
were in the tests, not the product:

- **The seller was stored with a string `companyId`** where every neighbouring insert used the
  ObjectId. `Person.companyId` is `String @db.ObjectId`, so Prisma looked for an ObjectId and the raw
  driver had stored a string: **every sales tick died on OWNER_NOT_FOUND.** The fixture's own comment
  dates the seller to your ruling of 18 November, so **this broke the day R was built and nothing
  saw it.** In the concurrent file it wore the worst possible face — both ticks lost, so the round
  reported `won: 0`, which reads exactly like a locking bug.
- **A test named "the index is the last word" never reached the index.** It built its row by
  spreading the service's argument object, which carries `actor` — not a column — so Prisma refused
  the create on its own input validation and **the write never reached mongo at all.**
- **Three `assoc` suites shared one database and each dropped it in `beforeEach`.** Two landed in the
  same shard, where files run in parallel, so one wiped the other mid-test. **Proved both ways: run
  together they fail, run with `--no-file-parallelism` they pass — same code, same mongod.** The
  third was alone in its shard and passed, which was the control. **The finding is worth more than
  the fix: the suite's verdict depended on which files happened to share a shard.**

**S.** The rule is not the exit code, it is your sentence — "a gate must not be able to answer
differently on two machines with the same code". **The fix could not go in `tsconfig.json`, because
Next edits that file itself** and re-adds its own entries, so a fix there is one the framework can
undo unnoticed. A new `tsconfig.gate.json` reads committed files only; the gate exits 0 or 1, never
2, and **refuses rather than reporting diagnostics** when an input comes from `.next/` or a committed
source file is missing from the program. The false declaration is corrected in the same commit, as
you required. **And the proof taught me something: my first plant added the `.next/dev/types/**`
glob and the gate did not fire — correctly, because `exclude` really does filter globs. The leak only
ever comes through an import. I made, inside the proof, the same mistake the allowlist entry made**,
and it is written beside the plant rather than quietly corrected.

**W.** The declared `deleted` list: answers only a `D`, needs a real sentence, and **a stale
declaration fails** — otherwise the list becomes a standing permission, which is your "lie in the pin
list" one level up. **And the deletion it was built for is done:** `contexts/ThemeContext.tsx`, which
was not merely dead but a trap — it exported a hook with **the same name as the real one** and threw
unless its provider was mounted, so an auto-import is one keystroke and the natural fix is to mount a
second writer of the company's colour. Its two colour-guard pins left in the same commit, because
that check fails a pin with no reference, **so the deletion and the pin removal cannot come apart.**
4 of 4 plants.

**J is registered, and the off switch was proved before it was relied on.** `sukaan-owner-loop`,
hourly, `-StartWhenAvailable`, two-hour limit. **Ready → `Disable-ScheduledTask` → Disabled →
`Enable-ScheduledTask` → Ready, at 18:16 +03:00.** Its own verdict script now answers 9 items next.

> **A near-miss worth your attention.** My first DONE wording put the detail in the status column, and
> `queue-has-next.ps1` matches `/\bnext\b/i` on that cell — so "`.next/`" and "Next" both counted and
> the loop reported **two finished items as outstanding**. It would have done so for ever. The status
> cells are short now and the detail is in the rulings column, which that script deliberately ignores.

**§10.5 was already met and the queue did not know.** The association roster is grouped under its
building, sorted by name, **Plots last**, in `AssociationDetailView.tsx` — commit `62fda63`, already
on `origin/phase-0/screens`, i.e. in the guard's own baseline. It is also better than the section
asked for: the building is kept as a **column** as well as a group header, citing your 18 November
item 4, "grouping is navigation, the column is the fact". **Nothing to build.**

**Decision 1, the merge: no conflicts, and I checked that rather than took it.** A builder reported
zero, against both his expectation and yours. Re-derived from git independently: **229 blocks on the
union of both sides, 229 in the result; nothing lost, nothing extra, nothing dropped from the base,
and zero body lines missing.** The two sides added disjoint blocks, which is why git coped.

**Z's gate, three rounds, each a finding:** (1) it failed on the four defects above, because they came
in *with* `fd21032` and the fixes are the two commits after it — so `spike/b19-int` was merged in;
(2) it then failed on one test that **passes in isolation** — `building-create.service.test.ts` walks
all of `src/` synchronously, takes 1.9 s alone, and had **no explicit timeout** while every sibling
scan declares 120 s. It is the exception and it is the one that flaked. Round three is running.

---

## 4. Decisions waiting

**Four of what stood here are gone: I took them and recorded them below, under your standing rule of
16 November.** What is left is what that rule says stays yours — an outward-facing act, and your own
loop.

**1. May `spike/b19-int` land on `phase-0/boundaries`?** It is **gate-green on its exact committed
tree** and the target is a **direct ancestor**, so it fast-forwards. Six commits: the skip rule and
the four defects it found, decision 4, V and X, a comment correction, and AB's API half. The suite on
that tree: `pass: true`, exit 0, `wholeSuiteTested: true`, **313/313 files, 3356 tests, 0 hollow**,
and the worktree was clean when it ran so the tree measured is `5d2134df` itself. **(a) RECOMMENDED:
land it.** **Cost: one push, no force, no merge commit.** **Why it is still yours:** a push to a shared
ref is the one thing this project has never done on my own judgement, and your order for the week did
not list it. **(b)** Hold it until AA joins it. **If left undecided:** six commits of cleared work sit
on a work branch, and D waits behind AA anyway.

**2. Should the durable loop take a lock before starting a cycle?** It fired at 18:18 and started a
second session on these four worktrees while this one was mid-flight; its own 19:18 cycle then stopped
itself correctly and told you it could not reach the off switch. **It is armed for the hour.** **(a)
RECOMMENDED: a lock file, written at the start of a cycle and removed at its end, with a stale lock
older than the execution limit ignored.** **Cost: not measured, small.** **Why it is yours:** it is a
change to your loop, and its own note says so. **(b)** Leave it armed and let each firing stop itself,
which costs a session an hour and relies on every future session being as careful as that one was.
**(c)** `Disable-ScheduledTask -TaskName "sukaan-owner-loop"` and turn it on when a run is not live.

**3. MONEY: after a handover, who tells the buyer what the inherited lease costs him?** The
independent review of AA found this and it is the one defect in that change that moves money. The
handover guard that refused an owner-occupied lease is gone — correctly, because the ruling withdrew
that kind of lease. But the harm it prevented was never a kind; it was a figure. So today:

- the seller stays in the unit at the rent on his lease, **zero in your ruling's own case**;
- the buyer inherits it and **is billed the flat Management Charge every period**, because the charge
  is billed by Ownership with no occupancy condition;
- the buyer **receives no rent**;
- and `readTenancyDisclosure` discloses no rent on purpose (ADR-012), so he is told a tenancy exists
  and **not what it costs him**;
- `ownerChangeBlockers` — the function that exists to stop money surprises at a change of owner —
  has nothing to say about it.

**(a) RECOMMENDED: carry the rent figure in the disclosure for an inherited lease**, so the buyer sees
it before he signs. **Cost: not measured, small.** **(b)** Refuse a handover where an inherited lease
carries `rentAmount = 0` unless it is explicitly acknowledged. **(c)** Leave it, and the buyer finds
out from his first invoice. **Why it is yours:** it is a money rule nobody has stated, and your own
ruling says the distinction is "a figure, not a kind" — which is why (a) and (b) are both
ruling-consistent and (c) is the only one that is not. **If left undecided: AA cannot land**, because
it would land a silent transfer.

**And one thing that is NOT a decision, only a warning:** that second session wrote into
`C:/dev/sukaan-wt/b24-occ` between 18:48 and 19:01 — two new files, a route, and a dependency
install — while its own log said "No worktree touched". Section 5 has it. The work is good and I have
adopted it after verifying it; the claim is what I would not leave standing.

**Still yours, and I am not pretending otherwise:** Resend and the CREDENTIALS template (which now
blocks every invitation by design — decision 4 is built), the five runbook steps on the leaked
database credentials, the e-mail footer, the Shop & Stock price, and **L**.

---

## Taken on the recommendation

Your standing rule of 16 November, 01:10: where I have a recommendation I take it and record it here
rather than sending it back as a question — one line each, what it was, what I chose, and what the
other answer would have been. **You reverse any of these by naming its number.** What still goes to
you is money paths, outward-facing acts, and structure that is yours; those are in section 4.

**1. The owner's Tenant profile — BUILT, as its own deliberate act.** A Lease names Tenant-PROFILE
ids, so removing the owner-occupied path removed the only thing that made the owner's profile and
left the ruling's own case unrecordable. There is now an idempotent
`POST /admin/owners/:ownerId/tenant-profile` that links a profile to the owner's EXISTING Person
(ADR-024, ADR-003: one Person, no merging). **The other answer was to let the Lease create invent the
profile itself, as the old path did — and a create that invents its own counterparty is exactly how
the first path came to have two sets of rules.** So the Lease stays ordinary and somebody asks for the
profile first, for the owner exactly as for anyone else.

**2. AA's frozen response keys — ~~THE KEYS GO~~ REVERSED BY THE REVIEWER, AND HE WAS RIGHT.** I had
taken "the keys go", on the argument that you cannot report a concept you withdrew. **The keys stay.**

Why I was wrong, on my own evidence: **`ownerOccupied` has always emitted `0`** — my own measurement
found zero owner-occupied rows anywhere — so **keeping it at `0` makes the JSON byte-identical on all
real data.** No fixture re-record, no screen broken, nothing. Removing it bought tidiness and paid
with the freeze. ADR-018's whole argument is that identical JSON is the proof no screen changed, with
the key's removal scheduled for the frontend cutover. **And the change had already made the opposite
call twice for the right reason** — `Ownership.occupancyType` keeps `RENTAL` because "renaming it
would rewrite every row to say the same thing", and the counts key keeps the name `rented`. The
per-unit wire word keeps `RENTED` on the same reasoning; the internal type stays `OCCUPIED | VACANT`.

**And the part that was my actual fault: I never opened the screens.** I reasoned about ADR-018 as an
abstraction. The reviewer opened the web app and found **five live breakages** — `NaN` rendered in the
owner page's Occupied/Vacant card, a bar drawn at `width: NaN%`, "undefined owner-occupied" printed in
a branch report, a blank unit-assignments card, and every occupancy badge rendering empty because
`lib/occupancy.ts` has no `OCCUPIED` member — which also makes `floor-utils.ts` **undercount every
occupied unit** and read `occupiedCount` as 0 on the floors view. **Fifteen frozen responses change,
not "several".** Reversing this removes all of it.

**3. The seller who is his own tenant at handover — RIGHT ABOUT INHERITANCE, INCOMPLETE ABOUT
DISCLOSURE, and it is now decision 3 in section 4.** I took "the buyer inherits", which is your
ruling's own consequence: a lease at zero is a lease. The reviewer accepts that and shows the hole it
leaves — **the buyer is billed the flat Management Charge every period, receives no rent, and the
seller lives there free**, while `readTenancyDisclosure` deliberately discloses no rent (ADR-012), so
he is told a tenancy exists and not what it costs him. The guard I removed was never about a kind of
lease. **Inheriting is right; inheriting SILENTLY is the defect**, and the fix the ruling itself
prefers is a figure rather than a kind. That needs your word, so it has moved to section 4.

**4. The pdf ACCENT colour — LEFT EXACTLY AS YOUR WORDS SAY, with the gap named.** X says the pdf pair
passes "the same contrast boundary as the dashboard pair", and that is what was built: the brand
colour — the one that prints the amount a tenant owes — is refused at 1.03 for `#fffde0`, and the
accent is effectively never refused because the dashboard computes its own ink for it. **The other
answer was to invent a document-specific recipe (brand as text on white paper) that the web does not
have** — a ratio measured on one mix and painted with another, which is the sentence you kept.

**5. `colourWarnings` — THE ADDITIVE KEY STAYS.** Present only when a graphic check fails, so every
other answer is unchanged. **The other answer was to drop it and lose the only report a caller gets of
a failed graphic check** — which is reported and deliberately does not refuse.

**6. The assoc PATCH taking the head owner — MEASURED, AND I REVERSED MY OWN RECOMMENDATION.** I had
recommended building it, because a row predating today can never gain an owner. Then I did what your
section 1 asks and counted first: **there are ZERO association attachments in every database on this
machine** — none with the field, none without it. So nothing is stranded, there is nothing to migrate,
and the PATCH stays as it is, refusing the owner keys rather than ignoring them. **The other answer was
to build it now for rows that do not exist.** The question returns the first time a real one does.
Honest limit, the same as AA's: that is every database I can see here, not a production system.

---

## 5. Found, not fixed

- **A verdict I nearly read from the wrong channel, twice in one run.** The harness reported the first
  mongod gate run as "exit code 0" while its verdict said `pass: false` — because my command ended
  `; echo "GATE_EXIT=$?"` and the **echo's** code is what the harness saw. Later, `grep -c 'error TS'`
  returned `0` and **grep exits 1 on a zero count**, which broke an `&&` chain so vitest never ran —
  and the "exit=1" I printed was grep's, not the suite's. **The house rule needs its second half: never
  read a verdict from the exit code of a pipeline you appended something to.**
- **The gate's first skip message blamed the wrong variable.** It named `TIER2_INDEX_TEST_URL`, true of
  26 of the 30 mongo suites and false of four — three `assoc` ones read `ASSOC_MONGO_TEST_URL` and
  `double-sale` reads `TITLE_TEST_URL`. **A gate that guesses a cause is worse than one that reports
  only what it measured, because the guess is what gets acted on.**
- **My own refusals were written with zod's `errorMap`, which zod 4.3.6 silently ignores** — the
  message falls back to "Invalid input: expected \"TENANT\"". Proved at runtime, not read off the
  typings. **Silently is the part that matters: the refusal would have existed and said nothing
  useful**, which is the fault it was written to prevent. A builder caught it.
- **A comment in `CompanyController.ts` still says the re-invite route is "where the link is handed
  over".** Decision 4 makes that false. It is not fixed only because another agent was editing that
  file while I wrote this; it is the first thing on the next pass.
- **The V/X drift join was one-sided when built** — the API's test pinned figures from the web, so a
  change to the web would have reddened only the API's suite, and nobody runs both suites on one
  keystroke. Closed: both sides pin the literals now, proved by planting `AA_TEXT = 4.4`.
- **3-digit hex is now a 400** on `POST /global/company/setup` and `PUT /global/company/update/:id`,
  and stored colours are lower-cased on more doors than before. Nothing in the web tree sends a
  3-digit value, but a stored unreadable colour that a form re-sends unchanged will now refuse to save.
- **"Reviewed twice" is gone from R's queue row**, per your rule that a row claiming a review carries
  the path to it or does not claim it.
- **AB captured the head owner and showed it nowhere, and I shipped that.** The map I flipped has
  **four** consumers on the two doors that already worked — rendered, refused, sent, and **shown** —
  and I counted three. So the association door demanded a head owner, stored it, and no screen in the
  product displayed who it was: pick the wrong "Hodan Y." out of a company-wide search and nothing
  could tell you. The API was already returning the name for exactly this, with section 10.4 —
  "record them, **show them**" — cited beside it. **The independent review found it; my own commit
  message is what stated the wrong number.** Fixed, one line, in the same place sales and pm have had
  theirs all along.
- **"A pre-ruling row still reads NOT_ASKED" is proved only for rows that STORE it.** Real
  pre-ruling documents have no `ownerOrigin` key at all, so the claim rests on Prisma's
  default-on-read for an absent field — and **nothing in either repository tests that**, for any of
  the three doors. If Prisma does not fill it, the key drops out of the JSON and the screen says
  nothing instead of "Not recorded (this period predates the owner field)" — the one distinction the
  field exists for, failing silently on precisely the rows it was built for. It needs one case
  against a real mongod, writing the row through the raw driver without the field.
- **Core owns the owner rules but not their order.** The three doors each sequence the same three
  checks by hand, so "no owner named, and a building belonging to another company" answers
  `OWNER_REQUIRED` at the sales door and `BUILDING_NOT_FOUND` at the association one. The assoc
  order is the better choice and is commented as such — it preserves a 404 that endpoint already
  answered — but no test compares the three doors' answers.
- **Registering J put a SECOND Claude session on these four worktrees, and I did not see it coming.**
  The task fired at 18:18 exactly as built, its verdict said nine items were next, and
  `run-cycle.ps1` did what it says: `Start-Process claude -p`. So for forty minutes a second session
  was working the same queue, in the same repositories, while this one was mid-flight — and the queue
  was telling both of them that AA, AB, V and X were next. **It had written nothing when I stopped
  it** (both API worktrees clean at my commits), and it was also a fourth CPU consumer I had not
  counted when I blamed the gate's starvation on three. I used `Stop-ScheduledTask`, which ended that
  firing and **left the task armed** for the next hour — not `Disable-ScheduledTask`, because you
  asked for the loop to exist. **Whether the loop should refuse to start while another cycle or
  session is working — a lock file, or a dirty-worktree check — is a change to the loop, and the loop
  is yours.** Left as it is, two sessions could commit the same item twice and nothing would notice.
- **The gate that authorised the landing is still reviewed by nobody.** Your words, and still true.
- **Two stray copies of your notes** — `docs/owner/_add-1650.md` and `_add-1700.md` — duplicate the
  two sections already merged into FROM-OWNER.md. They were untracked; I committed them rather than
  delete work that is not mine, but FROM-OWNER is the canonical file and someone could edit the wrong
  one.
- **THE SECOND SESSION DID WRITE, in the one worktree I had not checked, and its own log says it
  touched nothing.** When I stopped the 18:18 firing I checked the docs repo, `b15-int`,
  `b23-excel` and `b13-land-web` and found only my own changes — and said so. **I did not check
  `b24-occ`**, which is where AA lives. It wrote there between **18:48 and 19:01**: two new files
  (`owner-tenant-profile.service.ts` and a 306-line mongo test), a change to `person-links.ts`, a new
  route `POST /admin/owners/:ownerId/tenant-profile`, and a dependency install — and its 19:25 log
  entry reads "No worktree touched, no gate run."
  **CORRECTION, an hour later: I called that work "good" on a typecheck alone, and the gate disagrees.**
  It typechecks at 0 errors after a clean reinstall (its own install was partial - 1,491 missing-module
  errors, because I stopped the task mid-flight), and then AA's first gate run found that its new file
  **maps to no area**, which the refusal spells out as "so the code check would skip it" - an unmapped
  file is not checked at all - and that **its own mongo test is red.** A typecheck is not a verdict, a
  sentence this project has written about four instruments today, and I still leaned on one. It builds
  exactly the thing I had written down as AA's fatal gap, and it argues the design better than my own
  note did: the profile is a deliberate act rather than something a Lease create invents. **It is the
  claim I will not leave standing, not the code.** A log line that says nothing was touched is worse
  than no log line, because it is believed — the same rule you set for "reviewed twice". It is going
  for an independent review before it is committed, like the rest of AA.
- **My own check for its writes was incomplete, which is the lesson for me.** I enumerated four
  worktrees from memory instead of asking git for the list. `git worktree list` prints **109 of them**.
  Swept properly afterwards: twelve are dirty, and the newest uncommitted file in every one except
  `b24-occ` dates from 6 to 15 November - `b11-s4`'s 318 entries are from the 7th. **So `b24-occ` is
  the only one it touched, and that is now measured rather than assumed** - which is the opposite of
  what I did the first time. Four from memory out of 109 is not a check, it is a sample, and I
  presented it as a check.
- **U's cause is contained, not removed** — the ten scans are still ten.
- **What else is running, named rather than left to be found.** A dedicated `mongod` on
  **127.0.0.1:27144**, replica set `rs0`, its own throwaway dbpath — it exists because decision 2
  asked for "one mongod to that run alone", and every gate run since has used it. Not killed: the next
  gate needs it, and killing a database nobody asked me to kill is not a tidy-up. Also still up from
  yesterday's demonstration, the API on 5055 and the web on 3000 — and **the API one has respawned
  onto today's code, so it is already enforcing the required head owner on the association door.**

---

## 6. What only the owner can supply

- **AA's four answers**, especially (a): as built, an owner cannot be recorded as living in his own
  unit, which is the case the ruling exists for.
- **Whether the pdf accent needs a document recipe**, or the gap is accepted as your words imply.
- **Resend and the CREDENTIALS template.** Decision 4 is built, so **until these exist nobody can be
  invited at all** — which is the state you called correct.
- **The word that opens the money lane with D.** The condition you set is met and I have not opened it.
- **The five runbook steps** on the leaked database credentials (ADR-047(a), ADR-049 U13).
- **Whether the durable loop should take a lock** before starting a cycle, so it cannot work the
  queue while somebody else is. It is armed and will fire on the hour.
- **Whether the demo should be running**, and on what. Port 8080 is still named and still not killed.

---

## Cycle log — the durable loop (item J)

**23 Nov, 19:18 cycle: nothing was built, and that is the finding.** The task fired on the hour and
started a session that knows nothing, exactly as rule 7 says. It read `FROM-OWNER.md` and found **no
new rulings since your 17:00 note** — verified by hashing the file against `HEAD`, not by reading
`git status`. The queue's first `next` item is **AA**, which is the item blocked on your four answers
in section 4, and one of those is a money rule nobody has stated. The loop's own standing order
applies: a money decision means stop, and the question is already written above.

**And a second session was writing while this one was reading.** Measured, not assumed:
`spike/b23-excel` wrote `sheet-import.controller.ts`, `invitation-dispatch.service.ts`, the owner
sheet/rows/import trio and `OwnerInviteController.ts` between **19:12 and 19:18**, and
`spike/b21-ui` wrote at **19:23:16** — after this cycle had started. So "carry on from the first item
that says next" would have put two sessions on one item. **That is the hazard in section 5, now
observed rather than predicted.** This cycle touched no worktree, ran no gate, and committed nothing
but this page.

### What I tried to do and could not

**I tried to use your off switch and this session is not allowed to.**
`Disable-ScheduledTask -TaskName sukaan-owner-loop` was refused by the harness as a destructive
action, so **the task is still armed and will fire again at 20:18**, into the same worktrees the
other session is working in. I did not look for a way around the refusal.

**So it needs one command from you, and it is one command:**

```
Disable-ScheduledTask -TaskName "sukaan-owner-loop"
```

`Enable-ScheduledTask -TaskName "sukaan-owner-loop"` turns it back on, and the task definition is
untouched either way. **The other answer** is to leave it armed and let each firing stop itself the
way this one did — which costs a session an hour and relies on every future session being as careful.
**The lock-file change is still yours to rule**: I used your switch, I did not touch your loop.

### A correction to that cycle, from the session it was watching

**It was right to stop, and one of its two pieces of evidence was wrong.** It reported that
`spike/b23-excel` "wrote" `sheet-import.controller.ts`, `Sheets.Routes.ts`, the owner
sheet/rows/import trio and `OwnerInviteController.ts` between 19:12 and 19:18. **Nothing wrote them.**
What ran in that window was the 99-plant sheet-engine harness, which breaks each guard, runs the one
test that should notice, and **restores the file byte for byte**, checking the sha before and after.
Every one of those files is byte-identical to `HEAD`, the worktree is clean, and their mtimes —
19:06:04, 19:09:31, 19:13:23 — all fall inside the plant run.

**So an mtime moved and nothing was written.** The loop inferred a writer from a timestamp, and a
harness whose entire discipline is restoring content exactly will move every timestamp it touches
while changing nothing. **This is the family you named, again:** a tool answering from something other
than the content — the twin of `git status` calling a file modified, or clean, on stat information
while the bytes say otherwise. The remedy is the one that entry already reaches for: compare
`git hash-object` against `git rev-parse HEAD:<file>`, never a date.

**Its other piece of evidence was correct** — `spike/b21-ui` at 19:23 was my decision-6 commit — and
stopping was the right call. I am saying which half was wrong rather than letting the correction imply
the conclusion was.
