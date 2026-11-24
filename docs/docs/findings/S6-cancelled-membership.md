# S6: does CANCELLED carry one meaning or two?

**Date:** 2026-11-06
**Defect as recorded:** "A CANCELLED membership stays writable until its end date" (`Backend/src/utils/company-access.ts:77`, EXISTING-DEFECTS S6, ADR-034 Tier 1).
**Method:** read-only reading of `Backend/` (single commit `bb33179`, "Initial commit: Sukaan API baseline", 2026-11-06) and `Frontend/`. The predecessor repo has no history for this area: `git log --all -S "MembershipStatus"`, `-S "CompanyMembership"` and `-S "requireWritableCompany"` in `property-management-system/server-skyproperty` all return nothing. Memberships and the read-only lock were written after that repo's last commit (`6c14c74`, 2026-08-18), so this repo holds no record of what was intended.

## Verdict: (c) something else

1. **Nothing in the code ever sets CANCELLED.** The value exists only in the enum and in filters that read it. No controller, service, webhook, script, seed or job writes it. CANCELLED has **no meaning** today, so the recorded defect can't happen through the application.
2. **The recorded description is wrong in a way that matters.** If a CANCELLED row existed (for example, written by hand in the database), it would stay writable **for ever**, not until its end date. `deriveMembershipStatus` returns CANCELLED before it checks the end date (`company-access.ts:21-23`), and the expiry job skips CANCELLED rows (`membership.service.ts:159`), so the row never becomes EXPIRED.
3. **The "platform admin revokes now" case already has its own control:** `Company.isActive = false`. It is separate from the membership. So the code doesn't have one state covering two cases (option b). It has one unused state and one separate switch.
4. The human's reading ("cancel, keep access until the paid period ends") is the natural meaning of CANCELLED. The code half-implements the opposite of it, and only for rows that can't currently exist.

## 1. States and every place each is set

Enum `MembershipStatus { ACTIVE, EXPIRING_SOON, EXPIRED, CANCELLED }` is at `Backend/prisma/schema.prisma:2328-2333`. The field is `CompanyMembership.status` (`schema.prisma:2424`, default ACTIVE). A Company points to its current period through `Company.currentMembershipId` (`schema.prisma:32`).

| State | Set where | Evidence |
|---|---|---|
| ACTIVE / EXPIRING_SOON | On creating a period, from `endDate` and `expiringSoonDays` (it is never CANCELLED, because no stored status is passed in) | `membership.service.ts:62-73` (`createMembershipPeriod`) |
| ACTIVE / EXPIRING_SOON / EXPIRED | Recomputed for non-CANCELLED, non-EXPIRED rows | `membership.service.ts:122-143` (`refreshMembershipStatuses`), called only from `MembershipController.ts:166` (extend) |
| EXPIRED | The expiry job, for rows with `endDate < now` and status not EXPIRED or CANCELLED | `membership.service.ts:156-171`, run by `jobs/membership-expiry.job.ts:8` |
| ACTIVE (literal) | Seed and demo scripts | `src/prisma/seed.ts:215-221`, `src/prisma/demo-company.ts:256-257` |
| **CANCELLED** | **Nowhere** | See the search below |

**Search evidence.** Searching `Backend/` (src, scripts, prisma, excluding node_modules) for `companyMembership`/`CompanyMembership` finds writes only at `membership.service.ts:66,137,168`, `seed.ts:215`, `demo-company.ts:256` and `purge-company-data.ts:138` (deleteMany). `MembershipStatus.CANCELLED` appears only as a **read** at `company-access.ts:21` and `membership.service.ts:128,159`. There are no raw Mongo writes to the collection (the only raw command is in `purge-company-data.ts:76`, on RentPayment). The Frontend has no membership or billing UI: searching `Frontend/app` for `membership`, `assign-plan`, `extend-membership` or `pay-subscription` finds nothing relevant.

**Membership flows that exist** (all GLOBAL_ADMIN, `routes/global/index.ts:42,76`; `routes/global/billingRoutes.ts:17-26`):
- Assign plan: a new 1-month period (`MembershipController.ts:124`).
- Extend: a new period starting at the current end date (`MembershipController.ts:161-166`). `extendMembershipSchema.months` is parsed but ignored, so it is always 1 month (`membership.service.ts:62`).
- Payment completed (manual mark-paid `MembershipController.ts:276`, or platform WaafiPay `PlatformWaafiPayController.ts:177`): extends the period.
- **Payment failure** sets only `PlatformPayment.status = FAILED` (`PlatformWaafiPayController.ts:94,192-197`). The membership is not touched.
- **No company self-cancel, no admin cancel or revoke endpoint for memberships, and no cancel on payment failure.**

## 2. The separate switch: Company.isActive (the existing whole-Company read-only lock)

`resolveCompanyAccess` (`company-access.ts:40-86`) decides read-only in this order:

| Order | Condition | Result | Line |
|---|---|---|---|
| 1 | Company missing or `isDeleted` | read-only `COMPANY_NOT_FOUND` | 57-59 |
| 2 | `Company.isActive === false` | read-only `COMPANY_DISABLED` | 61-63 (and 97-99 in `resolveCompanyAccessForUser`) |
| 3 | No current membership | **writable** | 65-68 |
| 4 | Derived status EXPIRED | read-only `MEMBERSHIP_EXPIRED` | 77-83 |
| 5 | ACTIVE, EXPIRING_SOON or **CANCELLED** | writable | 85 |

