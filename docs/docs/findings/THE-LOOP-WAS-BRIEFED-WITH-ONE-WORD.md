# The loop was briefed with one word

**Found 24 November 2026, 02:19, by the cycle it happened to.** The hourly task has launched six
cycles. Every one of them was handed the single word `Read` instead of the 614-character instruction
the runner holds — including the rules about money, about not landing on one's own author's verdict,
and about writing one line per cycle. **Measured, not inferred:** this cycle is the sixth, and the
prompt it received was `Read`.

## The mechanism

`scripts/owner-loop/run-cycle.ps1:77`, as it stood:

```powershell
$p = Start-Process -FilePath "claude" -ArgumentList @("-p", $prompt) -NoNewWindow -PassThru
```

Windows PowerShell 5.1 joins an `-ArgumentList` array with spaces and **does not quote the
elements**. The child's command line therefore became

```
-p Read docs/owner/FROM-OWNER.md, then docs/owner/QUEUE.md, and carry on from ...
```

and `claude` took `Read` as the value of `-p`. Reproduced against an argument-echoing child:

| shape | what the child received |
|---|---|
| `@("-p", $prompt)` | **105 arguments** — `-p`, `Read`, `docs/owner/FROM-OWNER.md`, `then`, … (104 whitespace-separated tokens plus `-p`; an earlier version of this file said *fifteen*, which was measured on a one-sentence test prompt and reported for the real one — the review caught it) |
| `@("-p", '"' + $prompt + '"')` | **2 arguments** — `-p`, and the whole prompt |

And against the real CLI, with a prompt whose only correct answer lives in its **tail**
(`print exactly this token: ZEBRA-7731`). **One correction to this table, from the review:** the
old shape's stdout was reported here as *empty*, which came from a run whose stdin was left open and
which therefore hung. Measured properly it is not empty — the session answers from the head of the
prompt (`Understood - standing by`) and the tail's token never appears. The conclusion is the same;
the reported evidence was not.

| shape | stdout | token present |
|---|---|---|
| `@("-p", $prompt)` | *(no answer derived from the tail)* | **no** |
| the prompt as one argument | `ZEBRA-7731` | **yes** |
| `@("-p")` with the prompt on **stdin** | `ZEBRA-7731` | **yes** |
| `@("-p")` with **empty** stdin | *(empty)* | **no** — the negative case, so the test above proves something |

The sharpest evidence came from a child session asked to print back what it had been given. Under the
old shape it answered, unprompted: *"the prompt I received is the single word `Read` — the rest of the
sentence never reached me."* That is the defect reporting itself.

## Why nobody saw it

**A cycle told one word looks exactly like a cycle told everything.** The sessions read `MEMORY.md`
and the owner's two files on their own, found the live item and worked on it, and wrote a cycle line —
so the log looked like a briefed loop. It was working from standing memory, not from the channel.
**That is luck, and luck is not a channel.** The 01:18 cycle's own page is good work done on one word.

And it could not have been checked from outside: nothing recorded what a cycle had been handed. That
is why the fix keeps the prompt on disk.

`run-cycle.ps1` has exactly one commit — `7a4b8b2`, 19 Nov 01:47 — and the line was in it from
birth and never changed. So the scope is countable rather than rhetorical: **six launches in
`cycles.log`** (`grep -c "starting one cycle in"` = 6, at 23 Nov 18:19 / 19:18 / 20:18 and 24 Nov
00:18 / 01:18 / 02:18), all under the same bytes. The seventh log entry, 19 Nov 01:46, is
`WhatIf` and launched no child.

## The second defect in the same file

Every exit line in `cycles.log` ends in nothing:

```
2026-11-23 19:26:24  the cycle exited
2026-11-24 01:53:44  the cycle exited
```

`$p.ExitCode` is **empty** after `$p.WaitForExit(<ms>)` on a `Start-Process -PassThru` process unless
the handle has been cached first. Proved on a child that exits 7: without `$null = $p.Handle` the
property reads `<>`; with it, `7`. **The loop has never been able to say how a cycle ended** — which
also means a cycle that crashed and a cycle that finished have been indistinguishable in the log.

## The fix

The prompt is no longer on the command line at all. It is written to `last-cycle-prompt.txt`,
**asserted to have round-tripped** (and the cycle refused, exit 4, if it did not), and handed over on
stdin with only `-p` on the command line. stdin has no quoting question, survives quotes and
newlines, and is not capped at the command line's 8191 characters. The handle is cached before the
wait, so the exit code is loggable.

Keeping the prompt on disk is deliberate: **"what was this cycle actually told" is now answerable
after the fact**, which it was not.

## It is a verdict, planted three ways

`scripts/owner-loop/prove-cycle-prompt.ps1`, in the shape of `prove-queue-has-next.ps1`. It drives
**the runner's own bytes** — the pass case copies `run-cycle.ps1` into a scratch tree and asserts the
copy's SHA-256 equals the original's, so the prompt cannot drift between the runner and its proof —
and each plant asserts its own edit landed before any result is believed.

```
  ok    pass: the runner's own bytes               -> all four checks green
  ok    P1: the prompt back on the command line    -> reddened: only -p on the command line
  ok    P2: the child's stdin fed an empty file    -> reddened: the prompt's TAIL arrived; the money rule arrived
  ok    P3: the handle touch removed               -> reddened: the child's exit code logged
```

The four checks are: `-p` alone on the command line · the prompt's **last sentence** arrived · the
**money rule** arrived · the child's exit code reached the log. The tail is checked rather than the
head **because the head is what the defect delivered** — a check on the first words would have been
green throughout.

## Proved end to end, through the real runner and the real CLI

The prover uses a stand-in child, so it proves the plumbing and not the CLI. That gap is now closed
separately: the **runner's own bytes** (SHA-256 asserted) were run against a sandbox repo whose
`FROM-OWNER.md` said only *"print `HANDOVER-OK <the last six words of the prompt you were given>` and
stop"*. A real `claude` session, launched by the real runner over the real stdin handover, printed

```
HANDOVER-OK item marked next, end the loop
```

Those six words exist only in the **tail** of the 614-character prompt. Under the old shape the
session received `Read`. And the log line it produced is the first in the loop's history to carry a
code:

```
2026-11-24 02:42:22  the cycle exited 0
```

## A defect in the fix, found before the review returned — and it is mine

`Set-Content -Encoding utf8` on Windows PowerShell 5.1 writes a **UTF-8 BOM**. The end-to-end run
confirms it reaches the child: the handed-over file's first bytes are `ef bb bf`, 619 bytes for a
614-character prompt.

**And the round-trip assertion cannot see it.** It reads the file back with `Get-Content -Raw`, which
*decodes* the BOM away, so `$written -eq $prompt` is satisfied while the child still receives three
stray bytes. That is the same family as the defects this gate keeps finding: **the check names one
thing and is satisfied by another.** It did no harm here — the session answered correctly — but the
assertion is weaker than it reads.

The fix is `[IO.File]::WriteAllText($f, $prompt, (New-Object System.Text.UTF8Encoding $false))` plus a
prover check on the handed-over **bytes** rather than the decoded string.

## One thing observed and not diagnosed

The 23 Nov 18:19 cycle logged neither an exit line nor the over-the-hour line, so the runner did not
reach its own `finally`. The process was ended from outside. Not investigated; recorded so it is not
mistaken for a clean cycle.
