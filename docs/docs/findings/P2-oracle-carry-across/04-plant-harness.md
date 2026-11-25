# 04 — the plant-and-assert harness (`harness/plant.mjs`)

**The claim, in one sentence** — written down before anything was planted, because this gate's plant
has to be on the side of it:

> **A plant that fails to apply is caught, not mistaken for a guard that holds.**

So the plant that tests **this** gate is a plant that **cannot apply**, and the gate passes by
**refusing** — exit **3**, with the gate it was pointed at never run — not by going green.

**Entry point:** `node harness/plant.mjs --self-test [--json]` (= `npm run plant:self-test`) for its
own prover, and
`node harness/plant.mjs --json --file <p> --find <t> --replace <t> -- <command…>` for a plant.
cwd = the web app root in both trees.

- baseline: `C:\dev\sukaan-wt\b13-land-web`
- monorepo: `C:\dev\darify-platform\apps\web`

**Carried:** **YES**, unchanged. No path fix was needed, and none was made.

Exit-code vocabulary, from the file's own header, and note that it is **inverted** — a plant
*succeeds* when the gate it ran goes red:

| | |
|---|---|
| **0** | the fault was planted and the gate caught it |
| **1** | the fault was planted and the gate stayed **green** — a hole |
| **2** | the gate could not run, was not green first, or this tool's own self-test failed |
| **3** | the fault was **NOT planted** — no match, or many — *the failure this file exists for* |
| **4** | the file could not be restored |

The header also says which number lies: *"`0` is the one exit a caller must not take at face
value."* Every `0` below is therefore carried with its artifact, and the two refusals are read as
**3**, not as "non-zero, so it failed".

---

## Baseline — `C:\dev\sukaan-wt\b13-land-web`, web `spike/b21-ui` at `9b80e0e`

| | |
|---|---|
| exit code | **0** (`EXIT=$?` immediately after the run) |
| artifact | `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3b\04-base-selftest.json` |
| `check` | `"plant-self-test"` |
| `ok` | `true` |
| `cases` | **21** |
| `failures` | **0** (empty array) |

## In the monorepo — `C:\dev\darify-platform`, `main` at `b77c40f8`

| | |
|---|---|
| exit code | **0** |
| artifact | `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3b\04-mono-selftest.json` |
| `check` | `"plant-self-test"` |
| `ok` | `true` |
| `cases` | **21** |
| `failures` | **0** (empty array) |

Also through the package script, which is how it is discoverable:
`npm run plant:self-test` → exit **0**, `plant self-test: 21 case(s), 0 failure(s)`, artifact
`…\scratchpad\l3b\04-mono-npm.txt`.

The `cases` figure is **derived, not typed** — the file's own comment at line 365 records that it
used to be a hardcoded `11` beside 12 call sites, "an unmeasured figure reported by the tool built
to stop unmeasured figures being reported". 21 on both sides is therefore a count, not a constant.

## The difference, and the fix

**Nothing differed** in the verdict, and no fix was made. `repoRoot = path.resolve(here, "..")`
(line 101) is the web app root in both trees, `--file` is resolved against `--cwd` which defaults to
it, and the only external commands it spawns are `where` (its `resolves()` probe, line 175) and the
gate command itself — neither of which is addressed by a repository-relative path.

**But the move did change this gate's environment in exactly the way its own header predicted**, and
it is the one place in my four where that mattered, so it was measured rather than reasoned about.

The header, written 19 November 2026:

> `core.autocrlf` is true here, locally and globally, and neither repository has a `.gitattributes`
> — so line endings belong to the CHECKOUT and not to the file, and **on a fresh clone files that
> are LF on this disk are CRLF**.

`C:\dev\darify-platform` **is** that fresh clone. The blobs are equal; the bytes on disk are not:

| file | baseline on disk | monorepo on disk |
|---|---|---|
| `harness/plant.mjs` | 28823 B, 0 CRLF, **512 bare LF** | 29335 B, **512 CRLF**, 0 bare LF |
| `harness/diff-guard.mjs` | 19904 B, 0 CRLF, 398 bare LF | 20302 B, 398 CRLF, 0 bare LF |
| `harness/lint-ratchet.mjs` | 5549 B, 0 CRLF, 130 bare LF | 5679 B, 130 CRLF, 0 bare LF |
| `harness/allowlist.json` | 139956 B, 0 CRLF, 842 bare LF | 140798 B, 842 CRLF, 0 bare LF |
| `harness/lint-baseline.json` | 29019 B, 0 CRLF, 794 bare LF | 29813 B, 794 CRLF, 0 bare LF |
| `harness/colour-layers.mjs` | 50076 B, 941 CRLF, 0 bare LF | 50076 B, 941 CRLF, 0 bare LF |

