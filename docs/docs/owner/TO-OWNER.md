# To the owner — the six-hour run of 18 November 2026

## A correction: my `.env` fix was incomplete, and I told you it was proved

Earlier today I wrote that the suite no longer reads `.env` and that it was *"proved in the hostile
case"*. **That was true when I said it and stopped being true an hour later, and the reason matters.**

There are **two** `.env` loaders, and I had only found one. `dotenv.config()` in `config.ts` was the
one I caught. The other is Prisma: **`require("@prisma/client")` loads `.env` all by itself** — I
proved it with a two-line script, `SMS_CREDENTIALS_KEY` and `PORT` are undefined before it and set
after. It runs when the first app module is imported, which is *after* my setup file, so it refilled
everything. The two characterisation suites happened to pass when I checked, and went red again the
moment I **regenerated the Prisma client** for item B's new model.

So item B's builder found my incomplete fix, not the other way round.

**What fixes it:** every key `.env` defines is set to `""`. A key that is *present* is one neither
loader will touch, and `""` is falsy so every reader treats it as absent — which is the state CI runs
in and the state every frozen answer was recorded under. Not by deleting the keys: that is the same
bug as the golden master's pinned `PORT`, where a deletion was an invitation to refill.

**And this time I planted each step away rather than reporting a pass as a proof.** Only the blanking
is load-bearing. Replacing `dotenv.config` reddens nothing, and blanking `DATABASE_URL` alongside the
rest reddens nothing either — so both are now **labelled unproved in the file** instead of left
looking essential. That is the difference between the first attempt and this one.

## Three decisions on item B, none of them money, all of them yours

The reservation link is built and independently reviewed. **LAND WITH FIXES** — the fixes are back
with the builder. These three are not fixes, they are your calls.

**1. A live link token is searchable by a company admin.** I had already told you the token reaches
the database through the message logs. The reviewer found it is worse than that: it is readable
**through the application**. `SmsAdminController.ts:201` returns the message `body`, and `:96` offers
`body: { contains: search }` — so a company admin can *search* the message log for "reservation-link"
and open any live token.

What a token is worth, verified rather than assumed: the page returns the client's name and logo, the
unit, the quoted terms and the prospect's **first name only**, and **nothing can be written through
it** — the reviewer probed the route table and POST/PUT/PATCH/DELETE on that path are 404. One
mitigation already holds: the link's message row carries no `buildingId`, so a building-scoped manager
cannot see it; only a full company admin can.

**So: redact the body for reservation-link messages, or accept it on the record?** My recommendation
is redact — store the message with the token replaced by a marker, since nobody needs to read a
one-time URL back out of a log. It costs a change to a shared sender, which is why I have not done it
unasked.

**2. Should the page warn that the unit may still be taken?** Your ruling is "first payer wins, expiry
is the release", and the page honours it: it reserves nothing. But the page cannot tell its holder the
unit went two days ago, so somebody can travel to pay a deposit on a let flat. The only warning they
get is the SMS sentence. **One line on the page — "this is an offer, not a reservation; the unit may
be taken until your deposit is recorded" — leaks nothing and closes it.** Say yes and it goes in.

**3. Should the link's quoted terms be compared with the deposit that consumes it?** Today staff can
record any amount and any dates against a link quoting others. Nothing is lost — the link keeps its
quote and the audit row keeps the link id, so a dispute is reconstructable — but nothing flags the
mismatch. Either refuse a mismatch, or copy the quoted figures onto the reservation's event facts so
the difference is visible without a dispute.

## STOP — a money decision, and item C is held on it

**The remainder holder can carry far more than one point, and at scale it is one owner paying 42% more
levy than his neighbours.**

Your ruling said: *"Three equal units give 3333 × 3 = 9999. The remainder goes somewhere — the largest
unit, or the first — and the screen says which. Never silently: the owner who gets it is a person."*
That was built exactly as written: the floor of each exact share, and **the whole leftover to one
Unit**. The leftover is not one point, though — it is up to (units − 1). I checked the arithmetic
myself rather than taking it on report:

