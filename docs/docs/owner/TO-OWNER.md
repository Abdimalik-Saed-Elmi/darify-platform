# To the owner — 16 November 2026, after the 18:45 note

Your seven rulings, in your order. Two were built, four measured, one stopped at
your own line. **Nothing landed**: the charge path's sixth verdict is still out, and
it governs.

---

## The one sentence, if you read nothing else

**Your new rule caught three gates in its first hour, and all three were mine.** The
worst of them meant that for every landing today, the two trial balances, the books
health check and the WaafiPay allocation **could have changed in any way at all and
the gate would have said "as expected" and passed**. It recorded the names of the
four known differences and never what they were.

And then the rule caught the fix: I wrote the proof for it, and **the proof ran
nowhere**, because vitest only ever looked in `src/`. A proof that a gate can fail is
worth nothing if nobody runs it.

That is three holes in one day and a fourth inside the patch, all in code I wrote.
The rule is earning its keep faster than anything else you have asked for.

---

## 1. Property Management — the landmine is defused; the third cut is 22 hours, so I stopped

**The backfill is built, tested and dry by default.** Every company gets the `pm`
entitlement row it has always deserved in fact and never had in the store. The test
that matters is the one you did not ask for: a `pm` row somebody **suspended on
purpose** is left exactly alone. A backfill that tidies up other people's decisions
is worse than no backfill.

**It has not touched data.** The gate's database was down and seeding it is most of a
gate cycle, so it runs dry inside the next gate run and **you see the counts before
anything is written** — the rule you set for the plan-version backfill.

**The third cut: 126 PM write routes** (82 reads, of 528 admin routes in all). My
first count said 92; that was a grep, and a grep cannot see a sub-router or a plural
mount — a 37% undercount. It is now counted by walking the real router, and pinned by
a test.

**About 22 hours, range 18–26. Above your 16-hour line, so I did not build it.**

The gating itself is cheap — it goes on about 17 mount points, not on 126 routes.
**Seven of the 22 hours are re-recording the route characterisation and reviewing 126
changed answers one by one**, and that is the part I would not cut, because that test
drives every admin route for a company with no entitlement rows, which is exactly the
world the backfill changes. If you want it under 16, that review as one diff instead
of route by route saves about four hours and is the only honest saving in it.

**Two things need a line from you:**

- **`/branches`, 16 writes, and I will not classify it for you.** In this system a
  "branch" groups buildings — the web's own building picker queries `["branches"]` —
  so it is either PM or it is company structure an association-only company still
  needs.
- **The one report you asked me to name**: `/reports` is 23 routes and all of them
  read. Under "off means gone" they already drop out of the navigation, so **there is
  no report that needs a ruling.** The question answers itself.

And your instruction to the business is recorded: **until PM can be switched off, we
do not sell an association-only company.**

---

## 2. Association and company money — the door stayed shut, and the specification is wrong about control 1

**Control 2: 51 hours. Control 3: 28.** Estimated, not counted. Control 3 cannot
start until the record exists.

**The approval record has to be built from nothing**, and this is why control 2 was
never built: *an append-only authority to pay one named payee, up to a ceiling, over
stated dates — a fee line, a reimbursement or a resolution — recorded by one person,
confirmed by a different one, naming the committee member who signed, and drawn down
by every outflow.* No shape we have fits. **Without it, control 2 has nothing to match
a payment against.**

**Now the part I checked myself, because it contradicts your specification.** §3.8.1
says control 1 — one writer, enforced by the architecture test — is **built**. What is
actually enforced is one writer for the association's **roles and quotas**, and a
money-writer register covering **eight models that are all Property Management's**.
**No association money model is in it.**

A new writer of association money — a levy payment, a fund movement, the
association's own cash — **would be caught by nothing today.**

So of the four controls over other people's money: **control 1 is not what the
specification claims, 2 and 3 are unbuilt, and only the reconciliation stands** — and
a reconciliation is detective. It tells you afterwards.

I have changed nothing there. The door is shut and this is a ruling, not a task.

---

## 3. Your new rule: the audit, and the three worst closed tonight

**27 gates. 11 had a planted failure. 15 had none. 13 could pass wrongly whatever the
code looked like.** Every planted failure we owned was in the architecture suite —
no gate script, no characterisation guard, no golden-master compare and no web guard
had one.

Three are now closed, each proved **both ways** (break the check, exactly the right
test goes red; restore it, green):

