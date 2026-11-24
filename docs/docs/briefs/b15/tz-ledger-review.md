# Brief 15 A (the timezone): ledger review

**Reviewed:** sukaan-api `spike/b15-tz` @ `fffb7eb` against `ee28fae` (worktree `C:\dev\sukaan-wt\b15-tz`, read-only).
**Also read:** `tz-report.md`, `PHASE-0-answers-round-10.md`, `r10/RULINGS-GRILL.md` R8-R11, `r10/GH.md` G1-G4, `b14/g8-ledger-review.md`, CONTEXT.md, ADR-009 and ADR-010.
**Method:**
- I read the whole diff, every reader of `booksStartDate` and `getBooksStartDate`, every writer of `Company`, and the new suites.
- I checked zod 4.3.6's default-inside-`partial()` behaviour, and Node's runtime `TZ` re-pin, in throwaway scratchpad scripts.
- I ran no gates, tests, servers or databases. **The builder ran none either: tsc has not run on this commit.**

## Verdict on the claims

| Claim | Holds? |
|---|---|
| Zone validated against Intl plus UTC; Mogadishu default | Yes for both write paths and registration. But the default leaks into partial updates (F1). |
| Lock at the first JournalEntry, 409 "contact support" | Yes, and it is per Company: `JournalEntry.companyId` is required, and association rows carry it, `books.service.ts:147`. Weakened by F1 and F6. |
| BUSINESS_TZ retired | Yes. The only remnant is `golden-master/run.ts:54`, which unsets it. |
| Process pinned to UTC | Yes. `process.env.TZ` is set at runtime and Node re-reads it (verified). Vitest 3 uses forks, so the pin also holds in tests. |
| Books Start Date stored at 00:00Z; `getBooksStartDate` returns the Company's midnight | Yes. `books.service.ts:130`, `journal-rules.ts:94`. |
| One-time zone fix and re-label script | Both exist and are idempotent. The re-label reads the wrong zone for a non-Mogadishu Company (F2). |
| Golden master: only `booksStartDate` changes | Plausible, because GM pins `TZ=UTC` and leaves BUSINESS_TZ unset, so Mogadishu. **Not observed.** |

## Correct period, for a Mogadishu Company

No comparison moves:
- **The books gate.** `getBooksStartDate` returns 21:00Z the day before, the same instant as before. So these are all unchanged:
  - `assertBooksOpenFor`;
  - `booksGate` (`books.service.ts:541,700`, `levy-run.service.ts:715`);
  - the opening-entry date;
  - `event-postings`, `account-opening`, catch-up and stock.
- **Trial balance and P&L.** Their bounds are Mogadishu midnights, as before. `AccountingController.ts:244-252`.
- **PM month filters and `paymentMonth`.** `businessMonthDateRange(…, Mogadishu)` contains both a 00:00Z label and a legacy 21:00Z value. The only change is that the default year now follows the Company's clock, which is intended.
- **Handover days.** `businessDay(label, Mogadishu)` and `businessDay(21:00Z, Mogadishu)` give the same date.
- **The Books Start "future" tolerance.** It is the same as before: up to the Company's tomorrow.

## Findings

### F1. High: a platform update that omits `timezone` sets it to Africa/Mogadishu
`CompanyValidation.ts:37`, `CompanyController.ts:509,519`.
- **The cause.** Under zod 4, `companySchema.partial()` still applies `.default(DEFAULT_COMPANY_TIMEZONE)`. I verified on 4.3.6: `{name:"X"}` parses to `{name:"X", timezone:"Africa/Mogadishu"}`. `validation.data.timezone` is therefore never `undefined`.
- **Before the first posting.** For any Company not in Mogadishu, a platform-staff edit of an unrelated field silently changes its zone. That re-months every report and PM filter.
- **After the lock.** Every unrelated platform edit is refused with 409 TIMEZONE_LOCKED.
- **Why nobody sees it.** Every Company today is in Mogadishu, so it is invisible, and the lock test always sends `timezone`.
- **The fix.** Use a separate update schema without the default, or default only in `createCompany`. Add a test with a partial body against a non-Mogadishu Company.

