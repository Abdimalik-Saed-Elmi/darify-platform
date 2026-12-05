# 88 — "Do not edit by hand" is not enforced: the generated migrations are not checked in CI

**Found by PR #68's review.** Both `0003_text_collation_is_code_unit.sql` and
`0004_text_search_folded_companions.sql` carry a header saying they are generated and that
`gen-text-collation-ddl.mjs --check` will fail if they are edited by hand. **Nothing runs that
check.** `.github/workflows/ci.yml` has no step for `migrations-postgres`, the generator, the
read-back or either prover.

**Why it matters.** `0004` installs the fold whose equality with the application fold is the whole
basis for trusting a GENERATED column (0 differing of 794 strings). A hand edit to that SQL — a
"small fix" to the fold — would break that equality with every gate green. The `--check` needs no
database and CI already generates the Postgres client (`ci.yml:143`), so this is a two-line step that
makes the transcription tamper-evident.

**Note on the wider pattern:** this is the third gate in a fortnight found written but unwired —
ruling J's claims gate was silently red for weeks (ticket 67), ticket 78's `isSet` sweep had no
runner, and now these. A gate nobody runs answers to nobody.

## What to build

- A CI step running `node apps/api/scripts/m2/gen-text-collation-ddl.mjs --check` (exit 0 required).
- Consider the same for the fold equality prover; it needs a PostgreSQL service, so judge whether CI
  has one before promising it.
- While there: audit `scripts/gate-tasks.json` and `ci.yml` for any other gate in the repository
  that exists but is run by nothing, and list them. The pattern matters more than this instance.

**Blocked by:** nothing — but note GitHub Actions cannot currently start a job on this account
(billing), so the step must be proven locally and verified in CI once that is resolved.

## Acceptance criteria

- [ ] `--check` runs in CI and fails the build on a hand edit (proven by a planted edit)
- [ ] The audit of written-but-unwired gates committed, with each one's disposition
- [ ] Proven in CI's own environment once Actions can run, not only locally