Every one of those files is the **same git blob** in both trees (`git hash-object` of the working
file equals `git rev-parse HEAD:<path>` on both sides, and the two sides' ids are equal), and both
worktrees report `git status` clean. The divergence is the checkout: these are agent-authored files
whose blobs are LF, left LF on disk in the long-lived worktree and converted to CRLF by the clone.
`colour-layers.mjs` is the exception because its blob already holds CRLF.

**Why that is this gate's business and not a footnote.** `plant.mjs` exists because a multi-line
`"\n"` anchor **silently no-ops** against a CRLF file in node — the one unsafe cell in its own
table. The move flipped exactly the files that were LF. A multi-line plant written against the
baseline and re-run in the monorepo is therefore the discriminating case, and if `needleRegex` had
not been line-ending-agnostic, every such plant in the monorepo would come back green and be read as
a guard that holds. That is plant 3 below.

**Nothing was done about the EOL difference, deliberately.** The header is explicit that adding a
`.gitattributes` declaring `* -text` or `eol=crlf` "would turn every one of them into a whole-file
diff, retroactively", and that it is "a deliberate decision for whoever owns the repository layout,
not a clean-up to be done in passing". It is reported, not fixed.

## The plant

Three plants. The first two are the plant this gate's claim is about; the third is the carry-across
risk the move introduced.

### Plant 1 — the plant that cannot apply (the one on the side of the claim)

**The sentence:** *a plant that fails to apply is caught, not mistaken for a guard that holds.* So:
an anchor that is not in the file, pointed at a gate that is **green**, where a tool that did not
check would run the gate, see green, and report a guard that holds.

```
node harness/plant.mjs --json --file app/dashboard/admin/page.tsx \
  --find 'THIS_ANCHOR_IS_NOT_IN_THE_FILE_04' --replace 'const PLANT_04 = 1;' \
  -- node harness/colour-layers.mjs
```

| | baseline | monorepo |
|---|---|---|
| exit code | **3** | **3** |
| artifact | `…\scratchpad\l3b\04-base-plant1.json` | `…\scratchpad\l3b\04-plant1.json` |
| `status` | `"not-planted"` | `"not-planted"` |
| `reason` | `"no-match"` | `"no-match"` |
| `count` | **0** | **0** |

The monorepo artifact's `why`, in full, because the sentence is the gate:

> `PLANT DID NOT APPLY: --find matched nothing in app/dashboard/admin/page.tsx. The gate was NOT
> run, because a plant that does not apply proves nothing. (Newlines in --find match CRLF or LF, so
> this is a real mismatch, not a line-ending one.)`

**The assertion that the plant did *not* land** — which is what "it landed" means for an inverted
plant, and it is asserted, not assumed:

- SHA-256 of `app/dashboard/admin/page.tsx` before and after:
  `064bc01e3432a8b5592b1fdf7b5201d9ceab1efe336cd70098ed474309d7b0f6`, both times. The file was
  never written: `plantInto` (line 140) returns before any disk write, and the refusal precedes the
  baseline gate run by design (the header records that the order used to be the other way round,
  which made the sentence "The gate was NOT run" **false**, and that a reviewer caught it).
- The gate the plant pointed at (`colour-layers`) is **green** in this tree — exit 0, 0 violations,
  recorded in `07-colour-layer-guard.md`. So a tool that skipped the apply-assertion would have run
  it, read 0, and reported a holding guard. This one refused instead.

### Plant 2 — the other way to fail to apply

```
node harness/plant.mjs --json --file app/dashboard/admin/page.tsx \
  --find 'const' --replace 'const /*p*/' -- node harness/colour-layers.mjs
```

| | baseline | monorepo |
|---|---|---|
| exit code | **3** | **3** |
| artifact | `…\scratchpad\l3b\04-base-plant2.json` | `…\scratchpad\l3b\04-plant2.json` |
| `status` | `"not-planted"` | `"not-planted"` |
| `reason` | `"many-matches"` | `"many-matches"` |
| `count` | **61** | **61** |

> `PLANT DID NOT APPLY: --find matched 61 places in app/dashboard/admin/page.tsx. Narrow it: a plant
> must change one known thing.`

**61 on both sides is the measurement that matters here**, not just the exit code: the count comes
from `needleRegex` run over the file's real bytes, so it is evidence that the matcher sees the same
file in both trees. File untouched, same SHA-256 as above, verified after both refusals in both
trees.

### Plant 3 — the carry-across discriminator: a multi-line LF anchor against a CRLF file

**The sentence:** *the needle is matched line-ending-agnostically, so a multi-line plant does not
silently no-op on a file the checkout made CRLF.* This is the original sin recorded in the header —
19 November 2026, `hooks/useCompanyBranding.ts`, a plant that "came back green" because the edit had
never applied — and it is the case the move put back on the table.

In the monorepo, against `app/dashboard/admin/page.tsx`, which is **441 CRLF, 0 bare LF** on disk,
with a three-line anchor written with bare `\n`:

```
node harness/plant.mjs --json --file app/dashboard/admin/page.tsx \
  --find '"use client";<LF><LF>import type { UtilityUsage } from "@/components/utility/UtilityUsageSection";' \
  --replace '"use client";<LF><LF>const PLANT_04_MULTILINE = "bg-[var(--brand)]";<LF>import type { UtilityUsage } from "@/components/utility/UtilityUsageSection";' \
  -- node harness/colour-layers.mjs
```

| | |
|---|---|
| exit code | **0** |
| artifact | `…\scratchpad\l3b\04-plant3.json` |
| `status` | `"as-expected"` |
| `planted` | `true` |
| `gateExit` | **1** |
| `expected` / `observed` | `"red"` / `"red"` |

**It landed, and this is the assertion the whole file exists to make**: `plant.mjs` wrote the file,
read it back, and compared buffers (`bytesChanged`, line 125) before believing anything. Two
independent witnesses agree:

- the gate's own count moved, **549 → 550** layer token references;
- the refusal names **line 3** — `app/dashboard/admin/page.tsx:3 names --brand … inside a company
  surface` — which is where the planted line went, so the multi-line anchor matched at the right
  place and not merely somewhere.

Had `needleRegex` escaped the newline literally instead of turning each into `\r?\n` (line 106), the
match count would have been 0, the result would have been exit **3**, and the honest reading would
have been "could not test". It was 1 match, so the one unsafe cell in the header's table is closed
in the monorepo too.

**Removal, and the proof it is gone:**

- `"restored": true` from the tool, and not taken on its word: SHA-256 of the file after the restore
  is `064bc01e3432a8b5592b1fdf7b5201d9ceab1efe336cd70098ed474309d7b0f6`, the same as before all
  three plants.
- EOL after the restore: **441 CRLF, 0 bare LF** — unchanged. This is worth stating because the
  header warns that a careless edit "strips the CRs from the WHOLE file as a side effect of changing
  one line"; `dominantEol` (line 130) wrote the replacement with CRLF and the restore put the
  original buffer back, so neither happened.
- `git status --porcelain apps/web/` in `C:\dev\darify-platform` lists only
  `M apps/web/harness/diff-guard.mjs` (gate 06's path fix). None of the three plant targets appears.
- The gate green again: `colour-layers` exit **0**, `references` back to **549**, artifact
  `…\scratchpad\l3b\07-mono-after.json`. Green → red → green.

**The baseline worktree was left exactly as found.** Plants 1 and 2 were run there and both refuse
before any write; `git status --porcelain` in `C:\dev\sukaan-wt\b13-land-web` is **empty** after
them, and the target file's SHA-256 is unchanged. Plant 3 was deliberately **not** run in the
baseline, because it writes, and the contract forbids writing in the baseline worktrees. Nothing had
to be restored there, so there is no restore to prove — the relevant measurement is the empty
`git status`, and it was taken.

## Its own prover

`selfTest()` runs **on every invocation**, not only under `--self-test`: `main()` calls it at line
482 and exits **2** with *"plant: COULD NOT RUN - its own self-test failed, so no verdict of its own
can be trusted"* if it fails. So every `3` and every `0` recorded above is already behind a passing
21-case self-test.

| | baseline | monorepo |
|---|---|---|
| `node harness/plant.mjs --self-test --json` | exit **0**, `cases` 21, `failures` 0 | exit **0**, `cases` 21, `failures` 0 |
| `npm run plant:self-test` | — | exit **0**, "21 case(s), 0 failure(s)" |

It does not replace the plants above, and did not. The file itself states the honest limit of those
21 cases, and it is restated here rather than quietly dropped: *"the DISK PATH around this
comparison — write, read back, find the bytes unchanged — is not reachable from a self-test … So the
comparison is proved and its wiring to the real write is read, not tested."* Plants 1–3 exercise
that disk path on a real tree, which is the part the self-test cannot reach, and that is why both
were run.

## Skips

**None.** 21 cases declared, 21 run, 0 failures, 0 skipped, both sides. The self-test has no skip
mechanism; a case that cannot be set up is a failure.

## Two notes for the owner

**1. The header's "NOTHING CALLS THIS FILE" is now out of date, in a good direction.**
`harness/prove-typecheck-gate.mjs` line 21 is `import { bytesChanged } from "./plant.mjs";` — so one
function of this file *is* on the path of a gate's prover, and a break in `bytesChanged` fails
`npm run prove:typecheck`. The rest of the file still fails nothing: the wiring the header asks for
("calling `selfTest()` from `harness/diff-guard.mjs` beside `runColourLayers()`") is **still not
there** — `diff-guard.mjs` imports only `runColourLayers` from `./colour-layers.mjs`, verified in the
monorepo copy. It remains "one line for whoever owns the guard", and `diff-guard.mjs` being
guard-protected is still the reason a section may not add it.

**2. A note for tickets 10 and 11, not a link-3 failure.** `turbo.json` declares no task matching
`plant`, so `plant:self-test` is not reachable through `turbo run` at all. The monorepo root has no
`node_modules`, so `turbo` is not installed and `turbo run` could not be exercised in any case.
