# LIVE PATCH - SECURITY #26: refuse a manager a tenant or a lease outside his buildings

For the owner, to apply to the LIVE system by hand. The live system's Express code is the code this
repository's `apps/api/` mirrors; every file and function name below is as it is in this repository
at origin/main db37b02c (the base of this fix), and in the live code.

> **APPLY BY THE TABLES BELOW, BY HAND - NEVER WITH `patch` / `git apply`.** Checked against the live
> Backend: four of the nine files (`PaymentController`, `LeaseTenantController`, `AdminReportController`,
> `TenantDocumentController`) reject the diff on import-line context, so a mechanical apply would leave
> the documents, payment-context and report routes UNPATCHED while the rest looked applied. Every by-hand
> anchor in rows 1-19 exists in the live code.

**What it changes. Three parts, all to be applied together.**

1. **Eleven tenant routes** (`/api/v1/manager/...`) answered for ANY tenant of the Company. After the patch,
   a manager asking about a tenant who is not in one of his assigned buildings gets the same 403 that the
   sibling tenant routes (`GET /manager/tenants/:tenantId` etc.) already give:

   ```
   HTTP/1.1 403
   {"success":false,"error":"Tenant is not in your assigned buildings","code":"BUILDING_ACCESS_DENIED"}
   ```

2. **The arm swap in `managerTenantVisibleWhere`** (`src/utils/manager-scope.ts`): the `none` arm moves
   first. Without it, the check in part 1 fails on MongoDB (the live system) for every tenant who has a
   lease, and answers 500. See "Why the arm swap" below. It also repairs three manager screens that
   answer 500 on live today: `GET /manager/tenants`, `/tenants/:tenantId` and `/tenants/:tenantId/leases`.
3. **Six lease routes** - the bypass. A manager could add a tenant from another building onto a lease in
   his own building, and that tenant would then pass every check in part 1. After the patch, the
   lease-tenant routes (list, add, update, delete) and the lease-document routes (list, upload) refuse a
   lease outside his buildings, with LeaseController's own body:
   `403 {"success":false,"error":"Building not in your assignments","code":"BUILDING_ACCESS_DENIED"}`.
   Adding a tenant also refuses a tenant from outside his buildings (the 403 of part 1). So do creating a
   lease and updating one (`PUT /leases/:leaseId`) with a `tenants[]` that names such a tenant.

An ADMIN is not affected (he has no manager scope; the helpers return `false` at once). A tenant or lease
that does not exist still gets the 404 / 400 it got before: every check sits after the existence check.
No schema change, no data change, no new dependency.

## Part 1 - one line in each of seven handlers, one guard function, four guard routes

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
| 4-7 | `routes/manager/Manager.Routes.ts` | the POS routes `GET /pos/tenant-units/:tenantId`, `GET /pos/ledger/:tenantId`, `POST /pos/ledger/:tenantId/payments`, `POST /pos/sales` | NOT in `PosController.ts`: four guard routes registered just BEFORE `router.use("/pos", posRoutes);` (see below) | `req.params.tenantId`; for the sale `req.body?.tenantId` |
| 8 | `controller/admin/report/AdminReportController.ts` | `adminReportTenantHistory` | the `assertTenantInCompany` 404 `TENANT_NOT_FOUND` block | `tenantId` |
| 9 | same file | `adminReportTenantStatement` | the same 404 `TENANT_NOT_FOUND` block | `tenantId` |
| 10 | `controller/admin/user/CompanyUsers.Controller.ts` | `createCompanyUser` | INSIDE `if (linkTenantId) {`, after `if (!tenant) return;` | `linkTenantId` |
| 11 | same file | `updateCompanyUser` | INSIDE `if (linkTenantId) {`, after `if (!tenant) return;` | `linkTenantId` |

Imports (`denyIfManagerTenantDenied` from `@/utils/manager-scope`):