| Equal units | Each gets | Left over | The holder gets | He pays |
|---|---|---|---|---|
| 3 | 3333 | 1 | 3334 | 0.03% more |
| 7 | 1428 | 4 | 1432 | 0.3% more |
| **70** | **142** | **60** | **202** | **42% more** |

10000 ÷ 70 = 142 with 60 remaining. Your mental model — "the leftover point" — is true for three units
and false for seventy. An association of seventy equal flats is not a strange case.

**My recommendation, which you can answer in one word: largest-remainder.** Hand out the leftover
**one point at a time** to the Units with the largest fractional parts, instead of all of it to one.
The worst unfairness becomes **one basis point (0.01%)** instead of sixty. It is the standard
apportionment method, and this codebase already has it —
`standingSharesWithDesignatedHolder` in `src/areas/core/ownership-shares.ts` does exactly that, and the
builder rejected it *because* it spreads, which your "the single row" wording appeared to forbid.

It costs: `tookRemainder` stops meaning "the one row" and starts meaning "took one of the leftover
points", so several rows carry it, and the screen names **all** of them rather than one. Your "the
screen says which" survives — it just says which *units*.

**What I have done with it:** item C's API is **built and held, not landed**, and **no screen is being
built on top of it**. The arithmetic is named and sized in the preview response (`remainder.points`,
`remainder.percent`, a sentence), so nothing about it is silent — but a rule that decides what each
owner pays is yours, not a timer's. An independent reviewer is going over the whole item now.

**Say "largest-remainder" or "leave it as one holder" and it is a short change either way.**


## Item 0: the loop. It was minutes, not an hour, because the mechanism already existed

You said *"shape it however this machine makes cheapest — I am not specifying the tool"*, and the
cheapest shape by a wide margin was **the one already in this machine**. Claude Code has a built-in
self-pacing loop: it re-invokes this session on a timer with a fixed prompt. I armed it with the
protocol prompt verbatim. Writing a Windows scheduled task around the CLI would have been the hour
you told me to avoid, and worse — a second process with no worktree, no slot, and no way to see a
gate.

**It is not continuity, and I am writing that here because you asked me to write it where the next
reader will find it.** It is a timer that re-asks a question. It carries no memory of its own; each
cycle starts by reading `FROM-OWNER.md` and `QUEUE.md`, exactly as the 03:10 line says about the
hourly tick. Nothing about it makes a run survive — it makes a run *resume*.

**The honest limitation, which you should weigh before trusting it twice:** it is **session-scoped**.
If this terminal session ends — closed, crashed, machine restarted — the loop ends with it. It is not
a service. The machine-level alternative is a real scheduled task, and it would have cost the hour.
If you want the durable version, say so and I will build it as its own item.

### The off switch, in one step

**Say "stop the loop".** That is the whole of it. Two other things also end it: pressing `Esc` to
interrupt, and closing the session.

### The seven rules, and where each one actually lives

| Rule | Where it is enforced |
|---|---|
| 1. Re-invokes only while an item says `next`; an empty queue ends it | the loop is self-paced: each cycle I either schedule the next or stop, and an empty queue means stop |
| 2. Never auto-approves the "still ask me" list; stops and writes the question | my behaviour, and the prompt says it in the words you used |
| 3. Every gate runs as it runs now; nothing lands on its own author's verdict | unchanged — `land.sh` judges by exit code and the reviewer is a subagent that did not write it |
| 4. One cycle, one line here | the table below |
| 5. A usage limit is not a failure | the loop waits and the next cycle re-reads both files |
| 6. An off switch in one step | above |
| 7. It is not continuity | said above, and in the loop's own prompt |

