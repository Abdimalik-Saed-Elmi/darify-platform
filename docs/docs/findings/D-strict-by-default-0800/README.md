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

---

## The gate set, run on the ref that is landing

Every verdict below is an exit code from the tool's own process or a field in its JSON report.

| gate | exit |
|---|---|
| `coverage-all-groups.mjs --prove` | **0** — 9 of 9 |
| `check-lane-report-committed.mjs --prove` | **0** — 14 of 14 |
| `check-run-evidence.mjs --prove` | **0** — 16 of 16 |
| `plant-lane-report-gate.mjs` | **0** — **11 of 11**, source hash unmoved |
| `plant-run-evidence-wiring.mjs` | **0** — 8 of 8 arms, 9 of 9 invariants |
| `measure-worker-capacity.mjs --prove` | **0** |
| `prove-route-claims-gate.mjs` (J) | **0** — 6 of 6 |
| `check-route-claims-have-reports.mjs --ref HEAD` (J) | **0** — every claim names a report in the ref |
| `check-psql-stops-on-error --prove` | **0** |
| `check-no-cached-gates --prove` | **0** |
| `check-no-dist-tests-undeclared --prove` | **0** |
| **`check-lane-report-committed.mjs --ref HEAD`, DEFAULT** | **1 — RED, and that is D working** |
| `prove-no-skipped-gates.mjs` | **1, but every case says CANNOT ANSWER** — see below |

### The red one is the ruling, not a regression

`m2-core-manager` has a tracked `expected-differences-core-manager.json` on `main` — a published
coverage claim — and **git holds no comparator report for it.** Before D the default honoured the
written exemption and answered PASS, exit 0. **It now answers FAIL, exit 1, and names the lane.**

**The one thing that makes it green honestly is re-taking that lane with its report committed**,
which is the sibling of what this cycle just did for `m2-core-admin` in about 25 minutes. Until
then a caller who wants the narrowed run asks for it by name:
`--honour-exemption m2-core-manager`.

**The call site is unaffected.** `run-comparator-<lane>.sh` already treats this gate's exit code as
informational and takes its verdict from `check-run-evidence.mjs`, which answers for one lane only
— and `plant-run-evidence-wiring.mjs` is 8 of 8 arms and 9 of 9 invariants on this ref.

### `prove-no-skipped-gates` could not run here, and it says so case by case

All nine of its cases report `'turbo' is not recognized` — `pnpm exec turbo run lint --dry=json`.
**No worktree root on this machine has `turbo` installed**, checked at `darify-platform`,
`m2-core-admin`, `m2-coverage` and `p5-p7`. So this is the machine, not the ref: **this landing
touches no `turbo.json`, no `package.json` and no `gate-tasks.json`** — only
`apps/api/scripts/m2/*` and documents, 58 paths, listed by `git diff --name-only origin/main HEAD`.

**And one thing about that prover worth writing down rather than fixing mid-cycle: it exited 1.**
Its own baseline case reads *"expected green before any plant, got exit 2"* — it knew it could not
establish a baseline — and the process still answered **FAIL** rather than **CANNOT ANSWER**.
A prover that cannot run reporting a failure is the same family as a gate that passes vacuously,
one sign over. Recorded here; not changed in this cycle, because it is not what the cycle was for.
