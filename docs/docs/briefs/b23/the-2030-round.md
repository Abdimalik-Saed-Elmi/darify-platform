# The 20:30 round — the gate he bought, and the eight mounts the estimate got wrong

His rulings are recorded word for word in `docs/questions/b23/RULINGS-2026-11-16-2030.md`. This is
what was done with them.

**Who built what.** Everything below was built and verified by me (Opus 5). Four agents were started
on the measurements and **all four died on the same rate limit without writing a line**, so every
number here is counted by me rather than relayed. One of them had got as far as a two-column glossary
in `template.html`; I verified that change myself rather than trust or discard it, and the result is
in §6.

---

## 1. The Property Management write gate: layer 1, 20 mounts, and a correction to the estimate

He bought the 22 hours and moved his own line to do it, then refused the saving:

> "A line I invented does not get to beat a measurement." … "Reviewing 126 changed answers as one
> diff instead of one by one is exactly where an accidentally gated core route hides."

### The gate asks ONE layer, and the other three would have been an outage

`requireModule`, the mechanism I had told him already existed for assoc and sales, asks four layers.
For `pm`, three of them are unset everywhere in the system:

| layer | question | what it would do to pm today |
|---|---|---|
| 0 | is the module named in `ENABLED_MODULES`? | **no deployment names `pm`** → every PM write refused, everywhere |
| 1 | does this Company hold the entitlement? | the right question, and the one the backfill made answerable |
| 2 | has the Company admin let this user in? | **no user holds a `pm` grant** → every PM write refused, for everyone |
| 3 | does the role allow it? | already asked by the routes; asking twice can only narrow |

Putting pm behind layers 0 and 2 would have taken Property Management from every company on the
first request after the deploy — **the same landmine the backfill was bought to defuse four hours
earlier.** Shipping the fix and the landmine together on one night would have been a poor joke. So
the gate asks layer 1 alone, and only on writes; reads pass without even a store read.

### Eight mounts the 22-hour estimate called Property Management's are not

This is the seven hours he refused to let me cut, and it paid for itself in the first hour. I checked
my hand-written prefix list against `src/architecture/area-register.ts` — the architecture's own
ADR-backed record of which area owns which model — and it disagreed in eight places:

| mount | the register says |
|---|---|
| `/buildings` | `Building` is **core** |
| `/units` | `Unit` is **core** |
| `/unit-types` | `UnitType` is **core** |
| `/facilities` | `Facility` is **core** |
| `/ownerships` | `Ownership` is **core** |
| `/owners` | writes `User`, which is **platform's** |
| `/utility-companies` | the **utility** area |
| `/bulk-utility-bills` | the **utility** area |

His own ruling 1 of that evening is the reasoning, applied wider than the mount he was asked about:
*"a branch groups buildings, and buildings belong to all three businesses… if a module cannot be used
without it, it is not that module's."* An association-only company has buildings, units, unit types,
facilities and ownerships. **Gating their writes would have taken five screens from a company that
paid for them** — precisely the harm he said the review exists to catch.

`/financial` is **not** gated and is the one piece of this cut still open: its 35 writes mix pm's
`Invoice`, `FinancialPayment` and `UtilityCharge` with books' `Account`, `BankDeposit` and
`PaymentMethod`, so a mount-level gate would stop an association-only company recording its own bank
deposit. It needs the gate at route level inside that router.

### The walker was lying, and had been since it was written

The first router-walk reported the gate on **446 routes** when express applies it to 78.
`listRoutes` pushed every non-router middleware onto one flat list and inherited it into every later
route, **ignoring the path it was mounted at**. Express was never confused — it matches each layer's
regexp. The tooling was, and it had been blind to this since the day it was written: no middleware
had ever been mounted at a *path* on that router before, because assoc and sales apply theirs inside
their own route files.

A test that over-reports a gate is worse than no test. It would have shown fourteen phantom
violations tonight and could bury a real one in that noise on another night. Fixed, and the gate is
now a factory so each mount's instance carries its own path — the walk asks whether the route it is
looking at is actually under the mount whose gate it found, which is the difference between proving a
gate is mounted and proving it applies.

### The characterisation, one answer at a time

448 routes swept. **49 answers changed.** Reviewed individually:

- every one of the 49 is a **write**; not a single GET, HEAD or OPTIONS answer moved by a byte;
- every one now answers **403 `MODULE_DISABLED` at layer 1**, and nothing else;
- no route was added or removed, so nothing became unreachable;
- **three of the 49 were succeeding (200)** for a company with no entitlement rows at all —
  `DELETE /leases/:leaseId`, `PATCH /leases/:leaseId/unarchive`, `PUT /units/:unitId/fee-settings`.
  Those are the only places the gate changes an outcome rather than swapping one error for another.

Forty-nine, not 126: the 126 was a count over the prefix list that called core mounts PM.

