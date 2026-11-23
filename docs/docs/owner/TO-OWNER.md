# To the owner

23 November 2026, late. **The loop is off. Both of tonight's independent reviews came back NOT FIT TO
LAND, and both were right. The headline is not the work — it is that I twice reported something as
checked which I had only sampled, and one of those reports was about your own item.**

Nothing is landed.

**The three things you should read even if you read nothing else:**

1. **Your e-mail item was real and I closed the wrong route.** I told you the owner's address was not
   writable by an administrator. It was. `PUT /api/v1/admin/users/:userId`, behind the admin guard,
   scoped to a role list that **includes `PROPERTY_OWNER`** — one request moved a property owner's
   login address, and a building manager could do it too. I had reported "exactly ONE route writes an
   address" after a sweep that was a regex, not a check. **That is L-50 again, word for word.** Closed
   now, with a test at each door and both proved by plant.
2. **I answered the reviewer's "idempotency is asserted, not enforced" by adding a constraint that did
   not exist, could not have worked, and should not exist.** Nothing called it; its `listIndexes` read
   would have thrown on the second call for a reason this codebase documents at length; and ADR-024
   says several tenant profiles per Person is a state the design *contemplates*. I wrote the exact
   fault I was correcting — a sentence standing in for a constraint — in the paragraph that named it.
   The index is deleted.
3. **The money refusal had two defects and no test**, in the change set whose own argument is that a
   hand-run is not a gate. It refused handovers on leases that were already over, and it missed the
   harm it was written for. Both now have planted cases.

---

## 1. The loop is off

`Disable-ScheduledTask -TaskName "sukaan-owner-loop"` → **`State: Disabled`**, the definition intact so
`Enable-ScheduledTask` restores it unchanged. Item J asked for the off switch to be proved before it
was needed; it is now proved twice.

Worth your knowing: when I tried to stop the 20:18 firing earlier in the week the harness refused the
command as destructive — the same refusal the loop's own session hit. I did not work around it. I swept
all 109 worktrees by hand instead and told you nothing had been written, which was wrong, and I
corrected it.

---

## 2. Your e-mail item, and how I got it wrong

Your words: *"the owner's e-mail writable by an administrator — same family as the invitation link:
close it. An administrator who can change the address can redirect the invitation."*

I checked `ownerUpdateSchema` (no `email` field), `updateOwner` (writes only name, phone, isActive, with
*"email never does (ADR-026)"* beside it) and the owner screen (renders the address as text), concluded
your item described something that did not exist, closed a *different* route — the service-provider
admin — and wrote in a commit message that **"exactly ONE"** route in the API writes an address.

**A reviewer found the real one in minutes.** `PUT /api/v1/admin/users/:userId`: behind
`authorize(UserRole.ADMIN)`, scoped by `companyUsersWhere` to `TENANT_ROLES`, which includes
`PROPERTY_OWNER`. I verified it myself end to end before accepting it. Through the manager mount the
same handler serves a role list that also includes `PROPERTY_OWNER`, so **a building manager** could
move a property owner's login address too.

**How the sweep missed it, which matters more than the apology.** I searched the `user.update` data
blocks for an `email` key **anchored at the start of a line**. The write there is
`...(email !== undefined && { email: ... })` — `email:` sits mid-line after `&& {`, so the anchor
skipped it. A sibling route hands a whole validated body object to Prisma as `data`, where no literal
`email` appears at all. Then I reported the result as "all 34 call sites".

**That is L-50 verbatim:** *"Four from memory out of 109 is not a check, it is a sample — and I
presented it as a check."* A regex over source is a sample too. The lesson I am keeping is not "write a
better regex" — it is that **a security claim needs a test at the door**, which is what both routes now
have.

**What is closed, and what I am not claiming this time.** Both company-facing routes refuse a *changed*
address at 409 `EMAIL_IS_LOGIN_IDENTITY` — refused on the change and not the field, because both
screens pre-fill and send `email` on every edit, so refusing the field would have 400'd an
administrator fixing a phone number. Twelve cases across the two door tests, each refusal **RED**
against its handler as it stood, every "this must not break the screen" case **GREEN** in both states.

But **it does not close account takeover, and my first message said it did.** The same utility handler
still accepts a password for another user, so an administrator can set one and sign in — one request,
no e-mail involved. The reviewer also showed the chain I described needs platform staff: there is **no
unauthenticated password-reset flow in this API**, and the invitation button is `GLOBAL_ADMIN` only. So
the honest claim is narrower: this removes the quiet, deniable variant that needed a second actor, and
leaves the loud one, because an administrator resetting a user's password is a designed capability and
not mine to remove.

