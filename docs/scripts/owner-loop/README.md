# The durable loop — item J, boxed at one hour

**It is not continuity.** It is a timer that re-asks a question. Every firing starts a session that
knows nothing and re-reads `docs/owner/FROM-OWNER.md` and `docs/owner/QUEUE.md` from scratch. That is
the whole of what "durable" buys, and his warning is kept in the runner's own header: *"the day someone
reads it as 'the work continues' is the day we lose a night to a process that was politely doing
nothing."*

**What a reboot costs, since surviving one is the point:** nothing in flight is resumed. A half-written
branch stays half-written; a subagent mid-build is gone. The next cycle reads the queue and starts
something — and if the queue is wrong it starts the wrong thing. **Keeping the queue true is not
housekeeping, it is the loop's only memory.**

## It is NOT registered, and that is deliberate

A scheduled task is persistent configuration on your machine. It is built, dry-run and proved, and
**one line short of installed**, because installing it is yours to say:

```powershell
$a = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument '-NoProfile -ExecutionPolicy Bypass -File "C:\dev\sukaan property\scripts\owner-loop\run-cycle.ps1"'
$t = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) `
  -RepetitionInterval (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName "sukaan-owner-loop" -Action $a -Trigger $t `
  -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2)) `
  -Description "Re-asks the owner's queue hourly. NOT continuity: each firing re-reads FROM-OWNER and QUEUE."
```

`-StartWhenAvailable` is what makes it survive the machine being asleep at the hour.
`-ExecutionTimeLimit` is two hours against the runner's own one-hour box, so the box fires first and the
service's limit is only a backstop.

## The off switch, in one step (rule 6)

```powershell
Disable-ScheduledTask -TaskName "sukaan-owner-loop"
```

Nothing else. It takes effect before the next firing, needs no argument but the name, and keeps the
definition so `Enable-ScheduledTask` turns it back on.

## Rule 1 is a verdict now, not my behaviour

`queue-has-next.ps1` decides whether anything is still `next`, with **three** answers that must never
be confused:

| exit | meaning | what the task does |
|---|---|---|
| 0 | something is `next` | run one cycle |
| 3 | nothing above the marker is `next` | **disable itself** — an empty queue ends it |
| 2 | the marker is missing, or the file cannot be read | do nothing, **stay enabled**, log why |

**Why 2 is separate from 3:** *"I cannot tell live work from the record"* and *"the work is finished"*
are different answers. A loop that confuses them either runs for ever or goes quiet on the one night
something was actually waiting.

**`QUEUE.md` carries a `LIVE-QUEUE-ENDS-HERE` marker** and only rows above it count. That is a declared
boundary rather than a guess at the file's shape, because both guesses were wrong: reading the whole
file found **seventeen** items "next", seven from rounds finished weeks ago — so rule 1 could never have
fired; and reading only the first table found **one**, because the live queue is two editions deep
whenever a new note lands in front of the old one. **Move the marker down when an edition is finished.**

## Proved both ways

```
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\owner-loop\prove-queue-has-next.ps1
```

Four cases: something next → 0; nothing live next while history still says it → 3; marker gone → 2;
file absent → 2. Planted three ways and each reddens the right case — "always next", "no marker falls
back to the whole file", and "cannot-tell reported as finished".

## The other six rules

2, 3 and 4 are still **my behaviour, not the timer's** — and that is worth your scepticism, because the
timer cannot stop me approving something. What stops it is the rule, and that a stop costs nothing while
a wrong approval costs you money. 5 (a usage limit is not a failure) comes free: a killed cycle simply
leaves the next firing to re-read both files. 6 is the one line above. 7 is the first paragraph of this
file and the first paragraph of the runner.
