# What I would do differently — the night of 16–17 November 2026

> "**And if a five-hour run ends with the queue empty**: the standing backlog rule holds. Go back over
> the night's work with fresh eyes and write what you would do differently. That has been worth more
> than most of the features."

Three landings, four owner notes, all nine unproved gates closed. This is the part of that he says is
worth more, so it is written as specifically as I can make it: not "be more careful", but the rules I
would actually follow and the places tonight they would have changed.

---

## 1. I reported two crashes to him that did not exist

I read `500` for `POST /tenants` and `POST /financial/invoices/auto-generate` in a characterisation
fixture and wrote in `TO-OWNER.md` that the write gate had **"hidden two crashes."** He ruled on that,
ahead of his own queue. **Neither was a crash in the product.** One was FakePrisma missing
`$runCommandRaw`; the other was a test seed writing an invoice without two fields the schema declares
required — a row real Mongo would refuse.

The failure was not the misreading. It was that **I had the technique to check and did not use it
before writing to him.** Twenty minutes later I captured both stacks by handing the probe a real
logger instead of a silenced one — something I could have done before the claim, not after the
ruling.

**The rule: a status code in a test fixture is not a claim about the product.** It is a claim about the
harness until something outside the harness reproduces it. Anything I put in front of him as a defect
gets reproduced first, and if it cannot be, it goes to him as *"the fixture says X and I could not
reproduce it"* — which is a different and much weaker sentence than the one I wrote.

A smaller instance of the same thing: I wrote "the auto-generate 500 is the same cause" after a probe
that answered 201, and only caught it because I reran with the fault reintroduced. **My thin probe did
not reproduce the original conditions, and I had started drafting the conclusion anyway.**

## 2. Three faults in things I had just built, and all three were wiring, not logic

- **The golden-master judge.** Reported closed at 19:00 with a seven-case proof. It had been crashing
  under ts-node ever since, because `./expected-differences` resolves to the `.json` before ts-node's
  `.ts`. The proof was green the whole time, in vitest, which the gate never uses.
- **`GM_OK=$?`.** Wiring the new judge proof into the mongo gate, I put it between the compare and its
  exit-code capture, so the verdict captured a `tail` — **the exact fault of the seven wrappers I had
  deleted an hour earlier**, reintroduced by me while installing a proof meant to catch it.
- **`prove-diff-guard.sh`.** It wrote `"guard": "true"` into the live web worktree for a couple of
  seconds, and it runs inside a forty-minute gate. I committed to that repo four times during one such
  run. A commit inside that window would have recorded the neutered guard — a proof written to stop
  the guard being switched off, switching it off.

The pattern is one thing: **I verified the thing and not the connection.** Each time the logic was
right and what joined it to the system was wrong.

**The rule: after wiring anything into a gate, break it on purpose and watch the gate fail.** Not the
unit, the gate. Tonight that would have cost three minutes each and caught all three. It is the same
rule as his, one level out: a planted failure counts when the runner the gate uses runs it — and that
runner includes the shell.

## 3. I wrote the blind spelling the audit had warned me about — twice

`prove-diff-guard.sh` case 3 was a grep over `diff-guard.mjs` for the sentence the refusal prints. I
planted the removal of the refusal and **the case stayed green**, because the sentence was still in the
file. That is row 24 of my own audit, in a proof written to close row 27.

Then again: the register's alias pattern. Widened to any receiver, it reported
`waafi-invoice-payment.service.ts:1080` — and **for a minute I believed I had found an unguarded money
writer in the WaafiPay payment path.** `tx` there is a transaction *record*; `tx.invoice` is its
relation. What stopped me writing it down was reading line 1080 first.

**The rule: a proof that greps source text proves the text is present, never that the check runs.** If
I cannot drive the thing, I say the case is a text pin and name what it cannot see. And a check that
cries wolf gets narrowed before it gets shipped, because a noisy check is how a real violation gets
waved through.

## 4. The estimate he bought rested on a classification I had invented

The 22-hour Property Management cut was costed against a prefix list I wrote by hand. It called
**eight mounts** Property Management's that the area register does not — `/buildings`, `/units`,
`/unit-types`, `/facilities`, `/ownerships` are core models. Gating them would have taken five screens
from an association-only company: the exact harm the review exists to prevent, inside the change meant
to prevent it.

**He caught this, not me** — by refusing to let the 126-answer review be done as one diff.

**The rule: an estimate that rests on a classification says which classification, and prefers one the
system already owns.** The area register is ADR-backed and was sitting there the whole time. I had
grepped instead, and a grep had already undercounted the same routes by 37% earlier that evening.

## 5. I paid the same tooling cost six times

The shell heredoc mangles backslashes. It broke a Python patch, a TypeScript template literal, a
regex, a test file and two more patches — six times — and I only moved to writing Python to a file
*permanently* after the fourth or fifth. Each failure cost a round trip and one of them produced a
test file that silently collected zero tests.

**The rule: the second time a tool fails the same way, stop using it for that job.** Not the fifth.

## 6. What worked, so it is not lost

- **Measure, then build if it is small, stop if it is not.** It stopped the PM cut at 22 hours, the
  month close at 47, controls 2 and 3 at 79, and Record payment at 17 — and every one of those numbers
  he used.
- **Prove both ways, every time.** Eleven breaks tonight, and every one reddened exactly the cases it
  should. Twice it showed my own fix was insufficient — the allowance clamp that still charged for
  three buildings, and the grep that stayed green.
- **Verify every agent claim before relaying it.** Three of four agent reports had a claim I had to
  correct or sharpen: the register's control-1 gap turned out to be a specification error, the `9
  mutating routes` was 20, and the guide findings were two shades worse than reported once checked at
  the source.
- **Lead with the correction.** Putting "I was wrong: the gate hid no crashes" at the top of a note
  whose body was otherwise a good night's work is the thing I would do again without hesitating.

---

## The four rules, in one place

1. A status code in a fixture is a claim about the harness until something outside it reproduces the
   defect.
2. After wiring anything into a gate, break it on purpose and watch **the gate** fail.
3. A proof that greps source text proves the text is there. Drive the thing, or say which it is.
4. An estimate that rests on a classification names the classification, and prefers one the system
   already owns.

And the one he wrote, which earned its place three times tonight: **a planted failure counts when the
runner the gate actually uses runs it, and nowhere else.**
