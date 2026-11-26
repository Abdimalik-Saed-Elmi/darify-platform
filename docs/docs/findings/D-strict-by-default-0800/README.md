# D — strict by default, and the control that shows what the default used to say

**26 November 2026, 07:5x–08:0x.** The owner's ruling D:

> **YES, the default path refuses an exempted lane.** *"A reader who runs the gate without
> `--require-all` is told everything is fine"* while zero reports exist in git. **A gate whose
> default answer is reassuring about nothing is the whole family we have spent two weeks closing.
> Strict by default; the exemption is asked for explicitly, by name, with a reason.**

## The control first, because the claim is about the old behaviour

Before anything was changed, the gate **as committed** (`HEAD:apps/api/scripts/m2/check-lane-report-committed.mjs`,
extracted with `git show` and run as its own file) was pointed at this same ref with **no flags**:

| run | verdict | exit |
|---|---|---|
| **the gate BEFORE D, no flags** — `control-gate-BEFORE-D-no-flags.txt` | **PASS** | **0** |

and the line under it reads `1 published claim(s) - 0 with a committed report - 1 WITHOUT
(1 exempt with a reason, 0 refused)`. **So the default path answered PASS, exit 0, over a coverage
claim that git holds no report for.** That is the defect, measured rather than argued.

## The four runs after the change, same ref, same cwd, the real process

| run | verdict | exit | file |
|---|---|---|---|
| `--prove` (the pure judge, untouched by D) | PASS, **14 of 14** | 0 | — |
| **no flags — the default** | **FAIL** | **1** | `gate-default-strict.{json,txt}` |
| `--honour-exemption m2-core-manager` | PASS | 0 | `gate-honoured-by-name.{json,txt}` |
| `--honour-exemption m2-not-a-lane` (named, no reason behind it) | **CANNOT ANSWER** | **2** | `gate-named-with-no-reason-exit2.txt` |

**The second row is D.** The same ref that answered PASS now answers FAIL, and the refusal names
the lane and says what is missing.

**The third row is what the owner left open deliberately** — the exemption still exists, and it
still changes the **verdict only**: the honoured run prints `1 WITHOUT (1 exempt with a reason, 0
refused)` exactly as before, so the number is as visible under an exemption as without one. What
changed is that somebody has to ask for it, in writing, by name.

**The fourth row is the half of D that is easy to miss.** *"By name, with a reason"* has to be
enforceable, or it is a convention. A lane named on the command line with no written reason behind
it in `lane-report-exemptions.json` makes the gate exit **2** — it could not answer — and 2 is
never reported as a pass.

## Why `--prove` could not have caught this, and it is the same lesson as 02:18

`--prove` puts synthetic fact-sets through `judge()`, which is pure and which **D does not touch**.
The defect was in how the *process* assembled `exemptLanes` before calling `judge()` — reading a
file by default and honouring everything in it. **A pure judge proves only where it is pure**, so
the two runs above are of the real process, from the repository root, against a real ref, with the
exit code captured on its own line. The 02:18 finding (`--full-tree`) was the same shape: 14 of 14
prove arms green while the real process went green from one directory down.

## What `--require-all` means now

It is kept, because call sites pass it, and it now **asserts the default** rather than changing it.
Asking for both at once (`--require-all --honour-exemption x`) exits 2: one run cannot mean both.
