# 83 — The claims gate checks route counts, not evidence citations, so a finding can cite a file that is not there

**How it was found.** PR #63 renamed its two findings from F12/F13 to F14/F15 after a collision, and
left the paths behind: `BROKEN-81-CAUSES.md` §8 cited `measure/f12-live-bill-index.json`,
`measure/f13-postgres.json` and `measure/f13-a-get-wrote-a-row.txt` while the committed files were
`f14-…`, `f15-…`, `f15-…`. **Three dead citations on F14 — a money guard that guards nothing** — and
every gate was green, because `scripts/check-route-claims-have-reports.mjs` (ruling J) checks only
that a *route-count claim* names a committed comparator report. A finding's own evidence path is
outside its remit.

**Why it matters more than a broken link.** The owner acts on findings. F14 says two live utility
bills can exist for the same unit and period and the application's own duplicate counter cannot see
them. Someone opening the only cited path to check that claim gets nothing — and the natural
conclusion from a dead path is that the claim is stale, which is the opposite of the truth. Ruling J
exists because "a claim must name its evidence"; this is the same rule with the evidence type
changed, and nothing enforces it.

**Scope, measured 5 Dec:** `BROKEN-81-CAUSES.md` carries the causes table the whole programme cites,
and the `docs/docs/findings/**` tree is where every lane's evidence lives. Both are referenced by
relative paths written by hand, and ticket 67 already established the rule those paths must follow:
a citation is read the way its document's author wrote it, and anything crossing into another
directory must be root-qualified.

## Measured before building (coordinator, 6 Dec) — read this before writing the gate

`apps/api/scripts/m2/census-evidence-citations.mjs` (read-only; exit 0 = all resolve, 1 = some do
not, 2 = cannot answer), output committed at `docs/docs/findings/M2-citation-census-1206/census.json`:

| | |
|---|---|
| docs scanned (`BROKEN-81-CAUSES.md` + every findings `README.md`) | 64 |
| path-shaped citations | **1254** |
| unresolved | **297** |
| — bare filenames (`comparator-report-run1.json`, no folder) | 274 |
| — carrying a folder | **23** |

**The trap that nearly produced a useless gate.** The first resolver tried only the citing doc's own
folder and the repo root, and reported **566 of 1186** unresolved. That was the resolver, not the
docs: these findings cite source files relative to `apps/api/src` (`utils/mongo-filters.ts`), which
is a sound and consistent convention. The resolution roots that match how the docs are actually
written are: the citing doc's folder, the repo root, `apps/api`, `apps/api/src`,
`apps/api/scripts`, `apps/api/prisma`, `apps/api/scripts/m2` and `scripts`. **A gate built on the
first resolver would have been so noisy that it would be ignored, or loosened until it caught
nothing.**

**The 23 carrying a folder are the real signal**, and most are in `BROKEN-81-CAUSES.md`, which cites
paths relative to *the finding each row is about* rather than to itself — `measure/f15-postgres.json`
lives under `M2-ticket79-utility-dashboard-1205/`. Those files exist; a reader cannot follow the
path. That is ticket 67's rule being broken: **a citation crossing into another directory must be
root-qualified.** The fix there is to qualify the paths, not to teach the gate to guess.

**The 274 bare filenames are the design decision this ticket has to make.** A bare
`comparator-report-run1.json` in a lane README usually means "in one of this lane's run folders".
Either the gate searches the citing doc's subtree for a unique match (and fails on zero OR on more
than one, since an ambiguous citation is as unfollowable as a dead one), or the docs are required to
qualify bare names. Measure how many of the 274 resolve to exactly one file in their doc's subtree
before choosing.

**Performance is part of correctness here.** The census's first version stat-ed every file under
the findings tree — tens of thousands of committed evidence files — and took **over five minutes**
on Windows. Switching to `readdirSync(..., { withFileTypes: true })` took it **under one second**,
same result. A gate that slow in CI is a gate people learn to skip.

**Do not edit `BROKEN-81-CAUSES.md` while a lane wave or a worker is writing to it** — it is the most
concurrently-edited file in the repository and the one with the most offenders.

## What to build

- Extend the ruling-J gate, or add a sibling gate, that resolves **every** file path cited in
  `BROKEN-81-CAUSES.md` and in `docs/docs/findings/**/README.md` and fails when one does not exist
  in the committed tree. Resolution follows ticket 67's rule: doc-relative first, repo root second.
- **Prove it both ways**, as every gate here must be: a planted dead citation turns it red, and the
  current tree (once the known dead ones are fixed) is green. Run from the repo root AND from a
  subdirectory, because ticket 67's defect was a gate that silently judged only its own subtree.
- Fix whatever dead citations the first run finds, and record them — the count is the finding.
- Wire it into CI **only once green**, and never before: a gate that is red before its fix is
  evidence, a red gate in CI teaches people to ignore it (ticket 67's lesson, applied in advance).

**Blocked by:** nothing. **Related:** ticket 67 (the gate that was silently red), and the
`partialFilterExpression` gate committed 5 Dec, which is deliberately red until ticket 81 lands and
is written down as such for exactly this reason.

## Acceptance criteria

- [ ] Every cited path in the causes file and the findings READMEs resolved; the dead ones listed
- [ ] A planted dead citation reddens the gate; verdict from the exit code, from both cwds
- [ ] The dead citations fixed and the gate green
- [ ] CI step added only after it is green
