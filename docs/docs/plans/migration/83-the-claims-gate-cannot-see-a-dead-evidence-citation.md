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
