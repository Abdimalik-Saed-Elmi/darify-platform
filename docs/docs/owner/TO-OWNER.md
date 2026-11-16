# To the owner — 17 November 2026, from the long run

Your four answers are taken, your queue is in `docs/owner/QUEUE.md` and kept true as it moved, and
the charge path is in its second landing attempt. The first one refused, and the reason was mine.

---

## The one sentence, if you read nothing else

**Your rule grew a sharper edge tonight, and it caught me with it.** At 19:00 I told you the golden
master's names-not-content hole was closed, with a seven-case proof. The proof was green all night.
**The check was not running at all.**

```
require.resolve(".../expected-differences")  ->  expected-differences.json
keys: note, files        typeof judgeExpectedDifferences: undefined
```

`from "./expected-differences"` resolved to the **JSON data file**, because Node tries `.json` before
ts-node's `.ts` — and ts-node is what the gate runs. So from 19:00 until half past midnight every
landing **crashed instead of judging the golden master.** It failed closed, so nothing wrong went
out. But the thing I reported built was not running, and the proof could not tell me, **because
vitest resolves `.ts` first and the gate never uses vitest.**

Your words were "a planted failure counts only when the runner actually runs it". The next turn of
that screw is: **the proof ran, in a resolver the gate never uses.** A proof is worth exactly what the
runner that matters says. Every proof I wrote after that one now drives the real thing through the
real runner, and the proof for this one, run with the fault put back, says FAIL and names the
TypeError **while vitest reports 7 passed, 0 failed.**

With the judge loading, the golden master passes and says so in its own words: *"4 differ, every one
recorded by name AND content."* The sha comparison ran for the first time since it was written. All
four are the UTC+3 `booksStartDate`, with every balance, debit and credit identical.

---

## 1. Your four answers, all taken

**The five `/branches` maintenance writes stay gated**, as you ruled and as built.

**`/financial`, on your cut line.** 62 routes, 35 writes; the cut divides them **9 core / 26 PM**, and
your three examples land exactly on the three core groups. **Under a day, so built on your word.** The
characterisation re-recorded and reviewed one answer at a time: 26 changed, exactly the 26, every one
a write, **and not one of the nine core writes moved** — an association-only company can still bank
its own cash.

Two judgements your examples did not reach, recorded in the router rather than left implicit: **owner
invoices** bill an owner and not a tenant, so your sentence does not cover them by its letter — they
are PM by its spirit and by the area register, and an association-only company has none to raise; and
**the WaafiPay routes** are not a group, each hanging off an invoice or a payment and gated with it.

**"Sadar" for a journal line stays, and the glossary has your new term** — Journal line → *Sadarka
gelinta*. 55 terms.

**The guides: nothing dropped, no capture below 200pt.** The floor found **eight** overflowing screens
where the old message showed six — two were only passing because their captures had been pulled below
200pt, so your ruling exposed them. Verified by me: admin **24 pages**, manager **16** (it was 11),
both exit 0.

---

## 2. The charge path: FAIL, then PASS, then PASS — and the FAIL was worth the night

**A typo could ask a client's phone for 12,060.** `extra_buildings: -6` — a plausible slip for 6 — was
accepted with a 201, and a company holding three buildings was charged for four over its allowance:
180 a month against a 100 plan. `-600` gave 12,060. I reproduced both before touching anything. It
had been harmless until the charge path landed, because the routes read the plan's mirror price and
ignored overrides. **Wiring overrides in is what turned a form defect into money.**

The tell was in the schema: `amount` and `percent` both carried a minimum. `buildings` did not.

**And the reviewer's own fix was not enough — a test I wrote for it went red.** It asked for the
allowance to be clamped at zero; with five included and a stored `-6` the allowance clamps to 0 and a
company holding three buildings is *still* charged for three. A negative grant is not a smaller
allowance, it is not a grant. Clamped per row, so one junk row cannot cancel a real one either.