**And one thing I found while verifying the reviewer's second finding:** my comparison normalised only
the *sent* address and I justified that by asserting the column is stored lower-cased. **It is not** —
`User.email` is a plain `@unique` column and live routes wrote whatever case was typed. A stored
`Ahmed@WaterCo.test` would have failed the comparison against its own pre-filled self and answered 409,
**locking that user out of every future edit**. The same failure the fix was shaped to avoid,
reintroduced through the other side. Both comparisons now normalise both sides, each with a mixed-case
planted case — the one branch neither test file covered, which is exactly where the bug was.


---

## 3. AA: the seven, then the second review that rejected my answers to three of them

The first reviewer rejected AA with seven required changes. I did all seven. A second reviewer, which
had seen none of it, rejected **my fixes** — and was right on three.

### The constraint I invented, which is the worst thing in this report

The first review found that the endpoint's docstring *claimed* a double-submit could not duplicate a
profile while nothing in the database stopped it. I corrected it by adding a partial unique index, and
wrote beside it: *"a claim the database does not hold is a sentence standing in for a constraint."*

**The index was that same fault, committed in the paragraph that named it.** Three separate ways:

- **Nothing called it.** No up script, no down script, no mongo test, no runtime call. The precedent it
  copied is created by a step-8 script and proven by a mongo test. Mine was announced and absent — so
  the sentence saying the database now held the promise was itself the false sentence.
- **It could not have worked.** Its `listIndexes` read copied the one helper whose filter is plain
  equality. This codebase documents at length — in `bill-index.ts`, twenty lines of it — that **Prisma
  cannot deserialise a `listIndexes` reply describing a `$type` partial filter**: it throws
  `Unknown tagged value`. So the second `ensure` call would have thrown and the drop was unreachable.
  The reviewer proved it against the live mongod. **The one precedent that applied was the one I did not
  read.**
- **And it asserted an invariant this system denies.** ADR-024: *"A login linked to several tenant
  profiles is left unlinked, and logged."* Several profiles per Person is a state the design
  contemplates and handles. The service I wrote **in the same commit** says so in its own words. The
  index would have rejected legitimate data, and would have broken re-creating a profile after a soft
  delete, because its filter ignored `isDeleted`.

**So it is deleted, not wired up**, and the docstring now says what is true: idempotency rests on a
deterministic oldest-first match plus the transaction, and two truly concurrent requests can still
produce two profiles — which is the state ADR-024 anticipates, not corruption. Whether
one-profile-per-Person should be a rule at all is **ADR-024's decision and yours, not this endpoint's**.
The module gate, the required transaction and the `companyId` scoping all survive; those parts were
real.

### The money refusal: two defects and no test

`RENT_FREE_LEASE_INHERITED` shipped with **no test at all**, in the change set arguing that a hand-run
is not a gate. Both defects were in one line — the status filter:

- **It refused handovers on leases that were already over.** Terminating a lease sets `terminatedAt` and
  **leaves `endDate` alone**. My filter selected neither. So a zero-rent lease terminated in June, with
  a contract running to 2027, refused a September sale — telling the operator to *"end or re-price the
  lease"* that had already ended. The only ways past were to falsify a historical record or defer the
  sale by a year. **The sibling query twelve lines above honours `terminatedAt`; mine invented its own
  rule.**
- **And it missed the harm it was written for**, by excluding `PENDING` — which is the **schema
  default**, so it is the shape every lease has until someone activates it. A seller could write himself
  a zero-rent lease starting next month, leave it pending, and sell: no blocker fired, the lease
  activated under the buyer, and the buyer paid the management charge on a unit earning him nothing.
  **The guard I deleted read `status: { in: ["ACTIVE", "PENDING"] }`** — the information was in the code
  I removed.

The test is now *"would the buyer inherit it"*, asked of the dates rather than the status word. **Six
mongo cases**, including both defects as planted failures and the priced lease as the control. One of my
own cases was wrong first — a $500 lease with no invoices trips a different and correct refusal — and
that is noted where it sits.

**One evasion is left and I am naming it rather than hiding it: a rent of `0.01` passes**, because the
money epsilon is `0.005`. Any threshold has an outside, and where a *real* rent begins is a money policy
I do not get to invent. It is a question for you below.

### Two more from that review

**The refusal sat fourth of five while its own comment said "LAST of the refusals on purpose."** The
order cost an operator a round trip: told to re-price the lease, he did, retried, and only then met the
one refusal with **no remedy built** — the answerable question hiding the unanswerable one. Moved, so
the comment is now true.

