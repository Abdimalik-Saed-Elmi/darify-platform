# F13, the loop's briefing fix, reviewed: NOT FIT — eight defects, and it was right on all of them

24 November 2026, 02:46. Reviewed by an agent that wrote none of it, against asserted blobs
(`run-cycle.ps1` `40f0795`, `prove-cycle-prompt.ps1` `727619d`, both re-hashed at the end of the
review and unchanged during it). **Verdict: NOT FIT to land as it stands.**

It confirmed the two underlying defects and the stdin channel independently against the real binary —
and then took the fix apart. Two things it reported about its own conditions, because they matter:
the scheduled task was `Running` while it worked, and **the change grew under it** (its brief named
four files; the tree had also gained `.gitignore`, the README, the queue and the findings doc). It
read them and its verdict covers them. That is the right way to handle a moving target, and it is
recorded here as such.

## The four that mattered — all fixed in the same cycle, each re-proved

**1. The prover's headline claim was false, and it proved it with an N+1 plant.**
The file printed *"the whole prompt reaches the cycle"* while checking **two of the prompt's six
sentences** with `-like` probes. The review deleted `Every gate runs exactly as it runs now, and
nothing lands on its own author's verdict.` from the runner's prompt — asserting the plant landed by
SHA-256 first (`F42462A98B3B -> 88EC66F7D50C`) — and the proof still said **PASS**. Its sentence is
the whole argument: *"A cycle that is never told 'nothing lands on its own author's verdict' lands its
own gate fix on its own review."*

Fixed in two parts, because **whole-prompt equality alone does not catch this plant either** —
deleting a sentence shrinks both sides of the comparison, so equality stays green. So the prover now
does both: equality against the prompt **parsed out of the repository's own runner**, and a named list
of the **eight load-bearing rules** the box rests on. The review's own plant now reddens:

```
  WRONG the runner's prompt no longer carries: nothing lands on its own author's verdict
cycle-prompt proof: FAIL (1 of 8 load-bearing rules are MISSING FROM THE PROMPT ITSELF - the
                          channel is not the problem, the briefing is)
```
exit 1, read directly and not through a pipe.

**2. The exit-4 refusal failed open in the one failure mode it names, and the runner then logged a
false delivery.** On Windows PowerShell 5.1 `Get-Content -Raw` returns `$null` for a **zero-byte**
file, so `$written.Trim()` threw `InvokeMethodOnNull`, the `if` was skipped, execution continued, and
`cycles.log` recorded *"the full prompt, 614 chars, handed over on stdin"* while the child was handed
**zero bytes** — and the runner exited **0**, so the scheduler called it success. **That is the shape
of the very bug this change exists to kill.** The review measured it in isolation and then end to end
with the write planted to produce nothing (`F42462A98B3B -> 90D95538D678`): `RUNNER EXIT CODE = 0`,
`child-stdin.txt length = 0`, and the delivery line in the log.

Its mitigating measurement, which it went and got rather than assumed: `claude -p` with empty stdin
exits 1 with `Error: Input must be provided either through stdin or as a prompt argument when using
--print`, so the *cycle* does not run unbriefed — what breaks is the runner's own refusal and verdict.

Fixed with `[IO.File]::ReadAllText` plus an `IsNullOrEmpty` guard before any `.Trim()`, and byte-exact
equality. **Plant P4** writes the prompt file empty and demands four things: exit 4, no child launched,
no delivery line in the log, and a stated reason.

**3. The refusal was untested — it could be deleted entirely and the prover stayed green.**
The review gutted it (`$written = ""` → `$written = $prompt`, plant asserted `-> 45D091DC6A02`) and got
PASS. *"An unproven guard that is broken is worse than no guard, because README rule 8 and the findings
doc both sell it as 'a mis-briefed cycle is refused'."* P4 covers it: gut the assert and P4 reddens.

**4. "Fifteen command-line arguments" was wrong by a factor of seven.** It is 104 whitespace-separated
tokens plus `-p` = **105**. The figure came from a one-sentence test prompt and was reported for the
real 614-character one — inside a table headed *"Reproduced against an argument-echoing child"*. The
same table's *"stdout: (empty)"* row was not reproducible either: measured properly the old shape
answers from the head of the prompt (`Understood - standing by`) and the tail's token never appears.
**The conclusion survived; the reported evidence did not.** Corrected in the findings doc, the README
and the queue.