### F2. Medium (dormant, ADR-049): the re-label uses the Company's zone, but old rows were written in BUSINESS_TZ
`books-start-relabel.ts:49,59-63`, `books.service.ts:130`.
- **How old rows were written.** The old `setBooksStartDate` and `previewStartDateChange` never passed a zone, so every old start is a BUSINESS_TZ (Mogadishu) midnight, whatever `Company.timezone` said.
- **The failure case.** For a Company with a valid zone at another offset, such as `UTC` or `Asia/Dubai`, the row is put in `unreadable` and left alone.
- **What the reader then does.** `getBooksStartDate` reads it anyway and takes its UTC date parts. That is exactly the guessing reader G4(a) forbids.
- **The money effect.** For UTC, a stored 2024-11-30T21:00Z (the books opening 1 December) becomes "opens 30 November 00:00Z". The books then open a day early. Catch-up would post records from 30 November that the Opening Balances already summed, so they would be counted twice.
- **What stops it today.** Only the GM hook fails on `unreadable`. The CLI only sets the exit code.
- **The test case does not test this.** The "ny" case in `books-start-relabel.test.ts:15` (05:00Z) is a row old code could never have written.
- **The fix:**
  - Re-label using the zone the row was written in: BUSINESS_TZ as it was set, default Mogadishu.
  - Make `getBooksStartDate` refuse a row that is not at 00:00Z rather than guess.
- **Scope.** Same offset (Mogadishu, Nairobi, Riyadh): safe.

### F3. Medium: a west-of-UTC zone is accepted, and its billing month is then written wrong
`business-timezone.ts:34,48`, `billing-month-attribution.ts:10`, `PaymentController.ts:548,869`, and the same call in `deposit-settlement` and `waafi-invoice-payment`.
- **The cause.** A date label (00:00Z) is read through the zone. In America/New_York, a 1 December period is 30 November.
- **The effect.** `paymentMonth` is stored as the previous month. This is a write, not only a display, and it happens alongside the report and PM month filters and the handover days.
- **The report's note is not enforced.** The report flags this ("before any west-of-UTC Company is onboarded"), but the API list offers every `America/*` zone and nothing refuses one.
- **The fix, before landing:**
  - Restrict the list to offsets of UTC or east, or refuse west-of-UTC zones, until the label/moment split exists.
  - Long term, read labels by their UTC parts, never through a zone.

### F4. Medium: the proof cannot tell "the Company's zone" from "hard-coded Mogadishu", and is weaker than described
`business-day.mongo.test.ts:38,206`.
- **What it does catch:**
  - The 00:30 and 02:59 cases do catch the UTC-day defect in auto-invoice.
  - They also catch a "label read as a moment" defect in the books gate: both payments would be refused.
- **Its limits:**
  - Every Company is Africa/Mogadishu, which was the old BUSINESS_TZ default. A regression to a fixed Mogadishu zone would pass. No business-day case uses a second zone.
  - The payment is not clock-captured. `paidAt` is required (`FinancialValidation.ts:254`), and the test sends it. The real clock-captured paths, `paidAt: now` in WaafiPay finalisation and deposit settlement, are not exercised.
  - The bulk run and the levy run take explicit periods, so the frozen clock does not drive them.
  - The `TZ=Africa/Mogadishu` run is re-pinned to UTC on import. It proves the pin, not that the code is independent of the process zone.
- **What to add.** A UTC+4 (or UTC) Company case at 23:30 local on the 31st, and a WaafiPay or deposit-settlement case with the clock frozen.

### F5. Low: the stored label is compared as a moment in the demo upgrade script
`scripts/upgrade-xamar-demo.ts:113,221-246`.
- `S = settings.booksStartDate` is now 00:00Z, and it is compared with `invoiceDate`, `paidAt` and `createdAt`.
- Records from 00:00 to 03:00 local on the start day drop out of the "late" counts.
- **The fix.** Use `getBooksStartDate`.

