# `scripts/migration/` — P1's machinery

Three things live here: the **three-repository history merge**, the **monorepo skeleton** the merge
lands into, and the **GitHub Actions workflow** that gives the gates a verdict nobody's machine
owns. Tickets 08–12, ADR-052 and ADR-053.

Nothing here pushes. There is no `git push` in any of these files and no remote of their own is
ever named. `darify-platform` is not touched: it exists, is private, and holds one commit.

| | |
|---|---|
| `merge-histories.sh` | **(a)** builds the monorepo from the three histories. Re-runnable and idempotent. |
| `mailmap.txt` | the author rewrite the merge applies. **One open owner decision in it** — see below. |
| `check-authors.sh` | the gate behind ticket 09's last line: no commit carries a personal address. |
| `prove-merge.sh` | the proof harness for (a). 23 measurements, 4 of them plants. |
| `skeleton/` | **(b)** Turborepo 2 + pnpm 9 + Node 22 + the five packages, and **(c)** `.github/workflows/ci.yml`. |
| `prove-ci-workflow.mjs` | the structural gate over (c), with a plant per claim. |

---

## (a) The merge

```bash
bash scripts/migration/merge-histories.sh --out /some/scratch/mono \
     --report /some/scratch/mono.json
```

Defaults, which are **the system and not `main`**: api `origin/phase-0/boundaries`, web
`origin/spike/b21-ui`, docs `main`. Every one is a parameter (`--api-ref`, `--web-ref`,
`--docs-ref`, and `--api-repo` / `--web-repo` / `--docs-repo` for the sources).

**Mechanism.** `git filter-repo --to-subdirectory-filter` on a `--mirror` clone of each source —
api → `apps/api`, web → `apps/web`, docs → `docs` — then the three unrelated histories are merged
onto a root commit built from `skeleton/`. **filter-repo was not installed**, so it was installed
with `pip install git-filter-repo` - package version **2.47.0**, and note that
`git filter-repo --version` reports a build id (`a40bce548d2c`) rather than that number, which is
what the merge commit records. The script **refuses to run without it** rather than falling back to
`git subtree` or `fast-export`, because a different mechanism produces a different history and a
silent fallback would be invisible in the result.

Four things the script does that the ticket does not say, each because measuring caught something:

- **`--prune-empty never --prune-degenerate never`.** filter-repo's defaults drop commits. Nothing
  is being filtered out of the tree here, so there is no commit this rewrite emptied, and "all the
  commits stay reachable" is a measurement.
- **The remote ref wins the name.** A `--mirror` clone carries `refs/heads/*` *and*
  `refs/remotes/origin/*`, and in these repositories the two disagree badly: local
  `phase-0/boundaries` is hundreds of commits behind its remote and local `main` is the 6 November
  baseline. So `origin/X` becomes `X`, and a local `X` that is **not** contained in `origin/X` is
  kept as `local-only/X` instead of being silently dropped. Two api branches took that path.
- **`refs/original/*` is dropped before the measurement.** It is the backup ref a *previous*
  rewrite left in `sukaan-api` and in `sukaan-docs`, and it makes 11 commits of a dead parallel
  history reachable. Dropping it first means the before/after commit counts measure the same thing.
- **Branches and tags are namespaced** `api/<name>`, `web/<name>`, `docs/<name>`. `main` exists in
  all three repositories and `spike/tier2-m9-no-hard-delete` in two, so an unprefixed merge would
  lose a branch without saying so. Unprefixed aliases are kept for the refs a gate names by hand:
  `phase-0/screens` and `phase-0/boundaries` (ADR-053).

**Idempotency.** The script fingerprints every input that can change the answer — the three source
repos' *entire* ref sets, the refs asked for, the skeleton's contents, the mailmap, its own version
— and stores it in the result's `.git/config`. A second run with the same inputs prints the same
HEAD and does nothing. A changed input rebuilds. The build happens in `<out>.building.$$` and is
swapped in only once it has succeeded, so a failed run never corrupts the previous result. The
commits the script creates itself carry a deterministic identity and a deterministic timestamp (the
newest of the three source tips), which is what makes a full `--force` rebuild reproduce the same
SHA.

### `docs/` lands at `docs/`, which means `docs/docs/`

ADR-052 and ticket 09 both say "docs to `docs/`", so `--to-subdirectory-filter docs` is what runs,
and the ADR corpus ends up at **`docs/docs/decisions/…`** with the two docs-repo gates at
`docs/scripts/money-verdicts/` and `docs/scripts/owner-loop/`.

Taken on the recommendation, with the reason: three disjoint subtrees plus a skeleton at the root
make the merge **conflict-free by construction** rather than by luck, and they make the CI
`paths-ignore` expressible — `docs/docs/**` ignores the 488-file corpus while `docs/scripts/**`
still triggers the workflow, which a flat `docs/**` could not do. `--docs-subdir ''` lands the docs
repository at the monorepo root instead, if the owner would rather have `docs/decisions/` and
accept a `.gitignore` conflict.

