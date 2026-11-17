# The scheduled run — what a wake-up may do

**This file is the authority.** The scheduler only fires a trigger; everything a wake-up is allowed to
do is written here, so it can be read, reviewed and changed in the repository rather than hidden in a
cron entry.

Granted by the owner, 17 November 2026, 20:40:

> "**Take the scheduled run, not the repeating prompt.** Your own reason decides it: it survives a turn
> ending for any cause, including the context running out, and that is the case that actually happened.
> **You have my authority to wire it.** These are its limits, and they are the authority, not
> decoration."

---

## IT IS NOT RUNNING YET, AND ONLY HE CAN START IT

The routine is designed, its limits are written below, and the create call was made. **The API refused
it:**

```
HTTP 403  repo_access_denied
"You don't have access to a repository this scheduled task uses."
```

**The cloud environment has no access to `sukaan-docs`.** That is a grant on his GitHub account, not
something this end can arrange: a scheduled run checks the repository out in Anthropic's cloud, and the
repositories are private.

**What he has to do**, once: authorise the Claude Code cloud environment for the repository (the
routines page at `claude.ai/code/routines`, or the GitHub app's repository access). Then the create
call goes through unchanged — the body is settled and nothing else is waiting on it.

**Until then the resume still does not happen**, and that is worth saying plainly rather than leaving a
file that reads as though the mechanism exists. The authority is granted; the switch is not reachable
from here.

## The five limits, in his words

1. **It reads `FROM-OWNER.md`, then `QUEUE.md`, and takes the first unblocked item.** It does not plan,
   re-order or invent.
2. **The money lane stays single-file across wake-ups.** If `QUEUE.md` says a money item is *doing*, a
   wake-up may continue that one or take a non-money item — **never start a second.** It refuses the way
   the landing script refuses a dirty tree, and says it refused.
3. **A wake-up with nothing to do says so and stops.** It writes nothing, lands nothing, and does not go
   looking for work.
4. **Nothing on the "still ask me" list is ever started by a wake-up** — money decisions, anything
   irreversible, anything needing a number only he has.
5. **No landing on its own verdict, awake or not.** Unchanged: `land.sh` decides, and a verdict is never
   grepped from human output.

> "And make the first thing it does every time be reading `FROM-OWNER.md` — if I have ruled something
> while you were asleep, that is where it will be."

## The interval, and why

**Hourly.** His constraint was that "a wake-up that finds a gate running should cost nothing", and that
is what decides it rather than ambition: a landing gate takes about forty minutes, so an hourly tick
either finds the lane free or finds a gate running and stops at limit 2 or 3 — one cheap read of two
files. Anything faster would mostly find a gate running; anything slower wastes a night.

## What this mechanism can and cannot reach — read this before trusting it

**The scheduler runs in the cloud, not on this machine.** That is not a detail, and it decides what the
authority can actually exercise:

**It can**: read `FROM-OWNER.md` and record a new note word for word; keep `QUEUE.md` true; do analysis
and measurement that needs only a git checkout; write briefs; and report.

**It cannot**: reach the local worktrees (`C:\dev\sukaan-wt\...`), the local mongod, or `land.sh` —
that script lives outside git on this machine. **So a wake-up cannot land anything.** It cannot run the
gate, and limit 5 forbids landing on any other verdict.

**Which means the honest scope of a wake-up is: record, measure, keep the queue true, and report.** Code
that must pass the gate waits for a session on this machine.

**Said plainly because it matters**: a scheduled run that claimed to take queue items it cannot finish
would be the thing we keep finding — a mechanism that looks like a process and is a decoration. The
most valuable thing it does is the one he named first: *"make the first thing it does every time be
reading `FROM-OWNER.md` — if I have ruled something while you were asleep, that is where it will be."*
That now happens within the hour, every hour, whether or not anybody is watching.

## What a wake-up actually does, in order

1. **Read `docs/owner/FROM-OWNER.md`.** If there is a note newer than the last one recorded in
   `docs/questions/b23/`, **that note is the work**: record it word for word, then follow it. A ruling
   waiting since 02:00 is worth more than the next queue item.
2. **Read `docs/owner/QUEUE.md`.** Take the **first unblocked item**, in the order written. Do not
   re-order, do not plan, do not invent. If the first item is blocked, take the next; if the queue is
   empty or everything is blocked, **stop and say so** (limit 3).
3. **Before starting anything in the money lane**, check whether `QUEUE.md` names a money item as
   *doing*. If it does, **continue that one or take a non-money item — never start a second** (limit 2).
   Say in the report that it refused and why.
4. **Check nothing is already running** — a `land.sh` in flight, an uncommitted worktree. A gate takes
   about forty minutes and **the window is not free time in the same worktree**: that mistake has been
   made twice, and `land.sh`'s own dirty-tree check caught it both times.
5. **Do the work**, to the standing rules: proved both ways, a money change reviewed by someone who did
   not write it, commits in the owner's name only.
6. **Keep `QUEUE.md` true before the turn ends.** It is what carries the next wake-up, and it is the
   part of the mechanism that already works: nothing was lost across eight hours and a different task
   because the queue was true when the turn ended.
7. **Report**, however little happened. A wake-up that did nothing says so.

## What a wake-up never does

- **Never lands on its own verdict.** `land.sh` runs; its exit code decides. The harness reports a
  backgrounded command's exit as the *wrapper's*, which has twice shown `0` for a refusal, so the
  script's own `exit=$?` is what is read.
- **Never starts a second money change.**
- **Never touches anything on the "still ask me" list**: a money decision, anything irreversible,
  anything needing a number only he has.
- **Never invents work to fill an empty queue.** The backlog rule — go back over the night and write
  what you would do differently — is worth once, not every hour.
- **Never rewrites a note.** `FROM-OWNER.md` is his; `TO-OWNER.md` is overwritten and pushed at the end
  of a run, not mid-run.

## How to stop it

`/schedule` lists and removes it. Deleting the routine ends it; nothing else is needed, and this file
stays as the record of what it was allowed to do.
