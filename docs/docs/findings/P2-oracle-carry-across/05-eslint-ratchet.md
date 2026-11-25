# 05 — the ESLint ratchet (`harness/lint-ratchet.mjs`)

**The claim, in one sentence:** the baseline is a count **per file per rule**, so a new
`no-explicit-any` in one file fails even if ten were fixed elsewhere — a count that goes **down** is
the ratchet turning, not a failure, and a file absent from the baseline "had none, and must keep
none".

**Entry point:** `node harness/lint-ratchet.mjs`, cwd = the web app root. It shells
`npx eslint . --format json` with `cwd: root` and `shell: true` on win32 (lines 42–48).

- baseline: `C:\dev\sukaan-wt\b13-land-web`
- monorepo: `C:\dev\darify-platform\apps\web`

**Carried:** **YES**, unchanged. No path fix was needed, and none was made.

Exit codes, from the code rather than the prose: **0** = nothing new, **1** = something new (`worse`
non-empty), **2** = ESLint produced no report at all, or the baseline file is missing.

**`--tighten` was never run.** It rewrites `harness/lint-baseline.json`, and the file's own header
calls that "the wrapper that cannot fail, in a new costume". That the gate wrote nothing is not
asserted but measured: the SHA-256 of `harness/lint-baseline.json` is
`d8afef7a33627add0875a79e6379609f8ea2ec2d93d48e52579b3b44dc1473d6` before the plant, during the
plant, and after it.

---

## Baseline — `C:\dev\sukaan-wt\b13-land-web`, web `spike/b21-ui` at `9b80e0e`

| | |
|---|---|
| exit code | **0** (`EXIT=$?` immediately after the run) |
| report | `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3b\05-base.txt` |
| the artifact it judges **from** | `C:\...\scratchpad\l3b\05-base-eslint.json` — the ESLint JSON report, captured with the gate's own command (`npx eslint . --format json`), and `harness/lint-baseline.json` |
| findings now | **628** |
| findings in the baseline | **629** |
| `worse` (what fails) | **0** |
| `better` | **1** — `app/dashboard/global/page.tsx  react-hooks/preserve-manual-memoization  1 -> 0` |
| final line | `lint-ratchet: OK (nothing new)` |

## In the monorepo — `C:\dev\darify-platform`, `main` at `b77c40f8`

| | |
|---|---|
| exit code | **0** |
| report | `C:\...\scratchpad\l3b\05-mono.txt` |
| the artifact it judges **from** | `C:\...\scratchpad\l3b\05-mono-eslint.json`, and `harness/lint-baseline.json` |
| findings now | **628** |
| findings in the baseline | **629** |
| `worse` (what fails) | **0** |
| `better` | **1** — `app/dashboard/global/page.tsx  react-hooks/preserve-manual-memoization  1 -> 0` |
| final line | `lint-ratchet: OK (nothing new)` |

The two reports are **identical text**, line for line, including the single `better` entry.

## The difference, and the fix

**Nothing differed.** No fix was made, and the brief's warning was taken seriously: if the
monorepo's count had differed, the cause would have been the environment or a path, and
`--tighten` would not have been the answer. It did not differ, so there was nothing to find.

Two counts are not a comparison, so the comparison was done **field by field, out of the
artifacts**. Both ESLint JSON reports were aggregated by the gate's **own** rule — the
`currentFindings()` shape, `{ "rel/path": { "rule-id": count } }`, relativised against each tree's
root exactly as line 63 does — and then hashed:

| | baseline (`9b80e0e`) | monorepo (`b77c40f8`) |
|---|---|---|
| files ESLint linted | **1192** | **1192** |
| files with findings | **239** | **239** |
| messages | **628** | **628** |
| errors | **336** | **336** |
| warnings | **292** | **292** |
| suppressed messages | **41** | **41** |
| fatal (parse) errors | **0** | **0** |
| per-file-per-rule map, canonical SHA-256 | `d8cb2fdc2db972c8315a9ce1e766bb923409e8e1ae6b9b17cec6d1a499918dc0` | `d8cb2fdc2db972c8315a9ce1e766bb923409e8e1ae6b9b17cec6d1a499918dc0` |
| files whose per-rule map differs | **0** | **0** |

