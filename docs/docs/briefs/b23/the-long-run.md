# The long run — 16 November 2026, 23:25 onwards

His rulings are in `docs/questions/b23/RULINGS-2026-11-16-2325.md`. The live state of the work is in
`docs/owner/QUEUE.md`, kept true as it moved. This is what happened.

**Who did what.** Everything here was built and verified by me (Opus 5). Four agents ran beside the
work: a ledger reviewer on Opus who gave the charge path its sixth, seventh and eighth verdicts, and
three on Fable for the Admin guide's two-page layout, the next role's guide, and the Phase 7 split.
**Every claim of theirs that this brief repeats, I checked myself**, and where one was wrong or
imprecise it says so.

---

## 1. The charge path: FAIL, then PASS, then PASS again

**The sixth verdict was FAIL and it was right.** The reviewer found that wiring overrides into the
charge had connected an input nobody validates to money requested from a client's phone.

`{kind: "extra_buildings", buildings: -6}` — a plausible typo for 6 — was accepted with a 201. The
allowance became `included + (-6)`, so a company holding three buildings was four "over" it, and a
100-a-month plan was charged **180**. `-600` charged **12,060**. I reproduced both before touching
anything. It had been harmless until that evening, because both charging routes read the plan's
mirror price and ignored overrides; **wiring overrides in is what turned a form defect into money.**

The tell was in the schema: `amount` and `percent` both carried `.min(0)`. `buildings` did not.

**And the reviewer's own remedy was not sufficient — a test I wrote for it went red.** It asked for
the *allowance* to be clamped at zero. With five included and a stored `-6`, the allowance clamps to
0 and a company holding three buildings is still charged for three. **A negative grant is not a
smaller allowance; it is not a grant.** The clamp moved to the grant, per row, so one junk row cannot
cancel a real one either — and the mixed-row case (`+6` beside a junk `-6`) is the only case that
distinguishes per-row from per-sum, and nothing had covered it.

**Two more findings in the same verdict:**

- **The headline claim was false whenever a promo code was in the body.** A second arithmetic set the
  figure, and `createPlatformPayment` then applied the same promo *again* to the already-netted
  amount and stored that as the row's discount: 25 charged, 12.50 off, **reconciling to a gross of
  37.50 that never existed.** He had ruled at 17:50 that promo codes are off until rebuilt as an
  Override, and nobody had done it here. Both routes refuse one now and say why — a staff member who
  sends a code must not tell the client it applied.
- **The renewal door production uses had no test at all.** Every renewal case called
  `createMembershipPeriod` directly; the whole protection was the literal string `intent: "renew"` at
  `membership.service.ts:234`. I verified the claim by grep: nothing called `extendMembershipPeriod`,
  `handleSubscriptionPaymentCompleted`, `extendCompanyMembership` or `markSubscriptionPaymentPaid`.
  Flip that one word to `"sell"` and every renewing company is re-priced to today's list — round 1's
  finding 3, the one that took three rounds — with all 25 cases still green.

Thirteen new cases in all. **Proved both ways six times over**, each break reddening exactly the
right tests. The seventh verdict was PASS; the two notes it raised were taken before landing and
PASSED again; its one pre-landing ask was a comment, which it said plainly is not a money change.

---

## 2. `/financial` on his cut line: nine core writes stay open

> "Anything the books need to exist is core. Anything that bills a tenant is Property Management. A
> bank deposit, a payment method, an account — core; an invoice or a tenant payment — PM."

Measured by walking the router: **62 routes, 35 writes.** The cut divides them **9 core / 26 PM**, and
his three examples land exactly on the three core groups — `/accounts` (4), `/payment-methods` (3),
`/bank-deposits` (2).

**Two judgements his examples did not settle**, recorded in the router rather than left implicit.
**Owner invoices** bill an owner and not a tenant, so his sentence does not reach them by its letter;
they are PM by its spirit and by the area register, and an association-only company has none to
raise. **The WaafiPay routes** are not a group — each hangs off an invoice or a payment and is gated
with it, while `GET /waafipay/availability` is a read and is untouched.

The characterisation re-recorded and reviewed one answer at a time: **26 changed, exactly the 26**,
every one a write, every one a layer-1 refusal, and **not one of the nine core writes moved.** An
association-only company can still bank its own cash.

---

## 3. The gates: five more closed, and the worst of them was mine

**Row 26, the frozen snapshots — and it was not theoretical.** I deleted one of the eight ADR-018
snapshots and ran the gate exactly as a landing does: **8 passed, 0 failed, and the file written
back.** The gate re-recorded its own baseline and reported success. `--update=false` does **not**
close it — I tried that first and it still rewrote and passed. `CI=1` does. Only a measurement tells
you that.

**Row 25, the characterisation that passed having compared nothing.** With `SW_CHAR_OUT` set the
first test wrote the file and returned — passing — and the second case is skipped on the same
variable, so the whole suite went green over no comparison at all. Recording is not verifying: it
throws now and says what it did.

**Row 6, the Mongo floor.** `MIN_PASSED=205`, measured from two clean runs rather than guessed. It is
already live: tonight's landing printed *"205 passed, 0 skipped, 0 failed, of 205 collected; at least
205 expected."*

**Row 23, a coverage floor half the product could meet.** `mapped > unmapped` passes at 333 against
331. Replaced with a declared floor on mapped files and — the one that matters — **a ceiling on the
composition-root exemption**, because marking a file a composition root is how a file leaves every
area check at once, and there were 106 of them.

