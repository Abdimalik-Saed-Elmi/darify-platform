# 09 — `queue-has-next`

**The claim, in one sentence:** at least one table row **above** the `LIVE-QUEUE-ENDS-HERE` marker
carries, in its **status cell** (the third cell of a six-cell row), a word from the live vocabulary —
`next`, `queued` or `NOT STARTED` — and if the marker is missing the gate **refuses** (exit 2) rather
than answering "nothing is next".

**Entry point:**
`powershell -NoProfile -ExecutionPolicy Bypass -File <tree>\scripts\owner-loop\queue-has-next.ps1 [-QueuePath <file>]`
— cwd-independent: the script resolves its own directory with
`Split-Path -Parent $MyInvocation.MyCommand.Path`, so it was run from no particular cwd.

- baseline: `C:\dev\sukaan property\scripts\owner-loop\queue-has-next.ps1`
- monorepo: `C:\dev\darify-platform\docs\scripts\owner-loop\queue-has-next.ps1`

**Carried:** **YES**, unchanged. No path fix was needed, and none was made.

Exit-code vocabulary, from the script's own header: **0** = something is live · **3** = nothing is, so
the loop ends · **2** = the queue could not be read, or the marker is gone — "I cannot tell", which is
a refusal and not a pass.

---

## The script carried across byte-identically

Measured with `git hash-object` (not a timestamp, not `git status`):

| file | docs repo `eb06033` worktree | docs repo `HEAD` blob | monorepo `b77c40f8` |
|---|---|---|---|
| `queue-has-next.ps1` | `5e4d0e3b89195c5168aad8cdb32bd90bd8140e60` | `5e4d0e3b8919…` | `5e4d0e3b89195c5168aad8cdb32bd90bd8140e60` |
| `prove-queue-has-next.ps1` | `d5541af812c977bb3dbd86b9046d6989c922479b` | `d5541af812c9…` | `d5541af812c977bb3dbd86b9046d6989c922479b` |

Both blobs are **equal across the two trees**. The carry is a pure copy; not one line of the gate
changed.

### A correction to the contract's baseline ref

The contract names the docs baseline as `main` at **`5cd61ec8`**. That object **does not exist in the
docs repository**:

```
$ git cat-file -t 5cd61ec8
fatal: Not a valid object name 5cd61ec8
```

The commit whose **message** the contract quotes ("The mailmap takes the owner's ruling") is
**`3882ad6e3f1ea501893cee8ada13b0fb0ec93d73`**, three commits behind the current docs `HEAD`
`eb060333b606e1d569358346004f8142076e87c4`. Every number in this file is therefore named at a ref that
resolves, and the pinned comparison below is pinned at the **monorepo's own blob**, which is the
content the monorepo actually holds and needs no assumption about which docs commit it came from.

---

## The path walk, verified rather than assumed

The script resolves its target as `Join-Path $here "..\..\docs\owner\QUEUE.md"`. Applying that formula
exactly as the script does, in each tree:

| tree | `$here` | the walk lands on | exists |
|---|---|---|---|
| docs repo | `C:\dev\sukaan property\scripts\owner-loop` | `C:\dev\sukaan property\docs\owner\QUEUE.md` | **True** |
| monorepo | `C:\dev\darify-platform\docs\scripts\owner-loop` | `C:\dev\darify-platform\docs\docs\owner\QUEUE.md` | **True** |

The prediction holds: the docs repo was namespaced under `docs/`, so `$here` gained one level and the
same two-level walk lands on `docs/docs/owner/QUEUE.md` — **which is where the file actually is**. The
doubled `docs/docs` is correct, not a defect.

It was also confirmed from the other side: run with **no** `-QueuePath` in the docs repo the gate
returned **exit 0** naming `LANE-1; LANE-2; LANE-3`, which is the live file's current content — so the
default resolution demonstrably reaches the real `QUEUE.md` and is not silently falling back.

