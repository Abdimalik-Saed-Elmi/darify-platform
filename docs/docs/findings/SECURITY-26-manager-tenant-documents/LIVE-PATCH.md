# LIVE PATCH - SECURITY #26: refuse a manager a tenant outside his buildings

For the owner, to apply to the LIVE system by hand. The live system's Express code is the code this
repository's `apps/api/` mirrors; every file and function name below is as it is in this repository
at origin/main db37b02c (the base of this fix), and in the live code.

**What it changes.** Eleven manager routes (`/api/v1/manager/...`) answered for ANY tenant of the
Company. After the patch, a manager asking about a tenant who is not in one of his assigned buildings
gets the same 403 the sibling tenant routes (`GET /manager/tenants/:tenantId` etc.) already give:

```
HTTP/1.1 403
{"success":false,"error":"Tenant is not in your assigned buildings","code":"BUILDING_ACCESS_DENIED"}
```

An ADMIN is not affected (he has no manager scope; the helper returns `false` at once). A tenant
that does not exist still gets the 404 / 400 it got before (the check sits after the existence check).
No schema change, no data change, no new dependency: the helper `denyIfManagerTenantDenied` already
exists in `src/utils/manager-scope.ts` and is already used by six sibling handlers.

## The lines to add - one line per handler, plus five imports

Every added check is the same line, placed IMMEDIATELY AFTER the block shown in "after" and before
anything else the handler does:

```ts
    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;
```

| # | file (under `apps/api/src/`) | handler | insert the check right after | argument |
|---|---|---|---|---|
| 1 | `controller/admin/tenant/TenantDocumentController.ts` | `listTenantDocuments` | the `if (!tenant) { return res.status(404)... "Tenant not found" }` block | `tenantId` |
| 2 | same file | `uploadTenantDocument` | the same 404 block (BEFORE `getUploadedFiles` / `uploadFile`) | `tenantId` |
| 3 | `controller/admin/financial/PaymentController.ts` | `getTenantPaymentContext` | the `if (!tenant) { ...404 "Tenant not found" }` block | `tenantId` |
| 4 | `controller/admin/pos/PosController.ts` | `getTenantUnitsForPos` | the `if (!tenant) { ...404 "Tenant not found" }` block | `tenantId` |
| 5 | same file | `getPosTenantLedger` | the same 404 block | `tenantId` |
| 6 | same file | `recordPosTenantPayment` | the same 404 block (BEFORE the unit lookup and the payment write) | `tenantId` |
| 7 | same file | `createPosSale` | the `if (!tenant) { ...400 "Invalid tenant" }` block | `String(tenantId)` |
| 8 | `controller/admin/report/AdminReportController.ts` | `adminReportTenantHistory` | the `assertTenantInCompany` 404 `TENANT_NOT_FOUND` block | `tenantId` |
| 9 | same file | `adminReportTenantStatement` | the same 404 `TENANT_NOT_FOUND` block | `tenantId` |
| 10 | `controller/admin/user/CompanyUsers.Controller.ts` | `createCompanyUser` | INSIDE `if (linkTenantId) {`, after `if (!tenant) return;` | `linkTenantId` |
| 11 | same file | `updateCompanyUser` | INSIDE `if (linkTenantId) {`, after `if (!tenant) return;` | `linkTenantId` |

Imports (`denyIfManagerTenantDenied` from `@/utils/manager-scope`):

- `TenantDocumentController.ts`: add `import { denyIfManagerTenantDenied } from "@/utils/manager-scope";`
- `PosController.ts`: add `import { denyIfManagerTenantDenied } from "@/utils/manager-scope";`
- `PaymentController.ts`: add `denyIfManagerTenantDenied,` to the existing `import { ... } from "@/utils/manager-scope";`
- `AdminReportController.ts`: `import { managerReportScope } from "@/utils/manager-scope";` becomes `import { denyIfManagerTenantDenied, managerReportScope } from "@/utils/manager-scope";`
- `CompanyUsers.Controller.ts`: add `denyIfManagerTenantDenied,` to the existing `import { ... } from "@/utils/manager-scope";`

The exact diff, against origin/main db37b02c (the comment lines are optional):

