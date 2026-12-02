# Ticket 67 — the claims gate was red on main: per-offender dispositions

**2 December 2026.** `node scripts/check-route-claims-have-reports.mjs` (ruling J) exited 1 on
`origin/main` (at `2e53912e`: 34 claims, 11 backed, 20 offending documents — the ticket's count of
19 predates `M2-port66-1202` landing). The gate was wrong about 12 of them and right about 8, and
both sides are fixed in the ticket-67 change. The figures quoted below are citations of other
documents' claims for disposition, not a claim under J; each row names where the evidence lives.

## Why the gate misread 12 sound claims

Lane READMEs cite their comparator reports relative to themselves (`comparator-report-run1.json`,
`plant/comparator-report-planted.json`, `retake/comparator-report-run1.json`), because the report
sits next to the README. The gate's path regex demanded a `dir/` prefix (bare filenames were
invisible) and resolved every cited path from the repo root (`plant/…` was probed at
`<root>/plant/…`). Fixed: the prefix is optional, and a cited path resolves against the citing
document's own directory first, the repo root second. A citation that crosses into ANOTHER lane's
directory must be root-qualified (`docs/docs/findings/<lane>/…`): the citation regex does not carry
a leading `../`, so a `../<other-lane>/…` spelling is not read as its author meant it and fails
safe. A second latent fault fixed alongside:
run from a subdirectory, `git ls-tree` with no pathspec lists only that subdirectory, so the gate
judged a fraction of the corpus with full confidence — every git call now runs from the repo
toplevel, resolved once.

## Dispositions (20 offenders at `2e53912e`)

| # | document (`docs/docs/findings/…/README.md`) | figure cited | disposition | evidence |
|---|---|---|---|---|
| 1 | M2-accounting-hygiene-1126 | 27/27 | GATE-MISREAD | cites `before-the-fix-old-declarations-FAIL-comparator-report.json`, committed beside it (bare filename, regex-blind) |
| 2 | M2-accounting-isset-payoff-1126 | 27/27 | CLAIM-UNBACKED | run1/run2 reports committed beside it but never named; README now names them |
| 3 | M2-associations-1201 | 16 | GATE-MISREAD | cites `comparator-report-run1.json`/`run2`, committed beside it |
| 4 | M2-auth-audit-1202 | 11 | GATE-MISREAD | cites `plant/comparator-report-planted.json`, committed at the doc-relative path |
| 5 | M2-core-admin-retake-0735 | 34/34 | CLAIM-UNBACKED | the committed report is `m2-core-admin-comparator-report.json` (its blob sha256 matches the README's own `fbf45484…`), but the README only named the lost `.m2out` file; it now names the committed one |
| 6 | M2-core-manager-hygiene-1126 | 27/27 | CLAIM-UNBACKED | run1/run2 + control reports committed beside it but never named; README now names them |
| 7 | M2-core-manager-isset-payoff-1126 | 27/27 | CLAIM-UNBACKED | same shape as #6 |
| 8 | M2-core-manager-retake-0518 | 27/27 | CLAIM-UNBACKED | `m2-core-manager-retake-run1/run2-comparator-report.json` committed beside it but never named; README now names them |
| 9 | M2-financial-admin-hygiene-1126 | 28/28 | CLAIM-UNBACKED | same shape as #6 |
| 10 | M2-financial-admin-isset-payoff-1126 | 28/28 | CLAIM-UNBACKED | same shape as #6 |
| 11 | M2-global-platform-1202 | 25/25 | GATE-MISREAD | cites `comparator-report-run1.json` and `plant/…`, committed at doc-relative paths |
| 12 | M2-inventory-1201 | 18 | GATE-MISREAD | cites `comparator-report-run1.json`/`run2`, committed beside it |
| 13 | M2-leases-1201 | 14 | GATE-MISREAD | cites `comparator-report-run1.json` and `comparator-report-undeclared.json`, committed beside it |
| 14 | M2-maintenance-suppliers-1202 | 16 | GATE-MISREAD | cites `comparator-report-undeclared.json` and `plant/comparator-report-planted.json`, committed |
| 15 | M2-owner-tenant-financials-1201 | 11 | GATE-MISREAD | cites run1/undeclared/plant reports, committed beside it |
| 16 | M2-port66-1202 | 19 | CLAIM-UNBACKED (misworded) | the 19 are postingKeys measured from ticket 66's pass-b comparator log (`docs/docs/findings/M2-accounting-port66-1202/pass-b/comparator-run1.log`); never a route-coverage claim — a regex false positive; reworded |
| 17 | M2-tenancy-people-1201 | 19 | GATE-MISREAD | cites run1/undeclared reports, committed beside it |
| 18 | M2-tenancy-people-ruled-1202 | 24 | GATE-MISREAD | cites `retake/comparator-report-run1.json`, committed at the doc-relative path |
| 19 | M2-utility-billing-1201 | 15 | GATE-MISREAD | cites run1/undeclared (committed beside it) and planted/reverted (in `plant/`) |
| 20 | M2-utility-billing-1202 | 15 | GATE-MISREAD | cites `comparator-report-undeclared.json`, committed beside it |

Totals: **12 GATE-MISREAD, 8 CLAIM-UNBACKED** (7 fixed by naming the real committed report,
1 — port66 — by correcting wording that was never a route-coverage claim).

## And it cannot silently redden again

`.github/workflows/claims-gate.yml` runs the gate on every pull request and every push to main.
It is a separate workflow because `ci.yml` path-ignores `docs/docs/**` and `**/*.md` — exactly the
files this gate judges.