**Rules 1–4 are my behaviour, not the timer's.** That is worth your scepticism: the timer cannot stop
me approving something, and nothing in it would. What stops that is the same thing that stopped it
before — the rule, and the fact that a stop costs me nothing while a wrong approval costs you money.

### The cycles

| # | Time | Item | What landed | Gates |
|---|---|---|---|---|
| 1 | 15:36 | 0 (the loop) + A launched | nothing yet — the landing of the previous stack was **REFUSED** by the static gate and the fixes are in hand | static gate re-running |
| 2 | 16:02 | A landed · F building · B and C blocked | **A: the brand swap, whole** — `c815aae` on `spike/b21-ui`, 22 files, 69 live token references down to 0. The three static-gate failures fixed and committed (`64fb32a`) | static gate **PASS** (tsc, arch, 2,759 tests, 6 proofs, web guard, lint ratchet, catch-up labels); the 7-commit stack is in `land.sh` now |
| 3 | 16:22 | F (the platform console) | **F: `4c1a75b`** — `/dashboard/global` rebuilt to the mockup, every unsourced figure left off and listed. The old dashboard still served at `/dashboard/global/overview` | tsc 0, diff guard 0, eslint 0, re-verified by the orchestrator. The API stack is still in `land.sh` (static gate) |
| 4 | 16:40 | the landing, refused and fixed | nothing landed. The static gate **REFUSED** the stack a second time on **one test of 2,944** — `Test timed out in 5000ms`, at 6,012ms. Not one of the eight commits: the same gate passed 2,759/0 on the identical worktree 40 minutes earlier. Two tests each walked `src/` and read every production file separately; they now share one scan taken in `beforeAll`. Fixed by cause, not by re-running | static gate: tsc 0, arch PASS, suite FAIL(1), 6 proofs PASS, web guard 0, lint ratchet 0, catch-up labels 0. Re-landing 8 commits now |
| 5 | 16:46 | the re-landing | the static gate **PASS** on the second attempt — the scan fix held: suite 2,759/0, arch 184/0, all six proofs green. Now in mongo + golden master, which is the half that pushes | static gate PASS; mongo + GM running |
| 6 | 17:00 | the stack landed · B and C launched | **LANDED `f596ce6` on `phase-0/boundaries`, every gate green** — 8 commits: the kept part and its review, the negative-quota correction, the allowance (two numbers made one), the golden-master pin, the re-record, the `.env` leak, the scan flake. Schema for B and C committed (`4442cb7`) | static **PASS**, mongo **215/215**, golden master **PASS (11 recorded)**, landing decision ALLOW |
| 7 | 17:55 | B built · C built · both in independent review | nothing landed. **B**: 45 plants, 44 red, 1 honestly unproved. **C**: 24 plants, all red, held on your money decision. Two red suites found and fixed: the `.env` leak (my earlier fix was incomplete — see below) and the module-switch guard's route count | tsc 0; the two characterisation suites green **with `.env` present**; module-switch guard 43/43. Independent reviewers running on both items |
| 8 | 18:35 | C reviewed: **LAND WITH FIXES** | nothing landed. The reviewer ran **23 plants of its own**, 20 red, and could not break the sum, the single holder, its determinism through four doors, the snapshot, or the refusal of a zero share. It found **a test of mine whose assertion could not fail** — fixed and proved both ways — and that `basisInput` was a Float holding money against ADR-010, now `basisInputThousandths Int?`. Four more fixes sent back to the builder | tsc 0; 323 passed / 0 failed across five directories at the reviewer's check; the full suite still red on 2 tests, **not item C's** |
| 9 | 18:50 | chasing the reviewer's full-suite red | nothing landed. No test writes `SMS_CREDENTIALS_KEY` — only readers — and Prisma's loader does **not** overwrite a present-but-empty value, which is what the fix relies on. The characterisation test runs green beside B's reservation-link suites (145 passed, 0 failed), so the suspected interaction does not reproduce. **Most likely the reviewer's full-suite run predates my blanking rewrite** | not claiming it fixed: the gate's own full-suite run, after C's fixes, is the one that decides |
| 10 | 19:05 | C's six review fixes in; one decision taken | nothing landed. All six fixes done, **11 plants, all red**, including the two real holes: the cross-company unit-number disclosure and the preview reading deleted Units. My integer decision then hit a limit of its own — a Prisma `Int` on MongoDB is 32-bit, capping a Unit's VALUE at 2,147,483.647, **useless in Somali shillings**. Changed to `BigInt?` | tsc 0; assoc + validation + controller + architecture all 0; `src/routes/admin` 51/51. Mongo-backed tests still skip here |
| 11 | 19:20 | B reviewed: **LAND WITH FIXES** | nothing landed. The money writer held: three edits and nothing else, proved against **nine byte-identical sibling worktrees** and this worktree's own pre-edit `dist`, with the refused consume rolling back the reservation, the cash row and the journal entry. Found: a race that revokes **both** links, a timezone hole that defeats its own refusal, and two true-but-undefended properties. Seven fixes sent back | tsc 0; 143 passed / 14 skipped; architecture 17/17; `src/routes/admin` 51/51; characterisation 451 routes green |
| 12 | 19:35 | C's BigInt round done · B's public page launched | nothing landed. C: ceiling gone, serialised as a Number, **57,000,000 round-trips at three levels**, 6 plants all red. One gap named and now being closed: **the BigInt column has never touched a real MongoDB**, and this repo has been bitten twice by fake-versus-real Prisma differences. B's public page is building — until it exists, a link sent to a real phone lands on a 404 | tsc 0; assoc + validation + controller 268/0; `src/routes/admin` 51/51; architecture 0. The 28 mongo tests still skip locally |
| 13 | 20:05 | B's page **landed** on the web branch · C's mongo gap closed · ADR-050 written | **`3c5929e`**: the public page, with no mark of ours on it, one sentence for all four dead links, and **the service worker no longer caching a path whose URL is the secret** — opening a link used to write the live token into Cash Storage on the holder's phone. C's real-mongod suite found that a plain number written to a BigInt column is **silently coerced** | tsc 0, diff guard 0, eslint clean; C: 5 mongo cases green on a live mongod, 6 plants (2 honestly reddening nothing, with reasons) |
| 14 | 20:25 | B's seven fixes in, 19 plants all red | nothing landed on the API branch. The race is fixed the precedent's way (withdraw before create, response re-read after the send) and **the harm is gone** — a prospect can no longer hold two dead links while both staff saw OPEN. The timezone hole is closed day-against-day in the company's zone. `FRONTEND_URL` is now required by name, and a loopback URL is refused in production | tsc 0; new suites 86 passed / 5 skipped; architecture 17/17; `src/routes/admin` 51/51, and green with the `.env` keys blanked |
| 15 | 20:45 | B's P12 proved **live** · both items in delta review · **a correction about the web app** | nothing landed on the API branch. P12 is no longer unproved: on Prisma 6.19.2 `{ field: null }` really does not match a missing field, and cutting the filter turned **3 of 5 red** with the exact untrue sentence the reviewer predicted. **And the web app had wedged** — I told you it was serving and it had stopped. Restarted; the new page returns 200 | B: tsc 0, 108/108 incl. the live mongo file, `src/routes/admin` 51/51. Web: sign-in 200, reservation-link 200, console 307 |
| 16 | 21:15 | **B: LAND.** **C: LAND WITH FIXES** | nothing landed — C is held on your one-word answer, which both the reviewer and ADR-050 record. B's reviewer re-cleared the money writer (byte-identical to last round) and **proved every fix by removing it**, including my own lease plant that was silent before. I fixed four things of mine: a header clause that would have told the next reader to delete a working safeguard, a comment that read away the one real consequence of a race, the page clock, and **a guard that trapped anyone who documented it** | tsc 0; B 173 passed/19 skipped; C 336 passed/0 failed across five directories; both mongo suites live on 27141; the module-switch guard proved three ways |

