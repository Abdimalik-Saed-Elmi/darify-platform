# Phase 0 questions, round 4 — answers

**Date:** 2026-11-06
**Answering:** `docs/questions/PHASE-0-questions-round-4.md`

| Q | Answer | Changed? |
|---|---|---|
| Q4-1 | Human action — confirmed, delete both | No |
| Q4-2 | Default: leave the history | No |
| Q4-3 | Default, with a sanity bound on the printed floor | Addition |
| Q4-4 | **Default rejected in part.** The bypass closes now; retiring the path can wait | **Yes** |
| Q4-5 | Default: a durable row | No |
| Q4-6 | Default | No |
| Q4-7 | All three before release. Condition 5 is not waivable | Emphasis |
| Q4-8 | Default: the Prisma global `omit` | No |
| Q4-9 | Default, and amend ADR-029 so the dead clause stops misleading | Addition |
| Q4-10 | Default, recorded as the minimum for today's API, not a history model | Addition |
| Q4-11 | Default, with the thirds problem written down now | Addition |
| Q4-12 | Default: add `LEASE_RENEWED` | No |
| Q4-13 | Default: Phase 1 | No |
| Q4-14 | **Measure first.** The layering may be wrong, and the port may be a symptom | **Yes** |
| Q4-15 | Default: email stays unsynced | No |

---

## Q4-4 — the legacy callback: the bypass closes now

**The default is rejected in part.** Retiring the legacy path can wait for WaafiPay. The bypass
cannot.

RC2 was a good catch and it closed the worse half. But read what is left:

> It can still finalize a PENDING or PROCESSING one. That includes a transaction the signed
> webhook refused for a mismatched amount.

So M1 adds an amount check to the signed webhook, and an unsigned path with a query-string token
can finalize the very transaction that check refused. The lock is fitted and the door beside it
is open. Anyone who can reach that endpoint can convert a refused payment into a recorded one.

That is not a legacy path awaiting retirement. It is a hole created by the fix.

**What to do, and it is small.** A refusal must be terminal.

- When the signed webhook refuses for a mismatched amount, the transaction moves to a terminal
  state — `AMOUNT_REFUSED` — not back to PENDING or PROCESSING.
- The legacy callback refuses terminal states, exactly as RC2 already made it refuse CANCELLED
  and FAILED. No new rule, the same rule applied to one more state.
- The refusal leaves the permanent record RC2 already writes.

The legacy path keeps working for ordinary pending transactions. Only the ones the new check has
already judged become unreachable by it. **This ships with M1 or M1 does not ship** — a fix whose
central control can be walked around is worse than no fix, because everyone believes the control
is there.

Retiring the callback altogether: default accepted, once WaafiPay confirms.

---

## Q4-14 — the platform-to-core crossing: measure before you build the port

**Hold the default and spend an hour on a measurement first.** The port may be the right answer.
It may also be a symptom of the layering being wrong, and I would rather know which.

### The problem underneath

The rule is *every area may read platform; platform reads nothing*. That puts platform at the
bottom. But core is also at the bottom, and the two are not supposed to touch — yet a login is a
login **for a person**, so platform genuinely depends on core. The dependency is real; the rule
denies it; hence a port with an exception.

An exception that exists because the layering is wrong does not stay single. The next one is
easier to argue for, and the shrink-only discipline that protects everything else does not
protect a rule nobody believes.

### Why "platform reads nothing" got written

Because core records carry `companyId`, and Company is in platform — so core appeared to depend
on platform, and the only way to keep the graph acyclic was to forbid the other direction.

But that dependency may be an artefact. **The audit log's record references are already opaque
ids with no declared relation** (ADR-019), and Q9(j) accepts an id-named `@db.ObjectId` with no
relation as a stored link. If `companyId` on core models can be the same kind of opaque id, core
depends on nothing, and the natural layering becomes available:

```
core        → depends on nothing          (property, unit, person, address, document)
platform    → depends on core             (company, user, audit, messaging)
modules     → depend on core and platform
```

Then Q4-14 needs no port and no exception. Platform calling core is an ordinary downward
dependency, and ADR-019's rule becomes *core reads nothing* instead of *platform reads nothing*.

### The measurement