**And the fixture I was proud of measuring was unreadable.** I wrote it at indent 2 while the recorder
writes indent 1, so the diff was **17,228 lines of reindentation** and my "zero changed bodies" claim
could not be checked by reading — the reviewer had to parse both blobs to believe it, which is the cost
that file exists to avoid. Re-written at the recorder's indent, the diff is now **10 added, 0 removed**:
the one new route and nothing else. The substance held: 1 route added, 0 removed, **0 changed bodies**,
verified independently by the reviewer.

---

## 4. §10.5, done

Your words: *"one change to a list component. No new route, no new screen — the structure is already in
the data."* It was.

**What it was hiding:** the owner register listed holdings as "Unit 5, Unit 12" with no building on the
row — and in an association spanning two buildings, two units can carry the **same number**. That is
the case ADR-050 had to add an id tie-break for. "Unit 5" named no particular unit, on the one screen
whose purpose is to say who owns what. That case is the first test.

**The building is a column, not only an order**, because you ruled that for this family of screens on
18 November: *"grouping is navigation, the column is the fact."* The column is dropped for an
association of plots, where every row would read "No building".

**One limit I will not dress up:** an owner can hold units in several buildings, so owner rows cannot be
partitioned the way the unit roster can. Grouping here means **order** — an owner sorts under the
building he holds in, and one spanning two appears **once**, with every building named on his row.
Splitting him per building would double his quota down the column.

It is **display only**: ADR-050's largest-remainder tie-break is the API's, unchanged, and deliberately
not this order. Typecheck gate exit 0, diff guard exit 0, web suite exit 0 with `success: true`, 55/55
files, 155/155 tests, 0 pending. `origin/phase-0/screens` still `980bfa1`, checked after the push.


---

## 5. The ten scans, and the claims around it that were not true

The cache itself passed review — the reviewer attacked the key, the mutation paths and the escape paths
specifically and found no way for the gate to miss anything. **Measured on a quiet machine both ways:
44.2s → 20.1s**, and your own figure was 44.7s. My first "before" was 41.0s taken *during* a five-shard
gate run, which makes the number worthless — item U's lesson, which I then nearly repeated.

But five statements around it were wrong, and they are the kind that make the next reader's reasoning
wrong:

- **"The existing suite is the proof" was one step too much.** The suite *refutes* a path-only key; it
  does not prove the key I chose is sound. That holds for an independent reason the suite cannot
  reach. And I glossed the dangerous direction: under a loose key one case would go **wrongly green**,
  not red. A bad cache does not only break tests — it can make one falsely pass.
- **"About a thousand parses" was an estimate dressed as a measurement**, taken from a standing figure
  that is itself stale. It is **675** files. I counted it myself with the selection rule's own
  predicate rather than trusting the reviewer's number either.
- **"The cache lives as long as the process"** invites the wrong mental model entirely. It dies with one
  test file, after about twenty seconds, and the reason that is safe is the fact the sentence did not
  state.
- The file header still read *"Pure: it is given the files"* while the module now holds the largest
  piece of retained state in its directory.
- `sha1` and a `node:`-prefixed import were each a **second convention in a codebase with one**.

**One finding I have not acted on**, recorded so it is not lost: the key is over-constrained. Only one
of the three cached fields depends on the path set, so adding one file re-parses all 675 — about 4.5s of
the remaining 19. Splitting it would be exactly as sound and would halve that and the memory. It is an
improvement, not a correction, so it is your call whether I spend the time.

---

## 6. Taken on the recommendation

One line each: what it was, what I chose, what the other answer would have been. (1–6 are in the
17:00 report and in `RUN-DECISIONS` L-29…L-53.)

7. **The handover's zero-rent refusal: blocker or disclosure.** Chose a **blocker**, tested on the
   figure. The other answer — put the rent in the buyer's disclosure — is the shape your ruling leans
   toward, and I did not take it because ADR-012 withholds a tenant's rent on purpose and overriding an
   ADR is yours.
8. **The invented constraint.** Chose, after review, to **delete it** rather than wire it up. The other
   answer was to add the up script, the down script and the mongo test it lacked — which would have
   made a working constraint that enforces something ADR-024 denies.
9. **The e-mail closures' shape.** Chose to refuse **the change, not the field**, on both routes. The
   other answer was to refuse `email` on the update schemas, which is shorter and would have broken
   every user edit on two live screens.