```diff
diff --git a/apps/api/src/controller/admin/financial/PaymentController.ts b/apps/api/src/controller/admin/financial/PaymentController.ts
index 391e7c18..054d06ad 100644
--- a/apps/api/src/controller/admin/financial/PaymentController.ts
+++ b/apps/api/src/controller/admin/financial/PaymentController.ts
@@ -13,6 +13,7 @@ import {
   denyIfManagerBuildingDenied,
   denyIfManagerUnitDenied,
   managerBuildingIdFilter,
+  denyIfManagerTenantDenied,
 } from "@/utils/manager-scope";
 import { ReceiptNumberTakenError, resolveReceiptNumber } from "@/services/financial/account-ledger.service";
 import {
@@ -1216,6 +1217,8 @@ export const getTenantPaymentContext = async (req: Request, res: Response) => {
     if (!tenant) {
       return res.status(404).json({ success: false, error: "Tenant not found" });
     }
+    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
+    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;
 
     const openInvoices = await prisma.invoice.findMany({
       where: {
diff --git a/apps/api/src/controller/admin/pos/PosController.ts b/apps/api/src/controller/admin/pos/PosController.ts
index 27245530..3e425049 100644
--- a/apps/api/src/controller/admin/pos/PosController.ts
+++ b/apps/api/src/controller/admin/pos/PosController.ts
@@ -4,6 +4,7 @@ import { LeaseStatus, PosSalePaymentStatus, PosSaleStatus } from "@prisma/client
 import prisma from "@/lib/prisma";
 import logger from "@/utils/logger";
 import { getCompanyIdOrRespond } from "@/utils/company-context";
+import { denyIfManagerTenantDenied } from "@/utils/manager-scope";
 import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
 import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
 import { stockRuleMessage } from "@/services/stock/stock-rules";
@@ -153,6 +154,8 @@ export const getTenantUnitsForPos = async (req: Request, res: Response) => {
         error: "Tenant not found",
       });
     }
+    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
+    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;
 
     const leaseTenants = await prisma.leaseTenant.findMany({
       where: {
@@ -244,6 +247,8 @@ export const createPosSale = async (req: Request, res: Response) => {
         error: "Invalid tenant",
       });
     }
+    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
+    if (await denyIfManagerTenantDenied(req, res, String(tenantId))) return;
 
     const unit = await prisma.unit.findFirst({
       where: { id: String(unitId), companyId, isDeleted: false },
@@ -500,6 +505,8 @@ export const getPosTenantLedger = async (req: Request, res: Response) => {
         error: "Tenant not found",
       });
     }
+    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
+    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;
 
     const [sales, payments, outstandingBalance] = await Promise.all([
       prisma.posSale.findMany({
@@ -580,6 +587,8 @@ export const recordPosTenantPayment = async (req: Request, res: Response) => {
         error: "Tenant not found",
       });
     }
+    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
+    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;
 
     if (unitId) {
       const unit = await prisma.unit.findFirst({
diff --git a/apps/api/src/controller/admin/report/AdminReportController.ts b/apps/api/src/controller/admin/report/AdminReportController.ts
index 14bc59ce..40afd908 100644
--- a/apps/api/src/controller/admin/report/AdminReportController.ts
+++ b/apps/api/src/controller/admin/report/AdminReportController.ts
@@ -3,7 +3,7 @@ import prisma from "@/lib/prisma";
 import { companyTimeZone } from "@/areas/platform/company-time-zone";
 import type { AuthRequest } from "@/middlewares/auth";
 import { getCompanyIdOrRespond } from "@/utils/company-context";
-import { managerReportScope } from "@/utils/manager-scope";
+import { denyIfManagerTenantDenied, managerReportScope } from "@/utils/manager-scope";
 import {
   dashboardFinancialsQuerySchema,
   reportRangeQuerySchema,
@@ -572,6 +572,8 @@ export const adminReportTenantHistory = async (
         code: "TENANT_NOT_FOUND",
       });
     }
+    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
+    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;
     if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
       return res.status(404).json({
         success: false,
@@ -629,6 +631,8 @@ export const adminReportTenantStatement = async (
         code: "TENANT_NOT_FOUND",
       });
     }
+    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
+    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;
 
     const range = resolveReportDateRange(rest, 5, await companyTimeZone(prisma, companyId));
     const data = await getTenantStatementReport(companyId, tenantId, range);
diff --git a/apps/api/src/controller/admin/tenant/TenantDocumentController.ts b/apps/api/src/controller/admin/tenant/TenantDocumentController.ts
index a9b46b06..54bd459b 100644
--- a/apps/api/src/controller/admin/tenant/TenantDocumentController.ts
+++ b/apps/api/src/controller/admin/tenant/TenantDocumentController.ts
@@ -4,6 +4,7 @@ import logger from "@/utils/logger";
 import { createAuditLog } from "@/controller/global/audit/AuditLogController";
 import { getCompanyIdOrRespond } from "@/utils/company-context";
 import { assertTenantInCompany } from "@/utils/tenant-access";
+import { denyIfManagerTenantDenied } from "@/utils/manager-scope";
 import { syncTenantPerson } from "@/areas/pm/person-links";
 import { uploadFile, DocumentType } from "@/lib/digitalocean-spaces";
 import {
@@ -52,6 +53,8 @@ export const listTenantDocuments = async (req: Request, res: Response) => {
     if (!tenant) {
       return res.status(404).json({ success: false, error: "Tenant not found" });
     }
+    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
+    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;
 
     const [documents, fileIndex] = await Promise.all([
       prisma.document.findMany({
@@ -89,6 +92,8 @@ export const uploadTenantDocument = async (req: Request, res: Response) => {
     if (!tenant) {
       return res.status(404).json({ success: false, error: "Tenant not found" });
     }
+    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
+    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;
 
     const docFile = getUploadedFiles(req).find(
       (f) => f.fieldname === "file" || f.fieldname.startsWith("document_"),
diff --git a/apps/api/src/controller/admin/user/CompanyUsers.Controller.ts b/apps/api/src/controller/admin/user/CompanyUsers.Controller.ts
index 6d7b8273..57f111f9 100644
--- a/apps/api/src/controller/admin/user/CompanyUsers.Controller.ts
+++ b/apps/api/src/controller/admin/user/CompanyUsers.Controller.ts
@@ -15,6 +15,7 @@ import { getCompanyOtpChannelAvailability } from "@/services/otp-delivery.servic
 import { z } from "zod";
 import {
   denyIfManagerBuildingDenied,
+  denyIfManagerTenantDenied,
   managerVisibleUsersWhere,
 } from "@/utils/manager-scope";
 import { checkPlanLimit, PlanLimitError } from "@/utils/plan-limits";
@@ -416,6 +417,8 @@ export const createCompanyUser = async (req: Request, res: Response) => {
     if (linkTenantId) {
       const tenant = await assertTenantLinkable(linkTenantId, companyId, res);
       if (!tenant) return;
+      // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
+      if (await denyIfManagerTenantDenied(req, res, linkTenantId)) return;
     }
 
     for (const bid of assignmentIds) {
@@ -757,6 +760,8 @@ export const updateCompanyUser = async (req: Request, res: Response) => {
         userId,
       );
       if (!tenant) return;
+      // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
+      if (await denyIfManagerTenantDenied(req, res, linkTenantId)) return;
     }
 
     if (twoFactorEnabled === true) {
```