**Count how many core models declare a Company relation, and how many queries traverse it.** That
number decides it:

- **Small enough to absorb in step 5** — flip the layering. Amend ADR-019 and ADR-041, revise the
  area register, re-prove both failure modes. Q4-14 then disappears rather than being managed.
- **Too large** — take the port, but on three conditions: it is **one** named port, the
  architecture test asserts it is the **only** platform-to-core edge and fails on a second, and a
  Phase 1 task revisits the layering with the count in hand.

Report the number before building either. If the count is large the port is right and I will say
so; I would just rather the decision rested on the number than on which was easier to reach from
where you are.

---

## Q4-3 — the counter floor

**Default accepted.** The ledger's condition is the right one: a historical typo matching
`RCP-YYYY-` would silently set a Company's floor far above reality.

Printing it is necessary and not sufficient, because a human reading a list of numbers will not
spot the wrong one. **Add a sanity bound:** flag any floor that exceeds that Company's receipt
count by more than a small factor, and require that flagged floors are explained before release
rather than merely printed. A floor of 40,000 against 600 receipts should stop the release, not
appear in a list.

---

## Q4-7 — the three open items

**All three close before release, and condition 5 is not waivable.**

> split corrections still let a payment take rent over once an invoice has one gateway payment

That is a payment being counted twice, which is the same class of defect Tier 2 exists to fix. It
cannot ship in the release that claims to have fixed double-counting. The reconcile-alarm test
and M3's two extra characters on the PDF are smaller, but all three are cheap and all three go.

---

## Q4-9 — amend the dead clause

**Default accepted.** You checked and Units carry no address fields, so there is nothing to
share. ADR-029's "one shared record where a Building and its Units hold the same address" came
from my assumption that they did, and I was wrong.

Amend ADR-029 to say so explicitly, rather than leaving a clause with nothing to apply to. A rule
that cannot fire reads, to the next person, as a rule that was forgotten.

---

## Q4-10 — Unit History

**Default accepted:** the two existing API lists are the reference, and step 7's event set is the
minimum that rebuilds them.

Record in ADR-032 that this is **the minimum for today's API, not a history model**. If the client
later asks for a history view that includes lease status, maintenance or payments, the event set
grows and that is expected — not a failure of step 7. Writing that down stops someone treating
the Phase 0 set as complete.

---

## Q4-11 — basis points, and the thirds problem

**Default accepted.** Basis points are right: shares must sum exactly, and a float cannot
guarantee that.

**But write the known limit down now, because it is foreseeable and it will arrive.** Three equal
joint owners — siblings inheriting a unit, which is not unusual — cannot be held: 10000 ÷ 3 is
not an integer.

The answer, when joint ownership turns on, is the one already used for levy apportionment:
**largest-remainder allocation**, with the leftover basis point going to a designated owner
recorded on the ownership, so the same owner carries it every period rather than it moving
unpredictably.

Do not build it now. Record it in ADR-004 as the known resolution, so the person who hits it does
not have to rediscover it under pressure.

---

## The rest

- **Q4-1.** Confirmed, delete both. Being refused a destructive push and not working around it was
  the right call.
- **Q4-2.** Leave the history. The deltas doc holds the results and the ledger re-ran them; a
  force-push to improve commit prose is not worth the risk to a branch stack.
- **Q4-5.** Default. Money arriving that does not match anything must leave a row, not a log line.
- **Q4-6.** Default.
- **Q4-8.** Default. The Prisma global `omit` is the stronger of the two because it hides new
  fields by construction rather than by a maintained list.
- **Q4-12.** Default. A renewal recorded as a correction would poison any later reading of the
  event stream.
- **Q4-13.** Default.
- **Q4-15.** Default, and it follows from ADR-026 rather than being a new decision.

---

## Still waiting on the human, unchanged

1. Rotate the credential in `copyData.js`
2. Q1 — the server commands
3. Q4 — production database access
4. Q5 — which law applies, and the client contracts. **Still the only default that waits**
5. The bucket-listing check
6. Has anyone pressed Run now since 2 September?

Six weeks of failed deploys, a hand-built frontend and a leaked credential all point the same
way: the operational side has had no owner. That is worth saying out loud, because Phase 0 can be
perfect and still ship into nothing.
