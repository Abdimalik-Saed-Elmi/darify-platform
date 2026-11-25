# M2's second next-item, built: a lane verdict with no committed report beside it is refused

**26 November 2026, 01:18–02:0x · branch `m2-coverage-lane3` · nothing landed on `main`**

M2's own next-list, written at 00:18, asked for three things. This is the second of them, and it is
the one that was cheap in machine time and the only one that does not need a mongod, a Postgres
database or a worktree in the repository the interactive session is holding:

> **A gate that refuses a lane verdict with no report beside it.** The fault is not that four
> reports were lost; it is that a lane could publish `0 unreached` with nothing on disk to check it
> against. **One existence check, on the side of the claim.**

## What it is

| file | what |
|---|---|
| `apps/api/scripts/m2/check-lane-report-committed.mjs` | the gate. `judge()` is one pure function; `--prove` puts synthetic facts through that same function; `--require-all` ties the done-when to an exit code |
| `apps/api/scripts/m2/lane-report-exemptions.json` | the declared exemptions, each with the reason written beside it — the same shape, and the same reason, as `scripts/gate-tasks.json`'s `exemptApps` |
| `apps/api/scripts/m2/plant-lane-report-gate.mjs` | the plant, on the side of the gate's own claim, in a real git tree |

**It reads git, not the working tree.** `git ls-tree -r <ref>` and `git show <ref>:<path>`. An
untracked `.m2out/` is invisible to it **by construction** — which is the whole point, because an
untracked report is the exact artifact that went missing. A lane cannot satisfy this gate with a
file git does not hold.

### The two sides it pairs

- **THE CLAIM** — a tracked `apps/api/scripts/m2/expected-differences-<slug>.json`. A lane commits
  this file *because it ran*: it names the routes whose bodies differed, and nobody records those
  without putting requests to them. Its presence **is** the lane's published claim.
- **THE REPORT** — a tracked file whose basename ends `comparator-report.json`, carrying `lane`,
  `verdict`, `routeTable.readRoutes` and `perRequest`. **It is the only artifact that can say how
  many routes were compared, how many were identical and how many were unreached**, which is the
  whole of what the owner asked M2's report for at 18:15.

**A declared-differences file names only the routes that DIFFERED. It is a claim, never evidence.**

## THE MEASUREMENT: all five lanes, and not one has a committed report

Run with `--require-all` against each branch, so no exemption is honoured. Every verdict is the
gate's own exit code, and every number below is read out of its JSON report.

```
ref                     claims  backed  WITHOUT  tracked reports  exit
main                       1       0       1            0           1
m2-core-admin              1       0       1            0           1
m2-core-manager            1       0       1            0           1
m2-accounting              2       0       2            0           1
m2-financial-admin         2       0       2            0           1
m2-financial-manager       2       0       2            0           1
m2-coverage-lane3          1       0       1            1           1
```

| lane | its claim | declared classes | over routes | committed report |
|---|---|---|---|---|
| `m2-core-admin` | `expected-differences-core-admin.json` | 106 | 24 | **none** |
| `m2-core-manager` | `expected-differences-core-manager.json` | 47 | 23 | **none** |
| `m2-accounting` | `expected-differences-accounting.json` | 75 | 23 | **none** |
| `m2-financial-admin` | `expected-differences-financial-admin.json` | 86 | 17 | **none** |
| `m2-financial-manager` | `expected-differences-financial-manager.json` | 70 | 12 | **none** |

**Three things in that table are new.**

1. **`m2-financial-manager`'s own branch has no committed report either.** The one report that
   exists anywhere is the copy preserved on `m2-coverage-lane3` at 00:18, and on that branch the
   gate reads it as an **orphan report** — git holds a report for a lane that has published no
   claim there, which is informational and not a fault. The lane's claim and the lane's evidence
   are on two different branches and have never been in one tree.
2. **`main` itself fails `--require-all`**, because `expected-differences-core-manager.json` landed
   on `main` and its report did not. The claim is on the trunk; the evidence never was.
3. **`expected-differences-core-manager.json` is carried by four of the five lane branches**, so
   `m2-accounting`, `m2-financial-admin` and `m2-financial-manager` each publish two claims and
   back neither.

**The forcing function this creates, said plainly:** when those four branches merge, `main` goes red
on four lanes unless each one's report is committed or a row with a reason is written beside it.
That is what the owner asked for — the lane can no longer publish `0 unreached` with nothing to
check it against.

## What the gate refuses, and what it refuses to let an exemption cover

Five kinds. The first is the fault; the next three exist because **an existence check a zero-byte
file can satisfy is not a check**, and they are never exempt:

| kind | why |
|---|---|
| `claim-without-report` | the fault. A lane published and git holds no report for it |
| `report-not-a-report` | a tracked file under a report's name that does not parse, or has no `lane`/`verdict`/`perRequest` |
| `report-with-no-comparisons` | a report with an empty `perRequest`: it compared nothing, so it cannot back a coverage claim |
| `report-not-pass` | a report whose own verdict is not PASS — the same rule `coverage-all-groups.mjs` applies to the reports it is handed |
| `exemption-without-a-claim` | a row for a lane that has published nothing. **A stale row silently pre-approves the next lane to run**, which is this gate's own failure mode |