---

## Why the verdict is pinned to one blob, and how `QUEUE.md` was kept untouched

**`QUEUE.md` is the owner's live queue and was never written to, in either tree.** Two independent
facts establish that:

1. Every plant was made on a **copy** in the scratchpad, and the gate was pointed at the copy with its
   own **`-QueuePath`** parameter. The gate accepts the queue's path as an argument, so planting
   requires no edit, no copy into place, and no restore.
2. The monorepo's real `QUEUE.md` was hashed before and after the whole plant sequence:
   `3622060a8cf3f0142fa6126f169b5109cec86508c9b1ff069f66adeef821a77f` → unchanged. The docs repo's copy
   was only ever read.

The verdict comparison had to be pinned because **three different contents of `QUEUE.md` exist right
now**, and comparing the trees' live files would have reported a difference about the file rather than
about the carry-across:

| content | blob | what it is |
|---|---|---|
| monorepo `HEAD:docs/docs/owner/QUEUE.md` | `6569937f9d6391fbed5e541738914ac45d16b9c5` | what the monorepo holds (clean: worktree == HEAD) |
| docs repo `HEAD:docs/owner/QUEUE.md` | `5d99b797802e2769defa36b6753f8eb50498c9ce` | one docs commit later |
| docs repo **worktree** | `30f08600d31fcb8da58ec3921749d2037a5e959d` | live owner-instructed lane rows — uncommitted when measured, **since committed as `db6e4f0`** *"Lanes, not a chain: the queue says next again"* |

Re-read after that commit landed: the docs repo's `QUEUE.md` is now clean at blob `30f08600`, and the
**monorepo's copy is still `6569937f`** — unchanged by anything in this link.

Both pinned blobs were materialised with `git show HEAD:./<path>` and then **verified to hash back to
the ref they were taken from** before any verdict was read off them.

> Note taken in passing, because it bites exactly this operation: in `git show`, a **bare** path
> resolves from the **repository root**, which since the merge is the monorepo root. From `apps/api`,
> `git show HEAD:scripts/golden-master/expected-differences.json` exits **128**; `git show
> HEAD:./scripts/...` exits **0**. Where a file of the bare name happens to exist at the root it would
> be read **silently instead**. Neither gate in this link shells out to `git show`; the pinning above
> uses the `./` form.

---

## Baseline — `C:\dev\sukaan property`, docs `HEAD` `eb06033`

| | |
|---|---|
| exit code | **3** on pin A, **3** on pin B |
| artifact | `scratchpad\gate09\gate09-verdicts.json` (`results[]`, `exitCode` captured into `$LASTEXITCODE` on its own line immediately after the call, never read through a pipe) |
| the numbers that are the verdict | pin A (`6569937f`) → exit **3**, `"NOTHING says next - the loop ends here (rule 1)"`; pin B (`5d99b797`) → exit **3**, same message |
| its own prover | exit **0**, **4 of 4** cases ok |

## In the monorepo — `C:\dev\darify-platform`, `b77c40f8`

| | |
|---|---|
| exit code | **3** on pin A, **3** on pin B |
| artifact | same file, same `results[]` |
| the numbers that are the verdict | pin A (`6569937f`) → exit **3**, `"NOTHING says next - the loop ends here (rule 1)"`; pin B (`5d99b797`) → exit **3**, same message |
| its own prover | exit **0**, **4 of 4** cases ok |

`pinnedVerdictsAgree: true` — on identical content the two trees agree on **both** the exit code and
the message, byte for byte, on both pins.

---

## The difference, and the fix

**Nothing differed, and no fix was made.** The gate's script is byte-identical across the trees, the
relative path walk lands on the real file in both, and on pinned content the verdicts are identical.