### F6. Low: the lock's check-then-write is not atomic
`company-time-zone.ts:96-103`, `CompanyProfileController.ts:165,191`, `CompanyController.ts:519`.
- A first posting that commits between `hasPostings` and the `company.update` lets the change through.
- The window is narrow and Phase 0 has no live traffic.
- **The fix.** A conditional update or a transaction re-check.

### F7. Low: one field name carries two frames across endpoints
`accounting.service.ts:115` returns the label (00:00Z). `previewSystemStart` (`:161`) and catch-up return the instant (21:00Z).
- The web must not format both the same way.
- **The fix.** Name the instant separately, for example `booksOpenAt`.

### F8. Low, process: the seed and the GM difference are not in their own commits
- **R11(a)** says the seed is regenerated and the Books Start move is "a declared golden-master difference in its own commit".
- **Here,** `demo-company.ts` changes in the same commit as product code (contrary to `seed-store.ts:15-16`), and the saved seed is patched by a hook instead of being regenerated.
- The data is unchanged by inspection, but this is unproven until GM runs.

## Mixed data (stored at 21:00Z)

- **The Books Start Date.** It is re-labelled correctly for Mogadishu-offset Companies. For other offsets, see F2.
- **The opening JournalEntry.** Its date stays at 21:00Z. That is correct: it equals the instant `getBooksStartDate` returns.
- **PM rows written at 21:00Z on UTC+3 developer machines.** These are invoice periods, lease dates and due dates.
  - Under the UTC pin, date-fns arithmetic now puts them on the previous day. Examples are `billingMonthBounds` and `startOfMonth`.
  - Zone-based readers and month ranges still read them correctly for Mogadishu.
  - The G4(a) survey of these rows is not built. The re-label covers only `booksStartDate`.
  - This is development data only (ADR-049), and it must be part of T-IMPORT/T-UPGRADE.

## Non-negotiables

None is broken:
- No Book, Fund, posting rule or amount changes.
- Nothing is deleted. The re-label rewrites a settings row, not a financial document, with an AuditLog line per row in the same transaction.

## Verdict: ACCEPTED WITH FINDINGS

The Mogadishu period logic is right. But **this must not land** until:
- F1 is fixed;
- F3 is guarded;
- the gates (tsc, the suites, the proof under both zones, and the GM with `scripts/b15-tz-hook.ts`) have actually run and match the declared one-field difference.

F2 and F4 must be closed before T-IMPORT, or before any non-Mogadishu Company is onboarded.

## Re-review (`fffb7eb..0856e05`)

