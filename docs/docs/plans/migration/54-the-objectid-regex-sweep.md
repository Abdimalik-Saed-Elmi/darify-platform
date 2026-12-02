# 54 — Every hand-written ObjectId regex goes through `record-id.ts`, and the sweep is measured

**What to build:** Every input validator that rejects a record id with a hand-written 24-hex
regex accepts PostgreSQL's `cuid()` ids through the provider-aware `src/utils/record-id.ts`
(the kernel convention PR #24 introduced). Today each of those validators answers **400 for
every real row on PostgreSQL** — the person-directory defect, repeated across the codebase.

**The reach is a measurement, not the first grep.** PR #24's review found the "nine other
files" count was an exact-spelling sample: the spellings `[0-9a-f]{24}`, `[a-f0-9]{24}`,
`[0-9a-fA-F]{24}` and `[a-f\d]{24}` together reach **21 files beyond person-directory**
(~19 of them input validators, plus inline uses in `deal.service.ts` and the log-redaction
site in `process-fault.ts`, which is NOT a validator and must keep its own verdict).

**Blocked by:** PR #24 (it carries `record-id.ts`, the artifact every site consumes).

## Acceptance criteria

- [ ] The site list is produced by **at least three named searches** (the four spellings, the
      `new RegExp` form, and a `{24}` quantifier sweep), each with per-file counts and the ref
      they were taken at
- [ ] **A plant proves the sweep finds an N+1th**: a new validator written in a spelling the
      sweep has not seen, in a file it has never named, surfaced by the sweep before the plant
      is reverted (ticket 43's lesson)
- [ ] Every validator site reads `record-id.ts`; the MongoDB arm stays byte-identical (the
      test pins `.source` and `.flags`); non-validator sites (log redaction) carry a written
      verdict instead of a blind rewrite
- [ ] `tsc` clean; `record-id.test.ts` extended so a pattern that accepts anything still fails
- [ ] Behaviour on MongoDB is unchanged — proven by the comparator on at least one affected
      lane, or by the tests where no lane covers the file
- [ ] Reviewed in a fresh context (the blast radius is ~21 files of shared validation)

> **Amendment (2 Dec, from BROKEN-81-CAUSES.md):** two sites change this ticket's handling. (1) `AccountingController.ts:299` does NOT refuse a cuid - it silently drops the `buildingId` filter and answers the whole company's money under one building's name, 200/200. It is a validator-class fix here, never a leave-it site. (2) `reservation-link.service.ts:164-165` hides an inline `isSet` behind the regex: do not land the reservation-link changes before ticket 59 covers those sites, or the routes flip from 400 to 500.
