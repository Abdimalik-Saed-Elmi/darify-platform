# N6 / T5 — what "no Sukaan data on this machine" costs the guides and the demo

**A measurement, not a fix.** 24 November 2026. Counts from the working tree of `sukaan-docs` at
`7038cc9` and from `sukaan-api` at `origin/phase-0/boundaries` `324c21cc`.

The finding it follows from: there is **no `Lease` collection on any database** on this machine, and
`property_management_database` holds the predecessor's schema
(`docs/findings/L5-renewed-count-and-F7c-the-parent-package.md`).

---

## What is already captured, and therefore safe

**745 PNGs are on disk and nothing about the missing data touches them.**

| | files | size |
|---|---|---|
| `docs/demo/dayax` | 428 png | 51 MB |
| `docs/demo/screens` | 81 png (101 files) | 8 MB |
| `docs/demo/onboarding` | 5 png | 1 MB |
| `docs/spec/features-guide/shots` | 146 png | 21 MB |
| `docs/spec/user-guide/shots/manager` | 12 png (+3 under `_failed`) | 4 MB |

`docs/spec/user-guide/build.mjs` reads captures **from disk** and inlines them as base64 data URLs
(`dataUrl`, line 122). It launches puppeteer only to print HTML to PDF. **So every guide whose
captures already exist still builds today, with no database and no running app.**

## What is blocked, and it is most of the guide

The ruling is **one guide per role**. `UserRole` has **six**: `GLOBAL_ADMIN`, `ADMIN`, `MANAGER`,
`PROPERTY_OWNER`, `TENANT`, `UTILITY_ADMIN`.

| role | content | captures referenced | captures missing | can it build? |
|---|---|---|---|---|
| **MANAGER** | yes | 5 | **0** | **yes** |
| **ADMIN** | yes | 10 | **10** | **no** |
| **UTILITY_ADMIN** | yes | 11 | **11** | **no** |
| `GLOBAL_ADMIN` | — | — | — | no content at all |
| `PROPERTY_OWNER` | — | — | — | no content at all |
| `TENANT` | — | — | — | no content at all |

**So: one of six roles has a buildable guide. Two have written content and 21 captures that do not
exist. Three have no content.**

**And the build fails loudly rather than skipping** — `build.mjs:115`:
`if (text(s, "shot") && !fs.existsSync(shot)) problems.push(...its capture does not exist)`. That is
the right behaviour and it is worth saying: the guide build is already a gate that says so and
fails. The 21 missing captures are not a silent gap.

**Those 21 captures need a running app on seeded data.** `build.mjs`'s own header calls `shots/<role>/`
"real screenshots from the running demo". No data, no demo, no captures, no ADMIN or UTILITY_ADMIN
guide.

## What the demo itself costs

Two things, and the second is the one that will surprise somebody:

**1. There is no data to run it against.** The demo needs a seeded company, buildings, units, people
and leases. `Backend/` has no `.env`, so no `DATABASE_URL`, and the running `mongod` has no Sukaan
database at all.

**2. The demo harness is not on the landing branch.** `scripts/demo/` has **0 files** on
`origin/phase-0/boundaries`. It exists only on spikes — the 18-file Dayax harness is on
`origin/wt/b16-cmp-demo-harness` (committed in this project's P0 sweep) and the Phase 6 onboarding
walk is on `origin/spike/b15-demo-seed`. **So even with a database, running the demo means first
landing `scripts/demo/` onto the line.**

## The three `_failed` captures, which are evidence

`docs/spec/user-guide/shots/manager/_failed/` holds `01-dashboard.png`, `03-create-invoice.png`,
`04-record-payment.png` — the same names as three of manager's twelve. **Capture has already failed
once and been retried**, on the one role that has any. Whatever made those three fail is unrecorded,
and it is worth knowing before 21 more are attempted.

## The size of it, in one line

**Not a blocker for anything shipped: 745 captures are on disk and the manager guide builds.
A blocker for everything new: 21 named captures, 2 of 6 roles with content and no pictures, 3 of 6
roles with neither, and a demo harness that is not on the line.** Every one of those waits on the
same thing — a seeded database — which ADR-055 puts at **T-IMPORT**, not before.

**Nothing here was fixed.** This is the measurement the ruling asked for.