- `TenantDocumentController.ts`: add `import { denyIfManagerTenantDenied } from "@/utils/manager-scope";`
- `PaymentController.ts`: add `denyIfManagerTenantDenied,` to the existing `import { ... } from "@/utils/manager-scope";`
- `AdminReportController.ts`: `import { managerReportScope } from "@/utils/manager-scope";` becomes `import { denyIfManagerTenantDenied, managerReportScope } from "@/utils/manager-scope";`
- `CompanyUsers.Controller.ts`: add `denyIfManagerTenantDenied,` to the existing `import { ... } from "@/utils/manager-scope";`

**Rows 4-7, the POS routes, are a route guard** because the POS handlers are "shop" code, which the
architecture gate forbids from importing `utils/manager-scope.ts` (pm). Add to `utils/manager-scope.ts`
the function `requireManagerTenantVisible` (in the diff below: it looks the tenant up in the Company,
leaves a tenant that does not exist to the handler's own 404 / 400, and otherwise calls
`denyIfManagerTenantDenied`), import it in `routes/manager/Manager.Routes.ts`, and register, just before
`router.use("/pos", posRoutes);`:

```ts
const posTenantInPath = requireManagerTenantVisible((req) => req.params.tenantId);
router.get("/pos/tenant-units/:tenantId", posTenantInPath);
router.get("/pos/ledger/:tenantId", posTenantInPath);
router.post("/pos/ledger/:tenantId/payments", posTenantInPath);
router.post("/pos/sales", requireManagerTenantVisible((req) => req.body?.tenantId));
```

On the live system, which has no such gate, the in-handler call works too; the guard is what this
repository ships, and the live patch should match it so the two do not drift.

## Part 2 - the arm swap

In `src/utils/manager-scope.ts`, `managerTenantVisibleWhere`: move the `leaseTenants: { none: ... }` arm
ABOVE the `leaseTenants: { some: ... }` arm. Nothing else changes. Keep the comment that says the order is
load-bearing (it is in the diff below).

## Part 3 - the lease routes

| # | file (under `apps/api/src/`) | handler | insert right after | check |
|---|---|---|---|---|
| 12 | `controller/admin/lease/LeaseTenantController.ts` | `listLeaseTenantsForLease` | the `"Lease not found"` 404 block | `denyIfManagerBuildingDenied(req, res, lease.unit?.buildingId)` |
| 13 | same file | `addLeaseTenant` | the `"Lease not found"` 404 block, AND the `"Tenant not found in your company"` 400 block | the building check, then `await denyIfManagerTenantDenied(req, res, body.tenantId)` |
| 14 | same file | `updateLeaseTenant` | the `"Lease tenant not found"` 404 block | `await denyIfManagerLeaseDenied(req, res, existing.leaseId)` (a new local helper, in the diff) |
| 15 | same file | `deleteLeaseTenant` | the same 404 block | the same |
| 16 | `controller/admin/lease/LeaseDocumentController.ts` | `listLeaseDocuments` | the `"Lease not found"` 404 block | `denyIfManagerBuildingDenied(req, res, lease.unit?.buildingId)` |
| 17 | same file | `uploadLeaseDocument` | the same 404 block (BEFORE `uploadFile`) | the same |
| 18 | `controller/admin/lease/LeaseController.ts` | `updateLease` (`PUT /leases/:leaseId`) | its `denyIfManagerBuildingDenied(req, res, existing.unit.buildingId)` line | `await denyIfManagerLeaseTenantsDenied(req, res, companyId, parsed.data.tenants)` (a new local helper, in the diff) |
| 19 | same file | `createLeaseForUnit` (`POST /units/:unitId/leases`) | its `denyIfManagerBuildingDenied(req, res, unit.buildingId)` line | the same |

Rows 18-19 close the second door the re-check found. The lease's own `tenants: [{ tenantId }]` could put a
tenant from another building onto the manager's lease, exactly as `addLeaseTenant` could. The helper asks
`denyIfManagerTenantDenied` about every live Tenant of the Company in `tenants[]`; any other id still gets
the validator's own 400.

