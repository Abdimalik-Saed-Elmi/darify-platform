# Existing defects found while mapping the codebase

**Date:** 2026-11-06
**Source:** the five reports in `docs/conventions/`, Observations sections. The references below (for example `backend-money #20`) point to those items.
**Status:** recorded, **not fixed**. **Triage decided 2026-11-06 in ADR-034** (see the end of this file). Mandate §5 lists "something looks like a bug in the existing system" as a stop-and-ask item, and §2.5 forbids fixing anything during Phase 0. Every item here needs a decision from the human: hot-fix now, fix in Phase 1, or accept.

Ranked by harm. Items marked ✔ were checked directly in the code by the orchestrator. The rest are as reported and still need confirming before any fix.

## 1. Security and tenant isolation (recommend a hot-fix before Phase 0 starts)

| # | Defect | Where | Ref |
|---|---|---|---|
| S1 ✔ | Any company ADMIN can run automation jobs (invoice generation, tenant reminders) **for another company** with `?companyId=`, which also skips the schedule gates | `Backend/src/controller/admin/automation/AutomationController.ts:31-36` | backend-http #1, backend-data #2 |
| S2 | `/api/proxy-image` matches hosts with `hostname.includes(domain)` and is unauthenticated, so it is a possible SSRF and open proxy | `Frontend/app/api/proxy-image` | frontend-structure #11 |
| S3 | About 14 controllers reachable from the manager router don't restrict a building manager to their own buildings, including lease and tenant documents, owners and owner finance | see list | backend-http #5 |
| S4 | `optionalAuth` skips the blacklist and active-user checks, so a revoked token is still accepted on `/auth/check` | `Backend/src/middlewares/auth.ts:254-298` | backend-http #11 |
| S5 | Multipart text fields bypass sanitisation, and JSON bodies are HTML-escaped on input, so the same value is stored two ways | `index.ts`, `sanitize.ts` | backend-http #7 |
| S6 | A CANCELLED membership stays writable until its end date | `Backend/src/utils/company-access.ts:77` | backend-http #6 |

## 2. Money correctness (decide for Phase 1; some affect the Phase 0 golden master)

| # | Defect | Ref |
|---|---|---|
| M1 | One WaafiPay transaction can create **two payments**: the finalize paths race, `gatewayReference` has no unique index, and the overpay check is skipped. Approval after a cancel or auto-fail records no payment at all. Webhook amounts aren't checked. | backend-money #20-22 |
| M2 | **Duplicate receipt numbers** (count+1, no unique index). One deposit settlement gives the same number to every invoice it covers. | backend-money #17, backend-data #9 |
| M3 | **Invoice numbers are random 4 digits**, checked outside the transaction. Collisions cause 500s and get more likely as volume grows. | backend-money #18 |
| M4 | **Invoices can be missing from the books.** Creation isn't transactional, posting failures are swallowed, and catch-up skips deposit settlements and refunds. | backend-money #24-25 |
| M5 | **The owner ledger rewrites history.** Soft delete plus recalculating running balances changes rows already shown, so a printed statement can't be reproduced. There's also a race on the running balance. | backend-money #8, #19 |
| M6 ✔ | **Corrections use today's settings.** A Payment's Owner and Service Fee are resolved from the Unit's active Ownership and current `UnitFeeSettings` when the Payment is recorded, not from the Invoice's rent period or the Owner the Invoice was posted to. Rent for a period before a change of Owner can therefore go to the new Owner at the old Owner's fee, and after a change the Invoice and its Payment are held for different Owners in Uncollected Owner Rent. Split corrections and catch-up do the same. Arrears also follow today's rent. **Severity High. Harness evidence (P09, P19), root cause, policy questions, exposure query and Phase 1 tests: `docs/findings/M6-M10-owner-money-defects.md`. Pinned: `docs/known-bugs-phase0.md` row 9.** | backend-money #10-11 |
| M7 | Utility charges on a cancelled or deleted invoice are **never billed again** (revenue lost). | backend-money #14 |
| M8 | Partial WaafiPay refunds reverse the full amount at the gateway, and the refunded payment drops out, which reopens the invoice in full. | backend-money #23 |
| M9 | Invoices are edited in place and can be **hard-deleted** (the only `HardDeleteConfirmDialog` use). Cancelled documents keep `paidAmount` with `balance: 0`. | backend-money #12-13, frontend-ui #6 |
| M10 | Five rounding tolerances. WaafiPay truncates while everything else rounds. **A FIXED Service Fee is charged again on every part-payment of the same Invoice** ✔ (harness P20 and P21: Mohamed is charged 25.00 twice on one 420.00 rent, so he is under-credited 25.00. Severity Medium. Full entry in `docs/findings/M6-M10-owner-money-defects.md`. Pinned: `docs/known-bugs-phase0.md` row 10). A negative charge silently becomes 0. | backend-money #1-7 |
| M11 | Three currency sources plus a hard-coded `$`, which breaks ADR-010's one currency per Company. | backend-money #27 |
| M12 | **A WaafiPay retry right after an unrecorded approval charges the old balance** (round 5 R5-RC5-1; RC5 in `TIER-2-deltas.md`). `initiateInvoiceWaafiPayment` read the Invoice *before* `reconcileInFlightWaafiTransactions`, and sized the new charge from that read. So when reconcile recorded the stored approval, the tenant was asked again for the balance they had just paid. It was recorded as an overpayment. Before RC5 the same click also charged the old balance, and the first payment was never recorded at all; RC5 made it reachable in a new way ("Cancel & try again" after a refused cancel). **Status:** live in production (`aebf690` has neither RC5 nor RC6). **Fixed on the Tier 2 line by RC6** (`eda7092`, "no second charge after a recorded approval", in `spike/three-lines-base`): the charge is now sized from a re-read after reconcile (`waafi-invoice-payment.service.ts:1321-1345`). **Phase 1 fix:** none beyond releasing RC6 with Tier 2. P1-M8's tests add one case, a retry after a recorded approval charging only the new balance, so the gap can't come back when refunds are reworked. Historical retries that already over-charged appear as `OVER_TOTAL` in the split report and in `gateway-overpayment-survey.ts`. | R5-RC5-1, RC5, RC6 |

