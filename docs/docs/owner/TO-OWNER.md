# To the owner — 17 November 2026, late

## 1. The scheduled run: granted, designed, and it will not start

**You authorised it; I could not switch it on.** The create call was refused:

```
HTTP 403  repo_access_denied
"You don't have access to a repository this scheduled task uses."
```

A scheduled run checks the repository out **in Anthropic's cloud**, and the repositories are private.
**That grant is yours to make** — authorise the Claude Code cloud environment for `sukaan-docs` (the
routines page, or the GitHub app's repository access). The routine body is settled; nothing else waits
on it.

**And one thing it must say about itself before you trust it.** The cloud mechanism **cannot reach the
local worktrees, the local mongod, or `land.sh`** — that script lives outside git on this machine. So a
wake-up **cannot land code**. Its honest scope is: record your note, measure, keep `QUEUE.md` true, and
report. Code that must pass the gate waits for a session here.

That is still the thing you named first — *"make the first thing it does every time be reading
`FROM-OWNER.md`"* — and it would happen hourly whether or not anyone is watching. **Hourly** because
your own constraint decides it: a gate takes forty minutes, so an hourly tick either finds the lane free
or costs one read of two files.

The five limits are written out in `docs/owner/SCHEDULED-RUN.md`, in the repository rather than hidden
in a cron entry, so they can be read and changed.

## 2. The number: **five**

> "Measure what a company with no Books Start Date can post today."

**It can post everything** — nothing refuses it. So the number that matters is what can never be
recovered, and `CATCH_UP_KINDS` decides that. **Five paths have no kind:**

a security deposit refunded · a deposit settlement at move-out · the kept part of a partial refund · an
advance recovered from pay · an advance cancelled.

**Two of them are cash leaving a bank account.**

**Your instinct holds, and the measurement narrows the work.** Twelve of the seventeen kinds already
exist and work, so the rule would force **five** paths to declare a kind or refuse — a day, not a
project. Then the default flip you ruled has nothing left to catch.

**One caution.** A company with no Books Start Date is not an error state — it is every company in its
first week. A refusal there meets a real person on day one, so the message has to say what to do, and
*"Take the lines back to draft first"* is the example of how that goes wrong. Full working in
`docs/briefs/b23/no-books-start-date.md`.

## 3. Taken tonight: the default that deactivated a company

**Landed `e164d33`, every gate green.** The line was

```ts
isActive: req.body.isActive === "true" || req.body.isActive === true,
```

— `false` for an **absent** field, and `isActive` is one of the written keys. **Changing a company's
name switched it off**, which cuts its tenant off from every record while the records stay. Absent now
means absent; an explicit `false`, and the string the form sends, both still work.

Four cases, proved both ways — and with the old line restored, only the two *absent-field* cases redden
while the two explicit ones stay green, which is the right shape: the bug was only ever about absence.

## 4. ESLint: ratcheted, not walled

**`629` findings across 240 files are the floor**, and the gate now fails on anything new.

It judges **per file per rule**, because a total would let a new violation hide behind a fix elsewhere —
the same trick as a gate that greps a summary line. A file absent from the baseline must stay clean. A
count that goes **down** is the ratchet turning, reported but not a failure, and `--tighten` lowers the
floor only when asked: **a gate that rewrites its own standard whenever it runs is the wrapper that
cannot fail, in a new costume.**

Wired in three places so a step cannot be added in one and forgotten in another — and **the proof picked
it up on its own**: `prove-static-decision.sh` went from 16 cases to 17, because it generates a case per
step.

**Proved in the runner the gate uses**, which is the only version that counts: with a violation planted,
the real static gate answered

```
static gate verdict: FAIL (… web diff guard 0, web lint ratchet 1)
```

Declared as a guard change in the same commit, under your split.

## 5. Two corrections of my own, from tonight

**My refusal named a way out that does not exist.** The 409 for deleting a processed payroll run said
*"Take the lines back to draft first"* — and **nothing in the system puts a processed line back to
draft.** The comment directly above it promised not to name a route that does not exist, and the next
branch named one. **And my test pinned the lie**: `toMatch(/back to draft/)` with the note *"it must say
what to do instead"*, so anyone correcting the message would have been failed by the suite.

**And a message in the new ratchet said "a new file"** when it cannot tell new from previously-clean. It
now says what it knows.

## Still yours

**The prices.** And whether the five paths become a rule — you asked for the number first, and it is
five.