So it is not merely that the two totals are both 628: **every one of the 239 files has the same
count for the same rules in both trees.** The script that computed this is
`C:\...\scratchpad\l3b\cmp05.mjs`, and it reproduces the gate's `worse`/`better` arithmetic too —
`worse=0`, `better=1`, the same single entry, on both sides.

The committed baseline the gate judges against is the same object in both trees. Its bytes are
**not** the same, and that had to be checked rather than waved past: the baseline worktree holds it
LF (29019 B, 794 bare LF) and the monorepo clone holds it CRLF (29813 B, 794 CRLF), because
`core.autocrlf=true` and neither repository has a `.gitattributes`. The gate `JSON.parse`s it, so
what matters is the parsed value, and that is identical:

- `git hash-object` of the working file = `git rev-parse HEAD:<path>` on both sides, and the two ids
  are equal: **`180eac664e8e04fe3aa0c181e65d58615b8eec2c`**.
- SHA-256 of `JSON.stringify(JSON.parse(file))`:
  **`19e0074fd87355565c4034494587d773be9687e8680fbab685ad01ca82e4cb79`**, both sides.
- Content: **240** files, **629** findings.

**Why 240 in the baseline file and 239 in both current runs.** `app/dashboard/global/page.tsx`'s
only baseline entry is `{"react-hooks/preserve-manual-memoization": 1}`; that finding is now fixed,
so the file has no findings and ESLint does not report it, so it is absent from the current map.
That is the one `better`, and the 240/239 gap is the same on both sides. It is the ratchet waiting
to be turned, not a discrepancy.

**One honesty note about ordering.** The monorepo ESLint report was captured **after** gate 06's
path fix was already in the working tree at `harness/diff-guard.mjs`, and `harness/` **is** in
ESLint's scope — the report lists 12 harness files. `harness/diff-guard.mjs` contributes **0
messages** in that very report, so it cannot have moved the count in either direction, and the
per-file-per-rule map above is identical to the baseline tree's regardless. ESLint's declared
`ignores` are `.next/**`, `out/**`, `node_modules/**`, `harness/baseline/**`, `public/**` and
`next-env.d.ts` (`eslint.config.mjs` lines 32–39), identical in both trees.

## The plant

**The sentence the plant is on the side of:** *a new violation in one file for one rule fails, even
while another file's count has gone down — and a file that had none must keep none.*

Both halves of that sentence are in one plant, because the tree already carries a `better` entry:
if the ratchet summed totals instead of counting per file per rule, the fix in
`app/dashboard/global/page.tsx` would sit against the new findings and the gate's arithmetic would
be about a net. It is not, and the plant shows that directly.

Run in the monorepo, through `harness/plant.mjs`, which is the runner this project plants with:

```
node harness/plant.mjs --json \
  --file app/api/proxy-image/route.ts \
  --find 'export async function GET' \
  --replace 'const PLANT_05_ANY: any = 1;<newline>export async function GET' \
  -- node harness/lint-ratchet.mjs
```

`app/api/proxy-image/route.ts` was chosen because it has **no entry in `lint-baseline.json`** —
`baseline['app/api/proxy-image/route.ts']` is `undefined` — so a finding there exercises the
`wasClean` branch (line 97) and the "had none, and must keep none" sentence, which is the half of
the claim a totals-based gate would get wrong.

**The assertion that it landed.** Three independent witnesses, not one:

1. `plant.mjs` wrote the file, read it back and compared buffers (`bytesChanged`, line 125); its
   result carries `"planted": true`.
2. **Observed from outside the plant, while the planted gate run was still in flight**:
   `grep -c PLANT_05_ANY app/api/proxy-image/route.ts` → **1**, and the file's SHA-256 was
   `91ca3490714a7ade31dad885c62822c9cffb591baf3088f50f560945d8aede8d`, not the original
   `9ada70d2a634e894d47aacef52c8bf441b25c8fe355f90a3286f3365c076ef97`.
3. The gate's own count moved: **628 → 630**.

**The gate's verdict with it in:** `gateExit` **1**. Artifact
`C:\...\scratchpad\l3b\05-plant.json` (`"status": "as-expected"`, `"observed": "red"`), whose
`stdoutTail` is the gate's report:

```
lint-ratchet: 630 finding(s) now, 629 in the baseline.

Fixed since the baseline (1) — run with --tighten to lower the floor:
  app/dashboard/global/page.tsx  react-hooks/preserve-manual-memoization  1 -> 0

NEW since the baseline (2) — this is what fails:
  app/api/proxy-image/route.ts  @typescript-eslint/no-unused-vars  had none, and must keep none -> 1
  app/api/proxy-image/route.ts  @typescript-eslint/no-explicit-any  had none, and must keep none -> 1

lint-ratchet: FAIL
```

That output is the claim, in the gate's own words: the `better` entry is still printed, the two new
findings are named **by file and by rule**, the grandfathering sentence is the `wasClean` one, and
the verdict is FAIL. A gate that compared totals would have seen 630 against 629 and had no way to
say which file.

**Nothing was re-baselined.** `harness/lint-baseline.json`'s SHA-256 is
`d8afef7a33627add0875a79e6379609f8ea2ec2d93d48e52579b3b44dc1473d6` **before**, **during** (sampled
from outside the run) and **after** the plant. This matters more here than for my other gates:
`plant.mjs`'s own header names `harness/lint-ratchet.mjs` with `lint-baseline.json` as one of the
gates its green-before-the-plant rule is **unsuitable** for, because a record-then-compare check
"is green on its first run and red on its second BY DESIGN, so the baseline run writes the baseline
that the planted run then fails against". The unchanged hash is the evidence that the warning does
not bite in this invocation: without `--tighten` the gate only ever **reads** its baseline (the
write is behind the `--tighten || --write` branch at line 74), so the baseline the planted run
failed against is the **committed** one, not one the first run had just produced.

**The removal, and the proof it is gone:**

- `"restored": true` from the tool, and not on its word: SHA-256 of
  `app/api/proxy-image/route.ts` after the run is
  `9ada70d2a634e894d47aacef52c8bf441b25c8fe355f90a3286f3365c076ef97` — the original.
- `git status --porcelain apps/web/` in `C:\dev\darify-platform` does not list it.
- **The gate green again** — the third run `plant.mjs`'s header names as the kill for the
  record-then-compare shape, "green -> red -> green is a verdict none of those shapes can fake":
  exit **0**, **628** findings now against **629** in the baseline, `worse` 0, `better` 1 (the same
  single entry), `lint-ratchet: OK (nothing new)`. Artifact
  `C:\...\scratchpad\l3b\05-mono-after.txt`.

## Its own prover

**It ships none**, and that is stated rather than implied: there is no `--self-test` in
`harness/lint-ratchet.mjs` and no `prove-lint-ratchet.*` beside it. The harness's provers are
`harness/prove-typecheck-gate.mjs` and `harness/prove-deleted-declaration.mjs`, and neither is this
gate's. What stands in for one is the structure of the plant above — green → red → green, with the
baseline file's hash unchanged across all three.

## Skips

**Declared, with counts, because a suite that skips is not a suite that passed:**

- **41 suppressed messages** in each tree — findings silenced by inline `eslint-disable` comments.
  ESLint reports them in `suppressedMessages`, the ratchet counts only `messages`, so they are
  outside the floor in both trees equally. **41 and 41**: the move did not change what is silenced.
- **0 fatal/parse errors** in each tree. A file ESLint cannot parse would report a `(parse-error)`
  rule rather than be skipped (line 65), and none did.
- **6 ignore globs**, listed above, identical in both trees. 1192 files linted on both sides.
- **No rule was disabled, no file excluded, and `--tighten` was never run.**

## A note for tickets 10 and 11, not a link-3 failure

`turbo.json` declares a **`lint`** task, and `apps/web`'s `lint` script is **`next lint`** — not
this gate. There is no `gate:lint-ratchet` task, so **`turbo run lint` would run a different check
and report success for it**; the ratchet is not reachable through `turbo` at all today. The monorepo
root also has no `node_modules`, so `turbo` is not installed and `turbo run` could not be exercised
here in any case. Both points are ticket 10/11 work, and the first is the kind that reads as a
passing gate, so it is worth wiring deliberately rather than by renaming a script.