10. **The global (platform-staff) route.** Chose to **normalise its case and report it**, not restrict
    it. The other answer was to refuse there too, which would have quietly narrowed what platform staff
    can do on my own judgement.
11. **The characterisation fixture.** Chose to add **the one new route's key**, leave all 452 recorded
    values untouched, and re-write it at the recorder's indent. The other answer was to re-record the
    whole file, which is one command and would have absorbed any body change unnoticed.
12. **The ten scans.** Chose a **content-keyed memo** over restructuring the probes into a shared
    `beforeAll`, because the probes genuinely scan ten different corpora.
13. **`repost-guard.mongo.test.ts`.** Chose to **leave it and report it**. The other answer was to weaken
    `entries > 2`, which would make the gate green by removing a proof. Not mine to take: a test in the
    money area.

---

## 7. What needs your word

**1. May `spike/b19-int` land on `phase-0/boundaries`?** Still unanswered, and it now has **four** more
commits than when I last asked — the e-mail closures, the scan memo and its corrections.

**Its gate has NOT run, and I am not going to tell you it has.** I started it, and the harness killed it
part-way through — along with the dedicated mongod — because the machine was critically low on memory.
One shard file of five was written. That is not a verdict, and I have been told not to restart it on my
own while memory may still be short. **So the honest position is: the branch is unlanded and ungated,
and it should stay unlanded until the gate runs clean on its exact committed tree.** **(a) RECOMMENDED:
say yes in principle, and I land it the moment that gate is green.** **Why it is still yours:** a push to
a shared ref is the one thing this project has never done on my own judgement.

**2. Where does a "real" rent begin?** The zero-rent handover refusal tests `rentAmount <= 0.005`, so a
lease at `0.01` passes. Any threshold has an outside. **(a) RECOMMENDED: leave it** — the case it catches
is a deliberate zero, and a floor invites arguments about $1 leases. **(b)** Name a floor and I will
build it. This is money, so it is yours either way.

**3. Should an administrator be able to reset another user's password?** The e-mail door is closed, but
that capability still allows the loud, one-request version of the same takeover. I have not touched it
because it is a designed capability. **(a) RECOMMENDED: leave it and audit it** — an administrator who
resets a password leaves a record; one who moved an address left none. **(b)** Require the user to set
their own password from a link. That is a product change, not a fix.

**4. Should platform staff be able to move a login address at all?** The `GLOBAL_ADMIN` route still can.
I normalised its case and stopped there rather than restricting platform staff on my own judgement.

**5. One-profile-per-Person: is it a rule?** ADR-024 reads as "no". If you want it to be yes, it needs an
index with its up script, its down script, its mongo test and a duplicate pre-check on real data — and a
decision about what happens to any owner who already has two.

**6. `repost-guard.mongo.test.ts`** — section in the previous report. Do I make its collision
deterministic, or leave it? A test that fails under load poisons every future gate verdict, which is your
own lesson from item U.

**The loop lock is no longer a question:** the loop is disabled, so there is nothing to lock.

---

## 7a. AA's gate, which did finish

AA's gate completed before the memory kill, and it is green — read from the JSON reporter and the exit
code, not from the output:

| | |
|---|---|
| verdict | **`pass: true`**, exit 0 — **both channels** |
| `wholeSuiteTested` | **true** |
| files / tests | **315/315**, **3377** tests |
| hollow files, declared skips, partial skips | **0, 0, 0** |
| wall | **8.2 minutes** |

**3377 against 3371 on the previous run is the six money cases** the refusal should have shipped with.
This is the tree with every correction in section 3 on it. It is still not re-reviewed since those
corrections, and still not landed — two reviews have now found real defects in it, so a third look
before anything builds on it is the cheap option, not the cautious one.

---

## 8. Still not started

- **I**, the Prisma skew `^6.19.0` / `^6.12.0` — its own run, its own gate, the five driver behaviours
  re-measured on the aligned pair before it lands. Not begun: it edits `package.json` in the two
  worktrees that were under review all evening.
- **D**, the money lane. You have opened it. It sits behind AA, because D is money and AA is the change
  it builds on — and AA has now been rejected twice and corrected twice, so it needs a third look before
  anything is built on top of it.

---

## 9. What only the owner can supply

- **Resend and the CREDENTIALS template.** Decision 4 is built, so **until these exist nobody can be
  invited at all** — the state you called correct.
- **The five runbook steps** on the leaked database credentials (ADR-047(a), ADR-049 U13).
- **Whether the pdf accent needs a document recipe**, or the gap is accepted as your words imply.
- **Whether the demo should be running**, and on what. Port 8080 is still named and still not killed.