**Reviewed:** the fixes `d4a6ac8`, `c4bd075` and `0856e05` (worktree read-only). I read the whole diff, every writer of `booksStartDate`, every caller of `getBooksStartDate`, the GM compare output and the gate logs in `C:\dev\sukaan-wt\.b15-tz-scripts\`. I ran nothing.

### The findings

| | Closed? |
|---|---|
| F1 | **Yes.** `companySchema.timezone` is `.optional()` with no default. `companyCreateSchema` (registration only, `CompanyController.ts:91`) carries the default. The platform update still parses `companySchema.partial()`, and `assertCompanyTimeZoneWritable` returns early on `undefined`. The live test renames a Nairobi Company before and after the lock, and its zone stays. |
| F2 | **Yes.** The re-label reads `legacyBusinessZone()` (BUSINESS_TZ as set, default Mogadishu) and never `Company.timezone`. A UTC Company's 21:00Z row becomes 1 December. `getBooksStartDate` throws on any value that is not 00:00Z. The only writers left are `setBooksStartDate`, `books-start-change` and the re-label, and all three write `planBooksStartDate` / `businessDateOf` labels. |
| F3 | **Yes, guarded.** `isWestOfUtc` probes both solstices. It is applied by the registration refine, by `assertTimeZoneOnList` on both write paths (400 `TIMEZONE_UNSUPPORTED` with the plain sentence), and by the served list. There is a live test on both paths. |
| F5 | **Yes.** `upgrade-xamar-demo.ts:114` uses `getBooksStartDate`. |

### The golden master
**Observed:** `gm\b15-tz-hook.compare.txt` shows 28/31 files identical. Each of the 3 changed files has exactly one hunk: `booksStartDate` moves from `2024-11-30T21:00:00.000Z` to `2024-12-01T00:00:00.000Z`. `journal-lines.json` is identical, so the opening entry, every line and every amount are unchanged. The log shows one row re-labelled "written in Africa/Mogadishu". The run was at `d4a6ac8`, and the two later commits touch tests only.

### The 2 re-recorded routes
**This is a correct fix, not a hidden change.**
- `maintenanceTrend`: the 7 buckets move from 21:00Z (labelled 11 to 17 March) to 00:00Z (12 to 18 March). The old buckets were a UTC+3 recording artefact.
- `sms/analytics` `timeline`: the buckets are keyed by `toISOString().slice(0,10)` from `range.from`. In UTC+3 that produced a spurious extra 11 March bucket, which is now gone.
- Every count in both routes is 0. They are display-only and hold no money.

The test edits are also correct. Opening, catch-up and reversal entries are expected at `opensAt` (21:00Z), the same instant the GM keeps. A "before the opening" probe at 23:00Z on 30 September was really 1 October local time, and it is now `opensAt - 1ms`.

### Can the refusal break an existing Company's books?
**Yes, and it fails closed.**
- **What breaks.** Any Company whose stored start was written by earlier code (21:00Z) and not re-labelled can no longer post or open its books:
  - postings (`books.service.ts:548,707`), event postings, the catch-up and the Opening Balances;
  - the Chart of Accounts read (`accounting.service.ts:211`), the PM handover (`unit-handover.ts:117`), the stock repost and the levy run.
- **What the user sees.** "Contact support", not a wrong figure.
- **Scope.** There is no production (ADR-049). The GM seed is covered by the hook. The demo database on this machine needs the re-label or a re-seed.
- **The landing condition.** The re-label must be a step of T-UPGRADE / T-IMPORT, run before this code meets any database with old starts.

### Gates (seen in the logs, not re-run)
| Gate | In the log |
|---|---|
| tsc | 0 (three empty logs) |
| architecture | 139/139 |
| `vitest-final` | 1745 passed / 0 failed / 117 skipped, and 81 + 81 business-day |
| live mongo | 141 + 4 (the 4 deal tests re-checked) |
| the proof | 5/5 under each zone |

The first `npm test` failure (the re-open reversal date) is the one fixed by `0856e05`.

### Residual findings (Low)
- **R1.** A Company that already holds a west-of-UTC zone is still read as is. `resolveCompanyTimeZone` and `b15-fix-company-timezones.ts` check the list only. This is dormant, because every Company is in Mogadishu. Flag such zones in the fix script.
- **R2.** `legacyBusinessZone` trusts the BUSINESS_TZ in force when the script runs. A misconfigured west zone, UTC-3 for example, would read 21:00Z as a valid midnight and re-label to 30 November, so the books would open a day early. Refuse a west zone there, or require `--written-in`.
- **R3.** tsc ran at `d4a6ac8`. The test-only changes in `c4bd075` and `0856e05` were not type-checked, because vitest does not type-check.
- F4, F6, F7 and F8 stay open as named in the report.

### Non-negotiables
None is broken. No Book, Fund, posting rule or amount changes, and the GM journal lines are identical. Nothing is deleted. The re-label rewrites a settings row with an AuditLog line in the same transaction.

### Re-review verdict: ACCEPTED WITH FINDINGS
The landing blockers F1 and F3 are closed, and the gates have now run and match the declared one-field GM difference. Fit to land on one condition: the Books Start Date re-label is part of T-UPGRADE / T-IMPORT, and is run on any existing database before this code meets it. R1 and R2 go before T-IMPORT, together with F2's remaining scope and F4.