## The exact diff - all three parts - against origin/main db37b02c (the comment lines are optional)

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
diff --git a/apps/api/src/controller/admin/lease/LeaseController.ts b/apps/api/src/controller/admin/lease/LeaseController.ts
index 87a01f2b..bebea2de 100644
--- a/apps/api/src/controller/admin/lease/LeaseController.ts
+++ b/apps/api/src/controller/admin/lease/LeaseController.ts
@@ -358,6 +358,26 @@ export const listLeasesForTenant = async (req: Request, res: Response) => {
   }
 };
 
+/**
+ * SECURITY #26 (second review round, 6 Dec 2026): a manager may not put a tenant from outside his
+ * buildings onto a lease through the lease's own `tenants[]` - that tenant would then pass every tenant
+ * check through this lease (the same door addLeaseTenant had). Only a live Tenant of the Company is asked
+ * about; any other id is left to validateTenantsForLease, which answers its own 400 exactly as before.
+ */
+async function denyIfManagerLeaseTenantsDenied(
+  req: Request,
+  res: Response,
+  companyId: string,
+  tenants: ReadonlyArray<{ tenantId: string }> | undefined,
+): Promise<boolean> {
+  if (!req.managerScope || !tenants?.length) return false;
+  for (const tenantId of new Set(tenants.map((t) => t.tenantId))) {
+    const exists = await prisma.tenant.findFirst({ where: { id: tenantId, companyId, isDeleted: false }, select: { id: true } });
+    if (exists && (await denyIfManagerTenantDenied(req, res, tenantId))) return true;
+  }
+  return false;
+}
+
 export const createLeaseForUnit = async (req: Request, res: Response) => {
   try {
     const companyId = getCompanyIdOrRespond(req, res);
@@ -381,6 +401,7 @@ export const createLeaseForUnit = async (req: Request, res: Response) => {
       return res.status(404).json({ success: false, error: "Unit not found" });
     }
     if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;
+    if (await denyIfManagerLeaseTenantsDenied(req, res, companyId, parsed.data.tenants)) return;
 
     const created = await runCreateLeaseTransaction({
       companyId,
@@ -453,6 +474,7 @@ export const updateLease = async (req: Request, res: Response) => {
       return res.status(404).json({ success: false, error: "Lease not found" });
     }
     if (denyIfManagerBuildingDenied(req, res, existing.unit.buildingId)) return;
+    if (await denyIfManagerLeaseTenantsDenied(req, res, companyId, parsed.data.tenants)) return;
 
     const body = parsed.data;
     const prevStatus = existing.status;
diff --git a/apps/api/src/controller/admin/lease/LeaseDocumentController.ts b/apps/api/src/controller/admin/lease/LeaseDocumentController.ts
index ec8b8f38..bfc9a044 100644
--- a/apps/api/src/controller/admin/lease/LeaseDocumentController.ts
+++ b/apps/api/src/controller/admin/lease/LeaseDocumentController.ts
@@ -4,6 +4,7 @@ import logger from "@/utils/logger";
 import { createAuditLog } from "@/controller/global/audit/AuditLogController";
 import { getCompanyIdOrRespond } from "@/utils/company-context";
 import { assertLeaseInCompany } from "@/services/lease.service";
+import { denyIfManagerBuildingDenied } from "@/utils/manager-scope";
 import { uploadFile, DocumentType } from "@/lib/digitalocean-spaces";
 
 interface Request extends ExpressRequest {
@@ -47,6 +48,8 @@ export const listLeaseDocuments = async (req: Request, res: Response) => {
     if (!lease) {
       return res.status(404).json({ success: false, error: "Lease not found" });
     }
+    // SECURITY #26 (review round, 6 Dec 2026): a manager may not touch a lease outside his buildings.
+    if (denyIfManagerBuildingDenied(req, res, lease.unit?.buildingId)) return;
 
     const documents = await prisma.document.findMany({
       where: { companyId, leaseId, isDeleted: false },
@@ -78,6 +81,8 @@ export const uploadLeaseDocument = async (req: Request, res: Response) => {
     if (!lease) {
       return res.status(404).json({ success: false, error: "Lease not found" });
     }
+    // SECURITY #26 (review round, 6 Dec 2026): a manager may not touch a lease outside his buildings.
+    if (denyIfManagerBuildingDenied(req, res, lease.unit?.buildingId)) return;
 
     const docFile = getUploadedFiles(req).find(
       (f) => f.fieldname === "file" || f.fieldname.startsWith("document_"),
diff --git a/apps/api/src/controller/admin/lease/LeaseTenantController.ts b/apps/api/src/controller/admin/lease/LeaseTenantController.ts
index 54f51ea5..340eaaf3 100644
--- a/apps/api/src/controller/admin/lease/LeaseTenantController.ts
+++ b/apps/api/src/controller/admin/lease/LeaseTenantController.ts
@@ -20,6 +20,7 @@ function partiesChangeRefusal(res: Response, error: unknown) {
 }
 // ----- end brief 15 C -----
 import { assertTenantInCompany } from "@/utils/tenant-access";
+import { denyIfManagerBuildingDenied, denyIfManagerTenantDenied } from "@/utils/manager-scope";
 import {
   leaseTenantCreateSchema,
   leaseTenantUpdateSchema,
@@ -51,6 +52,8 @@ export const listLeaseTenantsForLease = async (req: Request, res: Response) => {
     if (!lease) {
       return res.status(404).json({ success: false, error: "Lease not found" });
     }
+    // SECURITY #26 (review round, 6 Dec 2026): a manager may not touch a lease outside his buildings.
+    if (denyIfManagerBuildingDenied(req, res, lease.unit?.buildingId)) return;
 
     const rows = await prisma.leaseTenant.findMany({
       where: { leaseId, isDeleted: false },
@@ -95,6 +98,8 @@ export const addLeaseTenant = async (req: Request, res: Response) => {
     if (!lease) {
       return res.status(404).json({ success: false, error: "Lease not found" });
     }
+    // SECURITY #26 (review round, 6 Dec 2026): a manager may not touch a lease outside his buildings.
+    if (denyIfManagerBuildingDenied(req, res, lease.unit?.buildingId)) return;
 
     const body = parsed.data;
     const role = body.role ?? LeaseTenantRole.CO_TENANT;
@@ -106,6 +111,9 @@ export const addLeaseTenant = async (req: Request, res: Response) => {
         error: "Tenant not found in your company",
       });
     }
+    // SECURITY #26 (review round): nor put a tenant from outside his buildings onto his lease - that
+    // tenant would then pass every tenant check through this lease.
+    if (await denyIfManagerTenantDenied(req, res, body.tenantId)) return;
 
     const dup = await prisma.leaseTenant.findFirst({
       where: { leaseId, tenantId: body.tenantId, isDeleted: false },
@@ -178,6 +186,13 @@ export const addLeaseTenant = async (req: Request, res: Response) => {
   }
 };
 
+/** SECURITY #26 (review round): the building check for a route keyed by a LeaseTenant id. */
+async function denyIfManagerLeaseDenied(req: Request, res: Response, leaseId: string): Promise<boolean> {
+  if (!req.managerScope) return false;
+  const lease = await prisma.lease.findFirst({ where: { id: leaseId }, select: { unit: { select: { buildingId: true } } } });
+  return denyIfManagerBuildingDenied(req, res, lease?.unit?.buildingId);
+}
+
 async function loadLeaseTenantForCompany(
   leaseTenantId: string,
   companyId: string,
@@ -218,6 +233,8 @@ export const updateLeaseTenant = async (req: Request, res: Response) => {
         error: "Lease tenant not found",
       });
     }
+    // SECURITY #26 (review round, 6 Dec 2026): a manager may not touch a lease outside his buildings.
+    if (await denyIfManagerLeaseDenied(req, res, existing.leaseId)) return;
 
     const body = parsed.data;
 
@@ -300,6 +317,8 @@ export const deleteLeaseTenant = async (req: Request, res: Response) => {
         error: "Lease tenant not found",
       });
     }
+    // SECURITY #26 (review round, 6 Dec 2026): a manager may not touch a lease outside his buildings.
+    if (await denyIfManagerLeaseDenied(req, res, existing.leaseId)) return;
 
     if (existing.role === LeaseTenantRole.PRIMARY) {
       return res.status(400).json({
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
diff --git a/apps/api/src/routes/manager/Manager.Routes.ts b/apps/api/src/routes/manager/Manager.Routes.ts
index 449ae53a..83e38084 100644
--- a/apps/api/src/routes/manager/Manager.Routes.ts
+++ b/apps/api/src/routes/manager/Manager.Routes.ts
@@ -3,7 +3,7 @@ import { authenticate } from "@/middlewares/auth";
 import { requireWritableCompany } from "@/middlewares/company-access";
 import { checkRole } from "@/middlewares/roles";
 import { UserRole } from "@prisma/client";
-import { requireManagerScope } from "@/utils/manager-scope";
+import { requireManagerScope, requireManagerTenantVisible } from "@/utils/manager-scope";
 import {
   getManagerCommunication,
   getManagerDashboard,
@@ -103,6 +103,13 @@ router.use("/expenses", expenseRoutes);
 router.use("/inventory", inventoryRoutes);
 router.use("/units-of-measure", unitsOfMeasureRoutes);
 router.use("/suppliers", supplierRoutes);
+// SECURITY #26 (owner's ruling, 6 Dec 2026): the POS routes that name one tenant refuse a tenant outside the
+// manager's buildings. A route guard, not an in-handler call, because shop code may not import pm.
+const posTenantInPath = requireManagerTenantVisible((req) => req.params.tenantId);
+router.get("/pos/tenant-units/:tenantId", posTenantInPath);
+router.get("/pos/ledger/:tenantId", posTenantInPath);
+router.post("/pos/ledger/:tenantId/payments", posTenantInPath);
+router.post("/pos/sales", requireManagerTenantVisible((req) => req.body?.tenantId));
 router.use("/pos", posRoutes);
 router.use("/financial/owner-payments", ownerPaymentsRouter);
 router.use("/financial", financialRoutes);
diff --git a/apps/api/src/utils/manager-scope.ts b/apps/api/src/utils/manager-scope.ts
index 884e5c8e..e60b6df4 100644
--- a/apps/api/src/utils/manager-scope.ts
+++ b/apps/api/src/utils/manager-scope.ts
@@ -2,6 +2,7 @@ import { NextFunction, Request, Response } from "express";
 import type { Prisma } from "@prisma/client";
 import { UserRole } from "@prisma/client";
 import prisma from "@/lib/prisma";
+import logger from "@/utils/logger";
 import type { AuthRequest } from "@/middlewares/auth";
 import { getCompanyIdOrRespond } from "@/utils/company-context";
 import type { ReportScope } from "@/services/report/types";
@@ -234,8 +235,21 @@ export function managerTenantVisibleWhere(
   const ids = req.managerScope?.buildingIds;
   if (!ids?.length) return undefined;
   const buildingId = ids.length === 1 ? ids[0] : { in: ids };
+  // THE ORDER OF THE TWO ARMS IS LOAD-BEARING ON MongoDB (SECURITY #26 review, 6 Dec 2026). Prisma
+  // 6.12's MongoDB connector emits one $lookup per arm into the SAME alias (`LeaseTenantToTenant`), and
+  // the later stage overwrites the earlier. With `some` first, the `none` arm's lookup (which joins no
+  // Unit) won, and the `some` arm's `$size: "$$elem.LeaseToUnit"` read a missing field: every manager
+  // request through this filter answered 500 on MongoDB (issue #25) unless the tenant had no lease.
+  // With `none` first, the `some` arm's lookup - the one that also joins Lease -> Unit - is the one
+  // that survives, and the `none` arm only reads fields that lookup carries too. PostgreSQL does not
+  // care. Pinned by src/utils/manager-scope-arms.mongo.test.ts: do not reorder these arms.
   return {
     OR: [
+      {
+        leaseTenants: {
+          none: { isDeleted: false, lease: { isDeleted: false } },
+        },
+      },
       {
         leaseTenants: {
           some: {
@@ -247,11 +261,6 @@ export function managerTenantVisibleWhere(
           },
         },
       },
-      {
-        leaseTenants: {
-          none: { isDeleted: false, lease: { isDeleted: false } },
-        },
-      },
     ],
   };
 }
@@ -285,6 +294,41 @@ export async function denyIfManagerTenantDenied(
   return false;
 }
 
+/**
+ * SECURITY #26 (the owner's ruling of 6 December 2026): `denyIfManagerTenantDenied` as a ROUTE GUARD,
+ * for handlers whose area may not import this module - the shop's POS handlers
+ * (src/controller/admin/pos/**; "shop may not read pm", src/architecture/code-area-map.ts). Mounted on
+ * the manager mount only (routes/manager/Manager.Routes.ts, a composition root), so an administrator
+ * never meets it. The placement is the in-handler one: a tenant that is not a live Tenant of the
+ * Company is left to the handler, which answers its own 404 / 400 exactly as before; a tenant that is
+ * one, but not in the manager's buildings, gets the siblings' 403.
+ */
+export function requireManagerTenantVisible(pickTenantId: (req: Request) => unknown) {
+  const guard = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
+    try {
+      const scope = req.managerScope;
+      const raw = pickTenantId(req);
+      if (scope && raw !== undefined && raw !== null && String(raw) !== "") {
+        const tenantId = String(raw);
+        const exists = await prisma.tenant.findFirst({
+          where: { id: tenantId, companyId: scope.companyId, isDeleted: false },
+          select: { id: true },
+        });
+        if (exists && (await denyIfManagerTenantDenied(req, res, tenantId))) return;
+      }
+    } catch (fault) {
+      // It stands in for the in-handler call the shop's handlers cannot make, so it fails as those
+      // handlers fail (log, then a readable 500) and writes nothing: no alarm row, because a refused
+      // read must not write - the A/B lanes' drift step measures exactly that.
+      logger.error("requireManagerTenantVisible: the manager tenant check failed", fault);
+      if (!res.headersSent) res.status(500).json({ success: false, error: "Failed to check tenant access" });
+      return;
+    }
+    next();
+  };
+  return Object.assign(guard, { securityGuard26: true as const });
+}
+
 export function managerReportScope(
   req: Request,
   res: Response,
```

## The tests to run

1. Copy the three test files from this branch into the same paths of the live code:
   - `apps/api/src/controller/manager/manager-tenant-scope.i26.test.ts` (part 1);
   - `apps/api/src/controller/manager/manager-lease-scope.i26.test.ts` (part 3);
   - `apps/api/src/utils/manager-scope-arms.mongo.test.ts` (part 2).

   The first two need `src/test-support/fake-prisma.ts`, which the live code's test suite already has.
2. BEFORE the patch, `cd apps/api && npx vitest run src/controller/manager/manager-tenant-scope.i26.test.ts src/controller/manager/manager-lease-scope.i26.test.ts`
   gives **21 + 8 failed** (every refusal fails).
3. Part 2 cannot be shown by those two tests. FakePrisma evaluates `some` / `none` / `OR` in memory and never
   builds a MongoDB `$lookup`, so it answers the same under either arm order. Run the third test against a
   THROWAWAY local mongod (never the live database; it creates and drops its own database
   `i26_manager_scope_arms_test`, and refuses any host but 127.0.0.1):
   `TIER2_INDEX_TEST_URL="mongodb://127.0.0.1:<port>/?replicaSet=rs0&directConnection=true" npx vitest run src/utils/manager-scope-arms.mongo.test.ts`.
   Before the patch: **4 failed, 6 passed**. In-scope, out-of-scope, two-building and list reads all throw.
4. Apply the patch and run all three again: **29 + 11 + 10 passed**. Then `npx tsc --noEmit` in `apps/api` -> exit 0.

## Before / after, measured on the MongoDB side

Measured on MongoDB 8.2.5, which is what the live system runs on. The application code ran in the A/B
harness against the `m2-tenancy-people` fixture on a throwaway mongod. The manager is sahra.manager, who is
assigned 1 building. "Lease-less" is a Tenant planted with no LeaseTenant. The raw output is in
`measure-mongo-arm.txt`.

- **Before:** the branch with part 1 only and the arms in the old order (d0d37996). This is what the first
  version of this file proposed to apply.
- **After:** all three parts.

| tenant | route (manager) | before (part 1 only, old arm order) | after (all three parts) |
|---|---|---|---|
| in his building | `GET /manager/tenants/:id`, `/documents`, `/leases` | **500** `Failed to fetch tenant` / `Failed to list documents` / `Failed to list leases` | **200** with the data |
| in another building | the same three | **500** (same bodies) | **403** `Tenant is not in your assigned buildings` |
| lease-less | the same three | 200 | 200 |

The A/B lanes measured the same on every manager request of the fixed routes they drive. MongoDB and
PostgreSQL gave identical status codes (in-building / outside):

- documents: 200 x32 / 403 x32
- payment-context: 200 x6 / 403 x6
- POS tenant-units: 200 x7 / 403 x3 (plus one 404 on both)
- POS ledger: 200 x7 / 403 x3 (plus one 404 on both)
- tenant-history: 200 x12 / 403 x2
- tenant-statement: 200 x8 / 403 x2

Today's live system, with none of the patch, answers 200 for the other building's tenant on the eleven
routes of part 1. That is the leak, shown red by the test.

**The lease's own `tenants[]` (rows 18-19), measured on MongoDB.** The application's handlers ran on a fresh
copy of the shared fixture (`measure-mongo-arm-lease-tenants.txt`, `scripts/m2/probe-security-26-lease-tenants.ts`),
as hassan.manager, with a tenant whose every lease is outside his buildings:

| step | without rows 18-19 (989dcb51) | with them |
|---|---|---|
| GET that tenant's documents | 403 | 403 |
| PUT his own lease with `tenants:[that tenant]` | **200**, the tenant is now on his lease | **403**, nothing written |
| GET that tenant's documents again | **200** - the leak | 403 |
| POST a lease on his vacant unit with `tenants:[that tenant]` | **201**, lease created | **403**, no lease |

The write routes (document upload, POS payment and sale, users create/update, the lease routes) are not
driven by a lane. Their refusals are shown by the two FakePrisma tests. Their MongoDB query is the same
`managerTenantVisibleWhere` (or `lease.findFirst` with no relation filter), so the swap covers them as well.

## Why the arm swap (the real MongoDB cause)

The first version of this file said that on MongoDB the patch answers 500 to "every manager request",
because of "a connector failure". That was wrong, and so was its recommendation to apply part 1 alone and
accept the 500s.

Prisma 6.12's MongoDB connector turns each `leaseTenants` relation filter into its own `$lookup`, all under
ONE alias (`LeaseTenantToTenant`). The later stage overwrites the earlier. In the old order -
`OR[ some(lease -> unit in his buildings), none(live lease) ]` - the `none` lookup, which joins no Unit,
won. The `some` arm then evaluated `$size: "$$elem.LeaseToUnit"` on a field that was not there: "The
argument to $size must be an array, but was of type: missing". So the query failed for EVERY tenant who
has a lease, inside his buildings or not. A tenant with no lease never reached that branch and was
answered (200).

With `none` first, the lookup that survives is the `some` arm's, which also joins Lease -> Unit, and the
`none` arm reads only fields that lookup carries too. PostgreSQL does not care about the order.

Measured with the A/B lanes on this branch (the same code on MongoDB 8.2 and PostgreSQL 16, loaded from one
fixture), MongoDB and PostgreSQL now agree on every manager request of the fixed routes the lanes drive:
documents, payment-context, POS tenant-units and ledger, and the tenant reports. They also agree on
`GET /manager/tenants`, `/tenants/:tenantId` and `/tenants/:tenantId/leases`, which answered 500 on MongoDB
before (issue #25).

**Recommendation, taken:** apply all three parts together. Part 1 without part 2 closes the leak by failing
closed (500s, including for the manager's own tenants). Part 1 without part 3 leaves the bypass open.
