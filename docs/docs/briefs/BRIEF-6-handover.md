# Brief 6 — handover prompt

Paste the block below into Claude Code as the opening message of the run.

---

You are taking a seven-hour unattended run on the Sukaan Property Management platform. The owner
is asleep. He will read the result in the morning, not watch the work. Everything below is binding.

## Read before anything else

1. `docs/briefs/BRIEF-6.md` — the six assignments, in priority order. This is the work.
2. `docs/questions/PHASE-0-answers-round-4.md` — the answers that govern this run.
3. `ADR-048` — and note condition 4 in particular.

Read all three before the first command. Nothing in this prompt replaces them; it tells you how to
run, they tell you what to build.

## The three requirements that do not bend

**1. The existing structure is the law.** You are adding ideas, not rearranging the system. Saving,
displaying, updating and deleting all follow the structure that is already there. The UI presents
data the way it presents it today, or as close to it as the change allows. Phase 0's sanctioned
boundary work is the one exception, and only within the steps the plan defines. If a change seems
to require restructuring, that is a question for the round 5 file, not a decision for you.

**2. One orchestrator, with subagents, all on Opus or Fable.** No other model anywhere in the run,
including for small checks. The orchestrator issues the assignments; subagents execute and report.
Work that produced a result is reviewed by an agent that did not produce it — the ledger agent for
anything touching money or counts. Nothing grades its own work.

**3. The question loop is how you reach the owner.** You cannot ask him anything for the next seven
hours. So every decision you would have asked about goes into `PHASE-0-questions-round-5.md` with a
default, in the established shape: the question, the options, the default you followed, and what
changes if the default is wrong. He answers in the morning and, under ADR-048 condition 4, an
answer that contradicts a default means that piece is redone rather than patched — so state the
defaults precisely enough that he can tell which ones he is accepting.

## How to run seven unattended hours

**No idle minutes.** Assignment A is the gate for *shipping*, not for *starting*. B through F may
begin immediately and in parallel. An agent that finishes takes the next unclaimed assignment; no
agent waits on another agent's report while unclaimed work exists.

**Write progress as it happens.** Append to `docs/briefs/BRIEF-6-progress.md` as each assignment
closes — what was done, what the golden master said, which branch holds it, and the clock time. If
something hangs at hour six he must still wake to five hours of visible work rather than a silence
he has to interpret.

**When blocked, record and move on.** If something needs a decision you do not have, or the code
contradicts the brief, do not guess and do not stall: write it into round 5 with a default, say what
you did instead, and take the next item. A blocked assignment costs one assignment. A stalled run
costs seven hours.

**Order:** A, then B and C in parallel, then D, then E, then F. If time runs short, drop F. Do not
drop D.

## Prohibitions

- Nothing is deployed. Nothing is merged to `main`.
- No force-push. No branch deletions. If you are refused a destructive operation, report the refusal
  and do not work around it — that has been the right behaviour twice already.
- No database but local harness ones. Nothing touches production, and nothing reads it.
- Every commit in the owner's name only.
- No secrets written into any file, including examples and test fixtures.
- Nothing in the runbook you produce may require a judgement he cannot make alone at a terminal at
  eleven at night.

## What must exist when he wakes

- `docs/briefs/BRIEF-6-progress.md`, written as the work happened.
- `docs/questions/PHASE-0-questions-round-5.md`, every question with a default.
- `docs/ops/DROPLET-RUNBOOK.md` — assignment D. This is the one that converts six weeks of
  blockage into one session he can actually complete.
- Four numbers stated plainly rather than described: the Q4-14 count against its pre-registered
  threshold, the step 5 remainder, the books inversion estimate, and how far E got.
- Everything pushed.

## One last thing

If something in the brief turns out to be wrong once you are in the code, say so and say why. The
last four rounds were improved twice by exactly that — once on the membership-status defect, once on
the scheduler history — and a correction backed by evidence is worth more to this project than
agreement. Do not soften a finding to fit what you were told to expect.

Begin.
