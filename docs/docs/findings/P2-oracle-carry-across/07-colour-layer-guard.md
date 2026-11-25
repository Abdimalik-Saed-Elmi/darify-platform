# 07 — the colour-layer guard (`harness/colour-layers.mjs`)

**The claim, in one sentence:** `--brand*` is forbidden inside a company surface, `--company-*` is
forbidden inside a platform surface, the meaning colours are forbidden from both settings screens,
and a layer token in a file that belongs to **no** declared surface fails too — so a new directory
cannot arrive unclassified.

**Entry point:** `node harness/colour-layers.mjs --json`, cwd = the web app root.

- baseline: `C:\dev\sukaan-wt\b13-land-web`
- monorepo: `C:\dev\darify-platform\apps\web`

The gate resolves its own root as `path.resolve(here, "..")` (line 52), which is the web app root in
both trees, and it touches **git not at all** — it walks `SCANNED_ROOTS` on the filesystem
(`listRealFiles`, line 557). That is why it is the one gate of my four that needed nothing.

**Carried:** **YES**, unchanged. No path fix was needed, and none was made.

Exit-code vocabulary, from the file's own header: **0** = clean, **1** = a layer is crossed,
**2** = the check could not run or could not be trusted (its own self-test failed). `2` means "do
not read the verdict", and it was never read by hand here.

---

## Baseline — `C:\dev\sukaan-wt\b13-land-web`, web `spike/b21-ui` at `9b80e0e`

