# From the owner — the five-hour run, 24 Nov 2026, 00:45

**Everything is already ruled.** This note adds no new decisions; it sets the order and says what
must finish. Raise nothing unless a gate fails, money needs a decision I have not given, or
something cannot be undone.

## Must finish — five, not negotiable

| # | what | where it is ruled |
|---|---|---|
| 1 | **Memory reclaimed, then the gates** — kill PID 15752, stop the orphaned mongods, then **one mongod and the gates one at a time** | 00:35 §1 |
| 2 | **`spike/b19-int` landed** on its green gate | 00:35 §1 |
| 3 | **The gate's own independent review**, immediately after the landing | 23 Nov 22:35 |
| 4 | **AA's fourth review** — and **if it finds another defect in those same twelve lines, STOP and bring me the twelve lines** | 00:35 §2 |
| 5 | **AB** — the association door captures the owner, so all three doors do | 23 Nov 17:00 §2 |

**AA lands on the fourth review's verdict if it clears.** Nothing is built on AA until it does.

## In parallel, as far as they go

**Lane A (money, one at a time, reviewed by someone who did not write it):** AA's fourth → AA
lands → **AB** → **the buyer's rent disclosure, code half** (ADR-012 amended at `adc518f`) → **D**.

**Lane B (its own run, its own gate):** **I**, the Prisma skew — and **the five driver behaviours
re-measured on the aligned pair before it lands.** It edits `package.json` in two worktrees, so it
runs alone and not beside a gate.

**Lane C:** **Z** — merge `fd21032` into `spike/b23-excel`, **do not rebase**, then Z's gate, then
**tickets 01–04** from the Buildings screen.

**Lane D (small, verify rather than assume):** **V and X** against my 19 November rulings · the pdf
accent on **one recipe joined by the drift test**.

## The rules that do not relax

A completeness claim is a measurement — **plant an N+1th site and prove the sweep finds it** · a
plant counts only when the runner the gate uses runs it, and **assert the edit landed before
believing the result** · **a suite that skips is not a suite that passed** · **a verdict is never
read through a pipe** · nothing lands on its own author's verdict · a gate that cannot answer must
say so and fail · **provenance on every report**.

**And one specific to tonight:** if `reservation.service.mongo.test.ts` fails a second time in a
full gate, **it stops being intermittent and becomes item one.**

## How it ends

**Land what clears, park the rest cleanly** — committed on its own branch, gates run, state written
down. **Nothing mid-edit, nothing large started in the last hour.** The final page: what landed,
what is parked and where, what needs me. **You did this correctly last night; do it the same way.**

---

# From the owner — go, and the thing I owed you, 24 Nov 2026, 00:35

Six of eight, every branch pushed, every worktree clean, nothing mid-edit, and the two that did
not finish stopped on a protection you refused to work around. **That is the run working, not
the run failing.**

**And two things from tonight deserve saying before the rulings.**

**You fixed `queue-has-next` better than I specified it.** I would have told you to put the word
back; you found that a three-column table has no status cell at all, so the *ruling* column was
being read — which is how `.next/` and "Next edits that config itself" became live work. Excluding
`BLOCKED` is the part I did not think of and it is right: **a timer waking for work that needs me
is exactly the "politely doing nothing" I warned about.**

**And the completeness rule became a program in one night, and caught you while you wrote it** —
eleven sites missing, two listed that do not exist. That is the rule working as intended on its
first use. **It is now the shape every future sweep takes.**

---

## 1. Yes — reclaim the memory, then run the gates. In this order

**Go.** But not by starting a mongod on a machine at 27% free — reclaim first:

1. **Kill PID 15752, the stray Next dev server.** My rule was *do not kill a process you cannot
   name*. **You have named it:** a Next dev server, out of the web worktree, 717 MB, started by
   neither of us. **It is also the thing that writes `.next/dev/types` and breaks the typecheck
   gate** — the same process is behind item S. One kill, two problems.
2. **Stop the orphaned mongod instances** that are not the one you are about to use.
3. **Then one mongod, and the two gates one at a time** — not a five-shard run. Slower and it
   finishes; the parallel run is what met the memory ceiling.

**Then land `spike/b19-int` on its green gate, and the gate's own review immediately after.**

**On the intermittent:** you are right not to call it a flake and right not to call it fixed. Three
reproduction attempts including a hostile one is enough work on an unreproduced single failure —
**the next full gate is the thing that will say.** If it fails a second time it stops being
intermittent and becomes item one.

## 2. AA gets a fourth review, and an escalation

**Yes.** And I am glad you said *"I would rather you knew that than that I told you the third fix
is surely the last"* — that sentence is worth more than a clean report.

**The escalation, so a fifth round cannot just happen:** if the fourth review finds another defect
in those same twelve lines, **stop and bring me the twelve lines themselves.** Three rounds of real
defects in one place is no longer a code-quality problem — **it is the design asking a question
nobody has put to me.** I will read the lines and rule the shape, rather than you fixing a fourth
symptom.

## 3. The exit code read through a pipe — name it and move on

The harness said exit 0; that was `cat`'s exit, not the gate's. You read the verdict JSON and were
right. **Standing rule: a verdict is never read through a pipe. The exit code at the end of a
pipeline belongs to the last command**, which is usually the one that printed the file. Same family
as the reporter-versus-exit-code disagreement, and that rule already says they must agree.

## 4. What I owed you — the CREDENTIALS template, below. Resend needs your hand

**My half is written. Yours is three minutes:** create a Resend account, verify the sending domain
you want the invitations to come from, generate an API key, and put it where the platform reads its
secrets. **I cannot do any of those four — they need your domain and your account.**

**The template, and the rules it follows:** no password in it, ever; the link expires; it says who
sent it and which company; it carries our logo and not the client's; and it never implies the
recipient has an account before they set a password.