**Row 27, the web guard that was exempt from itself.** `harness/diff-guard.mjs` was not protected and
*was* exempt under the `harness/` prefix: a branch could rewrite the file that judges it. And
`package.json` is `scriptsOnly`, which strips the whole scripts block — so `"guard": "true"` passed
its own check. Both closed. The third hole stands and is his: **nothing in either repository calls
that guard**, so its exit code is consumed by nobody.

### And the one that undid a claim I made four hours earlier

The landing **refused**: the golden master gate failed. The cause was mine.

```
require.resolve(".../expected-differences")  ->  expected-differences.json
keys: note, files        typeof judgeExpectedDifferences: undefined
```

`from "./expected-differences"` resolved to the **JSON data file**, because Node's CommonJS resolution
tries `.js`, `.json`, `.node` before ts-node's `.ts` — and ts-node is what the gate runs. So from
19:00 until 00:30 **every landing crashed with "judgeExpectedDifferences is not a function" instead
of judging the golden master.** It failed closed, so nothing wrong was pushed; but the check he was
told was built was not running.

**And the proof was green the whole time.** The seven-case suite imported the same specifier and
passed, because vite resolves `.ts` first. His rule was *"a planted failure counts only when the
runner actually runs it"* — this is the next turn of that screw: **the proof ran, in a resolver the
gate never uses.** A proof is worth exactly what the runner that matters says.

Renamed so no data file can shadow it. With it loading, the golden master passes **and says so in its
own words**: *"4 differ, every one recorded by name AND content"* — the sha comparison ran for the
first time since it was written, and all four are the UTC+3 `booksStartDate`, with every balance,
debit and credit identical. `prove-golden-master-judge.sh` drives the real compare through npm
through ts-node, five cases, and the both-ways run is the whole argument: with the fault
reintroduced, **it says FAIL and names the TypeError while vitest says 7 passed.**

### And one I caused while fixing it

Wiring that proof in, I put it between the compare and `GM_OK=$?`, so `GM_OK` captured the exit code
of a `tail` — always zero — and for a few minutes **the golden master's verdict could not fail.** That
is exactly the fault of the seven wrappers deleted an hour earlier, reintroduced by the person who
deleted them, while installing a proof meant to catch it. It is written into the script rather than
quietly corrected. `$?` belongs on the line after the command whose answer you want, and nothing may
come between them.

### And a third, in a proof I had just written

`prove-diff-guard.sh` wrote `"guard": "true"` into the **live** web worktree for a couple of seconds,
ran the guard, and restored it. It is wired into the static gate, which runs for forty minutes while
other work goes on — and I committed to that web repo four times during one such run. **A commit
landing inside that window would have captured the neutered guard script**: a proof written to stop
the guard being switched off, switching it off and recording the fact. I checked all four commits and
every one has the intact script, so nothing was damaged; the hazard is the point, not the outcome.

Case 3 now takes its own throwaway git worktree from HEAD, mutates `package.json` there, and runs the
guard there. No live file is touched at any moment, and nothing is left behind. (`diff-guard.mjs`
imports only node builtins, so the worktree needs no `node_modules`.)

**Three faults tonight in things I had just built, each found by proving it both ways rather than by
running it once.** That is the whole argument for his rule, and the argument for the extra half of it
he added at 20:30.

---

## 4. The guides

**The Admin guide builds, and nothing was dropped.** The 200pt floor found **eight** overflowing
screens where the old message showed six — two were only passing before because their captures had
been pulled below 200pt. Verified by me: admin **24 pages**, manager **16** (it was 11), both exit 0.
The builder's overflow message also understated by 18pt, reporting against 730 when the limit is 712,
which is why one page read "-7pt too long" while failing.

**The next role's guide is written**: the service provider's administrator, 11 screens. It is the only
remaining role with a writing job, and I checked that rather than relaying it — **property-owner is
0 write / 11 read**, tenant 2/12, utility 20/17. Eleven captures are named for somebody to take.

**And the Admin guide described two things the screen does not have.** Found by the Phase 7 read,
verified by me, fixed: it called the card "Net profit" and said a Profitable / Review needed badge
follows it (the card is "Net income" and the badge went at `659ae02`), and its "what you cannot do"
list said the invoice page *has* Delete buttons that the system refuses — when they had been removed.
**A guide that lies to a customer beats a gate that is merely unproved.**

---

## 5. Phase 7, split

`phase-7-split.md`. Almost nothing in it is both unbuilt and unblocked: four items are already built
and still listed, several wait on a ruling, and the demo story needs a database. The two things worth
the exercise were the guide contradictions above and this: **he has been waiting since 15 November for
a capture that was already taken**, and the line "the rest waits on your Usage & collections ruling"
was not true — nothing in 7.3–7.8 depended on it.

---

## 6. What has not changed

Minor units is next in the money lane, then deposits out of income with the Net profit rename
travelling with it, then the fourteen posting sites. **2,619 passed, 175 skipped, 0 failed** against a
declared floor; architecture 179; three tsc projects clean in the API and clean in the web; the static
gate PASS with its planted cases inside it.

**Five docs commits cannot be pushed.** GitHub refuses them with `GH007: Your push would publish a
private email address` — the account's email-privacy setting was turned on after the 19:00 push went
through. Everything is committed locally. Rewriting the commit author is his decision, not mine.