It also keeps a gate working by accident worth noticing: `queue-has-next.ps1` resolves its input as
`Join-Path $here "..\..\docs\owner\QUEUE.md"`, relative to its own directory. Because the docs
repository moves **as a unit**, that resolves to `docs/docs/owner/QUEUE.md` in the monorepo and
still finds the file. Had the docs repository been flattened into the root, the gate would have
looked one directory above the repository.

### The open owner decision in `mailmap.txt`

Ticket 09 requires every commit to carry the `noreply` author form. Measured across all refs:
`abdimaliksaedelmi@gmail.com` on 482 api + 182 web + 416 docs commits, and
**`shiriyeid@gmail.com` on 8 + 6 + 3 = 17 commits — a second identity.** It is deliberately *not*
folded into Abdimalik's noreply address; that would misattribute 17 commits. It is mapped to
`shiriyeid@users.noreply.github.com`, and **the GitHub login behind it was not measured.** Confirm
it or those 17 commits carry a noreply address belonging to no account.

---

## (b) The skeleton

`skeleton/` is a template, not a live tree: it is the root commit the merge lands into, which is
why there is no `turbo.json` or `pnpm-workspace.yaml` at this repository's root.

Turborepo 2, pnpm 9.15.4, Node 22, workspaces `apps/*` and `packages/*`, Prettier 3 and ESLint 9
flat config. The five packages are real and each one can fail:

| package | its `build` |
|---|---|
| `@sukaan/tsconfig` | three bases; the build validates that `base.json` really sets `strict` and that the other two extend it |
| `@sukaan/eslint-config` | three flat configs; the build imports each and refuses an empty array — a config that checks nothing must not exit 0 |
| `@sukaan/config` | `tsc`; env reading that **refuses** rather than defaults, with 5 tests |
| `@sukaan/types` | `tsc`; the ADR-010/056 money vocabulary (`AmountMinor`, `BasisPoints`, `RatePerUnitMicros`) and P5's `CompanyScope`, with 8 tests |
| `@sukaan/ui` | `tsc`; `cn`, the three-colour-layer vocabulary and the first component, with 4 tests |

**No gate task is cached.** `turbo.json` marks `lint`, `type-check`, `test` and every `gate:*` task
`cache: false`; CI additionally runs them with `--force`. The list of which tasks are gates is a
checked-in file, `scripts/gate-tasks.json`, and `scripts/check-no-cached-gates.mjs` is the gate over
it — it fails both on a declared gate that is cached and on an undeclared task matching `gate:`.

---

## (c) The CI workflow

`skeleton/.github/workflows/ci.yml`. A real `postgres:16` service, a real `mongod` replica set,
Node 22, `pnpm install --frozen-lockfile`, and **lint, type-check, test and build as four separate
steps** so each owns its exit code. `fetch-depth: 0` — never `2`. `paths-ignore` for
documentation-only pushes. Python pinned to `3.14.7` in the job that runs
`docs/scripts/money-verdicts/`.

Three things in it worth knowing before it runs:

- **mongod is a step, not a service.** A `services:` container cannot be given
  `mongod --replSet`, because the services block has no way to override the image's command. So it
  is `docker run … mongod --replSet rs0`, with `rs.initiate` and a wait for a writable primary.
- **The Postgres step proves the server is 16** (`SHOW server_version`) before it trusts anything,
  then applies `apps/api/prisma/migrations` if they exist and `.github/sql/ci-smoke.sql` if they do
  not. P3 creates the real migrations; the smoke SQL is not a skip — it writes, reads back, and
  asserts a CHECK is enforced, so a Postgres that is up but unusable fails the step.
- **The money-verdict gate will be red until ticket 10 repoints it.** `extract.py` reads
  `<repo>:prisma/schema.prisma`; in the monorepo the schema is at
  `apps/api/prisma/schema.prisma`. Until `SCHEMA_PATH` is changed, the gate exits **2** — "could
  not run" — and the step is red. That is the intended behaviour and it is noted in the workflow
  beside the step.

---

## Running the proofs

```bash
# (a): 23 measurements, 4 of them plants. Three full builds; about 11 minutes.
bash scripts/migration/prove-merge.sh --scratch /some/scratch/proof
bash scripts/migration/prove-merge.sh --scratch /some/scratch/proof --quick   # skips the rebuild

# (a)'s author gate on its own, against any repository
bash scripts/migration/check-authors.sh --repo /some/scratch/proof/mono-a

# (c): the structural claims, then the same claims with a violation planted in each
node scripts/migration/prove-ci-workflow.mjs
node scripts/migration/prove-ci-workflow.mjs --prove

# (b): from a copy of skeleton/ , with its lockfile
cd <copy of skeleton>
pnpm install --frozen-lockfile
pnpm exec turbo run build
pnpm exec turbo run lint --force
pnpm exec turbo run type-check --force
pnpm exec turbo run test --force
pnpm exec prettier --check .
node scripts/check-no-cached-gates.mjs
node scripts/prove-no-cached-gates.mjs
```