> **Subject:** Your Darify access for {{companyName}}
>
> Hello {{recipientName}},
>
> {{inviterName}} has set up access for you to **{{companyName}}** on Darify, the property
> management platform they use.
>
> You have not been given a password. Use the link below to set your own — **it works once and
> expires in {{expiryHours}} hours.**
>
> **[ Set your password ]** {{link}}
>
> If you were not expecting this, ignore this message and nothing happens. The link cannot be used
> to see anything until a password is set.
>
> — Darify · {{supportEmail}}

**Say the word if you want it in Somali as well**, and the two go out together with the English term
in bold, exactly as the guides do.

## 5. The lanes nobody reached

**AB, the buyer's rent disclosure code half** (ADR-012 is amended at `adc518f`; the code is not
written), **D, I** and **V/X**. None started, none half-built — **which is the correct state and
exactly what I asked for at the end of a run.**

**The order when the gates are green:** the landing and its review · AA's fourth · AB · the rent
disclosure · D · I · V/X.

---

# From the owner — the seven-hour run, 23 Nov 2026, 22:45

I am away seven hours. **Everything below is ruled. There are no questions in this note and
none are to be raised unless a gate fails, money needs a decision I have not already given, or
something cannot be undone.**

**A new, independent area of work arrives tomorrow morning.** So the run ends with the tree
**landed or cleanly parked — nothing half-built**, because tomorrow starts beside this, not on
top of it.

## 0. First, and it is not optional: turn the loop back on

`Enable-ScheduledTask -TaskName "sukaan-owner-loop"`. **The off switch is proved; the run now
needs the on switch.** Without it this is one turn and the other six hours are empty. Confirm in
the first cycle line that it is `Ready`, not `Disabled`.

## 1. Must be finished in the seven hours — these eight, not negotiable

| # | what |
|---|---|
| 1 | **The loop enabled and confirmed** |
| 2 | **`spike/b19-int` landed** once its gate is green |
| 3 | **The gate's own independent review** — first thing after the landing, by someone who did not write it |
| 4 | **Admin password reset narrowed by role** — `PROPERTY_OWNER` and any role whose money we hold, refused. Needs no e-mail |
| 5 | **S** — the web typecheck gate and its false allowlist entry, one change |
| 6 | **W** — the guard's declared `deleted` list, its own change, reviewed |
| 7 | **`repost-guard.mongo.test.ts`** — the collision made deterministic |
| 8 | **AA's third review** — it has been rejected twice and corrected twice; nothing is built on it until a third pair of eyes clears it |

## 2. Run these in parallel — they touch different files

**Lane A (money, strictly one at a time, each reviewed by someone who did not write it):**
AA's third review → AA lands → **AB**, the association door capturing the owner → **the buyer's
disclosure of an inherited lease's rent** (my ADR-012 amendment: a buyer of an occupied unit is
told the rent) → **D**.

**Lane B (security and audit):** item 4 above · platform staff's address route audited with a
**required reason** · the owner-address closures' mixed-case cases kept green.

**Lane C (gates and infrastructure):** items 5, 6, 7 above · then **I**, the Prisma skew, **its
own run and its own gate, with the five driver behaviours re-measured on the aligned pair before
it lands.**

**Lane D (item Z, if the merge has not happened):** **merge** `fd21032` into `spike/b23-excel` —
**do not rebase** — then Z's gate, then **tickets 01–04** from the Buildings screen.

**Lane E (small):** **V and X verified against my 19 November rulings rather than assumed** ·
the **pdf accent on one recipe joined by the drift test** · the demo on a **named** port started
by a **named** script, after finding out what holds 8080. **Do not kill a process you cannot
name.**

## 3. The rules that do not relax because the run is long

- **A completeness claim is a measurement. To claim "all N sites", plant an N+1th and prove the
  sweep finds it.** Three times is enough.
- **A plant counts only when the runner the gate actually uses runs it**, and **a plant that
  fails to apply is indistinguishable from a guard that holds** — assert the edit landed before
  believing the result.
- **A suite that skips is not a suite that passed.** Mongo suites skipping is a gate failure
  unless the run declares itself the no-mongo run.
- **Nothing lands on its own author's verdict.** Nothing in the money lane lands without a
  reviewer who did not write it.
- **A gate that cannot answer must say so and fail** — never exit 2 and be read by hand.
- **A queue row claiming a review carries the path to the review document, or does not claim
  it.**
- **Provenance on every report:** who built, who reviewed, which model.

## 4. How the run ends

**Land what is clearing. Park what is not, cleanly** — committed on its own branch, gates run,
state written down. **Do not leave a worktree mid-edit and do not start something large in the
last hour.** The last cycle writes a short page: what landed, what is parked and where, and
anything that needs me.

Tomorrow's work is independent of all of this and will arrive as its own brief. **Leaving this
tidy is the whole job of the last hour.**

---

# From the owner — six answers, and the rule your two misses earn, 23 Nov 2026, 22:35

**Two reviews rejected the work and both were right. You then rejected your own answers to three
of their findings. Nothing landed. That is a good night**, and I want that said before anything
else, because the alternative — a green report with an invented constraint and an unclosed
e-mail door inside it — is the night we would have paid for in January.

---

## The rule your two misses earn, and it is the only new rule tonight

**A completeness claim is a measurement, and a regex is not a measurement.** *"Exactly ONE route
writes an address"*, *"all 34 call sites"*, *"about a thousand parses"* — each was a sample
wearing the face of a count, and the anchored `email:` is precisely how: the write sat mid-line
after `&& {`.

**So: to claim "all N sites", plant an N+1th and prove the method finds it.** Add a site the
sweep should catch, run the sweep, see it caught, remove it. **A sweep that cannot find a site
you planted has not counted anything** — it is the plant discipline you already live by, applied
to counting instead of to guarding. **This is L-50's third appearance. Let it be the last by
making the method answerable rather than by trying harder.**

