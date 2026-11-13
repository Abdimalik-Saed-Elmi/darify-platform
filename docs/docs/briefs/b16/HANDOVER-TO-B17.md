# Handover from Brief 16 to the next run

Rewritten Friday 13 November 2026, evening, after the owner's rulings of that day were carried out. The earlier version of this file (morning) is in the git history at `fab4a63`.

## Read first: the evening rulings of 13 November

After this file was written the owner ruled on what was left, and it was carried out the same evening: `docs/questions/b16/RULINGS-2026-11-13-EVENING.md`. Where that file and this one differ, that file is right. In short: sukaan-api `phase-0/boundaries` is now `6c32d15` (lease edits checked against the unit's role; the two payment-rail faults fixed; unit photographs). R9-24 is `P1-R9-24` in the Phase 1 list with its measured 9 hours. Items 1, 2, 4 and 5 of "Not done" below are closed. Open for the owner: a "change start date" action for a saved Property Management period (half a door today). The click script keeps browser sessions in `.demo/dayax-session-*.json` of the demo worktree; after an API restart delete them, or every step stops at the sign-in page.

## Read first, newest: the night rulings of 13 November and the owner protocol

`docs/owner/PROTOCOL.md` is standing: at the start of every run read `docs/owner/FROM-OWNER.md` and record it word for word in `docs/questions/`; at the end of every run overwrite and push `docs/owner/TO-OWNER.md` (one page, four sections, every decision with its measured cost or "not measured"). The newest state is always in `TO-OWNER.md`.

`docs/questions/b16/RULINGS-2026-11-13-NIGHT.md`: change start date and the process-wide catch, both landed. sukaan-api `phase-0/boundaries` is `5340557`, sukaan-web `phase-0/screens` is `980bfa1`. A usage limit can cut a run mid-way: agents resume from where they stopped with SendMessage, and their uncommitted edits stay in their worktree.

## State in one paragraph

A building is registered once and works in all three businesses, and the Dayax Apartments story now carries its own dates. It was clicked end to end in its own demo company, Dayax Holdings, whose books start 1 January 2026: 26 steps, all passing after one stale script step was rewritten. The sales are dated March and the building page reads "Real Estate Jan 2026 – Mar 2026". The manager sees his four flats, not ten. The owner's rulings are recorded word for word in `docs/questions/b16/RULINGS-2026-11-13.md`; what they left open is in `docs/questions/b16/AFTER-THE-RULINGS.md`.

## Where the code is

| Repo | Branch | Tip | State |
|---|---|---|---|
| sukaan-api | `phase-0/boundaries` | `ef04a06` | Landed. tsc 0; unit 2172 passed, 0 failed; business-day 81/81; live mongo 194/194; golden master 28/31 (the 3 declared files, line for line as before). Two independent ledger reviews and a re-check. |
| sukaan-web | `phase-0/screens` | `f012f5a` | Landed. tsc 0; next build compiled; guard flags only the protected allowlist and the re-captured baseline; clicked. |
| sukaan-api | `spike/b15-demo-seed` | see `git log` | Demo seed, the Dayax Holdings company, the click scripts (steps 1 to 27). Carries one demo-only line so the demo's local photographs load. Never lands. |
| docs | `main` | see log | Pushed. |

## The demo

- Web http://localhost:3215, API 4215, mongod 27215. The run-slot directory `/c/dev/sukaan-wt/.b13-run-slot` is held by it.
- Logins and the rebuild commands are in `docs/DEMO.md`, section "The Dayax Apartments story". Administrator of Dayax Holdings: `ahmed@dayaxholdings.test`. The first company, Hamar Homes (`ahmed@gmail.com`), is unchanged and no longer holds a Dayax building.
- Stop: `bash /c/dev/sukaan-wt/.b14-owner-demo/stop.sh`. Start again on the same data: `bash scripts/demo/dayax.sh resume` in `C:\dev\sukaan-wt\b14-hweb-api` (the command does not return by itself; the demo is up when the ports answer).
- The demo was rebuilt from nothing after the last fix and the 26 steps clicked again on the landed code (screenshots in `docs/demo/dayax/run5/`). Step 27 (New person, the pin, the manager's reach) was clicked on the previous build (`docs/briefs/b17/click-report.md`) and not re-run, so this demo holds no test person and no pin.
- No screen can remove a saved gallery photograph of a building (Remove appears only on a photograph just chosen), and no API route deletes one.

## Built in this run (the rulings)

1. March dates: the Dayax Holdings company and the story's own dates.
2. "In Property Management" is the per-unit role, in buildings with a Property Management period: the Owner Service Charge run and the hand-made owner invoice, the lease and its unit picker, the reservation, an expense or supply charged to the owner, the manager's lists, the occupancy and vacancy reports. `docs/briefs/b17/pmscope-report.md`, `pmscope-ledger-review.md`, `pmscope-ledger-recheck.md`.
3. The company's own deposits: left; GAP-1 in `docs/spec/WHAT-WAS-SOLVED.md`; confirmed on no owner statement or payable report (`docs/briefs/b17/ledger-read-report.md`).
4. The New person form (a Person only).
5. The yearly budget: not built; GAP-2 in the spec.
6. R9-25, R9-26, R9-27 built (`docs/briefs/b17/p21s7-report.md`, `p21s7-ledger-review.md`). Books-to-module code entries 12 to 11; schema entries 3 to 0. **R9-24 not built: 9 engineer-hours, over the owner's one-day line.**
7. Round 10: A10 (the sentence), C5, C1, C3 (the pin and country on the building form, one new read `GET /admin/buildings/:id/location`).
8. The title score no longer marks the company down for an identity number. Photographs load where there is no file store.
9. The statement pickers landed. The web comparison baseline re-captured (349 routes, no crashed page).

## Not done

1. **R9-24**: waits on the owner (build at about a day and a half, or leave for Phase 1).
2. **Editing an existing lease's dates** is not checked against the unit's role (re-check N1, Medium). Needs the owner's word and a ledger review.
3. **F16**, the guided onboarding of a new company: decided, not built.
4. **The missing `await` on the old WaafiPay callback** and **the supplier re-post lost update**: both older than this run, both found by the ledger review, neither fixed.
5. **Unit photographs** have the same no-file-store fault as building photographs had.
6. **The comparison baseline**: only a sample of 83 pages was checked for stability on the same stack (82 identical; admin maintenance summary is unstable). A full self-compare has not been run. Eleven routes are unfillable (no seeded record, or no id resolver for the real-estate detail pages).
7. **Features Guide v5**: the seven refusal screenshots are still the v4 images; and the guide does not yet show New person, the pin, or the manager's four flats.
8. **RUN-DECISIONS E-6** is still not amended (carried from Brief 15). **U1** (list pages for Stock In and Usage) is not built.

## Known defects, not fixed

- Raw record ids appear in double-sale refusal sentences.
- An association's account can be renamed or deactivated; money cannot leave it.
- The findings named in earlier reports of this run stand: reservations F3, F4, F5, RR1; login-deletion F4, F6, RR2; account 4300 rename fires only on some pages; Phase 2 review F4 to F9, N1, N2.
- Low findings of the scope review (F6 to F9, N2 to N5) are listed in `AFTER-THE-RULINGS.md`.

## Rules that bit this run

- Background shell jobs are killed under memory pressure: it stopped the demo rebuild and the baseline capture. Run heavy steps in the foreground, each under ten minutes. The baseline capture can be chunked: `--out <scratch> --roles <role> --keep --only <sections>`, then `--skip-existing` to sweep; write filters without a leading slash (Git Bash rewrites `/admin/...` into a Windows path). To fix it properly, start Claude Code with `CLAUDE_CODE_DISABLE_BG_SHELL_PRESSURE_REAP=1` set in the environment, not typed into the prompt.
- Builder worktrees have no node_modules: builders work by reading, and the first compile is the orchestrator's. This run's first compiles found three faults, all in tests or an option name, none in a rule.
- The test fake hands out ids like `id0001`; a handler that insists on 24 hex characters answers 404 to them. Give the fake ObjectId-shaped ids.
- The demo's file driver answers `local://`, the main code's fallback answers `fallback://`: a fix proven by unit test on one did not cover the other.
