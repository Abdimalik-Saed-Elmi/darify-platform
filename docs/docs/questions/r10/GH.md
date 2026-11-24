# Round 10, items G and H: questions

**Date:** 2026-11-11. **Read:** sukaan-api `phase-0/boundaries` @ eab3ecb (worktree `b13-p21`), sukaan-web @ ab1e71a (`b13-land-web`), CONTEXT.md, ADR-001..049, RUN-DECISIONS, rounds 1-9.
**Paths:** `API:` = `C:\dev\sukaan-wt\b13-p21\`, `WEB:` = `C:\dev\sukaan-wt\b13-land-web\`.
**Settled, not re-asked:** R9-29 (by design), R9-30 (hide), ADR-049 (no production: no customer data exists yet), ADR-046 (period apportionment), C-3 (levy number takes the period's year).

---

## What is there today

### G. Dates: three rules for "which day", and two places the zone comes from

**1. A Company already has a time zone.** `Company.timezone` is a required `String` (`API:prisma/schema.prisma:25`).
- It is free text, never checked as a real zone: `min(1)` at creation (`API:src/validation/global/CompanyValidation.ts:31`) and `min(1).max(100)` when a company admin edits it (`API:src/controller/admin/setting/CompanyProfileController.ts:30`).
- An unknown name makes `Intl.DateTimeFormat` throw.
- The demo seed sets `Africa/Mogadishu` (`API:src/prisma/demo-company.ts:246`).
- The platform's settings default is `"UTC"` (`API:src/controller/global/settings/SettingsController.ts:13`).

**2. A second, process-wide zone competes with it.** `getBusinessTimezone()` reads the `BUSINESS_TZ` environment variable and defaults to `Africa/Mogadishu` (`API:src/utils/business-timezone.ts:14-19`). It ignores the Company. Its users are:
- the Books: `businessDay` and the Books Start Date refusal (`API:src/services/books/books.service.ts:122-141`), and the Books Start Date itself (`journal-rules.ts:112`);
- the accounting report day bounds and their "today" (`API:src/controller/admin/accounting/AccountingController.ts:242-257`);
- the invoice and payment month filters (`InvoiceController.ts:40,216`, `PaymentController.ts:37`);
- the PM report month and year (`API:src/validation/admin/report/ReportValidation.ts:215-243`).

The jobs and the auto-invoice read `Company.timezone` instead, and fall back to `'UTC'`, not Mogadishu (`API:src/services/jobs/auto-invoice.job.ts:35`, `rent-overdue.job.ts:44`, `rent-due-reminders.job.ts:45`, `owner-invoice-overdue.job.ts:56`, `services/financial/auto-invoice.service.ts:52`).

**3. A calendar day is stored three ways.** Every date field is a Mongo `DateTime`, so it is an instant. None is a plain calendar date.
- **(a) UTC midnight of the date.**
  - Core and assoc store dates this way: `utcDay`, `parseUtcDay` (`API:src/areas/assoc/utc-period.ts:16-40`) and `utcDayNumber` (`areas/core/ownership-period.ts:100`).
  - So does the handover: `startOfUtcDay` (`areas/core/unit-handover.ts:169,174`).
  - So do the owner-invoice months (`services/owner-invoice/owner-invoice-rules.ts:39-50`), the "YYYY-MM-DD" report ranges (`ReportValidation.ts:127,136`), and every `z.coerce.date()` of a "YYYY-MM-DD" body field.
  - These were decided by builders (RUN-DECISIONS B-2, B-9, I-3, E-6, AS-8), never by the owner.
  - **E-6 says, in so many words: "Statement and reconciliation periods are whole UTC days, not the business timezone."** That contradicts item G.
- **(b) Local midnight in the business zone** (21:00Z the day before, for Mogadishu).
  - The Books Start Date is stored this way (`journal-rules.ts:112`).
  - The accounting report bounds are read this way.
  - So are invoice periods written by a process that ran at UTC+3 (`business-timezone.ts:4-6`, and `areas/pm/unit-handover.ts:56-57`: "Invoice periods are stored at local midnight").
- **(c) Midnight in the server process's own zone.**
  - All of PM's rent and invoice arithmetic works this way through date-fns `startOfDay`, `new Date(y, m, d)` and `getFullYear`/`getMonth`. That covers `bulk-invoice-generate.service.ts` (15 sites), `rent-schedule.service.ts:42-54,360`, `utils/due-date.ts:20,33`, `utils/lease-period.ts:120-149`, `services/financial/invoice-dates.ts:36-44`, `invoice.service.ts:78,134` and `billing-period-match.ts:11`.
  - In production the process runs at UTC, so (c) is the same as (a). On a developer machine at UTC+3, (c) is the same as (b).

### The money defect, confirmed in code

Auto-invoice bills the previous month with its own default settings. The defaults are day 1 at 02:00 local (`API:prisma/schema.prisma:263-264`).

1. The job fires at 02:00 Mogadishu on 1 December, which is 23:00Z on 30 November (`auto-invoice.job.ts:36-46`).
2. The service takes Mogadishu midnight, 30 November 21:00Z (`auto-invoice.service.ts:53-57`).
3. It applies `startOfDay` again in a UTC process, which gives 30 November 00:00Z.
4. `billingPeriodContaining(nowLocal)` (`:92`) therefore picks November.
5. `autoInvoiceLastRunAt` is then stamped, so `isSameLocalMonth` stops any further run in December (`job.ts:48-51`).

The result: with any Mogadishu company and the default settings, December's rent is never auto-invoiced. The same double conversion makes `nowLocal` one day early at every hour, so:
- a lease that ended yesterday is still picked up (`:70`);
- a lease that starts today is not (`:69`).

### R9-32c, confirmed

`areas/core/unit-handover.ts:174-179`: the transfer date is UTC midnight of the day sent, and it is refused when it is later than `now`. Between 00:00 and 03:00 Mogadishu, "today" is therefore in the future.

Sales took a different line and allows one day's slack instead of a zone:
- `areas/sales/deal-rules.ts:111`;
- `double-sale.ts:897`;
- `title/title-chain.service.ts:379`.

### Inventory

186 non-test files derive dates; there are 334 `new Date()` or `Date.now()` calls. Grouped by class:

| Class | Where (file:line) | What goes wrong between 00:00 and 03:00 local, or at month and year ends |
|---|---|---|
| **Money: rent run** | `auto-invoice.service.ts:52-92`, `jobs/auto-invoice.job.ts:35-51` | The previous month is billed (above). |
| **Money: rent periods and due dates** | `bulk-invoice-generate.service.ts:172-758`, `rent-schedule.service.ts:42-54,360-378`, `utils/due-date.ts:20,33`, `utils/lease-period.ts:120-149`, `utils/calendar-period.ts` (20), `invoice-dates.ts:36-44`, `billing-period-match.ts:11` | These are correct only while the process runs at UTC. The "today" in the schedule's OVERDUE status (`rent-schedule.service.ts:53,360`) is the UTC day. |
| **Money: overdue and reminders** | `jobs/rent-overdue.job.ts:45-60`, `rent-due-reminders.job.ts:55-71`, `owner-invoice-overdue.job.ts:57-67` | The company-local day is compared against stored UTC-midnight dates. This is consistent with (a), and wrong for (b) rows. |
| **Money: lease status** | `jobs/lease-auto-expire.job.ts:16,41`, `jobs/lease-expiry.job.ts:28-77` | The server day: a lease expires 3 hours late, and notices print the UTC date. |
| **Money: levy runs** | `areas/assoc/levy-run.service.ts:348,634` via `utc-period.ts` | No clock is used: the period comes from the budget, at UTC midnight. Correct under rule (a). |
| **Money: payments and receipts** | `assoc/levy-payments.service.ts:221` (receipt year = UTC year), `owner-invoice.service.ts:446-455,846-878` (UTC year), `account-ledger.service.ts:116` (`INV-yy` = server year), `payment-receipt.service.ts:267` | From 00:00 to 03:00 on 1 January, a document is numbered in the old year. |
| **Money: Books** | `books/journal-rules.ts:112` (start stored at zone midnight), `books.service.ts:122-141,572`, `AccountingController.ts:242-257`, `financial-statements.ts:283-294` | The zone comes from `BUSINESS_TZ`, not the Company. A Company set to UTC still gets Mogadishu books. |
| **Money: statements and arrears** | `assoc/owner-statement.service.ts:119-205`, `association-statement.service.ts`, `reconciliation.service.ts`, `levy-arrears.service.ts:57` | UTC days (E-6). A payment at 01:00 local on the 1st falls in the previous month in the association statement, but in the new month in the Company Books. |
| **Money: period-adjacent defaults** | `UnitAssignmentController.ts:842,988` (Ownership start = `now`), `sales.controller.ts:78,95`, `entitlement.service.ts:126`, `owner-invoice-rules.ts:39` | A default "today" is taken as an instant, or as a UTC day. |
| **Display only** | `AdminReportController.ts:36` month default, `ReportValidation.ts:153-170`, dashboards (`admin/dashboard/DashboardController.ts:52-55`, `property-owner/PropertyOwnerController.ts:35-38`, `dashboard-financials.service.ts:46,55`), `sms-analytics.service.ts` (13), `UtilityChargeController.ts:414`, `SystemFeePaymentController.ts:1250-1256`, `jobs/maintenance-idle.job.ts:25` | The "last 7 days" and "this month" tiles are cut at the UTC midnight. |
| **Correct as an instant** | `createdAt` and `@updatedAt`, `cancelledAt`, `reversedAt`, `sentAt`, `raisedAt`, `generatedAt`, the token blacklist, the OTP expiry, `scheduled-demo-message.job.ts`, `module-access.ts:57-86` (`at`), `subHours` cut-offs | No change. The business day is read through the zone only when one is shown or grouped. |
| **Crons** | `services/jobs/scheduler.ts:19-36`: one hourly tick at UTC (`0 * * * *`), plus a temporary one every minute | Auto-invoice already matches each company's local day and hour. No other job does. |

### Tests

- The golden master pins `TZ=UTC` and `BUSINESS_TZ` unset, and freezes the clock at `2025-03-18T09:00Z` (12:00 Mogadishu). See `API:scripts/golden-master/controls.ts:35,45` and `run.ts:52-54`.
- So it never runs inside the 21:00-24:00Z window. It cannot see this defect, and a fix that keeps (a) storage leaves it byte-identical.
- Only `levy-run.b9.test.ts:171-195` tests two server zones.
- The seed-store rule forbids a scenario change in the same commit as product code (`seed-store.ts:15-16`).

### H. The small defects, causes confirmed

**R9-31 (occupancy and vacancy, 500).** The cause is `API:src/services/report/occupancy-vacancy.service.ts:89`, `building: u.building!.name`, on a Plot with no Building.
- The integration log has the stack: `.b13-int-scripts/api.log:88432-88436`, `TypeError: Cannot read properties of null (reading 'name')` at `:89:29`.
- It is the same cause as R9-33, so it is not a lock defect.

**R9-33 (meter readings, 500).** The cause is `API:src/controller/admin/financial/UtilityChargeController.ts:460`, the same pattern.
- **The class is wider than the two reports.** There are 42 `building!` assertions across 18 files. Some are on money paths:
  - `bulk-invoice-generate.service.ts:309,442-445` and `auto-invoice.service.ts:127` (a leased Plot breaks the rent run);
  - `invoice-reminder.service.ts:325` and `payment-receipt.service.ts:261` (`?.building!.name` still throws);
  - the overdue and outstanding reports.

**R9-34 (manager SMS).** `API:src/routes/manager/Manager.Routes.ts:58-106` mounts no `/sms`; the admin side does (`routes/admin/index.ts:124`). The API's catch-all answers 404 (`src/index.ts:274-277`).
- **It is the whole SMS section, not one page.** The manager menu entry (`WEB:app/sidebar/_components/SidebarRoutes.tsx:480`) leads to three pages. Each re-exports the admin page:
  - `building_manager/notifications/page.tsx`;
  - `building_manager/notifications/send-sms/page.tsx`;
  - `building_manager/notifications/sms-logs/page.tsx`.
- Those pages call four admin routes, and all four 404 for a manager:
  - `/sms/messages` (`sms-logs/page.tsx:66`);
  - `/sms/analytics` (`_components/SmsAnalyticsStrip.tsx:36`);
  - `/sms/recipients` and `/sms/bulk` (`send-sms/page.tsx:82,115`).
- `SmsMessage.buildingId` is optional, so a building scope is possible, but company-wide messages have no Building.

**R9-35 (SkyProperty).** There are 25 lines, which is more than R9-35 listed.
- **The welcome and credentials e-mails:** `services/integration/platform-email-defaults.ts:3,22,32,41,76,84,103,131,142,150,200,214,231,237`.
- **The defaults:**
  - `platform-email-template.service.ts:359,457`;
  - `resend.service.ts:30`;
  - `smtp.service.ts:68,99`;
  - the test e-mail subject (`validation/admin/setting/EmailSettingsValidation.ts:14`).
- **Not e-mail at all:** the OTP security code sent by SMS or WhatsApp (`services/otp-delivery.service.ts:172`).
- **Platform screens:** `SettingsController.ts:11,132,151` (app name, and the `skyproperty-config.json` download), a made-up "SkyProperty" agency row in the platform fee report (`SystemFeeController.ts:612`), and two 501 texts (`CompanyController.ts:67`, `routes/global/reportsRoutes.ts:7`).
- **`services/emailService.ts:217-357` is a flight-booking e-mail** ("your travel needs"). Nothing imports it; it appears only in the code-area map.
- **The predecessor's name is also in the e-mails:** "Developed by Sky Nova Technology" and "© {{year}} Sky Nova Technology" (`platform-email-defaults.ts:26,83,87,102,135,199,203,213`).
- **A trap:** `platform-email-template.service.ts:181-186` re-writes any default template row whose HTML lacks the string "Sky Nova Technology". Removing that string without changing this test would overwrite the stored default templates on every read.

**The quota sentence.** `API:src/areas/assoc/quota-rules.ts:42` reads "Quotas sum to 7000 basis points; they must sum to exactly 10000". It is wrapped as "Participation Quotas refused: …" (`association.service.ts:164`).
- The client calls it "the shares refusal". It is the Participation Quota refusal, not the Owner's Share one.
- Its siblings speak basis points too, and two of them print a raw Unit id, not the Unit number:
  - `quota-rules.ts:31,34,39,40` (raw Unit ids);
  - `levy-apportionment.ts:83`;
  - `core/ownership.service.ts:180,184`.
- The form takes percent and multiplies by 100 (`WEB:app/dashboard/admin/associations/_components/AssociationForm.tsx:33-36`). The web shows the API's sentence verbatim, as catalogue pattern 16 says.

**The frozen-price sentence.** `API:src/areas/sales/listing-rules.ts:75`: "The asking price cannot change while the listing is ${state}." The price is frozen in UNDER_OFFER and SOLD (`:40`).
- Siblings leak codes the same way: `listing-rules.ts:64` ("cannot move from ${from} to ${to}"), and the deal state in `double-sale.ts:413,499,645`.

---

## Questions

### G. The time zone

**R10-G1. What is the rule, word for word?**
- **Evidence:** RUN-DECISIONS B-2, B-9, I-3 and E-6 are builders' "UTC day" rules. Item G says the Company's zone decides the day. Today three frames are in use (see "What is there today", point 3).
- **Options:**
  - (a) The proposed text: *"A Company's business day is the calendar date on the wall clock in the Company's time zone. Every 'today', every default date, every period boundary, every document-number year and every scheduled run is decided in that zone. Neither the server's zone nor UTC ever decides a day. A moment in time (a payment captured from the clock, a posting, a cancellation) stays a moment; when it must fall on a day, it falls on the business day it happened on in the Company's zone."*
  - (b) The same rule, but scoped to money paths only, with display left as it is.
- **Default proposed:** (a), with E-6 amended: statement and reconciliation periods are business days, with moments placed by the Company's zone. B-2, B-9 and I-3 stand as the storage form (see G3).
- **If wrong:** (b) leaves dashboards and reports a day apart from the Books three hours a day, and the architecture guard (G7) cannot tell display code from money code.
- *Blocks G.*

**R10-G2. Where does the Company's zone come from, and who may change it?**
- **Evidence:** `Company.timezone` exists, as unchecked free text (schema `:25`, `CompanyValidation.ts:31`, `CompanyProfileController.ts:30`). `BUSINESS_TZ` competes with it (`business-timezone.ts:16-19`). The fallbacks differ: `'UTC'` in the jobs, Mogadishu in the Books.
- **Options:**
  - (a) `Company.timezone` is the only source and `BUSINESS_TZ` is retired. It must be a valid IANA name. Somalia fills `Africa/Mogadishu` on registration (item C's country list). A missing or invalid value reads as `Africa/Mogadishu` and is reported. It is locked once the Company's Books have a posting, as the Books Start Date already is.
  - (b) As (a), but it stays editable at any time, with an audit line.
  - (c) Keep the process-wide zone, so one zone serves every Company.
- **Default proposed:** (a).
- **If wrong:** a zone changed after postings moves every moment's business day, and so which month holds a payment: closed months silently change. Cheap to lock now, expensive once there is data.
- *Blocks G.*

**R10-G3. How is a calendar day stored: a date, or a moment?**
- **Evidence:** There are frames (a), (b) and (c) above. Core and assoc store UTC midnight of the date (B-9). The Books Start Date is stored at Mogadishu midnight (`journal-rules.ts:112`). PM uses the server's midnight.
- **Options:**
  - (a) Every calendar-day field (lease start and end, period start and end, due date, effective dates, transfer date, Books Start Date, levy period) is stored as UTC midnight of the business date. That is a date label, not a moment. Only "today" and moments go through the zone.
  - (b) Store local-midnight moments everywhere.
  - (c) Change to plain "YYYY-MM-DD" fields (a schema change on every model).
- **Default proposed:** (a). It is what core and assoc already do and what PM writes in production, so the golden master stays byte-identical. Only the Books Start Date moves, from 21:00Z the day before to 00:00Z on the day.
- **If wrong:** (b) re-dates every PM row; (c) costs weeks. Both are cheaper now than after T-IMPORT (ADR-049).
- *Blocks G.*

**R10-G4. What happens to dates already written in another frame?**
- **Evidence:** ADR-049 says there is no production. Rows in frame (b) exist only in local databases: dev machines at UTC+3, and the Books Start Date in the seed. The owner's rule: past records are never silently re-dated. `unit-handover.ts:44-57` already reads invoice periods tolerantly through `businessDay`.
- **Options:**
  - (a) No reader guesses. A one-off survey and migration rewrites frame-(b) dates to frame (a), with a recorded line per row. It is dormant until T-IMPORT or T-UPGRADE, and the seed is simply regenerated now.
  - (b) Readers accept both frames for ever.
  - (c) Re-read silently.
- **Default proposed:** (a).
- **If wrong:** (b) keeps two conventions alive in every comparison; (c) is the silent re-dating the owner forbids.
- *Does not block* (no data exists).

**R10-G5. Do the scheduled jobs run per Company, in its zone?**
- **Evidence:** There is one hourly tick at UTC (`scheduler.ts:19`). Auto-invoice already matches each Company's local day and hour (`auto-invoice.job.ts:36-46`). Lease auto-expiry, lease-expiry notices and maintenance-idle use the server's day (`lease-auto-expire.job.ts:16`, `lease-expiry.job.ts:28`, `maintenance-idle.job.ts:25`).
- **Options:**
  - (a) The single hourly tick stays. Every daily job checks, per Company, whether its local hour has come: 01:00 local by default, with auto-invoice keeping its own setting. Each job runs once per local day, keyed by the business day.
  - (b) Jobs stay on the server day, and only the money jobs move.
- **Default proposed:** (a).
- **If wrong:** under (b), a lease expires three hours late and notices print the wrong date. Moving later means a second scheduler model.
- *Does not block.*

**R10-G6. Which day decides a document number's year, and does the one-day slack in sales go?**
- **Evidence:**
  - `INV-yy` comes from the server year (`account-ledger.service.ts:116`).
  - The levy receipt year and the owner-invoice year are UTC years (`levy-payments.service.ts:221`, `owner-invoice.service.ts:455,878`).
  - C-3 keeps the levy number on its period's year, and that is not re-asked.
  - Sales accepts up to a day in the future (`deal-rules.ts:111`, `double-sale.ts:897`, `title-chain.service.ts:379`).
  - The handover accepts none (`unit-handover.ts:178`).
- **Options:**
  - (a) A document's year is the business year of its own date, issued or paid. Every "not in the future" check compares business days exactly: today is allowed, tomorrow is refused, and the slack is removed.
  - (b) Keep the slack, and fix only the handover.
- **Default proposed:** (a).
- **If wrong:** under (b), "tomorrow" stays accepted for sales evidence everywhere east of UTC.
- *Does not block.*

**R10-G7. How is the change pinned?**
- **Evidence:**
  - The golden master's frozen clock (09:00Z) never enters the 21:00-24:00Z window (`controls.ts:35`).
  - A scenario change may not share a commit with product code (`seed-store.ts:15-16`).
  - Only one test runs under two zones (`levy-run.b9.test.ts:171`).
- **Options:**
  - (a) The golden master stays byte-identical under rule G3(a), and that is the proof that nothing moved by day. A new boundary suite then runs the same calls at `…-30T23:30Z` (02:30 Mogadishu on the 1st) and at 31 December 22:00Z, under `TZ=UTC` and under `TZ=Africa/Mogadishu`. It asserts the month, due date, auto-invoice period, handover acceptance and number year. An architecture test forbids `startOfDay`, `new Date(y, m, d)`, `getFullYear`/`getMonth`/`getDate`, `getUTC*` and `toISOString().slice(0, 10)` outside the one business-day module.
  - (b) Add a second frozen time to the golden-master scenario, as its own commit before the fix.
- **Default proposed:** (a), plus (b) if the ledger review asks for it.
- **If wrong:** without the guard, the next builder adds call 335 in server time.
- *Blocks G's landing.*

**R10-G8. Does fixing auto-invoice need its own decision?**
- **Evidence:** "The money defect, confirmed in code", above. With the default settings, December is never auto-invoiced, and in a UTC process `nowLocal` is always the day before.
- **Options:**
  - (a) Treat it as a defect inside G. It goes to the ledger review as a behaviour change that bills the right month, with a pinned test. An entry is added to `EXISTING-DEFECTS.md`.
  - (b) Keep it as a separate item.
- **Default proposed:** (a).
- **If wrong:** nothing is lost; it is the same code.
- *Does not block.*

### H. The small defects

**R10-H1. Units with no Building: fix two reports, or every `building!`?**
- **Evidence:** There are 42 `building!` assertions in 18 files (see "What is there today", H). Several sit on the rent run and on receipts, and a leased Plot breaks them. ADR-028 makes a Building optional. R9-33 offered options (a) tolerate and (b) exclude.
- **Options:**
  - (a) One helper names a Unit's place: the Building's name, otherwise the Property's name, otherwise "—". Every `building!` is replaced. Building-less Units sort last, and are kept in every report and run.
  - (b) Only the two reports, with Plots excluded.
- **Default proposed:** (a).
- **If wrong:** under (b), the first leased Plot fails the rent run with a 500.
- *Does not block.*

**R10-H2. What does a building manager get under SMS?**
- **Evidence:** The whole section 404s: four routes over three pages (see H). `SmsMessage.buildingId` is optional.
- **Options:**
  - (a) Mount logs, analytics and recipients under the manager API, scoped to the manager's Buildings. Company-wide messages (no Building) are not shown. Sending is allowed only to recipients in those Buildings.
  - (b) As (a), read-only, with "Send SMS" hidden from `managerRoutes`.
  - (c) Remove the SMS entry from the manager menu.
- **Default proposed:** (b).
- **If wrong:** (a) is (b) plus one route; (c) would need the screens rebuilt to come back.
- *Does not block.*

**R10-H3. How far does the rename go?**
- **Evidence:** 25 lines (see H); the Sky Nova lines; the upgrade test at `platform-email-template.service.ts:186`; the unused flight-booking `emailService.ts`; the OTP text.
- **Options:**
  - (a) Every user-visible "SkyProperty" becomes "Sukaan", the OTP text included. The made-up agency row goes from the fee report. The unused `emailService.ts` is deleted. Internal identifiers stay: the `platformName` variable and the `skyproperty-logo` content id.
  - (b) E-mail text only.
- **Default proposed:** (a).
- **Also asked: does the "Developed by Sky Nova Technology" credit and its copyright line stay?**
  - Default proposed: replace both with "© {{year}} Sukaan".
  - Either way, the line-186 test is changed in the same edit, to a version marker, so stored templates are not rewritten on every read.
- **If wrong:** a customer's welcome e-mail names the predecessor's developer.
- *Does not block.*

**R10-H4. The new sentences: what do they say, and are they changed in the API or the web?**
- **Evidence:** `quota-rules.ts:31-42`, `levy-apportionment.ts:83`, `ownership.service.ts:180,184`, `listing-rules.ts:64,75`, `double-sale.ts:413,499,645`. The web shows the API's words verbatim (pattern 16), and the Features Guide quotes them (`content.md:368,508`).
- **Proposed wording.** Percent is shown with up to two decimals, and a Unit is named by its number.
  - "The quotas add up to 70%. They must add up to exactly 100%."
  - "Unit A-101's quota must be more than 0% and no more than 100%."
  - "Unit A-101 has two quotas. Give it one."
  - "Each buyer's share must be more than 0% and no more than 100%."
  - "The buyers' shares add up to 90%. They must add up to exactly 100%."
  - "The asking price cannot change while an offer is being considered. Withdraw the listing, or let the offer close, first." For SOLD: "The asking price cannot change once the unit is sold."
  - Listing moves and deal states use the same plain labels: Draft, Listed, Under offer, Withdrawn, Sold.
- **Options:**
  - (a) Change them in the API, the one source. The codes (`PRICE_FROZEN`, `SHARES_DO_NOT_SUM`) stay for machines. These are Phase 0-new routes, outside ADR-018's freeze.
  - (b) A web map keyed on the code.
- **Default proposed:** (a). The Features Guide quotes and the API tests are updated in the same landing.
- **If wrong:** (b) splits the wording into two places and breaks the catalogue's "the API's own words" rule.
- *Does not block.*

**R10-H5. The pages these fixes change.**
- **Evidence:** R9-31, R9-33 and R9-34 are "pinned by the harness" in their error state. The page comparison and the diff guard run at every landing (brief, items).
- **Options:**
  - (a) Each fix lands with a declared expected difference: the error card becomes the report. The pinned error captures are retired in the same landing.
  - (b) Re-capture the baseline first.
- **Default proposed:** (a).
- **If wrong:** the guard reports the fixes as regressions.
- *Does not block.*