**A finding that is not about the gate.** `POST /tenants` answered **500** before tonight and now
answers 403 — so the gate **hides a crash** rather than fixing it. A gate that conceals a crash is
how a crash stops being noticed.

### Two of his rulings collide on five routes

Ruling 1 of 20:30 says `/branches` is company structure, "leave all 16 writes ungated". His ruling of
18:45 says maintenance is Property Management, "because a maintenance request lives on a unit that is
let to a tenant". Five `/branches/:branchId/maintenance-requests` routes are both, and the 16 was
counted off my own prefix census, which lumped them in with the branch.

I gated the 5 and left the 11, because maintenance data is PM's data whichever path reaches it and a
second open door to it is the hole the gate exists to close. It is one line for him to reverse.

### Proved before it was believed

Twelve planted cases on the pure decision plus the router walk, and **three separate breaks each
reddening exactly the right tests**. It is proved in both directions: an ungated PM write fails, and
so does a **gated core route** — his ruling 1 as an assertion rather than a sentence.

`setEntitlement` accepts `pm` now. It has to: an association-only company is one whose `pm`
entitlement is `suspended`, only that function can write it, and a gate that can never be switched
off can never fire. **ADR-027 is amended by his ruling, not worked around.**

---

## 2. Control 1 over the association's money existed in the specification and nowhere else

> "This is the find of the night and it is worth more than the two estimates… Measure it, and if it
> is under a day, build it on my word."

**Measured: four models, four create sites in production code, two files.** Well under a day. Built.

Two halves, because listing a site makes it visible and does not make it refused:

1. **The register widens.** `levy`, `levyAllocation`, `levyPayment`, `levyRun` join the eight, and
   its scope is no longer "money against a Unit" but **money recorded against somebody whose money we
   hold**. The exclusions written for the narrower scope were re-read against the wider one — the
   books' journal rows and the cash accounts still stay out, and the *reason* given for the cash
   accounts ("not per-Unit") is now the wrong reason even though the conclusion holds. All four
   association sites are listed with a basis that says what does **not** stand over them.
2. **`ASSOC_MONEY_WRITERS` is control 1 itself.** A create of an association money model outside
   `levy-run.service.ts` and `levy-payments.service.ts` fails the build, by name, saying *"this is
   other people's money"*.

Five planted failures, proved both ways: removing control 1 reddens exactly the two tests that *are*
control 1; dropping the four models back out of the register reddens eleven, so they cannot leave
quietly either.

**The register also caught me.** My first basis named `assertBooksOpenFor` — a real guard it had never
been told about — and it refused the entry rather than believing it. That is the check working on its
own author, which is the only test of a check that matters.

§3.8.1 is corrected, and the false claim is **recorded rather than quietly replaced** (new §3.8.1.1),
because the fault was not the missing control: it was a specification that said a control existed, so
nobody went looking for eleven days. The approval record's shape is preserved in
`docs/plans/ASSOCIATION-MONEY-CONTROLS.md`, in enough detail that control 2 can be built from it
rather than invented in the week a client is waiting. Controls 2 (51h) and 3 (28h) stay deferred.

---

## 3. The gate audit, finished: 16 proved, 1 partly, 9 unproved, 7 deleted

Full table in `gate-audit-finished.md`. The first audit found 11 proved of 27; it is now **16 of 26**.

**Seven scripts deleted**, each of which ran two real gates and then finished with an `echo`, so its
exit code was the echo's. Measured, not reasoned about:

```
$ printf '#!/usr/bin/env bash\nbash -c "exit 7"\necho "=== GATES DONE"\n' > shape.sh
$ bash shape.sh; echo $?
=== GATES DONE
0
```

**Nothing called any of them** — no npm script, no CI, no other script, in either repository. They
were run by hand, and a person reading `=== PHASE 6 GATES DONE` after forty minutes had no way to
know whether the gates inside had passed. Replaced by one `gates.sh` that names the gate that said no
and exits non-zero; nine planted cases, proved both ways.

### The suite verdict could not see an unhandled error

Found while verifying something else. The real suite ended with `Errors 1 error`, exited 1, and its
JSON reporter said `success: true, numFailedTests: 0`. Vitest's own warning for this is *"this might
cause false positive tests."* **The JSON publishes no error count at all** — its only keys are the
test and suite tallies — so no amount of careful JSON reading can see it.

`vitest-verdict.sh` had documented the symptom since 15 November and drawn the wrong conclusion: it
ignored the exit code entirely, to avoid one known-benign kind of non-zero exit, and so threw away
the only signal that can see a real one. Condition 7 now reads the exit code, names the benign kind
**by measurement**, and fails on anything else. The gate says what it is excusing, out loud, instead
of hiding it.

This reads the log, which that file otherwise refuses to do — but only ever to **excuse** a failure,
never to grant a pass, and his rule is about the passing direction.

### And the proofs themselves were unreachable

