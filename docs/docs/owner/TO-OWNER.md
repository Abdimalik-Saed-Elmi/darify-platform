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
(`5bcd180` + `06d490e`), the **V/X web join** (`660f419`), **decision 6** (`4f0d54b`). **Built and
not committed: AA alone**, and only because of section 4.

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
| 4 | **Tickets 01–04**, from the Buildings screen as the tickets say. Z's gate is green both halves. | **not measured** |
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

**1. AA is built and cannot be committed as it stands, and one reason is fatal.** Your measurement
came back **zero**: across every database on this machine, **0 rows with `OWNER_OCCUPIED` and 0 active
leases with `occupantType: OWNER`**. By your own test, **there is no migration.** (Honest limit: that
is every database I can see here; there is no production database on this machine.)

**What the ruling removes is bigger than an enum.** On the lease validator, owner-occupied carried
**two exemptions nothing else had: no tenant was required, and the rent was excused from the
positivity check.** So it was not a kind of occupancy; it was a discount with a flag on it — your
"two sets of money rules, and the second one is always the under-tested one", exactly. Both are gone.

- **(a) THE FATAL ONE: nothing creates the owner's Tenant profile.** The validator now says "put his
  Person in `tenants`", but `tenants` takes Tenant-**profile** ids, and the only code that made a
  profile for an owner and linked it to his existing Person has no caller left. **So the
  owner-occupier case — the case this ruling exists to serve — is currently unrecordable**, and a
  hand-made profile risks the second Person ADR-024 exists to prevent. **(i) RECOMMENDED: the lease
  create path, when the named tenant is the unit's owner, links a profile to his existing Person**
  through the function that already does it — which is your "one record" read literally. **(ii)** The
  owner is onboarded as a tenant by hand like anyone else, and we accept the duplicate-Person risk.
  **Cost: (i) is not measured, and it is small.**
- **(b) Frozen responses lose keys (ADR-018).** `ownerOccupied` leaves the building, admin and manager
  dashboards, the owner summary and the unit-assignment meta. Two characterisation fixtures and
  possibly the golden master must be re-recorded. The precedent (S8-13) is that a deliberate ADR-018
  change gets a recorded decision, so I am recording it rather than smuggling it. **You cannot report
  a withdrawn concept, so I believe this is forced** — I need you to say so.
- **(c) A seller who is his own tenant at zero rent now stays on under the buyer**, because the
  handover guard that refused an owner-occupier lease is gone. That is this ruling's own consequence
  **and also a money rule nobody has stated.** I did not invent one.
- **(d) Rent at zero is now legitimate, so the guard that caught a mistyped `0` cannot stay.** It is
  named in the code rather than buried. If you want a confirmation step for a zero-rent lease that is
  a screen decision and it is yours.

**2. The pdf ACCENT colour is still effectively unprotected, and the brand is not.** X says "the pdf
pair also passes the same contrast boundary as the dashboard pair", and that is what was built,
literally. The consequence: the brand colour — the one that prints the amount a tenant owes — **is**
protected (`#fffde0` refused at 1.03), but the **accent is never refused**, because the dashboard
computes its own ink for it. **A document-specific check (brand as text on white paper) is a recipe
the web does not have, so it was not invented.** **(a) RECOMMENDED: leave it as your words say and
record the gap** — the figure a tenant owes is the thing that mattered. **(b)** Rule a document recipe
and it gets built. **Cost: (b) not measured.**

**3. `colourWarnings` is a new response key** on the profile PUT and both global company routes,
present only when a graphic check fails, so every other answer is unchanged. Additive under ADR-018.
**I think it is fine and it is your call.**

**4. Every association attachment that predates today can NEVER gain a head owner.** Sharper than I
had it, and the independent review found it. The assoc PATCH does not take the owner (sales' does),
and the create is the only writer — so a pre-ruling row keeps `ownerOrigin: NOT_ASKED` and a null
owner **permanently**. The only existing route to an owner on such a row is to end the association's
period and attach again, which detaches every unit and drops the quota schedule. **So your ruling is
satisfied for new attachments and permanently unsatisfiable for the existing ones.**

- **(a) RECOMMENDED: the PATCH takes it**, written as well as declared — half of that is the
  asked-and-dropped fault this item exists to end. **Cost: not measured, small.**
- **(b)** Leave it: "named at registration" is literally what you ruled. **No cost.**
- **Nobody has measured how many such rows exist**, and your own section 1 sets the pattern for
  exactly this — "measure how many exist before writing a migration; if the answer is zero, there is
  no migration". I will measure it before building either way.

**Still yours, and I am not pretending otherwise:** Resend and the CREDENTIALS template (which now
blocks every invitation by design — decision 4 is built), the five runbook steps on the leaked
database credentials, the e-mail footer, the Shop & Stock price, and **L**.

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