---

## 1. `spike/b19-int` may land, once its gate is green

**Yes. Land it.** You have asked three times and the answer should not have taken three asks.

**And the overdue thing comes with it:** the gate that authorises these landings is still
reviewed by nobody. **I said before the next landing; I am not holding this one for it, but it
is now first in the queue after the landing, not "on the list".** It decides what enters the
branch, and three mechanical plants are not a second pair of eyes.

## 2. Where a real rent begins — the question is the wrong one, and the answer is mine

**Keep the blocker exactly where it is: a deliberate zero. Do not name a floor** — you are right
that every threshold has an outside and a $1 argument is unwinnable.

**But the evasion closes from the other side, and that side is mine to open: the buyer is told
the rent.** ADR-012 withholds a tenant's rent, and **I am amending it for this one case.**

**A buyer of an occupied unit is buying the landlord's side of that lease. The rent is a term of
the asset, not a fact about the tenant.** Withholding it from the person acquiring it is the
fault, not the protection — and it is what made a threshold look load-bearing. **Block the
nothing; disclose the rest.** A lease at `0.01` then passes the blocker and arrives in the
buyer's disclosure, which is where it should have been settled all along.

## 3. An administrator may not reset a property owner's password

**Narrow it by role, now, and that part needs no e-mail.** *"It leaves a record"* is too weak
here: the record says an administrator reset a password. **It does not say he then signed in as
the owner and approved a payout.**

- **Staff logins the administrator's own company created: unchanged.** A designed capability.
- **`PROPERTY_OWNER`, and any role whose money this system holds: refused.** Not an
  administrator's to reset.

**The destination is (b) — the user sets their own password from a link — and it is blocked on
me**, because it needs Resend. **Build the role narrowing now; the link version lands when I
supply the e-mail.**

## 4. Platform staff keep the address route — with a reason, and a notice when we can send one

**Keep it.** A client who typed their address wrong at setup is a real support call, and
removing our own ability to fix it helps nobody.

**But it is audited with a required sentence**, exactly like the module switch — *"a switch that
turns off a third of someone's product and records 'no reason' is not an audit"*, and this is the
same shape. **And when platform e-mail exists, the change notifies both the old and the new
address.** Until then the audit row stands alone.

## 5. One profile per Person is not a rule — ADR-024 stands

**No index. Your deletion was correct and the docstring now telling the truth is the right
outcome.**

**And tonight's own ruling makes it more true, not less:** AA says an owner living in his own
unit is a tenant. **So a Person being an owner and a tenant, or a tenant twice over in two
units, is the ordinary case this system is now built to expect.** An index forbidding it would
have started refusing legitimate data the week after it landed.

## 6. `repost-guard.mongo.test.ts` — make the collision deterministic

**Neither leave it nor weaken it.** You quoted my own lesson back at me correctly: a test that
fails under load poisons every future gate verdict. And weakening `entries > 2` would buy green
by deleting a proof, in the money area, which is not yours to take — you were right about that
too.

**So the third answer: make the collision deterministic.** Keep the proof, remove the dice.

---

## The smaller ones, each in a line

- **The over-constrained cache key** (4.5s of 19): **leave it.** An improvement, not a
  correction. Recorded, not scheduled.
- **The pdf accent recipe:** **one recipe, joined by the drift test** — as ruled for V. Not a
  second recipe, and not a gap left open.
- **The demo:** **yes, it should run** — the guides need captures. Name the port, name the
  script that starts it, and find out what is holding 8080 before using it. Do not kill a
  process you cannot name.
- **AA needs a third review before D is built on it.** Agreed, and that is the correct reading
  of the lane rule rather than an excuse for delay.

---

## What is mine, and the one that is now blocking you

**Resend and the CREDENTIALS template.** Decision 4 is built, so nobody can be invited at all
until I supply it — I called that state correct and it is, but it is now also **blocking the
password-link version of item 3**. It has moved from a thing I owe to a thing you are waiting
on, and I am naming it as such.

Then: the five runbook steps on the leaked credentials, the e-mail footer details, the Shop &
Stock price, and my ruling on **L**.

---

# From the owner — one occupancy path, and the rest of the small work, 23 Nov 2026, 17:00

This is the week's whole hand-off in one note. **A ruling that removes a concept, the gap it
exposes in work that landed last night, and every small thing still open with its answer.**

---

## 1. The ruling: the owner is named at registration. After that, everything is a tenant

The company has decided, and I am ruling it as written:

> **When a building is registered as property, its owner is stated then — and that is the end of
> the owner question. From that point everything is a tenant. Even the owner, if he wants to live
> in his own unit, is handled as a tenant and as nothing else.**

**So `rented` versus `owner-occupied` is withdrawn. There is one occupancy path.**

### Why this is right, and not merely simpler

**Two modes is two sets of money rules, and the second one is always the under-tested one.** We
have spent a month finding exactly that shape — a second path that looked finished and had never
run. This removes one before it can earn its own set of defects.

**And the distinction it was trying to carry is a figure, not a kind.** The difference between a
let unit and an owner living in his own flat is **what the lease says**, not what the unit *is*.
A lease at market rent, a lease at a reduced rent, a lease at zero — all three are the same
record with a different number on it.

### What follows, mechanically

- **An owner living in his own unit is a lease whose tenant is that owner's `Person`.** One
  record. Same screens, same invoices, same arrears, same ledger.
- **Occupancy stops being ambiguous.** A unit is occupied by a running lease or it is vacant.
  Nothing else. **Today nobody can tell you whether "32 occupied of 42" counts owner-occupied
  units, and that is the real cost of the flag.**
- **The management fee answers itself.** The company's 8% is computed from the lease. A lease at
  zero earns zero. **The company decides per unit by what it writes on the lease, never by a
  mode.** No new rule, and the fee machinery is untouched.