1. **The golden master** recorded difference *names*, not difference *content*. Now
   each carries the candidate's sha256, and "differs differently" is a FAIL. The
   hashes were confirmed byte-identical across two separate runs before being
   recorded, so they are an expectation and not a moving target.
2. **An all-skipped run read as a PASS**, because `numTotalTests` counts skipped
   tests and nothing ever checked how many *passed*. Lose the database URLs and 205
   tests skip quietly. Now zero passing is a FAIL, the skipped count is always
   printed, and a gate can declare how many tests it expects to see.
3. **The landing pushed `HEAD` and reported the commit it had gated** — two different
   things during a forty-minute run with agents working in the same worktree. It now
   pushes the gated commit by name and refuses if the tree moved underneath.

**Still missing a proof**, and I am telling you rather than quietly fixing: the live
database suites (same skip hole), a snapshot guard that rewrites a missing snapshot
and passes, the route characterisation with one environment variable set, and the old
`run-gates.sh` wrappers, which **always exit 0**.

---

## 4. Deposits — the badge is off, and one warning about the rename

Verified at the source first, because the finding came from an agent that had run
nothing: the API's `rentCollectedMTD` is **everything collected**, and it publishes
the deposit portion beside it as one of its own parts. So the dashboard counted a
security deposit as income and printed **"Profitable"** off the result.

**The badge is gone.** The card now says what the figure is made of: *"everything
collected, less expenses — not profit"*, so nobody reads it as profit meanwhile. The
arithmetic is the next money change after the charge path, with a reviewer who did
not write it.

**One warning, and I want your word before I do it.** You ruled the system says **Net
profit** everywhere. **I have not renamed this card**, because calling it Net profit
while it still carries a deposit swaps one wrong claim for another. The rename goes
with the arithmetic. Everywhere else, the term is changed.

---

## 5. The three small ones

- **The "Delete permanently" button is gone** — all **three** doors to it, which is
  two more than anybody knew about: two buttons on the invoice screen and a row
  action in the list, each behind a dialog that asked a person to **type the invoice
  number** to confirm something the API refuses every single time. The refusal stays.
  Cancelling is untouched and asks why.
- **Month close: 47 hours** for the smallest honest version, 43–52, and the specification
  already describes it (§3.8.5, §3.9.4, P1-M5) so that is what was measured rather
  than something invented. The smallest useful cut is 30; **35 is the one I would
  buy**, because it keeps the stored trial balance and its proof. It is a second
  boundary on the Books Start Date lock you already have. **About twelve posting paths
  lack that front-door check** — that is why the number is soft, and it is also a
  finding in its own right. It excludes P1-M5's immutable owner statements.
- **The open redirect and the dev-server types** are both landed and done.

---

## 6. The 26 terms

All 26 are in the glossary in your words (29 → 54 terms). Your correction to yourself
is applied as a supersession with your reason, not as an addition. Against the guides:
6 were already right, 14 changed, 6 had no Somali at all.

**Two for you:**

- **"Sadar" for a journal entry is still in nine lines** of the manager guide. I left
  it for your ruling rather than choosing.
- The Admin guide's glossary page is now too long for the page builder by about a
  tenth of a page. A layout job; no decision needed.

---

## 7. Where the money work stands

| | |
|---|---|
| Charge path | committed at `76865e1`, **sixth verdict outstanding, not landed** |
| Minor units in platform billing | next, behind it |
| Deposits out of income | after that |

One money change at a time, reviewed by someone who did not write it. Nothing has
landed on my own verdict.

Everything else ran wide: three agents in parallel on work that touches no money
path, and **every claim of theirs in this note I verified myself before writing it
down** — including the one that turned out to be a correction to your specification
rather than to their measurement.

**2,587 tests passing, 175 skipped, none failing**, read from the JSON reporter
against a declared floor rather than from anything a person has to look at.

---

### What I need from you

1. **`/branches`** — PM, or company structure? 16 writes turn on it.
2. **The third cut at 22 hours** — buy it, cut it to 18 the one way I named, or
   leave PM un-gated for now.
3. **The rename to Net profit** — hold it until deposits leave income, as I have, or
   do it now.
4. **"Sadar"** for a journal entry — keep or replace.
5. **Control 1** — the specification says it is built and it is not. Your call on
   whether that is a specification correction or a piece of work.
