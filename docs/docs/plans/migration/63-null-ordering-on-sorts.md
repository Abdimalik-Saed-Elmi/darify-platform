# 63 — NULL ordering on sorts: MongoDB puts missing values first, PostgreSQL puts them last

**What to build:** On `global/audit-logs?sortBy=userName&sortOrder=asc`, page 1 differs
between the providers: 43 of the fixture's 60 rows have no `userName`; **MongoDB sorts
missing values first on ascending, PostgreSQL's default is NULLS LAST** — so pagination
returns different records, not just a different order. Lane 52 declared it (119 classes, 472
members, `M2-auth-audit-1202`) because every status agrees; the fix is this ticket's.

**The behaviour to preserve is MongoDB's** (missing-first ascending, missing-last descending
— verify the descending arm rather than assuming symmetry). The port fix: `NULLS FIRST` /
`NULLS LAST` on the translated `orderBy` wherever the sort key is nullable — likely one
mechanical spot in the query layer, not per-route edits; the dead-field translation extension
(`postgres-translated-fields-extension.ts`) already walks every `orderBy` and is the natural
seam.

**The reach is a measurement:** every `orderBy`/`sortBy` site whose key column is nullable,
found by named searches with per-file counts and an N+1 plant. Lane 52's route must be on the
list or the sweep is wrong. (Related, distinct classes: ticket 57 owns enum ORDER;
ticket 58 owns tied-row instability. A site can suffer all three.)

**Blocked by:** None — can start immediately.

## Acceptance criteria

- [ ] MongoDB's NULL-ordering semantics measured on both sort directions and committed (not
      assumed symmetric)
- [ ] The fix applied at the translation seam; Mongo arm untouched, pinned by test; `tsc`
      clean; harness boots
- [ ] The sweep of nullable-key sort sites committed with its N+1 plant
- [ ] Lane 52 re-run with the 119 declared classes **deleted**, status-clean and
      content-clean — the declarations become unnecessary, which is the proof
- [ ] A planted NULL-last regression on the Postgres arm is caught by a test the gate runs