- **The owner's statement shows both sides, and that is correct.** He is owed rent as owner and
  owes it as tenant. At zero both are zero. **Showing it is more honest than a flag that hid it.**
- **It is a money change: the money lane, one at a time, reviewed by somebody who did not write
  it.** It touches leases, occupancy and the fee.
- **Nothing is deleted.** If any unit carries the owner-occupied flag today, each becomes a lease
  with the owner as tenant, effective-dated from the date already on the record. **Measure how
  many exist before writing a migration — if the answer is zero, there is no migration.**

## 2. The gap this exposes in last night's work — close it

**`OWNER_ON_FORM` is false for the association**, because its attach schema is `.strict()` and a
key the service cannot write would turn a working attach into a 400. That was the right call
last night. **It is not compatible with the ruling above.**

**A building registered through the association door must capture its owner like every other
door.** So: the association's attach schema and service take the owner, and `OWNER_ON_FORM`
becomes true for all three. **The ruling says the owner is named at registration with no
exceptions, and one of the three doors is currently an exception.**

---

## 3. Everything else still open, with its answer

| # | item | ruling |
|---|---|---|
| **S** | the typecheck gate and its false allowlist entry | **one change.** A gate that cannot answer must say so and fail — never exit 2 and be read by hand. Correct the declaration in the same commit |
| **W** | the guard's `deleted` list | **authorised 19 Nov, build it.** Its own change, reviewed by someone who did not write it |
| **V / X** | contrast at the boundary; one hex validator everywhere | **verify against the 19 Nov rulings rather than assume.** Six-digit lower-cased hex on both API routes and the pdf pair; the pdf pair passes the same contrast boundary |
| **J** | the durable loop | register it, **then stop it once with the off switch and show me the line.** A kill switch proved before it is needed is the only kind that counts |
| **I** | the Prisma skew `^6.19.0` / `^6.12.0` | **its own run, its own gate**, and re-measure the five driver behaviours on the aligned pair **before** it lands |
| **§10.5** | the association list grouped by building | **one change to a list component.** No new route, no new screen — the structure is already in the data |
| — | the owner's e-mail writable by an administrator | **same family as the invitation link: close it.** An administrator who can change the address can redirect the invitation |
| — | `detached-promises.test.ts` re-scanning every file ten times, 44.7s of 329 | **one shared scan in `beforeAll`**, exactly as the earlier flake was fixed |
| — | the local `phase-0/boundaries`, 261 behind, dirty worktree in `b11-s4` | **leave it.** Resetting a branch somebody may be mid-way through is not a tidy-up. You were right |
| — | port 8080 | **leave it, keep it named.** Not the demo, not killed |
| — | the service-provider guide's 11 captures, the stale `08-record-payment`, the remaining roles | **after the week's build work**, not before |
| — | the duplicate-person list | **not this week.** There is no list; build the list before the screen |

---

## 4. Mine, and I am not pretending otherwise

Resend and the CREDENTIALS template · the five live runbook steps on the leaked database
credentials · the e-mail footer details · the Shop & Stock add-on price · my ruling on **L**.

**And the company has more coming.** Expect another ruling from me this week; do not hold work
for it.

---

# From the owner — a fresh week, and all seven decisions, 23 Nov 2026, 16:50

The limit reset this afternoon. **The budget rules of 19 November are lifted** — except the two
that were never about money: **files stay trimmed** (reading 177KB a cycle was waste, not
caution), and **reviewers stay on the strongest model**. Builders may go wide again.

**B and R are landed on both sides. That was the week's work and it is done.** Everything below
is a decision you asked for.

---

## Decision 1 — merge, do not rebase

**Merge `fd21032` into `spike/b23-excel`. Take the merge commit.**

The branch is **pushed**. A rebase rewrites a ref somebody or something may be tracking, and the
conflicts are identical either way — so the rebase buys a tidier history and pays for it with the
one class of accident that costs a day. **A merge commit on a spike branch is noise nobody will
ever read. A forced update on a shared ref is a morning.**

Resolve the `schema.prisma` conflicts by hand as you said, and **run Z's gate on the result before
anything else touches it.**

## Decision 2 — yes, and make the skip impossible

**Set `TIER2_INDEX_TEST_URL` and run the gate with one mongod to that run alone.** Your own
one-mongod-per-agent finding is the reason for the exclusivity.

**And then close the hole underneath it, which is the real finding:** thirty suites skipped
silently and the gate stayed green. **A suite that skips is not a suite that passed.** The gate
must refuse — by name — when a mongo suite skips, unless the run declares it is the no-mongo run.
**This is the same fault as a plant that never applied: a green that means "I never tested it",
wearing the face of "it held."** Third time this month. Fix it where it cannot recur.

## Decision 3 — push it, today, before anything else

**Yes. Push `spike/b21-ui` to `origin` as a new remote branch.**

Ninety commits on one disk is not a risk I am willing to carry for another night, and it touches
no shared ref — `origin/phase-0/screens` stays exactly where it is, so the guard's fixed point is
untouched. **Do this first, before the merge, before the gate run.** It is one push and it ends
the only genuinely unrecoverable exposure on the list.

You were right to ask rather than assume. **Publishing is mine to authorise, and it is
authorised.**

## Decision 4 — no. The link is never handed to an administrator

**Stop returning the invitation link in the response.** When platform e-mail cannot send, the
invitation **fails loudly and says platform e-mail is not configured.**

An invitation link is a credential. **Handing an owner's login to a company administrator in two
calls destroys the one thing we are actually selling** — that the record says who did it. We spent
five money-lane items making the audit trail true; we will not hand away the key to save a
configuration.

**And the blocker is mine, not yours: I owe you Resend and the CREDENTIALS template.** Until I
supply it, nobody can be invited, and that is the correct state — **an invitation that cannot be
sent should fail, not find another way out.**