## 3. Operations

| # | Defect | Ref |
|---|---|---|
| O1 ✔ | **The scheduler is off.** `startAutomationScheduler()` is commented out (`Backend/src/index.ts:344`). Auto-invoicing, reminders, lease expiry and membership expiry run only when triggered by hand. *Confirm whether production triggers them some other way.* | backend-data #1 |
| O2 | Hard `company.delete` and `user.delete` orphan data. `purge-company-data.ts` misses about 14 models. | backend-data #6, #16 |
| O3 | Upload errors return 500 instead of 400, because the error handler is mounted before the routes. | backend-http #2 |
| O4 | Money audit rows (invoice, payment, owner invoice) never appear in the company audit view, and lease audit rows have no actor. | backend-http #3-4 |
| O5 | The tenant list silently stops at 100. Sonner toasts never render in global admin. Read-only mode is invisible in the UI. | frontend-structure #1, #2, #6 |
| O6 | One migration script can't compile, and `db:migrate` runs `prisma migrate dev`, which MongoDB doesn't support. | backend-data #15 |
| O7 | **The company screen can't create a tenant login with a profile: it answers 500, every time** (round 5 R5-P-6, reproduced on a real MongoDB 8 replica set, brief 8 A). `createCompanyUser` (`src/controller/admin/user/CompanyUsers.Controller.ts`, the `validateUserForTenantProfile(user.id, …)` call inside `prisma.$transaction`, line 477 in `Backend` `bb33179` (the production baseline copy), `release/tier1-live` and `spike/three-lines-base` alike) checks the new login through the **global** client. Real MongoDB doesn't show the transaction's uncommitted User outside it, so the check throws `User not found`, the transaction rolls back, and the handler answers `500 {"error":"Failed to create user"}`. Nothing is written. The screen requires a `tenantId` for every TENANT login (400 without one), so **this screen has no way to create a tenant login at all.** Owner and manager logins are unaffected. **Workaround today:** the tenant screen links an *existing* login (`TenantController.ts`, `validateUserForTenantProfile` outside any transaction), so that path works. **Evidence:** `src/controller/admin/user/create-tenant-login.r5p6.mongo.test.ts` on `spike/b8-a-p6`: a 500, `User not found`, 0 Users and the profile left unlinked, with a 201 control for an owner login. **Fix (small):** read through `tx` in that check (give `validateUserForTenantProfile` a `db` argument, as `promoteUserToTenantIfNeeded` already has). That changes the answer from 500 to 201, a behaviour change, so it needs its own release. **Proposed triage priority: High** (a user-visible feature that fails every time; no data or money at risk, and a workaround exists). **Proposed tier: the next small release after the Tier 2 baseline, or Tier 3 / Phase 1 if the client confirms nobody uses this screen for tenants.** The human decides; it is in round 6. | R5-P-6 |

## 4. Hygiene (Phase 1 backlog, with no urgency)

Dead code (`utils/softDelete.ts`, unmounted SystemFee controllers of about 2,100 lines, `@react-pdf` tree, `lib/nav.ts`, template leftovers), two loggers, two `apiFetch`s, two design systems, two `StatusPill`s, 110 raw date-format calls, a duplicated expense form, a dev debug beacon in `next.config.ts`, and code comments citing four-digit "ADR-0003" style numbers that clash with `docs/decisions/`.

## How these interact with Phase 0

- **M2 and M3 make "byte-identical" comparisons nondeterministic.** Random invoice numbers and race-prone receipt numbers differ between runs. The golden-master harness must pin or mask them (see `docs/questions/PHASE-0-questions.md`).
- **S1 to S6 are live security exposures.** Mandate §2.5 ("one pass, nothing else in flight") would freeze them for the whole of Phase 0. The recommendation is to hot-fix S1 to S4 on `main` **before** the Phase 0 branch is cut, so the characterisation baseline already includes the fixes.

## Triage (ADR-034, 2026-11-06)

| Tier | Items | When |
|---|---|---|
| 1 (accepted) | S1, S2, S4, S6 | Hot-fixed on `main` before the Phase 0 branch is cut, then three working days in production before the baseline |
| 2 (**proposed**, waiting for the human) | M1, M2, M3, M9, and part of M4 (swallowed posting failures raise an alarm) | A remediation sprint of two to three weeks before the baseline. M2 and M3 remove two golden-master masks |
| 3 (accepted) | **S3** (moved out of the hot-fix group), S5, M5 to M8, M10, M11, O2 to O6, hygiene | Phase 1. S3 is done with the service-layer role checks, and the client is told that manager scope is tightening |
| Human question | O1 (the scheduler is off) | Confirm how production runs invoicing and reminders |
| **Proposed (brief 8 A), waiting for the human** | **O7** (High: the company screen can't create a tenant login) | The next small release after the Tier 2 baseline, unless the client confirms the screen isn't used for tenants (then Tier 3) |
| Fixed on the Tier 2 line, not yet released | **M12** (RC6 `eda7092`) | Ships with Tier 2; regression case added to P1-M8 |