| | |
|---|---|
| exit code | **0** (captured as `EXIT=$?` immediately after the run, not through a pipe) |
| artifact | `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3b\07-base.json` (the gate's own `--json`, written to a file) |
| `status` | `"ok"` |
| `scanned` | **1170** |
| `references` | **549** |
| `pinned` | **4** |
| `violations` | **0** |
| `self.cases` / `self.failures` | **30** / **0** |

## In the monorepo — `C:\dev\darify-platform`, `main` at `b77c40f8`

| | |
|---|---|
| exit code | **0** |
| artifact | `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3b\07-mono.json` |
| `status` | `"ok"` |
| `scanned` | **1170** |
| `references` | **549** |
| `pinned` | **4** |
| `violations` | **0** |
| `self.cases` / `self.failures` | **30** / **0** |

Both rows are copied from the two JSON artifacts named beside them, taken at the two refs named in
the headings. Every field is equal.

## The difference, and the fix

**Nothing differed.** No fix was made.

Two things were checked rather than assumed, because "content-identical" was the premise handed to
me and a premise is not a measurement.

**1. The trees are the same objects.** `git rev-parse HEAD^{tree}` in the baseline and
`git rev-parse HEAD:apps/web` in the monorepo both give
**`09ffcc8d7f68372b8e6c2ac42ed3f2173e20ac80`**; at the merge base both give
**`960432b9a1e8b431d216a1e638a02cc47d6767e7`**. Judged from object ids, not from `git status` and
not from an mtime.

**2. The two trees do NOT agree on disk, and it does not reach this gate.** The blobs are equal and
the bytes are not. `core.autocrlf=true` in both repositories and neither has a `.gitattributes`, so
the fresh monorepo clone checked these files out **CRLF**, while the long-lived baseline worktree
still holds the **LF** bytes its authoring agents wrote — git calls that clean, because it
normalises on the way in. Measured byte by byte:

| file | baseline on disk | monorepo on disk |
|---|---|---|
| `harness/colour-layers.mjs` | 50076 B, 941 CRLF, 0 bare LF | 50076 B, 941 CRLF, 0 bare LF |
| `harness/allowlist.json` | 139956 B, 0 CRLF, 842 bare LF | 140798 B, 842 CRLF, 0 bare LF |
| `harness/lint-baseline.json` | 29019 B, 0 CRLF, 794 bare LF | 29813 B, 794 CRLF, 0 bare LF |
| `harness/diff-guard.mjs` | 19904 B, 0 CRLF, 398 bare LF | 20302 B, 398 CRLF, 0 bare LF |
| `harness/lint-ratchet.mjs` | 5549 B, 0 CRLF, 130 bare LF | 5679 B, 130 CRLF, 0 bare LF |
| `harness/plant.mjs` | 28823 B, 0 CRLF, 512 bare LF | 29335 B, 512 CRLF, 0 bare LF |

This is `plant.mjs`'s own header being right about its environment, one week later: *"line endings
belong to the CHECKOUT and not to the file, and on a fresh clone files that are LF on this disk are
CRLF."* The monorepo **is** that fresh clone.

`SCANNED_ROOTS` is `["app", "components", "hooks", "lib", "contexts"]` (line 153), so **`harness/`
is not scanned at all** — the directory the EOL split is confined to is outside this gate's reach by
construction, not by luck.

The **scanned sources** (`app/**`, `components/**`, …) are CRLF in **both** trees — checked on
`app/dashboard/admin/page.tsx` (441 CRLF, 0 bare LF, both sides) and `app/api/proxy-image/route.ts`
(70 CRLF, 0 bare LF, both sides) — and this gate reads those with the TypeScript compiler and a CSS
comment-stripper, neither of which counts bytes. Hence the identical `scanned` and `references`.
The EOL split is real, it is confined to the agent-authored harness files, and the gate it *can*
reach is 04: see `04-plant-harness.md`, where a multi-line plant against a CRLF file was measured
rather than reasoned about.

For completeness, the two JSON inputs this family of gates parses are identical **as parsed**, which
is the form the gates consume: SHA-256 of `JSON.stringify(JSON.parse(file))` is
`b55c10fcf53b6a98ca3c1731565d876a84b0f464cc6631ef7cb656964ac8f3dd` for `harness/allowlist.json` and
`19e0074fd87355565c4034494587d773be9687e8680fbab685ad01ca82e4cb79` for `harness/lint-baseline.json`,
**both sides**.

## The plant

**The sentence the plant is on the side of:** *a platform brand token named inside a company surface
is refused, by name, for the right rule.*

**The plant** — in the monorepo, through `harness/plant.mjs`, which is the runner this project
plants with and which asserts its own application:

```
node harness/plant.mjs --json \
  --file app/dashboard/admin/page.tsx \
  --find '"use client";' \
  --replace '"use client";<newline>const PLANT_LAYER_CROSS = "bg-[var(--brand)]";' \
  -- node harness/colour-layers.mjs
```

`app/dashboard/admin/page.tsx` is a **company surface** — asked of the gate's own `surfaceOf()`
rather than read off the table, and it answers
`{"name":"company","prefix":"app/dashboard/admin/","forbids":["brand"]}`.

**The assertion that it landed.** `plant.mjs` read the file back and compared bytes before it
believed anything (`bytesChanged`, line 125); its result carries `"planted": true`. Independently,
the gate's own count moved: **549 → 550** layer token references.

**The gate's verdict with it in:** `gateExit` **1**. Artifact
`C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3b\07-plant.json`
(`"status": "as-expected"`, `"expected": "red"`, `"observed": "red"`). The refusal names the file,
the line and the rule:

```
colour-layers: 1170 file(s) read, 550 layer token reference(s), 4 pinned, self-test 30/30
  REFUSED [brand-in-company-surface]
    app/dashboard/admin/page.tsx:2 names --brand - a platform brand token - inside a
    company surface (app/dashboard/admin/). …
colour-layers: FAIL (1)
```

**The removal, and the proof it is gone.** `plant.mjs` reported `"restored": true`, and that was not
taken on its word:

- SHA-256 of `app/dashboard/admin/page.tsx` before the plant and after the restore:
  `064bc01e3432a8b5592b1fdf7b5201d9ceab1efe336cd70098ed474309d7b0f6`, both times. Byte-identical.
- `grep -c PLANT_LAYER_CROSS` → **0**.
- `git status --porcelain apps/web/app/dashboard/admin/page.tsx` → empty.
- EOL after the restore: **441 CRLF, 0 bare LF** — unchanged, so the whole-file CR-stripping side
  effect `plant.mjs`'s header warns about did not happen.

**The gate green again:** exit **0**, artifact
`C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3b\07-mono-after.json`,
`status "ok"`, `scanned` 1170, `references` **549**, `pinned` 4, `violations` 0. Green → red → green.

## Its own prover

The gate carries its self-test inline and runs it before every scan: `runColourLayers` (line 873)
returns `could-not-run` when the self-test fails, so a broken check **refuses** instead of
reporting. It is also runnable alone:

| | baseline | monorepo |
|---|---|---|
| `node harness/colour-layers.mjs --self-test --json` | exit **0**, 30 cases, 0 failures | exit **0**, 30 cases, 0 failures |

Artifacts: the `self` block of `07-base.json`, and
`C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3b\07-mono-selftest.json`.
It does not replace the plant above, and did not.

## Skips

**None, and the gate has no mechanism for one.** Every file under `SCANNED_ROOTS` with a scanned
extension is read, and a layer token in a file belonging to no declared surface is a *failure*
rather than a skip. 1170 files read on both sides, 1170 counted on both sides. The four `pinned`
entries are declared exceptions with a written basis, not skips, and the count is equal across the
trees.

## A note for tickets 10 and 11, not a link-3 failure

`C:\dev\darify-platform\turbo.json` declares a task **`gate:colour-layers`**, but
`apps/web/package.json` has **no script of that name** — its scripts are `dev`, `build`, `start`,
`lint`, `test`, `generate:pwa-icons`, `guard`, `plant:self-test`, `harness:capture`,
`harness:compare`, `typecheck`, `prove:typecheck`, `prove:deleted`. The monorepo root has **no
`node_modules`**, so `turbo` is not installed and `turbo run` could not be exercised at all. Per the
contract's reading on the package manager, that is ticket 10/11 work and not a verdict difference
here.