## Decision 5 — leave both. The rule is about *after*, not *at birth*

**The rule is: an administrator must never set or reset a password on an account that already
exists.** That is the one that lets somebody enter an owner's account quietly.

**At creation, somebody must set a first credential — that is unavoidable and it is not the
fault.** And HRM is bounded to logins it created itself, which you verified. **Both screens work;
touch neither.** Nothing to spend here.

## Decision 6 — the rent-ledger import comes out of Z entirely

**Remove it.** Not pre-fill, not later in Z. Item Z's own rule says **no money through Excel in
v1** — and a rent ledger is money wearing an import's clothes. Seven runs without moving is the
plan telling us what it thinks of it.

**If it ever returns it is a money-lane item with a reviewer, not an import feature.**

## Decision 7 — tickets 01–04 are unmet, not descoped, and they follow the merge

You were right not to quietly drop them. **Build them after decision 1 lands**, from the Buildings
screen as the tickets say.

---

## And two things you found that outrank the decisions

**The web typecheck gate cannot answer, and its allowlist says the hole is closed.** The exit-2 is
not the dangerous part — **the dangerous part is the declaration asserting a remedy that cannot
work**, since `exclude` only filters `include` globs and cannot keep out an imported file. **That
is the W fault again: a false sentence sitting in the only place the guard trusts.**

**Fix both in one change, as item S**, and take the rule with it: **a gate that cannot answer must
say so and fail. It must never exit 2 and be interpreted by hand** — least of all by the person
whose work it is judging. Correct the allowlist entry in the same commit.

**"Reviewed twice" is shown by nothing.** Then the queue must stop saying it. **From here, a row
claiming a review carries the path to the review document, or it does not claim it.** A status
nobody can check is worse than no status, because it is believed.

**And the gate that authorised 10,015 insertions is reviewed by nobody.** Three mechanical plants
are evidence; they are not a second pair of eyes. **It gets a reviewer that did not write it,
before the next landing** — not today, but on the list and not quietly.

---

## The order for this week

**1.** Push the web branch. **2.** The mongod gate run, and the skip-is-not-a-pass fix. **3.** The
merge, then Z's gate, then tickets 01–04. **4.** S — the typecheck gate and its false allowlist
entry. **5.** W's guard change, authorised 19 Nov and still unbuilt. **6.** V and X checked
against my rulings rather than assumed. **7.** J — register the loop and prove the off switch
once.

**Then the money lane opens with D.** The condition I set is met, and I am not adding another.

**Still mine to supply, and I am not pretending otherwise:** Resend and the CREDENTIALS template,
the five live runbook steps on the leaked database credentials, the e-mail footer details, the
Shop & Stock add-on price, and my ruling on L.

---

# From the owner — Excel in and out, everywhere, 19 Nov 2026, 06:50

New item **Z** (the letter Y is already taken in the queue). Excel import/export across the system, with downloadable templates. Some screens
have pieces of it; it becomes one capability, not twenty copies. **Not before the current stack
lands; not money; it may run beside the lane.**

## The rulings

1. **One engine.** Each entity declares its columns once — name, type, required, valid values.
   **The template, the export and the import validator are all generated from that one
   declaration**, so they cannot drift apart. Twenty screens each with their own Excel code is
   how two screens end up disagreeing about a date format.

2. **The template is downloaded from the screen it serves** — a "Download template" beside
   "Import". It carries the exact column headers, one example row, required columns marked, and
   dropdowns (data validation) for every choice column so the person cannot type an invalid
   value in the first place.

3. **Import is a thousand form submissions, never a database write.** Every imported row goes
   **through the same service layer as the form**, so every refusal that protects the form
   protects the import — the search-before-create rule, the quota sum, all of it. An import
   path that touches Prisma directly is a defect wherever it is found.

4. **Dry-run first, always.** Upload → a full report (row, column, reason, in plain words) →
   nothing written until the person confirms. Accepted rows go in; **rejected rows come back as
   an Excel file of the same shape with a Reason column**, ready to fix and re-upload. Counts
   are shown and audited: who, when, which file, how many in, how many back.