## Also found, also fixed

- **One fixed prompt filename, on a machine where cycles overlap.** Not hypothetical: the 23 Nov 18:19
  cycle logged neither an exit line nor the over-the-hour line, and memory carries *"two sessions, one
  machine"*. Measured: the second cycle's `Set-Content` **fails** on the first child's open handle, and
  with no `-ErrorAction Stop` the failure is non-terminating, so the assert then compares a **stale**
  file — either passing and running cycle B on cycle A's briefing while the record says otherwise, or
  failing with *"THE PROMPT DID NOT SURVIVE being written"*, which misdiagnoses a lock as a short
  write. Now a name per cycle carrying the time and the PID, which also makes the promise *"what this
  cycle was told is answerable afterwards"* true for more than the most recent cycle.
- **A failed launch logged nothing and reported success.** `Start-Process` failure is non-terminating,
  so `$p` stayed `$null`, both `$p.Handle` and `$p.WaitForExit` threw to a stderr the scheduler
  discards, neither log branch ran, and the script exited 0. Now caught, logged, exit 5. The review
  names this as a candidate for the 18:19 anomaly — a candidate, not a diagnosis.
- **The prover aborted with no verdict line at all** the instant the runner wrote to stderr:
  `$ErrorActionPreference = "Stop"` turns a native command's `NativeCommandError` terminating, so with
  the defect-2 plant in place it exited 1 printing no case lines and **no `FAIL` summary**. Fail-closed
  on the exit code, but the two channels disagreed — against the house rule that they must agree. Now
  `Continue`. It also meant the exit-4 path could never have been proved by that prover.
- **The BOM.** `Set-Content -Encoding utf8` on 5.1 writes `EF BB BF`, and `Get-Content -Raw` decodes it
  away, so the old assert could not see what it was shipping. Found before the review returned and
  confirmed by it in the delivered bytes; the review added the measurement I had not — the real CLI
  obeys a BOM'd prompt, so it was cosmetic, not a briefing loss. Now BOM-less `UTF8Encoding $false`.

## A claim of mine it killed as a tautology

*"The pass case runs the runner's own bytes, asserted by SHA-256 equality, so the prompt cannot drift
between the runner and its proof."* The hash was taken immediately after `Copy-Item $runner -> $copy`
and compared with `$runner` — **a copy compared with the source it had just been copied from, with
nothing in between. It can never fail.** The review demonstrated it by planting a runner in its own
scratch tree and still getting *"pass: the runner's own bytes -> all checks green"*. What actually ties
the proof to the repository's runner is that the path is resolved from `$MyInvocation`. The claim is
**withdrawn** from the README and the findings doc; the prover now ties itself to the repository by
parsing the prompt out of it, which is a real tie.

## What it cleared

The stdin channel, measured end to end against the real binary (`MANGO-4412`, `PAPAYA-9015`, and a
tail-only instruction obeyed through the runner's exact byte format). `$null = $p.Handle` as real and
necessary — same child, exit 7: `ExitCode WITH handle cached = [7]`, `WITHOUT = []`. The six-launch
scope as a count rather than a flourish, with the note that *"claude kept the word `Read`"* is inferred
while *"the tail never arrives"* is measured. `-ClaudeExe` opening no hijack — it tested whether the
current directory beats `PATH` for an unqualified name under the new redirect-driven `CreateProcess`
path, and it does not. And no side effects: `cycles.log`'s hash identical before and after three prover
runs, no task created, no `cycle-prompt-*.txt` in the repo, scratch under `%TEMP%` removed on PASS and
deliberately kept on FAIL with its path printed. Its three plants it called good work, each reddening
exactly one named check and no others.

## It is still not fit, and that is the honest line

**Every correction above is my own work, judged by my own prover.** By the house rule F13 cannot be
cleared by me, nor by the review that prompted it. Three smaller things stay open: the README's *"it is
NOT registered, and that is deliberate"* section now contradicts its own rule 8 and the task being
`Running`; `findstr` in the stand-in child caps the prompt near 8 KB and will redden for reasons that
have nothing to do with the runner if it grows; and **too many runner outcomes still collapse into
exit 0**.
