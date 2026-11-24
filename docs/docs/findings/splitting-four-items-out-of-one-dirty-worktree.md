# Splitting four items out of one dirty worktree

21 November 2026. The owner's answer to decision 1 was **(a)**: *"commit it in three commits and run
the gate there"*. This is what the three commits turned out to be, how the split was proved, and the
two traps that nearly made it wrong without saying so.

## It was four items' work, not three

`C:/dev/sukaan-wt/b15-int` on `spike/b19-int` held **52 files** - 39 modified, 13 new, 1 deleted - and
they do not divide into three. Attribution was taken from the files' own content, not from their paths:

| commit | item | files | diff |
|---|---|---|---|
| `9549a89` | **none** - `prisma format` churn | 1 | 154 +, 148 - |
| `4087f9d` | **B**, the reservation link | 11 | 849 +, 20 - |
| `8190022` | **R**, the building's owner | 33 | 2161 +, 82 - |
| `84ccf20` | **O/P**, the theme's API half | 7 | 546 +, 314 - |
| `19124bb` | **C's leftover** | 4 | 184 +, 56 - |

**C was the fourth.** `association.service.ts`, `quota-basis.save.test.ts` and
`association-api.test.ts` carry the largest-remainder ruling of 18 November 20:15 - the schema comment
on `tookRemainder` was still the wording that ruling overturned, left stale by C's own commit
`dd207bb`. It is in its own commit rather than folded into one of the three, because the only
alternative was to mislabel it.

**The formatter churn belongs to no item.** A `prisma format` run realigned 148 lines into 154 across
models that no item here touches - Company, UtilityBill, Address, Tenant, Invoice, SalaryAdvance and a
dozen more. `git diff -w` over that commit leaves exactly six blank lines and nothing else, which is
how the claim was checked rather than asserted. Attaching it to any item would have multiplied that
item's diff and misreported what it did.

## Two files held hunks from more than one item

`prisma/schema.prisma` carried **B, R and C** at once (67 hunks: 56 formatting, 9 R, 1 B, 1 C), and
`src/routes/admin/__fixtures__/pm-routes-at-b12-integration.json` carried **R** (a new owner route) and
**O/P** (the pdf colour defaults). Both had to be split hunk by hunk.

**The split is proved, not asserted.** Each cumulative state was built from the base commit plus a
chosen subset of hunks, and the last state was required to equal the working file **byte for byte**:

```
schema after WS               339f316e8ecbeb9d
schema after WS+B             c8338255bbf8a245
schema after WS+B+R           9bac2e034457c4af
schema after WS+B+R+OP        9bac2e034457c4af   (unchanged - O/P has no schema hunk)
schema after WS+B+R+OP+C      47120156c011c83a
schema worktree               47120156c011c83a   MATCHES
```

A file staying at the same hash through an item that has no hunks in it is part of the evidence, not a
gap. Afterwards every one of the 52 files in `HEAD` was checked identical to what was found, the
commits were checked to touch exactly those 52 and nothing else, and the worktree was checked clean.

## Trap 1: hunk numbers are relative to HEAD, and HEAD moves under you

The first attempt classified schema hunks by their **index in `git diff`**. That diff is taken against
`HEAD` - so the moment the first commit landed, every later index pointed somewhere else. Hunks that
no longer existed fell through to the default and were swept into the wrong commit: **B's commit
silently swallowed R's and C's schema changes.** The final tree was correct and the worktree was clean,
so nothing looked wrong; only the attribution inside the commits - the whole point of the exercise -
was broken.

It was caught by comparing each commit's content against its item's vocabulary, and fixed by computing
every cumulative state **once, against a fixed base commit**, writing them to disk, and then having the
commit driver copy files rather than re-parse a diff. The commits were reset and redone.

## Trap 2: git's index stat cache will tell you a changed file is unchanged

The O/P fixture hunk swaps `#000000` for `#2563eb` and `#FFFFFF` for `#7c3aed`. **Those are the same
length**, so the file's size never moved (205,377 bytes before and after), and a script writing it in
quick succession left the mtime inside the tick the index had already recorded. git then answered from
its cache without reading a byte:

```
git hash-object -- <file>      f300146945e0d846851cb9b9580f2f064f34b534
git rev-parse HEAD:<file>      8a741ea1eb6c9c46f71c8097def7977422a0926e      <- different content
git status --porcelain <file>   (nothing)
git add <file> && git diff --cached --name-only   (nothing)
```

So `git add` staged nothing and `git status` reported a clean tree while the bytes on disk differed
from `HEAD`. **`git update-index --really-refresh` did not fix it.** Moving the file's mtime forward
did. The gate script now does that after writing any state.

This is the same family as the gate that could not answer: **a tool reporting from a cache instead of
from the content.** It is worth knowing that `git status` is not an authority on whether a file matches
`HEAD` when an edit preserves the file's length.

## A false alarm in my own verification, recorded so nobody re-raises it