**An exemption moves the VERDICT and nothing else.** `claimsWithoutReport` is counted and printed
either way, `exempted` names every row honoured, and **`--require-all` ignores the file completely**
— so the number can never be made to disappear by writing prose.

## PROVED BOTH WAYS

### `--prove`: 14 synthetic inputs through the same `judge()` the real run uses — 14 of 14 as wanted, exit 0

Including: the fault itself · the negative control · a report naming itself by the bare slug · a
report for another lane · an unparseable file under a report name · a report that compared nothing ·
a report whose verdict is not PASS · an exemption moving the verdict and not the number · an
exemption not covering a second lane in the same run · a **stale** exemption refused · **a claim
declaring nothing still being a claim** (every real declared-differences file has zero entries under
`differences` — the content is in `classes`, so a group that differed nowhere must still prove it
put the requests) · a claim whose file will not parse reporting **null, which never reads as zero** ·
no claims at all passing · and five lanes with one backed, where the refusal names the four.

### The plant: 7 arms in real git trees — 7 of 7 as wanted, exit 0

Planted with a temporary `GIT_INDEX_FILE`, `git hash-object -w`, `git write-tree` and
`git commit-tree`. **HEAD does not move, no branch moves, and no file in the working tree is
written** — checked afterwards with `git hash-object` against `git rev-parse HEAD:<path>`, because
a timestamp proves nothing in either direction. The gate source hashed `c666439a` before and
`c666439a` after.

| arm | wanted | got |
|---|---|---|
| a claim for a lane with no report | exit 1, `claim-without-report` | **1** |
| negative control: the same claim **with** its report | exit 0, and the planted lane **backed by the planted report with its 12 comparisons** | **0** |
| a tracked file under the report's name that is not a report | exit 1, `report-not-a-report` | **1** |
| a committed report that compared nothing | exit 1, `report-with-no-comparisons` | **1** |
| **the report is real, correct, and UNTRACKED** | exit 1, `claim-without-report` | **1** |
| `--require-all` over the real HEAD, exemption ignored | exit 1 | **1** |
| the real HEAD, exemption honoured | exit 0, and the number still in the JSON | **0** |

**The fifth arm is the whole reason this gate exists.** A well-formed 174-request report was written
to `docs/docs/findings/M2-plant/m2-plantlane-comparator-report.json` **on disk** for the length of
that arm, exactly the way the four lost `.m2out/` reports were, and the planted commit did not hold
it. The gate still went red. **A gate that looked at the filesystem would have been green on 25
November and useless by midnight.**

### And the plant caught the harness, not the gate

**The first run of the plant was 6 of 7.** Arm 7 looked for the string `claimsWithoutReport` in the
gate's rendered output — a camelCase JSON field name that the human table never prints. **That is a
verdict grepped from human output, which is the one thing this project does not do.** The instrument
was changed and the assertion was not: `runGate` now always passes `--out`, every arm reads
`problems[].kind` and the totals from the gate's **own JSON report**, an arm whose report is missing
**fails**, and the negative control had to be strengthened too — exit 0 alone would not have proved
it, because a run that found no claim at all also exits 0.

## What this does NOT do

- **It is not wired into turbo.** `apps/api`'s gates run through `scripts/suite-shards.js` and CI
  invokes them directly; the turbo wiring for every gate is tickets 10 and 11 and is not done. The
  gate is invoked by path, like its sibling `coverage-all-groups.mjs`, and the header says so rather
  than leaving it to be discovered. It is **not** added to `scripts/gate-tasks.json`, because that
  file's list is turbo tasks and `check-no-cached-gates.mjs` would then demand a `turbo.json` entry
  for a task no package implements.
- **It is not wired into the lane runners.** `run-<group>.sh` and `run-comparator-<group>.sh` live
  on the lane branches the interactive session is holding, and those branches were not touched.
  Calling this gate at the end of a lane's run is the next step and it is not taken.
- **No exemption was written for the other four lanes.** Their claim files are not on this branch,
  and writing a row for an unmerged branch is pre-approving somebody else's work. The row that
  exists covers `m2-core-manager` alone, which is the one claim `main` carries.
- **It does not re-take the four lost reports.** That is M2's first next-item, it needs a mongod, a
  Postgres database and a worktree per lane, and free disk on `C:` is **5.3 GB**.

## Where it is

`m2-coverage-lane3`, pushed, verified from the remote with `git ls-remote`. **`main` is not moved.**
The artifacts are committed under `docs/docs/findings/M2-lane-report-gate-0118/`: the `--prove`
report, the plant's report, and the gate's own JSON for each of the seven refs above. **Every number
on this page has a file behind it.**
