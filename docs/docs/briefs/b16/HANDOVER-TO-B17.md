# Handover from Brief 16 to the next run

Written Friday 13 November 2026, about 08:15 Mogadishu time. The run stopped here to protect the 5% weekly reserve: the session hit its 5-hour limit twice and cannot see the weekly meter.

## State in one paragraph

A building is registered once and works in all three businesses. The Dayax Apartments story was clicked end to end in its own order: 26 steps, 22 pass, no API call, no stand-in owner, no double-sale hold. The demo is running with the finished story in it. Two things in the story are still wrong: the sales are dated August, not March, and the building manager sees all ten flats, not his four.

## Where the code is

| Repo | Branch | Tip | State |
|---|---|---|---|
| sukaan-api | `phase-0/boundaries` | `65a58c3` | Landed. tsc 0; unit 2025 passed, 0 failed; business-day 81/81; live mongo 194/194 (run one offer-only commit before the tip); golden master 28/31 (the 3 declared files). |
| sukaan-web | `phase-0/screens` | `4e10b07` | Landed. tsc 0; next build compiled; guard flags only the protected allowlist; clicked by the walkthrough. |
| sukaan-web | `spike/b16-p3w2` | `9479ed6` | NOT landed, never compiled. Pickers for the per-owner association statement, and a pre-filled link from the arrears row. Two files; add both to the allowlist when landing. |
| sukaan-api | `spike/b15-demo-seed` | `69c4012` | Demo seed and the Dayax click-through scripts. Never lands. |
| docs | `main` | see log | Pushed. |

## The demo

- Web http://localhost:3215, API 4215, mongod 27215. The run-slot directory `/c/dev/sukaan-wt/.b13-run-slot` is held by it.
- Admin `ahmed@gmail.com`; manager `hassan.manager@hamarhomes.test`; buyers `faarax.yuusuf@dayax.test` and likewise. The password is under "Logins" in `docs/DEMO.md`.
- Stop: `bash /c/dev/sukaan-wt/.b14-owner-demo/stop.sh` (also frees the slot).
- Rebuild from nothing: in `C:\dev\sukaan-wt\b14-hweb-api`, `bash scripts/demo/dayax.sh all` (about 40 minutes). The ten-minute slices are in `docs/briefs/b16/dayax-report-2.md`.
- Confirmed by signing in as the admin and reading the three businesses of Dayax from the API. The machine had 1.2 GB free with the demo up, so nothing heavy was run beside it.

## Not done

1. **`spike/b16-p3w2`** needs tsc, the allowlist entry, the guard, a build and a click, then landing. The demo must be stopped for that.
2. **The web comparison baseline is stale.** It was captured on 11 November, before the Brief 14 menu landed; 322 of 337 pages differ. Re-capture it on `phase-0/screens` @ `4e10b07` with a same-day seed. Until then the comparison gates nothing. One difference is unexplained: the owner-invoices generate page shows a November range and a default date. `docs/briefs/b16/harness-compare-report.md`.
3. **The manager sees all ten flats.** Not built: the diagnosis found a money question for the owner (the Owner Service Charge run bills by ownership alone). Design ready in `docs/briefs/b16/p3m-report.md`.
4. **Features Guide v5:** seven refusal screenshots could not be re-taken without writing to the demo. They are the v4 images with the old sidebar cropped off. Re-shoot on a fresh demo with `demo:click`.
5. **RUN-DECISIONS E-6** is still not amended (carried from Brief 15).
6. **U1** (list pages for Stock In and Usage): not built, no endpoint lists them.

## Waiting on the owner

All in `docs/questions/b16/`:

- `P2-1-FOUR-DECISIONS.md`: Phase 2 was built on my four recommendations.
- `ROUND-10-OPEN-BY-BLOCKER.md`, and R9-24 to R9-27.
- `P3-WALKTHROUGH-DECISIONS.md`: six decisions taken for Phase 3; what the ledger reviews left open; the March-dates question; the four Property Management scope questions.

## Known defects, not fixed

- Uploaded building and association photographs render as broken images.
- Title completeness counts "no identity number" against the company itself; one screen read 55/100 where the walkthrough recorded 70/100.
- The company's own sale deposits sit in "Owed to Sellers" ($52,000 for Dayax).
- An association's account can be renamed or deactivated; money cannot leave it.
- Raw record ids appear in double-sale refusal sentences.
- The findings named in earlier reports of this run stand: reservations F3, F4, F5, RR1; login-deletion F4, F6, RR2; account 4300 rename fires only on some pages; Phase 2 review F4 to F9, N1, N2.

## Rules that bit this run

- Background shell jobs are killed under memory pressure. Run heavy steps in the foreground, each under ten minutes. To fix it properly, start Claude Code with `CLAUDE_CODE_DISABLE_BG_SHELL_PRESSURE_REAP=1` set in the environment, not typed into the prompt.
- Builder worktrees have no node_modules: builders work by reading, and the first compile is the orchestrator's. Every builder's first real run found test-fixture faults, not rule faults.
- The test fake returns the whole row whatever `select` says, and refuses ids that are not 24 hex characters in some lookups.