## The test to run

1. Copy `apps/api/src/controller/manager/manager-tenant-scope.i26.test.ts` from this branch into the
   same path of the live code (it needs only `src/test-support/fake-prisma.ts`, which the live code's
   test suite already has).
2. BEFORE the patch: `cd apps/api && npx vitest run src/controller/manager/manager-tenant-scope.i26.test.ts`
   -> **16 failed, 12 passed** (every refusal fails: the manager is answered for the other building's tenant).
3. Apply the patch, run it again -> **28 passed**. Then `npx tsc --noEmit` in `apps/api` -> exit 0.

## Before / after, by hand (one manager, one tenant in a building he does NOT manage)

"After" below is the answer on a database where the helper's query works (PostgreSQL, the test). **On the
live MongoDB system every "after" for a manager is a 500 instead - also for his OWN tenants; see the next section.**

| request (manager's token) | before | after |
|---|---|---|
| `GET /api/v1/manager/tenants/<other-building tenant>/documents` | 200 `{"success":true,"data":[...that tenant's documents...]}` | 403 body above |
| `POST /api/v1/manager/tenants/<other-building tenant>/documents` (multipart `file`) | 200, file stored, Document row written | 403 body above; nothing stored, nothing written |
| `GET /api/v1/manager/financial/tenants/<id>/payment-context` | 200 with the tenant's open invoices and leases | 403 |
| `GET /api/v1/manager/pos/tenant-units/<id>`, `GET /api/v1/manager/pos/ledger/<id>` | 200 | 403 |
| `POST /api/v1/manager/pos/ledger/<id>/payments`, `POST /api/v1/manager/pos/sales` (`tenantId` in body) | the payment / sale is processed | 403; nothing written |
| `GET /api/v1/manager/reports/tenant-history?tenantId=<id>&from=..&to=..`, `.../tenant-statement?...` | 200 | 403 |
| `POST /api/v1/manager/users` (`role: TENANT, tenantId: <id>`), `PUT /api/v1/manager/users/<userId>` (`tenantId: <id>`) | login created / re-linked | 403; nothing written |
| any of the above for a tenant IN his buildings | as before | as before (on live MongoDB: 500, see below) |
| any of the above with an ADMIN token (`/api/v1/admin/...`) | as before | as before |

## READ THIS BEFORE APPLYING: on the live MongoDB system the "after" is a 500, not a 403

The live system runs on MongoDB. Issue #25 (owner's ruling #25(a), 1 Dec 2026) established that Prisma
6.12's MongoDB connector fails the query inside `denyIfManagerTenantDenied` - `managerTenantVisibleWhere`
is an `OR` of `some` and `none` on one relation, and MongoDB 8.2.5 answers "The argument to $size must
be an array, but was of type: missing". That is why `GET /api/v1/manager/tenants/:tenantId` already
answers 500 to every manager on the live system today.

MEASURED on this branch, by the A/B lanes' MongoDB side (the live system's code on the live system's
database engine, loaded from the shared fixture): after the patch, EVERY manager request on the
patched GET routes answers 500 - for tenants inside his buildings as well as outside:

| route | MongoDB side after the patch | PostgreSQL side after the patch |
|---|---|---|
| `GET /manager/tenants/:tenantId/documents` | 500 x64 `{"success":false,"error":"Failed to list documents"}` | 200 x32, 403 x32 |
| `GET /manager/financial/tenants/:tenantId/payment-context` | 500 x12 `"Failed to fetch tenant context"` | 200 x6, 403 x6 |
| `GET /manager/pos/tenant-units/:tenantId` | 500 x10 `"Failed to fetch tenant units"` | 200 x7, 403 x3 |
| `GET /manager/pos/ledger/:tenantId` | 500 x10 `"Failed to fetch tenant ledger"` | 200 x7, 403 x3 |
| `GET /manager/reports/tenant-history` | 500 x14 `{"success":false,"message":"Internal server error"}` | 200 x12, 403 x2 |
| `GET /manager/reports/tenant-statement` | 500 x10 (same body) | 200 x8, 403 x2 |

(The write routes - upload, POS payment and sale, users create/update - were not driven by a lane;
they reach the same helper, so on MongoDB they fail the same way, in their own catch, BEFORE anything
is written.) An admin is never affected: the helper returns before the query when there is no manager scope.

So on the live system the patch **closes the leak by failing closed**: no manager can read or write
another building's tenant through these routes any more - and no manager can use them for his own
tenants either, exactly as he already cannot open `GET /manager/tenants/:tenantId` on live. The
manager's tenant screens are already broken on live by the same cause; this does not break anything
that works there for an in-building tenant today except these eleven routes themselves.

**Recommendation, taken:** apply the patch as written. A leak of tenants' identity documents and
money across buildings is worse than a manager losing the documents / POS / payment-context / tenant
report screens until issue #25's cause is fixed on live; an admin keeps all of them. When #25's cause
is fixed (a MongoDB-safe `managerTenantVisibleWhere`), every one of these routes starts answering
200 / 403 on live with no further change here.