**Two more.** The claim "what a company pays comes from the one calculation" was false whenever a
promo code was in the request: a second arithmetic set the figure, and the promo was then applied
*again* to the already-netted amount and stored as the row's discount — 25 charged, 12.50 off,
**reconciling to a gross of 37.50 that never existed.** You ruled at 17:50 that promo codes are off
until rebuilt as an Override; nobody had done it here. Both routes refuse one now and **say why**,
because a staff member who sends a code must not tell the client it applied.

And the renewal door production actually uses **had no test at all**. The whole protection was the
literal string `intent: "renew"`. Flip that one word and every renewing company is re-priced to
today's list — the finding that took three rounds — with all 25 cases still green.

Thirteen new cases. Proved both ways six times over.

---

## 3. Five more gates closed, and one of them was lying out loud

- **The frozen snapshots re-recorded themselves.** Not theoretical: I deleted one of the eight and
  ran the gate as a landing does — **8 passed, 0 failed, and the file written back.** The gate
  re-recorded its own baseline and reported success. `--update=false` does **not** close it; `CI=1`
  does. Only a measurement tells you that.
- **The characterisation passed having compared nothing** whenever one environment variable was set.
  Recording is not verifying: it fails on purpose now.
- **The Mongo floor is declared** — `MIN_PASSED=205`, measured from two clean runs. It is already
  live: tonight's landing printed *"205 passed … at least 205 expected."*
- **A coverage floor half the product could meet** (`mapped > unmapped` passes at 333 against 331),
  replaced with a real floor — and a **ceiling on the composition-root exemption**, because marking a
  file a composition root is how a file leaves every check at once, and there were 106 of them.
- **The web guard was exempt from itself.** It could rewrite the file that judges it, and
  `"guard": "true"` passed its own check. Both closed.

**And one fault I caused while closing them, written into the script rather than quietly corrected.**
Wiring the new judge proof in, I put it between the compare and `GM_OK=$?`, so `GM_OK` captured the
exit code of a `tail` — always zero — and for a few minutes **the golden master's verdict could not
fail.** That is precisely the fault of the seven wrappers I deleted an hour earlier, reintroduced by
me, while installing a proof meant to catch it.

---

## 4. The next role's guide is written, and eleven captures are waiting

The **service provider's administrator**, 11 screens. It is the only remaining role with a job that
writes, and I checked that rather than relaying it: **property-owner is 0 write and 11 read**, tenant
2 and 12, utility 20 and 17. The eleven captures someone must take are listed with what each must
show; the guide cannot be printed until they exist.

Writing it turned up **ten behaviours in that portal that are candidates for a fix rather than a
sentence.** The guide states them plainly, which is the honest thing for a guide to do and the wrong
place for them to be solved. **I verified the two that sounded worst, at the source:**

- **"Save & send" never sends — anywhere.** `BillAutoDeliver.tsx` delivers a bill only when the URL
  carries `?deliver=1`, and it is **the only file in the entire web app that mentions that flag.**
  Nothing sets it — not the edit form, which pushes to the bill page without it, and not the create
  flow. So the auto-deliver component is dead code and every "Save & send" in that portal saves and
  stops. A button that says it sends and does not is the same family as the Delete button you had me
  remove.
- **"Record payment" moves no money and records none.** `markUtilityBillPaid` writes exactly
  `{ status: PAID, paidAt: new Date() }`. No amount, no method, no account, no journal entry, no
  partial payment. A service provider presses it and the system has no idea what was paid.

The other eight are in the brief; among them a bulk save that fails part-way keeps the earlier rows
with no rollback, editing a metered bill recomputes it at *today's* rate rather than the bill's own,
and a paid bill can be edited and cancelled with no reason asked.

**And I verified a third, which is the worst of them: Outstanding over-counts arrears, and the error
grows with the arrears.** A bill's total already contains the unit's earlier unpaid debt
(`totalAmount = usageCost + previousBalance`), and Outstanding **sums those totals** — so the same
debt is counted once for every period it has gone unpaid. One unit at 100 a month, nothing paid:

