# Issue tracker

**Local markdown, in git, beside the plan.** Issues live as one file per ticket under
`docs/plans/<feature>/`, numbered from `01` in dependency order with blockers first, named
`<NN>-<slug>.md`, with a `README.md` as the index.

**Not `.scratch/`** (ruled 24 November, 08:55): a ticket set that is not in git is a plan nobody
else can read. `.scratch/` is for work that has not been decided yet.

Chosen 24 November 2026, when the stack-migration tickets were written. The work already runs
through `docs/owner/QUEUE.md` and the two-file owner protocol, so tickets sit beside the plans they
came from and need no remote. Moving to GitHub Issues later costs nothing: the tickets are the same
either way, and only the shape of the blocking edges changes.

Each ticket file carries:

- `# <NN> — <title>`
- **What to build** — the end-to-end behaviour, from the user's point of view
- **Blocked by** — the numbers and titles that gate it, or "None - can start immediately"
- **no status field** — `docs/owner/QUEUE.md` holds status, and status in two places is status in
  neither (ruled 08:55)
- Acceptance criteria as a checklist

## Triage labels

The five canonical roles, each label string equal to its name: `needs-triage`, `needs-info`,
`ready-for-agent`, `ready-for-human`, `wontfix`.

## Domain docs

Single context. `CONTEXT.md` at the repository root is the glossary and nothing else — no
implementation detail, no specification. Numbered ADRs live in `docs/decisions/`, not `docs/adr/`,
named `ADR-NNN-slug.md`, and are referenced by number from code comments and from plans. Read the
ADRs for the area before working in it; a ticket that contradicts one is a ticket to question, not a
ruling to re-derive.

## Current feature sets

- `docs/plans/migration/` — 40 tickets, the Express/MongoDB → NestJS/PostgreSQL
  migration. Source: `docs/plans/MIGRATION-BRIEF.md`, ADR-051 to ADR-058, and the measurements in
  `docs/findings/MIGRATION-BRIEF-measured-against-the-tip.md`.
