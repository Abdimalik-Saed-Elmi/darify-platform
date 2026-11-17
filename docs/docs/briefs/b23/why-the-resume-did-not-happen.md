# Why the resume did not happen at 07:13

> "**Why the resume did not happen at 07:13.** One line, in the report. If the mechanism needs
> something from me to work, say what — **a queue that only resumes when somebody is watching is the
> gate that cannot fail, written as a process.**"

**The one line: it did not resume because nothing resumes it. There is no mechanism — the queue only
moves while I am being spoken to, and at 07:13 the next thing said to me was about something else.**

The longer version, because the shape of it matters more than the incident.

## What actually happened

07:13, the gate went green and `3e8790c` landed. I recorded it, pushed the docs, and reported. That
ended the turn.

The next instruction was *"run the project i need to test it"*, so I ran it — and then *"ok stop the
run"*, so I stopped it. Neither was a refusal to continue the queue; they were different work, done in
front of the queue, and the queue sat where it was until your 15:10 note arrived.

**So nothing failed and nothing was forgotten.** That is the problem.

## Why "five hours, no stopping" cannot do what it sounds like it does

It holds *inside* a turn. While I am working I keep working: I do not stop at a natural pause, I do not
stop because a note ran out, and I do not stop to ask. That part is real and it is what the last two
runs were.

**It cannot hold across the gap between turns, because in that gap I am not running at all.** I am not
a process that sleeps and wakes. A turn begins when a message arrives and ends when I stop making tool
calls. Between them there is nothing to resume from — not an idle loop, not a timer, not a watcher.

So "five hours" means *one turn that lasts as long as the work does*. If a turn ends at 07:13 — because
the work is done, or because the context ran out, or because something else is asked — the five hours
end there too, and the only thing that starts them again is somebody typing.

**Which is your sentence exactly.** The queue resumes when it is watched. A gate that cannot fail is a
decoration people trust; a queue that cannot resume is a mandate people trust, and it has the same
defect: it looks like a process and it is a habit.

## What it would take, and what I need from you

Something has to fire that is not a person. Two shapes exist here, and both need you to start them,
which is why they are not already running:

1. **A repeating prompt.** The harness can re-enter a prompt on an interval — the equivalent of
   typing *"read `FROM-OWNER.md`, take the first unblocked item in `QUEUE.md`, and carry on"* every N
   minutes, without you being there. That is the smallest thing that makes the mandate true, and it is
   one command from you.
2. **A scheduled run.** The same instruction on a clock (say, every hour between 20:00 and 06:00),
   which is closer to what "five hours, no stopping" describes and survives a turn ending for any
   reason, including the context running out mid-run.

**I have not set either up, and I would not without you saying so**, because a thing that wakes up and
changes the repository on its own is a standing authority, not a convenience — and a standing
authority is yours to grant, not mine to assume. Say which and I will wire it tonight.

**Two cautions, so the mechanism is not another decoration.**

- **The money lane must stay single-file across wake-ups.** A timer that fires while a money change is
  mid-review would start a second one. `QUEUE.md` already names exactly one *doing*; the repeating
  prompt has to read it and refuse to start a second, the same way the landing script refuses a dirty
  tree.
- **A wake-up that finds nothing to do must say so and stop**, not invent work. The backlog rule — go
  back over the night and write what you would do differently — is the right thing for an empty queue,
  but it is worth once, not every hour.

## And the smaller thing underneath it

Even inside a turn, the resume depends on `QUEUE.md` being true when the turn ends. It was: the queue
said what had landed and what was next, which is why nothing was lost across eight hours and a
different task. **That part of the mechanism works, and it is the part that would carry a scheduled
run.** What is missing is only the thing that presses the button.