| unpaid periods | owed | reported |
|---|---|---|
| 2 | 200 | 300 |
| 3 | 300 | **600** |
| 12 | 1,200 | **7,800** |

It is triangular, not a fixed factor: `u·n(n+1)/2` where the debt is `n·u`. **A provider with a year
of arrears on one unit is shown six and a half times what it is owed**, and the same sum feeds the
dashboard, the Bills list and the Units screen, so all three agree with each other and all three are
wrong together — nothing on screen contradicts it.

I have changed nothing. It is a money figure, so it waits for the lane and a reviewer, and **it needs
one of two decisions from you first**: whether "latest unpaid bill per unit" is the right figure
(nothing currently stops two bills for one unit and period, so "latest" has to be defined), or
whether a bill should stop being a running statement at all — which changes what every tenant is
shown. The arithmetic and both options are in `docs/briefs/b23/outstanding-double-counts.md`.

---

## 5. Phase 7, and two things in it that were not true

Almost nothing in Phase 7 is both unbuilt and unblocked: four items are already built and still
listed, several wait on a ruling from you, and the demo story needs a database. Two findings were
worth the exercise on their own:

- **The Admin guide described two things the screen does not have** — it called the card "Net profit"
  with a Profitable / Review needed badge (the card is "Net income" and the badge is gone), and its
  "what you cannot do" list said the invoice page *has* Delete buttons the system refuses, when they
  had been removed. Both fixed. **A guide that lies to a customer beats a gate that is merely
  unproved.**
- **You have been waiting since 15 November for a capture that was already taken** —
  `docs/demo/dayax/run11-hamar-usage/05-usage-and-collections.png`, committed that evening. And the
  line I have repeated since, "the rest waits on your Usage & collections ruling", was not true:
  nothing in 7.3 to 7.8 depended on it.

---

## 6. One thing I cannot do, and it needs you

**Six docs commits cannot be pushed.** GitHub refuses them:

```
remote: error: GH007: Your push would publish a private email address.
```

The account's email-privacy setting was turned on after the 19:00 push went through. Everything is
committed locally and nothing is lost. The two ways out are yours: turn the protection off at
`github.com/settings/emails`, or tell me to switch the commit email to the
`@users.noreply.github.com` form. **I have not rewritten the author on your commits without being
asked.**

---

## 7. Where things stand

| | |
|---|---|
| Charge path | three verdicts — FAIL, PASS, PASS. **Landing now**, second attempt |
| Minor units in platform billing | next |
| Deposits out of income, with the rename | after that |
| The fourteen posting sites | measured at 15h; the seed is checked first |
| The nine unproved gates | **5 closed**, 4 left (rows 2, 4, 5, 17) |
| The guides | admin and manager build; the utility guide waits on captures |

**2,619 passed, 175 skipped, none failing** against a declared floor; architecture 179; tsc clean in
both repos.

---

### What I need from you

1. **The push**, above. Nothing else is blocked by it, but nothing reaches you until it is resolved.
2. **Two masked crashes.** `POST /tenants` and `POST /financial/invoices/auto-generate` both answered
   **500** before tonight and now answer 403, so the write gate **hides them**. Fix them next, or do
   they wait behind the money queue?
3. **Nothing in either repository runs the web diff guard.** Its exit code is consumed by nobody.
   Wiring it in is a decision about what gates the web, and the guard legitimately fails whenever the
   guard itself is improved — so it needs your line, not my guess.
4. **Thirteen glossary terms are in `glossary.md` with no bullet on the Admin guide's page**, "Journal
   line" among them. The guide's bullets carry a fuller gloss than the glossary's bare translation, so
   adding them means **writing** Somali rather than copying it — and I have already said my Somali
   needs a native proof-read. Your editorial call.
5. **The service provider's role name is mine**: *Maamulaha Adeegga*, patterned on *Maamulaha
   Dhismaha*. It is on the cover and in every footer of the new guide.
