# Brief 14 G8: ledger review

**Reviewed:** sukaan-api `spike/b14-g8` @ `c04701d` against `eab3ecb` (worktree `C:\dev\sukaan-wt\b14-g8`, read-only). Also read: `g8-report.md`, `docs/questions/r10/GH.md` (G1-G3, G8, R9-32c), CONTEXT.md, ADR-009, ADR-010, ADR-049.
**Method:** I read the diff, every caller of the changed helpers, the period, due-date and dedupe code downstream, and all three new suites. I recomputed the boundary instants in a standalone Node 22 script that copies `businessDateOf` (scratchpad only). I ran no tests, no servers and no databases.

## Verdict on the two claims

1. **The auto-invoice service: correct.** `nowLocal = businessDateOf(now, resolveCompanyTimeZone(...))` (`src/services/financial/auto-invoice.service.ts:51,58`) is the Company's wall-clock date as a UTC-midnight label. In a UTC process it gives the right month and due date at every boundary I checked (table below).
2. **The handover check: correct.** `src/areas/core/unit-handover.ts:198-200` compares against the Company's business day. It is exact at the edges: today is accepted, tomorrow is refused, and the flip happens at 00:00:00 local.

No non-negotiable is touched. Nothing is deleted or edited. No stored row is re-read in a new way. No Book, Fund or posting rule changes.

## Boundary table (Mogadishu Company, UTC process, CALENDAR, due day 5)

| Instant (Z) | Local | Business date | Period billed | Due |
|---|---|---|---|---|
| 2025-11-30 20:59:59 | 30 Nov 23:59:59 | 30 Nov | Nov 1-30 | 5 Nov |
| 2025-11-30 23:00 (default run) | 1 Dec 02:00 | 1 Dec | Dec 1-31 | 5 Dec |
| 2025-12-31 20:30 | 31 Dec 23:30 | 31 Dec | Dec 1-31 | 5 Dec |
| 2025-12-31 21:00 | 1 Jan 00:00 | 1 Jan 2026 | Jan 1-31 2026 | 5 Jan 2026 |
| 2026-01-31 23:00 | 1 Feb 02:00 | 1 Feb | Feb 1-28 | 5 Feb |
| 2026-02-28 23:00 | 1 Mar 02:00 | 1 Mar | Mar 1-31 | 5 Mar |
| 2026-04-30 23:00 | 1 May 02:00 | 1 May | May 1-31 | 5 May |
| 2028-02-28 21:00 | 29 Feb 00:00 | 29 Feb 2028 | Feb 1-29 | 5 Feb |
| 2028-02-29 23:00 | 1 Mar 02:00 | 1 Mar 2028 | Mar 1-31 | 5 Mar |

A UTC Company at the same instants stays on the UTC date, which is correct. The due day is clamped to 1-28 (`src/utils/due-date.ts:13-17`), so no month length can produce an invalid due date.

## Findings

