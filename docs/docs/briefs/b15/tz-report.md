# Brief 15 section A: the timezone (report)

> **The "430 routes compared" figure below is NOT A CLAIM under the owner's ruling J (26 November
> 2026): no report backing it exists in git.** Left in place as the record of what that brief
> measured at the time, and flagged rather than edited because the measurement was somebody else's.
> It must be re-measured before it is cited.

**Branch:** sukaan-api `spike/b15-tz`, cut from `ee28fae`. **Tip `0856e05`** (six commits), pushed.
**Worktree:** `C:\dev\sukaan-wt\b15-tz`. **Scripts and logs:** `C:\dev\sukaan-wt\.b15-tz-scripts\` (`run-gates.sh`, plus `gates\` and `gm\`).
**Ledger review:** `tz-ledger-review.md`, ACCEPTED WITH FINDINGS at `fffb7eb`. F1 and F3 were blocking and are fixed (`d4a6ac8`). F2 is fixed. F5 is fixed. F4, F6, F7 and F8 are named below. **A re-review of `d4a6ac8..0856e05` is needed before landing.**

Shape copied: Brief 14 G8's kernel helper `src/utils/business-timezone.ts`, its platform reader `src/areas/platform/company-time-zone.ts`, and its port wiring at the composition root.

## Gates

Ports 27251 and 4251, dbpath `.mongo-b15-tz`. Slot holds were short: 2, 10, 8, 1, 1 and 3 minutes. Every port is closed and the slot is released.

| Gate | Result |
|---|---|
| tsc (src, phase0 scripts, golden-master) | 0 errors at `d4a6ac8`; the later commits change tests only |
| architecture | 139/139 |
| `npm test` @ `0856e05` | **1745 passed, 0 failed, 117 skipped** (166 files, 16 skipped) |
| `test:business-day` | 81/81 under TZ=UTC and 81/81 under TZ=Africa/Mogadishu (7 suites) |
| the proof (`business-day.mongo.test.ts`) @ `d4a6ac8` | 5/5 under TZ=UTC and 5/5 under TZ=Africa/Mogadishu |
| live mongo suites @ `d4a6ac8` | 17 files: 141 passed, 4 failed, all 4 in `deal.service.mongo.test.ts` |
| `deal.service.mongo.test.ts` @ `0856e05` | 4/4 after its fixture fix (re-run on its own) |
| golden master, hook `scripts/b15-tz-hook.ts` | **28/31 identical; 3 differ by exactly the declared line** (run twice, at `0de80f5` and `d4a6ac8`) |

The 4 deal-suite failures came from the suite's own fixture: it seeded a Books Start Date at 09:00Z, which the F2 reader now refuses. The live total at `0856e05` is therefore 145/145, made of 141 from the full run plus the 4 re-run.

## Declared golden-master change

There are 3 files: `04-trial-balance/books-health-check.json`, `trial-balance-2025-02-28.json` and `trial-balance-2025-03-31.json`. Each has one line: `"booksStartDate": "2024-11-30T21:00:00.000Z"` becomes `"2024-12-01T00:00:00.000Z"`. That is the stored Books Start Date moving from Mogadishu's midnight to its date label (R10-G3(a), R11(a)). Nothing else moves.
- The opening entry stays at 21:00Z, which is the moment `getBooksStartDate` returns.
- The GM log shows "1 Companies checked: 1 already on the list, 0 fixed" and "re-labelled … 2024-11-30T21:00:00.000Z -> 2024-12-01T00:00:00.000Z (written in Africa/Mogadishu)".

**From this landing on, every golden-master run must use `GM_BEFORE_EXERCISE=scripts/b15-tz-hook.ts`.** The saved seed's start is in the old form, and `getBooksStartDate` now refuses it rather than guess (F2). The old hook name would make the books refuse to open.

## The PM route characterisation: one declared fixture change

`GET /dashboard` (`maintenanceTrend`) and `GET /sms/analytics` (`timeline`) were re-recorded. No other key changed: 430 routes compared, 2 differ.
- **Why they changed.** They had been recorded in a UTC+3 process, so the day buckets were local midnights stored as 21:00Z and labelled a day early. With the process pinned to UTC they are what production gives: the 7 days ending on the frozen 18 March.
- The test comment says so.
- The new admin route `/settings/company-profile/timezones` is in the characterisation's NOT_PM list, beside the other routes that changed on purpose.

## What was built

- **One source, a real list.** A zone must be in `Intl.supportedValuesOf("timeZone")` plus `UTC`, in exact case.
  - Aliases, abbreviations (EAT), offsets and other cases are refused.
  - Registration defaults to Africa/Mogadishu (`companyCreateSchema`).
  - The API serves the list: `GET /company/timezones` and `GET /admin/settings/company-profile/timezones`. The response includes the default and `countryDefaults` (Somalia gives Africa/Mogadishu).
- **Not west of UTC (F3).** Zones behind UTC are refused with 400 `TIMEZONE_UNSUPPORTED` and left out of the served list. The sentence is: "… is behind UTC. Time zones west of UTC are not supported yet: this version would record their dates a day early. Choose a zone at or east of UTC, for example Africa/Mogadishu."
- **The lock (R10-R9(a)).** Both write paths refuse a change after the Company's first JournalEntry in any book, with 409 `TIMEZONE_LOCKED`. The sentence is: "The time zone cannot be changed: this Company's books already have postings, and every posted date was decided in this zone. Contact support if it is wrong."
  - The write paths are platform staff's `makeUpdateCompany` and the company admin's `makeUpdateCompanyProfile`. The check is in the service layer (`assertCompanyTimeZoneWritable`).
  - Re-sending the same zone still saves. A body that leaves the zone out leaves it alone (F1).
  - The postings reader is books' `companyHasJournalEntries`, passed in as a port (`src/routes/company-time-zone.ports.ts`).
  - G8's handover refusal now says "Contact support".
- **BUSINESS_TZ retired.** No helper has a default zone. These all read the Company's zone through `companyTimeZone(db, companyId)`:
  - Books;
  - the accounting report bounds and "today";
  - the PM invoice and payment month filters and their default year;
  - ReportValidation and every report controller;
  - billing-month attribution and the report services;
  - utility profit and the bulk utility bills;
  - the three jobs' `'UTC'` fallbacks and AutomationSettingsController.
  - The utility portal reads its parent Company's zone. The platform-wide report uses the default zone, which is stated in the code.
- **Business date = UTC midnight of the Company's date.**
  - The process zone is pinned to UTC (`src/utils/process-zone.ts`), so PM's date-fns arithmetic writes 00:00Z labels on any machine.
  - The Books Start Date is stored as its label. `getBooksStartDate` returns the Company's midnight on that day, so no "before the Books Start Date" comparison moves for a Mogadishu Company.
  - A stored start that is not a UTC midnight is refused (F2).
- **One-time scripts.**
  - `scripts/b15-fix-company-timezones.ts` sets every missing or invalid zone to Africa/Mogadishu. It writes one AuditLog line per Company in the same transaction, is idempotent, has `--dry-run`, and includes soft-deleted Companies.
  - `scripts/b15-relabel-books-start.ts` re-labels old starts. It reads the zone they were written in (the retired BUSINESS_TZ, default Mogadishu), records one AuditLog line per row, is idempotent, and leaves alone a row it cannot read. Dormant for real data until T-IMPORT or T-UPGRADE.
- **The proof** (`src/services/financial/business-day.mongo.test.ts`, live mongod). At 00:30, 02:59 and 12:00 Mogadishu on 1 December 2025, these must land on the Company's day:
  - the bulk run: period 1-31 December, due 5 December;
  - auto-invoice: December (it was November at 00:30 and 02:59 under the old UTC day), due 5 December;
  - a levy run: period 1 December, due 5 December, `LVY-2025-00001`, posted on 1 December;
  - a payment: day 1 December and `paymentMonth` 2025-12. It posts on the Books Start Date even though the UTC day is still 30 November.
  - A payment at 23:59 local on 30 November is refused as before the Books Start Date.
  - Two more cases: the lock on both write paths, and an F1 partial update before and after the lock.

## The ledger review's findings

| | Status |
|---|---|
| F1 High: the partial update applied the Mogadishu default | **Fixed** (`d4a6ac8`): no default on the shared schema; registration has `companyCreateSchema`. Tested in the schema unit test and the live partial update |
| F3 Medium: west-of-UTC zones accepted, `paymentMonth` then wrong | **Guarded** (`d4a6ac8`): refused on registration and both write paths, and left out of the served list. Unit and live tests. The real fix (read labels by their UTC parts) remains G3/G4 work |
| F2 Medium: the re-label read the Company's zone | **Fixed** (`d4a6ac8`): the re-label reads the zone rows were written in, and `getBooksStartDate` refuses a non-label row. Tests: a UTC Company's 21:00Z row becomes 1 December, a BUSINESS_TZ=Asia/Dubai case, and the reader refusal |
| F4 Medium: the proof is Mogadishu-only, `paidAt` is sent rather than clock-captured, the explicit-period runs are not clock-driven, and the Mogadishu run is re-pinned | **Named, open.** Before T-IMPORT or any non-Mogadishu Company: add a UTC+4 (or UTC) Company at 23:30 local on the 31st, and a WaafiPay-finalise or deposit-settlement case with the clock frozen |
| F5 Low: the demo upgrade script compared the stored label as a moment | **Fixed** (`d4a6ac8`): it uses `getBooksStartDate` |
| F6 Low: the lock's check-then-write is not atomic | **Named, open.** A posting that commits between `hasPostings` and `company.update` lets one change through. There is no live traffic in Phase 0. The fix needs a per-Company guard document written by both the first posting and the zone change (a conditional update cannot see a JournalEntry insert) |
| F7 Low: `booksStartDate` holds the label in the settings and report metadata but the instant in `previewSystemStart` and the catch-up | **Named, open.** The web must not format them alike. Name the instant separately (for example `booksOpenAt`) when the screens are next touched |
| F8 Low, process: the seed and the GM difference are not in their own commits | **Named.** `demo-company.ts` changes by one call signature in `fffb7eb` (its data is unchanged: the GM's 28 identical files and the leak check bear that out). The saved seed is patched by the recorded re-label hook rather than regenerated |

## Decisions and notes for the orchestrator

- **E-6 is overridden** (RUN-DECISIONS E-6, "periods are whole UTC days"). The owner's round 10 ruling replaces it. The orchestrator amends the doc.
- **The demo database on this machine** has its Books Start Date at 21:00Z. Once A lands, its books refuse to open (F2) until it is either re-seeded, as planned, or re-labelled with `npx ts-node -r tsconfig-paths/register scripts/b15-relabel-books-start.ts`.
- **A side effect on development machines** of the process pin: server-formatted clock times are UTC, as they always were in production.
- **Not done (G-wide):**
  - G5: the jobs on the Company's local day.
  - G6: the document-number year and the removal of the sales one-day slack.
  - G7: the architecture guard on `startOfDay` and `new Date(y, m, d)`.
  - The schedule and invoice OVERDUE "today".
  - The G4(a) survey of PM rows written at 21:00Z on UTC+3 machines (development data only, ADR-049).