One difference was observed and is **fully attributed to data, not to the carry**: run with the
default path, the docs repo returns **exit 0** (`3 item(s) say next: LANE-1; LANE-2; LANE-3`) and the
monorepo returns **exit 3**. That is the two trees holding different `QUEUE.md` content — the docs
worktree carries live, uncommitted, owner-instructed lane rows (`30f08600`) that the monorepo's
committed copy (`6569937f`) does not. It is an observation about the queue, not a gate failure: when
both trees are given the same bytes they return the same answer. The dirty docs working tree was left
exactly as found.

---

## The plant

Three plants plus one control, all in the **monorepo**, all through the **monorepo's own copy of the
gate**, all on a **copy** of the monorepo's committed blob `6569937f`. Artifact:
`scratchpad\gate09\gate09-plants.json` (`allPlantsBehavedAsClaimed: true`).

The sentence the plants are on the side of: *a row above the marker whose status cell says `next`.*
The gate's unplanted answer is exit 3 ("nothing is next"), so the plant on the side of the claim is to
**make something be next** and require the gate to notice.

| step | the plant | assertion that it landed | verdict |
|---|---|---|---|
| 0 clean | none — the committed blob | `sha256 217125582d0d35eaff8ef8ee15ea6e4861d5d9bb9ce76bd3c7dcbfb18425ed5d`, pristine | **exit 3** `NOTHING says next` |
| **1** | `\| PLANT-1 \| a planted live item \| next \| … \|` inserted **above** the marker | row found **1** time, above the marker: **True** | **exit 0** — `1 item(s) say next: PLANT-1 (next)` |
| **2** | the **same row**, status cell changed `next` → `**LANDED** 0000000` — the claim's absence | dead row **1**, live row **0** | **exit 3** `NOTHING says next` |
| control | the same `next` row inserted **below** the marker | present below the marker: **True** | **exit 3** — the boundary is honoured, the row is not matched as prose |
| **3** | every `LIVE-QUEUE-ENDS-HERE` line **removed** | marker lines remaining: **0** | **exit 2** — *"the marker is GONE … I cannot tell live work from the record"* |
| 4 removal | back to the unplanted blob | `sha256` equals pristine: **True** | **exit 3** — green again, file byte-identical |

**The plants reddened it.** Plant 1 flipped the verdict 3 → 0 on one planted row; plant 2 flipped it
back by changing only that row's status cell, which is the claim's own absence; plant 3 proved the
marker's removal **refuses with exit 2 and never guesses exit 3** — the distinction the gate exists
to keep. The control proves plant 1 was not a prose match: the identical row below the marker leaves
the verdict at 3.

Every plant was asserted to have **landed** by reading the file back and counting the planted row
before the gate's answer was believed, and the removal was proved by sha256 equality with the
pristine fixture, not by a timestamp.

---

## Its own prover

`prove-queue-has-next.ps1`, run in **both** trees:

| tree | exit code | cases |
|---|---|---|
| docs repo `eb06033` | **0** | **4 of 4 ok** |
| monorepo `b77c40f8` | **0** | **4 of 4 ok** |

Identical output in both, case for case:

```
  ok    something is next                                -> exit 0
  ok    nothing live is next, history still says it      -> exit 3
  ok    the marker is gone                               -> exit 2
  ok    the queue file does not exist                    -> exit 2

queue-has-next proof: PASS (4 cases; next, nothing-next and cannot-tell are three different answers)
```

The prover builds its own fixtures in `$env:TEMP` and removes them; it never reads the real
`QUEUE.md`. It does not replace the plants above — it uses synthetic four-row fixtures, where the
plants above were made on the **real queue's bytes**, 283 lines with two marker occurrences and a
mixture of six-cell and three-cell tables, which is where the 11-vs-9 column bug the script's comments
describe actually lived.

## Skips

**None.** Four prover cases ran in each tree, six planted/control readings ran in the monorepo, four
pinned verdict readings ran across the two trees. Nothing was skipped, and no measurement was taken
from a timestamp or from `git status`.