### F1. Medium: the cutover skips one period wherever the old job has run
`src/services/jobs/auto-invoice.job.ts:49-54,61-64`.
- **Old behaviour.** The old code ran on the 1st of month M, billed M-1, and stamped M.
- **After deploy.** The first new run comes on the 1st of M+1 and bills M+1. Period M is never auto-billed. This applies to every CALENDAR lease, and to every LEASE_MONTHS lease whose period starts on the 1st. Nothing records the gap.
- **No double billing.** The two runs bill different periods, and the period dedupe still matches stored rows (`auto-invoice.service.ts:101-109`; periods are still written in the process's own zone, frame (c), as before).
- **No stored invoice is re-read in a new way.** The stamp itself is safe: it is an instant, read through `isSameLocalMonth` in the same resolved zone.
- **Why it is not urgent.** Under ADR-049 no data exists, so nothing needs fixing now.
- **What must be written down.** The `EXISTING-DEFECTS.md` R10-G8 entry, and the T-IMPORT/T-UPGRADE runbook, must say: "after deploy, one manual Run now in the deploy month". The forced run skips the gates, and the dedupe stops a duplicate.

### F2. Low: the report and GH.md describe the defect wrongly
`g8-report.md` section 1, and GH.md "the money defect", step 5.
- **The claim.** December was never invoiced.
- **The fact.** The old code billed every month one month late. On 1 January at 02:00 local, `nowLocal` was 31 December, so December was billed then.
- **The real money effect.** Each invoice was created after its own due date (the 5th of the month just ended), so `computeInvoiceStatus` made it OVERDUE at birth (`src/services/financial/account-ledger.service.ts:140`).
- **The manual endpoint changes too.** Its output shifts as intended: on the 1st it used to bill the month just ended, and now it bills the current month (`src/controller/admin/financial/InvoiceController.ts:1215`).
- **What to do.** Record the corrected description in `EXISTING-DEFECTS.md`.

### F3. Low: the Mogadishu fallback quietly changes money behaviour for an invalid zone
`src/utils/business-timezone.ts:38-45`, `auto-invoice.job.ts:37,65-69`, `unit-handover.ts:198-199`.
- **Before.** An invalid `Company.timezone` made `getZonedParts` throw. The job then logged an error every hour and billed nothing: a loud failure.
- **After.** The Company is billed on Mogadishu's calendar. The only signal is a `console.warn` on every call, and it never reaches `JobRunSummary.errors`.
- **The month and due date are still self-consistent.** They are Mogadishu's.
- **The handover is the unsafe case.** For a Company west of Mogadishu, the check accepts a transfer dated the Company's tomorrow during the hours Mogadishu is already ahead (at UTC-5, 8 hours a day). The buyer is then credited at once through `isActive` (`src/services/owner-ledger.service.ts:152-161`). East of Mogadishu it refuses today's date, which is the safe direction.
- **The zone is not validated anywhere.** A company admin can type any 1-100 characters (`CompanyProfileController.ts:30`).
- **Acceptable for Phase 0 only.** Every Company today is Somali, and R10-G2 is still a proposed default, not an owner answer, so this is provisional.
- **Recommendations:**
  - Put the fallback in `JobRunSummary.errors`.
  - For the handover, refuse when the zone is invalid. A "not in the future" check should refuse rather than guess.
  - Land R10-G2's validation before any non-Somali Company is onboarded.

### F4. Low: the lease filter compares a date label with dates stored in the process's zone
`auto-invoice.service.ts:70-71`.
- **In a UTC process,** which is production, the two coincide.
- **In a process east of UTC** (a developer machine at UTC+3), rows are stored in frame (b)/(c). A lease ending today is stored at 21:00Z the day before, so it is now excluded on its last day. The old code handled this case correctly in that process.
- **The report overstates.** It says "at or east of UTC the month is the Company's". That holds for `billingPeriodContaining`, not for this raw comparison.
- **Scope.** Development only. It belongs to the G-wide work (R10-G3/G4).
- **The tests cannot see it.** `auto-invoice.business-day.test.ts:141-149` pins the value in the `where` clause, not which leases are included.

### F5. Low, existing before G8 (not introduced): the stamp design cannot promise "never skip a month"
- **The gate has no catch-up.** It requires the exact local day and hour (`auto-invoice.job.ts:46`).
- **Ways a month is lost:**
  - a missed hourly tick (restart or outage);
  - a DST zone whose 02:00 does not exist on the 1st;
  - a throw part-way through the loop, such as `lease.unit.building!.id` on a leased Plot (`auto-invoice.service.ts:128`, R10-H1).
- **The result.** The leases after the failure stay unbilled for that month, with no stamp and no retry.
- **"Never twice" does hold:**
  - there is one tick per hour (`src/services/jobs/scheduler.ts:19-21`);
  - the stamp is written only after success;
  - the dedupe works per period.
- **Where it belongs.** R10-G5 and R10-H1.

### F6. Medium: edits the tests would miss
1. **The port wiring.** Removing `companyTimeZone: readCompanyTimeZone` from `src/routes/admin/unit/UnitHandover.Routes.ts:30` fails nothing. The Mogadishu fallback is also the mongo test Company's zone, and the FUTURE case (`unit-handover.mongo.test.ts:314`) uses a date months ahead. Add a live case with a non-Mogadishu Company at a boundary instant.
2. **The reader.** If `readCompanyTimeZone` (`src/areas/platform/company-time-zone.ts:10-13`) read the wrong field or dropped `isDeleted`, nothing would fail. It has no test.
3. **The job's zone.** Reverting `auto-invoice.job.ts:37` to `c.timezone || 'UTC'` fails nothing, because no job test uses an invalid zone. Under that revert the job throws while the service would have billed.
4. **The due date.** Only the January case checks it, and only `>= 1 Jan` (`auto-invoice.business-day.test.ts:124`). A run that ignored `invoiceDueDay`, or used the period end, would pass. Pin 5 January exactly, plus a due-day-1 case.
5. **Month lengths.** No 30-day month, no 29 February and no LEASE_MONTHS anchor other than the 1st (`lease()` starts 1 January, test `:67`). The code is right at these points (table above), but nothing pins it.
6. **The process zone.** Building `businessDateOf` with `new Date(y, m-1, d)` instead of `Date.UTC` passes every suite under `TZ=UTC`. It fails only under `TZ=Africa/Mogadishu`. `npm test` is a plain `vitest run` (`package.json:8`) with no zone pinned, so the dual-zone run was a one-off in the builder's script, not a standing gate. Make a second-zone run of these three suites a standing gate (R10-G7(a)).
7. **Job and service together.** No test runs both. The job suite mocks the service (`auto-invoice.job.business-day.test.ts:17-26`), so "the stamp and the month billed agree" is shown only by two separate suites.

### F7. Info: landing condition
The live mongo suites are incomplete at `c04701d` (report section 4). Re-run them once before landing.

### F8. Info, existing before G8: LEASE_MONTHS anchors drift at the end of the month
`src/utils/lease-period.ts:173-188` steps `addMonths` from the previous period start, so a lease starting on the 31st drifts: 31 Jan, then 28 Feb, then 28 Mar. G8 does not touch this. Noted only because the brief asked about 29-, 30- and 31-day months. It belongs to PM.

### Handover edges (no finding)
- **The boundaries are exact.** `transferDate` (floored to the UTC day, `unit-handover.ts:186,191`) is compared with `>` against the label. Equal is accepted, the next day is refused, and the day flips at 21:00:00Z for Mogadishu.
- **The zone cannot be sent by a client.** The controller does not pass `timeZone` from the request body (`UnitHandoverController.ts:42-50`).
- **One existing edge.** A client that sends a local-midnight instant (21:00Z the day before) is floored one day early, the safe direction (`UnitHandoverValidation.ts:11`).
- **A new effect of the fix.** A buyer's Ownership can now start up to 3 hours after the moment it is recorded. Every owner lookup I sampled reads `isActive`, not `startDate <= now`, so the buyer is credited from the moment of recording.

## Verdict

**ACCEPTED WITH FINDINGS.** Both fixes are correct. Before landing:
- Re-run the live mongo suites (F7).
- Close F6 items 1, 3, 4 and 6.
- Write F1's cutover note and F2's corrected description into `EXISTING-DEFECTS.md`.

F3 stays provisional until R10-G2 is answered.