Three `prove-*.sh` scripts were written between 19:00 and 22:30 and **nothing called any of them.**
Proofs that existed, were correct, and that no gate ran: the same shape as the hole his rule was
written for, one level further out. They now run inside the static gate and their failure fails it,
and a missing proof file fails too, so one cannot be deleted quietly.

**Thirty-four planted cases now run on every landing** and ran on none of them before tonight.

---

## 4. Deposits — nothing to do, which was the point

He upheld the hold:

> "Hold it. Calling that card Net profit while it still carries a deposit swaps one wrong claim for
> another, and the second would be harder to spot because the word would look correct."

The card still reads *"everything collected, less expenses — not profit"*. The rename travels with
the arithmetic, which is third in the money queue.

---

## 5. "Sadar" — seven changed, two put back to him

Eighteen occurrences in the guides, not seventeen. Judged one at a time:

- **seven are a journal entry** and are changed to **Gelin buug-xisaabeed** (admin lines 78, 82, 87,
  102, 106, 169, 172);
- **nine are a row on a screen, a line of an invoice, or a line of the source file** — "sadar" is the
  right word for every one of them, and changing them would have been the same error in reverse;
- **two are a journal LINE** (admin 116, 118): one debit or credit inside an entry, in an account's
  history, with a running balance after each. "Sadar" is correct for a line, the glossary has no term
  for a journal line, and his reasoning — *"one recorded movement of money"* — is about the entry, not
  the line inside it. **Left as they are and put to him.**

Seven plus those two is nine, which is probably the nine he counted. They are not changed on that
arithmetic.

**One caveat I will not hide:** I made the seven edits using the glossary's own term with standard
definite forms, and used `gelinnada` where the original was plural. A native reader should check those
seven sentences. That is a request for a proof-read, not a reason to have skipped the ruling.

---

## 6. The glossary page, and six pages he does not know about

**The glossary fits, with all 54 terms, and it is verified rather than asserted.** The builder
paginates with a real browser and fails on overflow, so it can be measured both ways:

| | glossary page |
|---|---|
| one column | **`glossary (115pt too long)` — the build fails** |
| two columns | **absent from the overflow list — it fits** |

The 115pt matches the figure reported earlier, from a different method. The fix is two columns with
`break-inside: avoid`, so no term is split across them.

**And the thing that measurement turned up.** The Admin guide **has never passed its own builder**.
Six of its ten screen pages overflow, after the capture has already been shrunk from 240pt to 140pt
to try to fit:

| page | over |
|---|---|
| Create Invoice | **185pt** |
| System Start | 69pt |
| Dashboard | 66pt |
| Balances brought forward | 37pt |
| Add user | 17pt |
| Chart of Accounts | 11pt |

Its `content.md` was created tonight and has never been built. The Manager guide builds and prints
(11 pages). Shortening six pages of published Somali prose is an editorial decision about what to
drop, so it is his, not mine.

**A smaller fault in the builder, found on the way:** its overflow message understates by 18pt. The
limit is `712pt` and the message prints `bottom/PT - 730`, which is why one page is reported as
"-7pt too long" — a negative number, while failing. Every figure above is the message's; add 18pt for
the real overflow.

---

## 6b. The Books Start Date lock — measured, and the writer does not hold it

Ruling 6's second half. **The one journal writer does not check the lock**: `writeEntry` asserts the
fund balance and the Book match and nothing else, so every missing front-door check is a real hole
rather than a worse error message. That settled the severity of the whole measurement, and it was one
file to read.

**13 files, 26 posting sites with no check of their own. Seven are real holes (14 sites)**; one file
is covered by its only caller; five — 8 sites — are **exempt by design**, being the paths that set or
move the start date and post the opening entry at it.

The three worst are reached straight from a controller and each lets a person name the date: payroll
(4 sites), the **manual journal** (2), owner money (2). And one shape worth more than the list: for
shop, stock and the supplier re-post the *service* checks and the **adapter beside it does not** —
a guarded front door and an unguarded side door, in postings, which the money-writer register does
not cover.

**The five exemptions are nowhere in writing** — I inferred them from file names. Each needs a
comment, or whoever closes the others will add a check that breaks the opening balances.

**15 hours, and not built tonight**: all 14 sites accept a back-dated posting today and would start
refusing it. That is a behaviour change on a money path, so by his own standing rule it goes in the
money queue with a reviewer, and the demo seed is checked first in case the fix makes it unloadable.
Full measurement in `books-start-date-front-door-holes.md`.

---

## 7. What has not changed

The charge path is committed at `76865e1` and **has not landed.** Its sixth ledger verdict is
outstanding and nothing goes to `phase-0/boundaries` until it arrives. Then minor units, then
deposits out of income, then the rename with it — each reviewed by someone who did not write it.

Built on top tonight: the write gate (`71527a2`) and control 1 (`b7c76d6`). **2,606 passed, 175
skipped, 0 failed** against a declared floor; architecture 179 passed; three tsc projects clean;
static gate PASS with all 34 planted cases inside it.
