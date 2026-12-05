# 91 — A gate for control characters in source files: a lost backslash has already reached main

**Found by PR #73's review (ticket 81), cause F20.** `apps/api/src/areas/utility/bill-index.ts:102` on
`main` contained a regex alternative written with **literal backspace characters (0x08)** where `\b`
was meant, so that alternative could never match. Harmless there — the name alternatives already
matched — but the mechanism is not.

**The mechanism is real and recurring.** During this programme a tool that silently drops one
backslash from `\` corrupted **three edits by one worker** and **several of the coordinator's own**
(a regex built from a string lost its `\s` and matched nothing; two Python heredocs failed on a
mangled `'\'`). Each was caught — but F20 shows one that was not, already committed. Where one got
through unnoticed, others may have.

**Measured on `main` by the reviewer:** `git grep -P '[\x00-\x08\x0B\x0C\x0E-\x1F]'` across
`*.ts`, `*.tsx`, `*.js`, `*.mjs`, `*.prisma`, `*.yml` finds **exactly one hit, the F20 line**, and PR
#73 removes it. Hits under `docs/` (`.log` files and some `.md`) are terminal colour codes from
captured output and must be excluded, or the gate is noise.

## What to build

- A gate failing on any control character (`0x00-0x08`, `0x0B`, `0x0C`, `0x0E-0x1F`) in tracked
  source files, scoped to code and configuration and excluding captured evidence under `docs/`.
- **Proven both ways**, as every gate here must be: a planted 0x08 in a source file reddens it, and
  the tree is green once PR #73 has landed. Run from the repo root and from a subdirectory.
- Wire it into CI only once green — and note that GitHub Actions cannot currently start a job on
  this account (billing), so record the step as ready but unverified rather than claiming it ran.

**Blocked by:** PR #73 (which removes the one existing hit, so the gate can start green).

## Acceptance criteria

- [ ] Gate committed, scoped to source and configuration, excluding captured evidence
- [ ] Red on a planted control character, green on main after PR #73; exit codes committed
- [ ] Run from the repo root and a subdirectory, same verdict
- [ ] CI step added once green, recorded honestly as unverified while Actions cannot run