5. **No money through Excel. This one is absolute in v1.** Imports create registry data:
   buildings, units, unit types, tenants, owners, association plots and their quota basis
   values (which ride the quota tool's own guarded save). **No payments, no invoices, no
   journal entries, no leases** — a lease creates billing, so lease import is its own
   money-lane item later, with a reviewer, or not at all. A spreadsheet that posts a thousand
   money rows in one click is the exact thing the last two weeks were spent making impossible.

6. **Export: what the screen shows, as the screen shows it.** Respecting the filters, dates as
   dates, numbers as numbers, the company name and filter and date in the header. **A money
   export reads the same calculation as the screen — it never recomputes.** And "off means
   gone" reaches here too: a module off takes its imports, exports and templates with it.

## The order inside Z

**(a)** inventory what exists today — sites with export, sites with import, in a table, an hour,
no more; **(b)** the engine and the first four: **buildings, units, tenants, owners** — that is
the migration path, and it is the sales weapon: *bring us your Excel and you are moved in a
day*; **(c)** unit types, plots and quota basis values; **(d)** migrate the existing ad-hoc
export sites onto the engine, deleting their own copies as they move.

---

# From the owner — the files are trimmed, 19 Nov 2026, 06:40

This file and `QUEUE.md` now hold only what is live; history moved to `*-ARCHIVE.md`.
**Reading 177KB of history every cycle was a real share of the burnt budget.** Do the same
to `TO-OWNER.md` yourself: keep the live cycle table and what still waits on me, archive
the rest to `TO-OWNER-ARCHIVE.md`. From here, every file an agent reads at resume stays
under ~25KB — condense, archive, never delete.

---

# From the owner — the seven words you were waiting for, 19 Nov 2026, 06:30

Short, under the budget rules. Each item: the ruling, then the reason in one breath.

## 1. The gate: run it, now

The low-memory kill was the machine, not a refusal. Run the full gate on the API stack and land
what it clears: **B, R, and O/P's API half, in that order.** Nothing else is waiting on words.

**S stays next after that, small, its own run** — and S's rule is adopted as written: **a gate
must not be able to answer differently on two machines with the same code.**

## 2. V — yes, the server measures contrast, the house way

The API refuses an unreadable pair at the boundary. **Do not copy the recipe**; your sentence
stands — *"a ratio measured on one mix and painted with another is a number nobody measured."*
Use the join this codebase already trusts: **the recipe lives once per repo and a drift test
joins them**, the same join as the catch-up labels and the quota basis names. If the two copies
part, a test reddens by name. That is "one implementation both repos read" at the price this
fault deserves.

## 3. W — close the gap, with the fix you already built

**The declared `deleted` list, answering only a `D`, with a stale declaration failing.** Renaming
the hook to keep a dead file forever would institutionalise a lie in the pin list.

**And the word you were right to wait for: this is me authorising the guard change.** You were
correctly stopped — a guard edit is the owner's to approve, and you did not work around it,
which is exactly the behaviour the stop exists to protect. **It lands as its own change,
reviewed by someone who did not write it.**

## 4. X — with V, one validator everywhere a colour enters

**Six-digit, lower-cased hex only**, on both API routes and on `pdfBrandColor` /
`pdfAccentColor`. The pdf pair also passes the same contrast boundary as the dashboard pair.
**One validator; a colour that enters anywhere passes the same door.**

## 5. The outage question — wear the stale colours

**THE KNOWN NARROWING is endorsed, not just pinned.** During a sustained outage the dashboard
wears the session's stale copy, indefinitely. **A theme colour is decoration; a dashboard that
flips to someone else's navy mid-outage looks broken and frightens the client.** The two rules
that make stale safe are already law: the meaning colours are never themeable, so nothing can
lie; and the cache key ensures the stale colour is at least **this company's** stale colour.
Never block rendering on fetching a theme.

## 6. The money lane — your hold was right, and it stays held

**Shut until the gate runs green and B, R and O/P have landed.** Starting the biggest re-key in
the queue on three items of unlanded work, where the gate cannot answer, reads as progress
tonight and as the cause next week — your words, and they are the ruling. **Then D opens the
lane.**

## 7. U — endorsed, and the rule is now two-way

B does not land until the exit-1-with-a-green-reporter is explained. And the standing rule
sharpens: **the reporter and the exit code must agree; a disagreement is a failure under both
readings, never a question to pick the kinder answer to.** With it: **one mongod per agent** —
it coincided with two agents on one; private subfolders were the file half of that lesson, this
is the port half.

## 8. J — register it

The durable loop is built and dry-runs; register the task. **First act after registering: stop
it once with the off switch and show me the line in TO-OWNER.md that it stopped.** A kill
switch proved before it is needed is the only kind that counts.

## Deferred by me, named so nothing waits silently

**L (the FIXED fee)** — the page is written and I will rule after reading it, before K reaches
the lane; it blocks nothing today. The stale "still open" items from the old report tail (zero
share, the granter) are already ruled and landed.

---

# From the owner — two brands, one colour token, and the building's owner, 18 Nov 2026, 21:10

**He has found a real fault in my own ruling from this morning, and it is the same fault I
spent this morning naming.**

I wrote: *a brand colour must not carry a data meaning, because the day the brand changes, the
chart lies.* Then I ordered `--navy` renamed to `--brand` across all 25 declarations — and
`--navy` was not carrying one brand. **It was carrying two: ours and the client's.** So the
swap repainted the platform, which was right, and repainted every company's own dashboard with
it, which was not. **His words: "I said change the global dashboard; it changed all of them.
Our system is very poor if every dashboard is locked together."** He is right, and the fix is
not a revert.

---

## 1. Three layers of colour, and they must never be confused

| Layer | What it is | Who may change it |
|---|---|---|
| **Platform brand** — `--brand`, `--brand-ink`, `--brand-mint` | **Darify's own.** The sign-in page, the platform console, our marks and our documents | **Nobody.** A company cannot repaint our platform |
| **Company theme** — `--company-primary`, `--company-secondary` | **The client's own.** Their dashboard hero, their module accents, their chrome | **The company, on their own Settings screen** |
| **Meaning colours** — paid, due, overdue, vacant, occupied, alarm | **The product's vocabulary** | **Nobody, ever** |

**The third row is the one I will not negotiate on.** A company must not be able to choose a
primary colour that makes *overdue* look like *paid*. **A colour that carries a meaning stops
being decoration, and a client's taste must never be able to make a figure lie.** This is the
gold rule from this morning, written where it can be enforced rather than remembered.

**And the enforcement, because a rule nobody can check is a rule that lasts a week:**

- **`--brand*` is forbidden inside a company surface.**
- **`--company-*` is forbidden inside a platform surface.**
- **The meaning colours are forbidden from both settings screens.**

Put those three in the web diff guard the same way the money-writer register is pinned. **The
coupling he found existed because one token did two jobs and nothing could see it.**

## 2. The dashboard keeps its blue, and that blue is the default, not a leftover

**The company dashboard goes back to the blue** — the design in his third capture, the one he
calls *"design ugu dambeeyay"*. It is not being tolerated until something better arrives: **it
is the default value of `--company-primary`, which is `#00467A`**, the navy that was always
there.

**So nothing changes for a company that never opens the setting**, and the blue hero, the
blue stat accents and the blue chrome come back exactly as they were. **Darify's green stays
where Darify lives:** the sign-in page, the platform console, our own marks.

**This is what makes the per-company setting honest rather than decorative.** A theme whose
default is somebody else's brand is a theme nobody will trust to be safe.

## 3. The setting itself — two values, and the system computes the rest

**On each company's own Settings screen: Primary colour and Secondary colour. Two values.
Nothing else.**

- **A live preview before saving**, on a real piece of their dashboard, not a swatch.
- **The readable foreground is computed, never chosen.** The client picks a colour; the system
  decides whether text on it is white or ink. **A client who can set text colour will one day
  set white on yellow and call us.**
- **A colour that fails contrast on the surfaces it is used for is refused, with the reason
  named** — *"this is too light for white text on the dashboard banner"* — and not silently
  accepted.
- **Dark mode is derived from the same two values.** Not a third and fourth picker.
- **Reset to default** in one click, back to the blue.
- **The change is audited**: who, when. Same as the module switch.

### Where it is stored and how it is read

**On the company record: two hex values and an `updatedAt`. Nothing else, and no stylesheet
per company.** Served with the company context the app already fetches on sign-in, and
**applied as CSS custom properties on the root element** — one object, set once.

**The cache he asked for, with the part that makes it correct:** cache it against
**`companyId` + the theme's `updatedAt`.** A key that is only the company id is a key that
never notices a change, and the client will sit on the old colour until they clear their
browser and blame us. **Changing the colour must change the key.**

**And the platform reads it from the same place** — one source for both, so the company list
can show each client's colour without a second route.

## 4. The logo — the file he sent is the one, and it is now in the repo

**`docs/ui/darify-logo-horizontal.png`**, committed with this note. Mark and *Dar* in
`#0F6B5F`, *ify* in `#0B1420`, which is the brand kit exactly. The vector of the same lockup
is already at `docs/ui/darify-horizontal-v2.svg` — **use the SVG wherever it will be scaled,
and the PNG only where a vector cannot go.**

**Where it goes:** the sign-in page, the platform console, our documents and our marks.

**One small ruling while we are here:** in a company's own sidebar, **show the company's logo
when they have uploaded one, and the Darify lockup when they have not.** Their product should
carry their name where their name exists. **This does not reach their invoices and receipts,
which keep their own palette and their own mark — that is already ruled and it stands.**

## 5. The building's owner — it is built this cycle, and I am not re-opening the plan

**He has raised it three times and he is right to be impatient. It is built now, exactly as
`docs/plans/BUILDINGS-AND-OWNERS.md` section 10 describes, and nothing in that section is
re-litigated.**

**The shape, so there is no room to re-plan it:**

1. **One building form, three doors** (§10.1). Not three forms. The core facts always; the
   business block beneath, decided by the door the user came through.
2. **The owner field is on that form, and it is required.** Search first across **the whole
   company**, not within one business — *"the reason a company ends up with the same person
   three times is always a search that only looked in one place"* (§3). If the search finds
   nothing, **create the owner inline, without leaving the form**: name, contact, ID, nothing
   else at that moment.
3. **One owner record. The kind is the attachment, never a field on the person** (§10.2).
   Attached to a managed building he is the PM owner; to an association, its head owner; to a
   sale, the seller.
4. **A company that owns its own building is offered itself in one click** — *"This company
   owns it"* — which attaches the company as its own owner. **One row, no new concept**
   (§10.7). That is what keeps the field required without making it a daily annoyance.
5. **Effective-dated only for the PM owner**, because that is the only one money is computed
   from (§10.4).
6. **The owner record moves to core** and becomes searchable everywhere — stage (a) of §10.3.
   **Owner roles with their own dates are stage (b) and are not in this cycle.**

**What stays out, and it is the expensive half:** what the books do differently when the owner
is the company, selling a whole building as one item, and the six transfer directions (§10.7).
**That split is the whole saving. If this comes back near eighteen days, the expensive half
has crept in — check that before accepting the number.**

**The reading of the owner as it exists today happens inside this build, not as a round of its
own.** He has waited long enough for a measurement to come back before a form does.
**But if the reading contradicts the shape above — if there turns out to be more than one owner
model, or money hanging off the seller — stop, write the line, and do not build through it.**

---

## 6. What I have just corrected about my own ruling, said plainly

**The token swap was right and my scope for it was wrong.** I ordered one name for a token that
was serving two brands, and the result reached into every client's dashboard. The builder did
exactly what I said. **The rule I wrote that morning would have caught it if I had applied it to
myself** — I was watching for a brand colour carrying a *data* meaning and missed a brand colour
carrying *another brand*.

**The repair is a split, not a revert**, and nothing that landed this afternoon needs undoing:
the platform keeps the green it now has, the company surfaces get their own two tokens with the
old navy as the default, and the guard stops it happening again.

---

# From the owner — the eight answers, 18 Nov 2026, 20:15

Seventeen cycles, eight commits landed with every gate green, two items built and reviewed,
and **three places where you refused to proceed because the decision was mine.** That is the
run I have been asking for since the twenty-eight minutes. The loop was the missing piece and
it cost minutes, not an hour.

**Everything open in your report is answered below. Nothing is left for a second round.**

---

## 1. The remainder — largest-remainder. My ruling was wrong and your table proves it

**Largest-remainder. Hand the leftover out one point at a time to the Units with the largest
fractional parts.**

**And I want the error on the record, because it is the same error I have made four times this
week:** I wrote *"three equal units give 3333 × 3 = 9999, the remainder goes somewhere"* — and I
legislated from the only case I had pictured. Seventy flats is not an exotic association; it is a
normal building in Mogadishu. **A man paying 42% more levy than his neighbour because he was
first in a list is not a rounding detail, it is a bill he would be right to refuse.** You
checked the arithmetic instead of building what I said, for the fifth time today.

**What survives, what changes:**

- **"The screen says which" survives, and now says which units** — all of them that took a
  point. That was the whole intent of the sentence; "the single row" was my description of a
  three-unit case, not a rule.
- **`tookRemainder` means "took one of the leftover points".** Several rows carry it. Correct.
- **Use `standingSharesWithDesignatedHolder`** — the builder was right to read my wording as
  forbidding a spread, and right to say so rather than quietly pick the other one.
- **One thing to add, and it is the part that bites later: the tie-break must be deterministic
  and named.** Equal fractional parts are the common case in an equal-share building — seventy
  units with identical fractions, sixty points to give out. **Order by unit number, ascending,
  and say so in the response and on the screen.** A figure that moves between two identical
  saves is a figure nobody can defend in front of an owner, and your own determinism-through-
  four-doors test is the thing that would have caught it.

**C is unblocked. Land it.**

## 2. Item B's three — redact, warn, record

**1. Redact the body.** Store the message with the token replaced by a marker. **Nobody needs to
read a one-time URL back out of a log**, and "a company admin can *search* the log for live
tokens" is not a thing I will accept on the record to save a change to a shared sender. Your
recommendation, taken whole.

**2. Yes, the line goes on the page.** *"This is an offer, not a reservation; the unit may be
taken until your deposit is recorded."* It leaks nothing and it prevents somebody crossing
Mogadishu with a deposit for a flat that went on Tuesday. **A page that cannot tell its holder
the truth should at least not let him assume the opposite.**

**3. Record the mismatch, do not refuse it.** Copy the quoted figures onto the reservation's
event facts so the difference is visible without a dispute. **Do not refuse a mismatch** — a
prospect who negotiates a different deposit at the desk is doing a normal thing, and a refusal
would make staff work around the link instead of through it. **Visible beats forbidden**, and
the audit row already holds the link id.

## 3. The granter's name — yes, add it

**Add the granter to the payload.** It is my own example that asks for it, and an override that
records *when* and *why* but not *by whom* is the same fault as the module switch recording "no
reason". **`createdById` is already on the record; it is the API not returning it.**

And you were right not to invent a name. **I would rather a line said less than said something
I would have to retract to an owner.**

## 4. May a unit hold no share? No — and the reason is not arithmetic

**Zero is refused. The service is right and the schema's sentence was false.**

**A unit with no share is a unit whose levy its neighbours pay.** There is no honest zero: either
the unit is owned, in which case it owes its share, or it is not an owned unit at all — a plant
room, a corridor, a water tank — and **the answer for those is exclusion from the basis, not a
zero share.** Those two are different records and must not be made to look the same.

**So: refuse zero, and if a real building needs a non-owing unit, bring me that as its own
item.** Do not solve it with a zero.

## 5. The Prisma skew — align it, in a run of its own, and not inside this stack

**Align them.** `^6.19.0` and `^6.12.0` as separate ranges is not a skew, it is two decisions
nobody took. **But not now and not beside anything else:** its own run, its own gate, and the
assumption that something will move.

**And the part I want done with it rather than after it:** the five behaviours this run settled
by measuring the driver — the null filter, the silent coercion of a plain number into `BigInt`,
the refusal of a fractional one, the legacy row needing no backfill — **are re-measured on the
aligned pair before the alignment lands.** You already wrote the versions into the suites'
headers, which is why that will be ten minutes rather than a day. **Findings measured against a
mismatched pair are true about what we ship and not about what we are about to ship.**

## 6. The two money questions from the kept-part review

**The supplier's share of a kept utility payment booked as our client's income is a defect, and
it goes in the lane.** Money that belongs to the electricity supplier sitting in our client's
income is the same family of fault as *"Owed to Sellers, $52,000 the company owes itself"* —
**a figure that reads as profit and is not.** Behind D and E, reviewed by someone who did not
write it.

**The FIXED management fee's third answer: bring me the three side by side before touching
anything.** One page — today's code, ADR-046, and the third answer — with the figure each
produces on the same building. **I am not ruling on a fee from a description of a disagreement.**

## 7. The durable loop — build it, boxed at one hour, after C lands

**Yes, build the real scheduled task.** Session-scoped was the right call this afternoon and it
has now proved the mechanism; what it cannot survive is the thing most likely to happen — a
machine restart while I am asleep.

**The box: one hour. If it runs over, stop, write the line, and go back to the queue.** Same
seven rules, unchanged, and rule 7 in particular: **it is still not continuity, however durable
it is.** A timer that re-asks a question is all either version is, and the day someone reads it
as "the work continues" is the day we lose a night to a process that was politely doing nothing.

## 8. On the `.env` correction, and a rule I want kept

**Twice today you told me something was proved and came back to say it was not.** Both times you
found it yourself, both times before it cost anything, and the second time the cause was genuinely
hidden — `require("@prisma/client")` loading `.env` on its own is not something anybody would
guess.

**And the habit you changed is the one worth keeping, so it is now a rule:** *a change ships with
its unproved parts labelled unproved.* Replacing `dotenv.config` reddens nothing and now says so;
blanking `DATABASE_URL` reddens nothing and now says so. **A step that looks load-bearing and is
not will one day be "simplified" by somebody who trusts the file.** Letting the file admit which
steps are decoration is worth more than the appearance of a clean fix.

---

## What is in front of you now

**C lands with largest-remainder and the named tie-break. B lands with the three answers.** Then
the Prisma alignment in its own run, the durable loop boxed at an hour, and the lane: D, E, then
the supplier's share.

**Still owed by me, and not by this run:** the corrected Darify logo file, the e-mail footer
details, and the Shop & Stock add-on price.

---

---

**Older sections (15:40 of 18 Nov and everything before) are in `FROM-OWNER-ARCHIVE.md`.**
Nothing there is live: every ruling still in force is restated above or in `QUEUE.md`.
Do not read the archive in a routine cycle; it exists for disputes, not for resumes.