---

## The landing was refused, and the gate was right

Six commits were queued to land (the kept part and its review, the negative-quota correction, the
allowance, the golden-master pin, the re-record). **`land.sh` refused and pushed nothing**: the static
gate failed on three tests and a proof. All three were mine, and one of them was worth the refusal on
its own.

**1. The allowance change would have broken every company edit.** The API now refuses a request that
sends `maxBuildings` — your ruling, and the refusal names the override route. But the company edit
page appends that field on **every** submit (`String(data.maxBuildings || 1)`), so with the API half
landed alone, **every edit from that form would have returned 400.** The gate caught it before it
reached you. The form now does what your ruling actually asked for: it **shows** the allowance —
*"5 included by Growth · +3 granted 12 Nov · reason … = 8 allowed, 6 in use"* — reading the API's
single billing calculation rather than working it out again, and it sends nothing.

**One thing your example asks for that I have not put on the screen: the granter's name.** The
override record carries the reason, the dates and `createdById`, but the API does not return who
created it, so the line says *when* and *why* and not *by whom*. I would rather it said less than
invent a name. Say the word and I will add the granter to the payload as its own small item.

**2. The test suite was reading my `.env`.** The same defect as the golden master's, one layer out.
`config.ts` calls `dotenv.config()` at import, so every test run inherits whatever `.env` is on the
machine — and the `.env` I wrote so you could click through the app turned three green tests red,
among them two characterisation suites whose entire job is to answer *"exactly as on the base
commit"*. `/settings/sms` and `/settings/waafipay` started returning 400 because a credentials key
being present let the controller reach a validation it could not reach before.