What sets `Company.isActive = false`:
- **Platform admin toggle:** `PATCH /api/v1/global/company/toggle-status/:id` uses `toggleCompanyActiveStatus` (`CompanyController.ts:599-616`). It writes **no audit log**. The global admin UI calls it from the company edit page (`Frontend/app/dashboard/global/(pages)/companies/(pages)/[id]/edit/page.tsx:292`). This is the immediate-revoke control.
- **Company update:** `CompanyController.ts:513` sets `isActive: req.body.isActive === "true" || req.body.isActive === true`. An update request that leaves out `isActive` therefore **disables the Company**. This is a side observation and needs checking against what the edit page sends.
- **Expiry job**, only if `PlatformIntegrationSettings.autoDisableOnExpiry` is on (default `false`, `schema.prisma:1123`). It writes audit `COMPANY_AUTO_DISABLED` (`membership.service.ts:184-199`).
- Nothing turns `isActive` back on automatically when a payment or extension arrives (`membership.service.ts:211-234` doesn't touch `isActive`).

A disabled Company is read-only, **not locked out**. Login still succeeds with `companyAccess` attached (`AuthController.ts:309-327`), and only the user's own `isActive` blocks login (`middlewares/auth.ts:117-124`).

## 3. Reads versus writes

- `authenticate` resolves access on every request (`middlewares/auth.ts:126-131`) and attaches `req.companyAccess` (`:145`).
- `requireWritableCompany` (`middlewares/company-access.ts:4-28`) blocks only POST, PUT, PATCH and DELETE when `readOnly`, with 403 `COMPANY_READ_ONLY`. GET is always allowed in every state.
- It is mounted on the admin (`routes/admin/index.ts:73`), manager (`Manager.Routes.ts:59`), property-owner (`PropertyOwner.Routes.ts:25`), tenant (`TenantPortal.Routes.ts:28`) and utility (`routes/utility/index.ts:42`) routers. It isn't mounted on `/api/v1/settings` (`settings.Routes.ts:25` authenticates only), `/auth` or the webhooks.
- **Jobs ignore read-only.** They filter only on `Company.isActive` and `isDeleted` (for example `jobs/auto-invoice.job.ts:19-26`). A Company that is read-only because its membership expired, but is still `isActive`, keeps getting invoices generated and tenant reminders sent whenever the jobs run (see `SCHEDULER-in-production.md`).
- EXPIRED is derived lazily on read (`company-access.ts:26-28`), so the read-only lock works even though the expiry job never runs. Only the stored status and the auto-disable depend on the job.

| Stored state | Before endDate | After endDate |
|---|---|---|
| ACTIVE / EXPIRING_SOON | writable | read-only (derived EXPIRED) |
| EXPIRED | n/a | read-only |
| CANCELLED (unreachable today) | writable | **writable, indefinitely** |
| Any state + `Company.isActive=false` | read-only | read-only |

## 4. Recommended fix shape (not written)

1. **Give CANCELLED the human's meaning: "cancelled at period end".** In `deriveMembershipStatus`, apply the end-date check before the CANCELLED short-circuit, so a CANCELLED row past its `endDate` derives EXPIRED and becomes read-only. Make the expiry job include CANCELLED rows that are past their end date, or leave them CANCELLED and rely on the derived value. This is the minimal hot-fix for the latent bug.
2. **Keep immediate revocation on `Company.isActive`.** Don't add a REVOKED membership state. Revocation is about the Company, not the billing period, and the switch already exists and is already enforced. Add an audit log entry to `toggleCompanyActiveStatus` (an O4-style gap).
3. **Add a cancel flow only when the product wants one.** No company self-cancel exists, so nothing needs to set CANCELLED until then.
4. ADR-018 check: `companyAccess.membershipStatus` appears in the auth responses (`AuthController.ts:116`). The fix changes it only for CANCELLED rows past their end date, and query Q1 below should show there are none.

**Effect on ADR-034:** the S6 hot-fix is the one-line ordering change in item 1. It closes a latent hole rather than a live one, and it shouldn't be described to the client as "cancelled companies could keep writing". Its urgency can drop if Q1 returns 0.

## Read-only queries for the orchestrator

mongosh. Collection names equal model names, with no `@@map`.

- Q1: are there any CANCELLED rows?
  `db.CompanyMembership.aggregate([{$group:{_id:"$status",n:{$sum:1}}}])`
- Q2: each live Company's current membership, to spot CANCELLED rows, or stored ACTIVE rows already past their end date:
  `db.Company.aggregate([{$match:{isDeleted:false}},{$lookup:{from:"CompanyMembership",localField:"currentMembershipId",foreignField:"_id",as:"m"}},{$unwind:{path:"$m",preserveNullAndEmptyArrays:true}},{$project:{name:1,isActive:1,"m.status":1,"m.endDate":1}}])`
- Q3: Companies with no current membership (these are writable regardless):
  `db.Company.countDocuments({isDeleted:false,currentMembershipId:null})`
- Q4: setting values:
  `db.PlatformIntegrationSettings.find({},{autoDisableOnExpiry:1,expiringSoonDays:1})`

## Questions for the human

1. Should a company be able to cancel its own subscription, and if so, should access continue until the paid period ends? (The code has no cancel flow today.)
2. When a platform admin switches a company off, is read-only with login still allowed (today's behaviour) what you want, or should it lock users out?
3. Is a separate billing UI (outside `Frontend/`) used to assign plans and extend memberships, or does anyone set membership rows directly in the database?
