# P0 / ticket 01 — the 13 dirty worktrees, reported before anything was committed

**Measured 24 November 2026**, across 145 worktrees in `sukaan-api` (109) and `sukaan-web` (36).
Thirteen are dirty. The owner's rule for this step: *"commit only what is plainly this project's
work, with the worktree named in the message. Anything you cannot account for is reported, not
committed. Content nobody has looked at does not enter history on my authority."*

**Two worktrees hold work that is plainly this project's. Eleven do not, and four of those say so
in their own first line.** Every file below was opened before it was judged.

---

## Committed — 2 worktrees

| worktree | branch | content | shape |
|---|---|---|---|
| `b14-hweb-api` | `spike/b15-demo-seed` | `scripts/demo/onboarding-click.cjs` | 1 file, 235 lines |
| `b16-cmp-api` | **detached** at `ef04a06` | 18 staged files under `scripts/demo/` | 3,904 lines inserted |

`onboarding-click.cjs` is Phase 6's acceptance walk driven through the screens, quoting the owner's
own sentence of 15 November in its header. `b16-cmp-api`'s eighteen are the Dayax demo harness
(`dayax-*.cjs`, `seed-three-lines.ts`, `walkthrough.ts`, `guide-extras.ts`, `role-logins.ts` and
the rest). None carries a do-not-commit marker; both are the same family as the `scripts/demo/`
files already in history.

`b16-cmp-api` is on a **detached HEAD**, so a commit there would be unreferenced. It was given a
branch, named for the worktree, rather than committed into nothing.

---

## Reported, not committed — 11 worktrees

### The one that matters: a stale index on the landing branch

**`b11-s4`, holding the local `phase-0/boundaries`.** Staged: **203 deletions, 112 modifications,
1 addition, 2 renames.** The deletions include the characterisation fixtures
(`src/controller/global/__characterisation__/*.json`, all 8), the architecture suite
(`composition-root.ts`, `occupancy-boundary.ts`, `unmapped-files.test.ts`, `known-unmapped.ts` and
more), and the whole of `src/areas/assoc/` and `src/areas/sales/`.

**It is not work. It is an abandoned operation.** The evidence:

- HEAD there is `fcf7f55` (10 Nov). `origin/phase-0/boundaries` is `324c21cc` (23 Nov) — the local
  branch is **274 commits behind** its remote.
- The index stages `src/utils/pdfGenerator.ts` as **added**, and that file was *deleted* by commit
  `7e96918` ("a dead invoice generator"). So the index corresponds to a tree from before `7e96918`
  while HEAD is after it: the staged diff is the tip being wound backwards, not work going forwards.
- No rebase, merge, cherry-pick or bisect is in progress (`rebase-merge`, `rebase-apply`,
  `MERGE_HEAD`, `CHERRY_PICK_HEAD` all absent).

**Nothing was committed and nothing was reset.** A `git commit` in that worktree would delete the
oracle from the landing branch. The index is recoverable with `git -C C:/dev/sukaan-wt/b11-s4 reset`
— which discards only the staging, not any file — but that is the owner's call, not this run's.

Note for P0's push: the local `phase-0/boundaries` is **behind** its remote, so it has nothing to
push. It was not pushed and was never force-pushed.

### Four that forbid it in their own first line

The probes under `scripts/golden-master/faults/` each open by saying what they are:

| worktree | file | its own words |
|---|---|---|
| `tier2` | `q45-overpayment-probe.ts` | *"UNCOMMITTED: evidence only"* |
| `tier2` · `tier2-c5` | `c5-split-correction-probe.ts` | *"UNCOMMITTED: evidence for the C5 write-up only"* |
| `tier2-rc5` · `tier2-rel` | `q45-overpayment-probe.ts` | *"UNCOMMITTED: evidence only"* |
| `tier2-rc5` | `p1-unrecorded-approval-probe.ts` | *"UNCOMMITTED: evidence only"* |

They are `GM_BEFORE_EXERCISE` hooks that add a race to the golden-master scenario to produce one
row of evidence; they change no code on disk. The duplicates are byte-identical across worktrees
(`q45` is `417e7437` in all three, `c5` is `59b1a603` in both). **Left alone.**

`b15-person-demo` is the fifth of this kind: its one modification to `scripts/demo/guide-extras.ts`
(+2/−1) carries the comment *"Brief 15 B proof variant (local only, never committed)"*. Left alone,
and it is also on a detached HEAD.

### Six that are not content at all

| worktree | what | judgement |
|---|---|---|
| `b13-locked-api` | `node_modules/` untracked | a build artifact, not work |
| `b14-svc-api` | `src/controller/admin/utility/utility-company.helpers.ts` modified | **a line-ending change only** — `git diff` returns no content, just the CRLF warning |
| `steps34` | `s57.prisma`, 3,680 lines | a loose copy of a schema at the repo root, unreferenced by anything |
| `b13-click-web` | 7 `.mjs` at the web root — `breakdown`, `check-sidebar`, `crop`, `headings-check`, `measure-sidebar`, `measure-sidebar2`, `tracking` (22–42 lines each) | one-off measurement scripts from the b13 demo work, at the repository root rather than under a directory, none reviewed |
| `b13-locked-web` | `demo/locked-out*/` × 4, 58 files | screenshots and output from demo runs |

---

## What this step did and did not do

- **Nothing was reset, discarded or force-pushed.** The only writes were two commits, named above.
- **Nothing was committed from a file whose own text forbids it.** Five worktrees were spared on
  that ground, which is the rule working rather than a judgement of mine.
- **The `b11-s4` index is still staged as it was found.** It is the one item on this list that
  wants an owner's decision, and it is a decision about discarding a staging area, not about data.