**The suite now does not read `.env` at all** — a setup file replaces `dotenv.config` before any app
module imports it. Absent is the state every frozen answer was recorded under and the state CI runs
in, so it is now the only state. **Proved in the hostile case:** both suites pass with my `.env` still
sitting there.

**3. A frozen characterisation file moved, and I am telling you because that is where a regression
hides.** Site 2's frozen Company gained `maxBuildings: 5`. The reason: the old code passed
`maxBuildings: undefined` into the create, and the fake builds rows as `{...schemaDefaults, ...doc}`,
so an explicitly-undefined key **overwrote** the default — and the frozen answer recorded a Company
row that real Mongo could never store, because the column is `Int @default(5)` and not nullable.
Real Prisma drops an undefined key, so **production stored 5 before and stores 5 now. The figure did
not change; the fiction in the fake did.** The other seven frozen files already said 5. The reason is
written into the test's own header.

**4. "A gate has stopped being able to fail" was a consequence, not a fourth defect.** The
snapshot-freeze proof failed because the characterisation test it plants against was *already* red,
so its clean-run case could not pass. With the test fixed the proof passes its four cases. The gate's
wording was alarming and its logic was right.

---

## Still open — your call, nothing is proceeding on these

1. **The granter's name on the allowance line** (above). Small, and it is your example that asks for
   it.
2. **May a unit in an association hold no share?** The request schema says zero is allowed; the
   service refuses it by the same `< 1`. The service wins, so the schema's sentence was false and I
   corrected it. Which one is right is a decision about other people's money.
3. **From the kept-part review, still unanswered:** a FIXED management fee scales to a third answer
   that is neither today's code nor ADR-046; and the supplier's share of a kept utility payment is
   still booked as our client's income.
4. **The durable version of the loop** — a real scheduled task that survives this session ending. Not
   built; it is the hour you told me not to spend.

---

## Provenance

Built by: the orchestrator (Claude Opus 5), with item A on a subagent (frontend, Fable 5.2).
Reviewed by: not yet — the money-lane items D and E get a reviewer that did not write them, as ruled.
Model: Claude Opus 5 orchestrating; Fable 5.2 for the parallel build agents.