Every one of those reports its verdict through its exit code and, where it has one, a JSON report
on stdout with the human lines on stderr. Nothing is read through a pipe.

**The artifacts of the 24 November run** are 45 files under
`C:/Users/hp/AppData/Local/Temp/claude/9038ca9e1ad8ef66/bab64bb1-56e8-4d6a-a64d-bb8f0933d568/scratchpad/p1/proof-final/artifacts/`
— `results.tsv` (one line per measurement), `summary.json`, `proof.log`, the three
`tree-*.source`/`tree-*.merged`/`tree-*.diff` triples, the `sample-*.before`/`.after` byte pairs,
the `follow-*` subject lists, the author-gate reports including the planted ones, and
`skeleton-proof.txt` with the skeleton's 11 exit codes. That is a scratch directory: it does not
survive a cleanup, and re-running the harness reproduces it.

## What was proved, and what was not

**Proved — 23 of 23 measurements true, `prove-merge.sh` exit 0.** Measured at api
`origin/phase-0/boundaries` `324c21cc`, web `origin/spike/b21-ui` `9b80e0ed`, docs `main`
`feca6e89`, 24 November 2026. The merged tip of that run is `bb04fad6` with ref digest
`0abb910f`. Every number below is copied from `<scratch>/artifacts/results.tsv`, with the summary
in `<scratch>/artifacts/summary.json`:

- **568 + 220 + 577 = 1,365** source commits arrive, and the result holds **1,369** — the four
  extra are this script's own (one skeleton root, three merges).
- The move changed **no file's content**: 1,129 / 1,596 / 1,330 blobs compared by mode *and* blob
  SHA, not by name, with an empty diff on all three. A one-newline plant inside `apps/api` reddens
  that comparison and names the file.
- `git hash-object` byte-identity on a named file per app, with `cmp` silent.
- `git log --follow` reaches the same commits with the same subjects in the same order at the new
  path as at the old one.
- **180 source branch names** all present; 185 branches and 176 tags in the result. A branch
  planted in a *source* repository arrives, which is the N+1th.
- **No personal address** anywhere in 1,369 commits across 361 refs, author *and* committer. A
  planted gmail commit reddens the gate and is named. A planted address the mailmap does **not**
  map also reddens it, which is what distinguishes a gate that reads the commits from one that
  trusts the mailmap.
- A second run with the same inputs says "already current", does nothing, and leaves all 364 refs
  at the same objects. A result whose recorded fingerprint no longer matches its inputs is
  **rebuilt** rather than reported current - measured by tampering with the stored fingerprint and
  running without `--force`, which is the path a real stale result takes - and that rebuild
  reproduces the same HEAD and the same ref digest from a second full filter-repo pass.
- One branch added to a source repository changes the recorded fingerprint, so the same `--out`
  would be rebuilt; it does **not** move the trunk, because the trunk is the three named refs and
  nothing else. (Measuring HEAD for the first of those two was this harness's own first mistake,
  and the fix is to measure the fingerprint the decision is actually made from.)
- Every path the workflow invokes exists at the merged tip.
- The skeleton, from a fresh copy of `skeleton/` on Node 22.13.0 and pnpm 9.15.4: **11 commands,
  all exit 0** — `pnpm install --frozen-lockfile`, `turbo run build`, `lint --force`,
  `type-check --force`, `test --force`, all four at once `--force`, `prettier --check .`,
  `check-no-cached-gates.mjs`, `prove-no-cached-gates.mjs` and the two CI-workflow runs. **13
  tests** across `@sukaan/config`, `@sukaan/types` and `@sukaan/ui`, 0 skipped.
  `prove-no-cached-gates.mjs` catches all 4 of its plants: a gate flipped to `cache: true`, a gate
  with `cache` omitted, a new undeclared `gate:*` task, and a declared gate deleted outright.
- The workflow's 9 structural claims hold, and all 9 plants — `fetch-depth: 2`, two steps folded
  into one, a verdict piped into `tee`, Python pinned to `3.14` instead of `3.14.7`, `--force`
  dropped, `paths-ignore` widened to `docs/**`, `postgres:15`, mongod without `--replSet`, an
  unfrozen lockfile — are caught and each names the check it broke.

**Not proved, and it cannot be proved from here:**

- **That a deliberately broken commit reddens the workflow in GitHub Actions** (ticket 12's last
  criterion). That is a claim about a GitHub runner; only a push can measure it, and nothing here
  pushes. `prove-ci-workflow.mjs --prove` proves the file's structure, not the runner's behaviour.
  ADR-053's "a gate is certified where it will be read" is therefore still **open** for P1.
- **That `apps/api` and `apps/web` build and pass inside the monorepo** (tickets 10 and 11). The
  merge proves the files arrived unchanged; it installs nothing and runs neither suite. The
  skeleton's lockfile covers the skeleton only, and tickets 10 and 11 regenerate it.
- **That the octopus merge works.** It is attempted and `git` declines it for three unrelated
  histories, so the script falls back to three sequential merges. That is why four commits are
  created rather than two.