The first byte-for-byte check flagged four files as differing between `HEAD` and the worktree. They do
not. `core.autocrlf=true` stores **LF** in the repository whoever commits, and those four files' working
copies are **CRLF** - the sizes differed by exactly the line count, 252 bytes over 252 lines. The
comparison was wrong, not the commits. The check now normalises line endings, and with that every one
of the 52 files in `HEAD` is identical to what was found.

## What the `@@unique` hunks looked like, and were not

The `-U0` diff showed `@@unique([companyId, buildingId, openSlot])` being **deleted** from all three
attachment models - a dropped uniqueness guarantee on "one open attachment at a time per building",
which would have been a serious regression. It was not a deletion. Counting per model: the base has
four such constraints and the result has **five**, every original one surviving and `PmBuildingOwner`
adding its own. The lines were relocated past a large comment insertion, which `-U0` renders as a
deletion with the matching addition folded into the adjacent block. Checked, not assumed.

## The gate on `spike/b19-int`, and what it does and does not clear

| part | result |
|---|---|
| `tsc --noEmit` | **exit 0** |
| sharded whole suite | **`pass: true`** - 308/308 files, 3262 tests, 5 shards, all exit 0 **and** `success: true`, `broken: []`, missing 0, duplicated 0, foreign 0 |
| business-day, both zones | **exit 0** - 7 files, 81 tests |
| the gate's own both-ways proof | **3 of 3 plants caught**, including U's signature (JSON `success: true`, caught by the exit code alone), every victim restored byte-identically |
| 99 sheet-engine plants | **cannot run here** - the sheet engine does not exist on this branch |

Shard times: the own shard (`detached-promises.test.ts` alone) 44.7 s; the four rest shards 68.3, 83.3,
63.9 and 68.6 s.

**What the green does NOT cover, said plainly.** `TIER2_INDEX_TEST_URL` is unset and this worktree has
no `.env`, so **all 30 `*.mongo.test.ts` files skip** - and four of them are files in these very
commits, including B's `reservation-link.service.mongo.test.ts` and R's
`building-attachment.mongo.test.ts` and the two `building-attachment.concurrent.mongo.test.ts`. The
suites written to prove B's redaction and R's single-writer behaviour against a real mongod **did not
execute**. The branch's own last commit before this work says the same thing from the other side: *"A
hole in my own env guard: no `.env` meant no protection, which is what CI looks like."*

## Why nothing landed on 21 November, and what landed on the 22nd

The order says *"land B, R and O/P's API half, in that order"*. **`spike/b19-int` cannot deliver that
by being pushed.** It is **16 commits** ahead of `origin/phase-0/boundaries` and only **three** of them
are those items:

- `fd21032` the gate (mine, cherry-picked so the gate could run here at all)
- `19124bb` C's leftover, `9549a89` the formatter run
- and **ten commits that predate this work entirely** - the env guard, item **C**, item **H**, the mask
  and its count, the import cycle, the golden master, the page clock, the quota tool stage one, the
  named-link reservation, and the schema for B and C.

Pushing the branch would land all sixteen, including two items (**C** and **H**) whose own landing
conditions were never part of this order, under a verdict that cleared a different question. Landing
three named items in a named order means three landings into the target, not one branch push - and a
push to the shared landing branch is not undoable. It was written up as a decision rather than taken.

**ANSWERED 22 November: *"land the whole branch"*.** `spike/b19-int` was fast-forwarded onto
`origin/phase-0/boundaries` - `f596ce6..fd21032`, all **16 commits**, **88 files, 10,015 insertions,
630 deletions**, no force, no merge. The checks before the push were the fetch being fresh, the target
being a confirmed direct ancestor, a clean worktree, and all sixteen messages carrying his name alone
with zero attribution lines; the check after it was `git ls-remote`, asking the remote rather than a
cached ref.

**The gate was not re-run on the target, and that is the stronger statement, not the weaker one.**
`origin/phase-0/boundaries^{tree}` and `fd21032^{tree}` are the same object, `871be50e`. The green was
measured on that tree; the target *is* that tree. Re-running would have tested the identical bytes a
second time. The one thing a re-run could not have fixed either way is the coverage hole: the 30
`*.mongo.test.ts` files still skip, four of them in these commits.

**Items C and H landed on his word.** They were not named in the order; the branch was. The costs were
set out before the push and he chose them.

**One side effect, measured rather than guessed.** `spike/b23-excel` (item Z) was 15 ahead of the old
target and fast-forwardable. It is now **16 ahead, 16 behind**, because the gate reached the target as
a cherry-pick with a different SHA. `git cherry` compares by patch-id and recognises exactly **one** of
its commits as already applied - the gate - calling the other **fifteen** genuinely new. A rebase
should therefore drop the duplicate and keep Z's work. The branch was **not** rebased: it is pushed,
and rebasing a shared ref is not a tidy-up.
