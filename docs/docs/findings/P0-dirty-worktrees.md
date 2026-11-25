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

---

# P0's push, and the one setting that stops it

**Measured 24 November 2026 with `git ls-remote`, never a local ref.**

| | docs | api | web |
|---|---|---|---|
| local branches | 1 | 132 | 44 |
| tips on the remote | **1** | **110** | **39** |
| branch absent from the remote | 0 | **19** | **2** |
| local commits that exist nowhere else | 0 | **9** | **5** |
| `pre-migration/*` tags created | — | 132 | 44 |
| …of those, on the remote | — | **7** | **1** |

`sukaan-docs` is complete: `cd09aa7..6be1050`, carrying `75e345e` as the owner asked.

## Every failure has one cause, and it is a checkbox

```
! [remote rejected] land-h -> land-h (push declined due to email privacy restrictions)
remote: https://github.com/settings/emails
```

Measured across all branches: **482 commits carry `abdimaliksaedelmi@gmail.com`**, 8 carry
`shiriyeid@gmail.com`, and 96 carry `Abdimalik-Saed-Elmi@users.noreply.github.com` — which is what
both repositories are configured to use now (`git config user.email`). With **"Block command line
pushes that expose my email"** enabled on the account, GitHub refuses any push that would publish a
commit carrying a real address. It refuses **tag** pushes on the same ground, which is why 125 of
132 api tags were rejected while their branches had already gone up.

**This needs the owner and nothing else.** Unchecking that one box at
`https://github.com/settings/emails` makes every remaining branch and tag push with no further
work and no history touched. It is reversible in seconds.

**The alternative was not taken.** Rewriting author emails would change every SHA in those
branches, and this project's findings documents cite SHAs by hand — `75e345e`, `324c21cc`,
`6977d46`, `fcf7f55`. A rewrite would turn every one of those citations into a dangling reference.
Nothing was rewritten and nothing was force-pushed.

## The 14 commits that exist in one place only

Two api branches have **diverged** from their remotes — not merely fallen behind — so they cannot
be pushed without force:

| branch | local-only | remote-only |
|---|---|---|
| `spike/p0-step3-property` | **4** | 3 |
| `spike/p0-step4-address` | **5** | 4 |

All nine are Phase 0 step 3 and step 4 work of 6 November (the Property core record, the Address
core record, and three golden-master harness commits). An attempt was made to put the local tips
on **new** refs — `pre-migration/diverged/<branch>` — so that nothing would be overwritten and
nothing lost. **That was refused by the same email restriction.**

Two web branches are **ahead** of their remotes and were refused the same way:
`spike/b13-demo-click` (2 commits) and `spike/b17-web-int` (3).

`phase-0/boundaries` (api, 274 behind) and `phase-0/screens` (web, 28 behind) are strictly behind
their remotes: nothing local, nothing at risk, correctly refused as non-fast-forward and never
forced. Their `pre-migration/*` tags point at the **remote** tip, not the stale local one, because
a tag on a 274-commit-stale local ref would record the wrong thing.

## P0's done-when, honestly — SUPERSEDED 25 Nov 2026 05:4x. P0 IS MET

> **This section was true when it was written and is not true now, and it is kept rather than
> deleted because the reason it changed is the record.** It was written while
> *"Block command line pushes that expose my email"* was still on; the owner unchecked it at 13:30,
> the pushes ran, and the 14:15 note recorded P0 as done. **A superseded claim left standing in a
> findings file reads as current to anyone who greps it** — Lane 3 quoted the numbers below on
> 25 November and built *"the remainder of 01"* into the ticket frontier on them. That is the same
> fault that once made this project report eleven live queue rows when the gate said nine. Hence
> this marker, and hence the rule: **a finding that has been overtaken says so in its own heading.**

**Re-measured 25 Nov 2026, with `git fetch` first and reachability rather than name matching** —
the question P0 asks is *"does any commit exist in only one place"*:

| | api (`sukaan-api`) | web (`sukaan-web`) |
|---|---|---|
| local branch tips whose commit is reachable from **some** remote ref | **134 of 134** | **44 of 44** |
| local tips on no remote | **none** | **none** |
| local tags present on the remote | **132 of 132** | **44 of 44** |
| local tags missing from the remote | **none** | **none** |

Method: `git for-each-ref --contains <tip> refs/remotes/origin` per tip, and one
`git ls-remote --tags` per repository compared with `comm -23`. **The 176 denominator below is
neither repository's ref count** — api carries 134 heads and 132 tags, web 44 and 44. 176 is the
monorepo's tag count, which is a different measurement of a different thing.

### What the section said at the time

Not met. **149 of 176 branch tips are on their remote and 8 of 176 tags are.** The 13 dirty
worktrees are resolved — two committed, eleven reported above. What remains is one checkbox and a
re-run of `git push --all && git push --tags` in both code repositories.

---

# N5 / T4 — `b11-s4` reset, and it is clean

**The check the owner asked for first: nothing was worth keeping.** Measured before touching it —
**0 unstaged changes, 0 untracked files**, and HEAD `fcf7f55` is an ancestor of
`origin/phase-0/boundaries`, so nothing in that worktree existed only there.

**One thing the ruling did not anticipate, and it mattered.** The working tree *matched* its index,
so the 203 files the index had deleted were physically absent from disk. `git reset` alone moved
them from staged deletions to **unstaged** deletions — 317 entries — and left the worktree still
dirty and still missing the characterisation fixtures. So it took two steps, each touching only
tracked files recoverable from HEAD:

1. `git reset` — index back to HEAD. Staged: 0. Unstaged: 317.
2. `git checkout -- .` — tracked files restored from the index. All 8
   `src/controller/global/__characterisation__/*.json` back on disk.

**Then three untracked files appeared**, because they had been *tracked through the index* as its one
addition and its two renames. Every blob is in history and recoverable by hash:

| file | blob | where it lives in history |
|---|---|---|
| `src/services/books/stock-postings.service.test.ts` | `429462608e24` | `e3b710c`, `bb33179` |
| `src/services/books/stock-postings.service.ts` | `34152b76d01d` | `e3b710c`, `bb33179` |
| `src/utils/pdfGenerator.ts` | `12155be57ab7` | `7e96918`, `bb33179` |

All three were deleted from disk. The two `stock-postings` files were **duplicates** — HEAD keeps
that service at `src/services/stock/`, and the index's rename had put a second copy under
`src/services/books/`. `pdfGenerator.ts` was deleted on purpose by `7e96918` ("a dead invoice
generator (R5-A3-5)"), so leaving it would have undone a reviewed deletion.

**`git status` in `b11-s4` is now empty.** HEAD is unchanged at `fcf7f55`, and the local
`phase-0/boundaries` is still 274 commits behind `origin` — that is untouched and is not what this
item was about.
