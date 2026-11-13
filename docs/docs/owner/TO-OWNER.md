# To the owner

Friday 13 November 2026, night. Written while your two rulings of tonight (change start date; process-wide catch) are being built. Neither has landed. This page is replaced when they do.

## 1. Landed

- sukaan-api `phase-0/boundaries` `6c32d15`: lease edits checked against the unit's role; the missing await; the supplier re-post guard; unit photographs.
- sukaan-web `phase-0/screens` `f012f5a`: unchanged tonight; no web change was needed.
- Demo branch `spike/b15-demo-seed` `0a6718e` (never lands). Demo running on the landed code: http://localhost:3215. Steps 23 to 27 clicked after the restart: pass.
- Gates on `6c32d15`: tsc clean; unit 2221 passed, 0 failed; business-day 81/81; live database 194/194; golden master 28/31, the three declared files line for line as before.
- Recorded: R9-24 in the Phase 1 list with its measured 9 hours; the photograph defect as DEF-1.
- NOT landed (the run stopped at the usage limit, 13 November, late night). Both are built, compile clean and pass their tests on `spike/b19-int` (sukaan-api, local, tip `d1d4acd`); neither has passed its ledger re-check, the full gates, or been clicked:
  - Process-wide catch (`spike/b19-catch` `a2d5221`): first review found nothing High and three Medium, all answered; the re-check was running when the run stopped.
  - Change start date (`spike/b19-startdate` `de098e9`; web `spike/b19-startdate-web` `e02618b`): first review found one High and two Medium; the builder was fixing them when the run stopped. Do not land `de098e9` as it is.
- To finish: merge the start-date fix, re-check both, run unit, live database and golden master, land, update the demo, click the dialog. Reports: `docs/briefs/b17/catch-*.md`, `startdate-*.md`.

## 2. Decisions waiting

**A. Should a rent schedule made by hand be refused on a flat that is not in Property Management?**
- **Refuse it, as a lease is refused (recommended).** Or leave it.
- Cost: not measured.
- If left: staff can still bill rent by hand on a flat the company does not manage. It takes a deliberate act, and no such schedule exists in the demo.

**B. Should two server processes be stopped from re-posting one company's supplier bills at the same moment?**
- **Yes, when the live system runs more than one process (recommended).** Or leave it.
- Cost: 3 to 4 hours, estimated by reading, not measured. It adds a field to the database and needs a ledger review.
- If left: on one process nothing breaks. On several, a supplier balance can be left wrong with no alarm, rarely.

**C. Should owning a flat stop opening a management mandate by itself?**
- **Decide at Phase 1 (recommended).** Or change it now.
- Cost: not measured. It changes a recorded design decision.
- If left: Hodan's and Cali's six flats carry an open mandate and no role. Nothing reads the mandate for money today.

**E. When a start date is moved later past a flat that was already taken out, and nothing was billed on it, what happens to that flat's short history?**
- **Refuse the move and name the flat (recommended; being built as the safe default).** Or shorten or drop that history.
- Cost: not measured.
- If left: the safe default stands; a correction of that rare kind needs a developer.

**D. Should a new building's country start as the company's country, not always Somalia?**
- **Yes (recommended).** Or leave it.
- Cost: not measured; small.
- If left: a company outside Somalia picks its country by hand on each new building.

## 3. Found, not fixed

| Finding | Severity | In anyone's path today |
|---|---|---|
| A saved gallery photograph cannot be removed (DEF-1) | Medium | Yes: the first wrong upload |
| A lease made before the rule and still pending can be made active without the role check | Low | No |
| A role removal and a lease edit in the same instant can both succeed | Low | No |
| Owner invoices already raised for flats outside Property Management are still chased by the reminder | Low | No: none in the demo |
| The chart of accounts is created with the same unguarded pattern (it guards a name, not money) | Low | No |
| A supplier save and its "re-post due" mark are two separate writes | Low | No |
| Company logo and document links do not load where no file store is set up | Low | No: never on the real system |
| Guided onboarding of a new company: decided, not built | n/a | Yes, when the first company signs up |
| Comparison baseline: only 83 of 349 pages checked for stability; 11 pages unfillable | Low | No |
| Features Guide v5 does not show New person, the pin, or the manager's four flats; seven refusal pictures are old | Low | Yes: it is the client's document |
| Raw record ids appear in double-sale refusal sentences | Low | Yes, rarely |
| Left in the demo by tonight's clicks: two test persons, a pin on Dayax, a note on one lease | n/a | Only in the demo |

## 4. What only the owner can supply

- The e-mail footer phone, e-mail and postal address.
- The real plan limits: units and buildings per plan.
- A corrected logo file (the current one reads "SUKAAN PRORPERTY L.L.C").
- Which of three things caused the five-unit failure on the live site: older code, a plan set to 5 units, or the sixth building.
- Whether the live system runs one server process or several (decision B depends on it).
