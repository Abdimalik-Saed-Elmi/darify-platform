# Backend HTTP layer conventions

Area: `Backend/src/index.ts`, `Backend/src/routes/`, `Backend/src/controller/`, `Backend/src/middlewares/`, `Backend/src/validation/`.
Written by the cartographer on 2026-11-06. It describes the code as it is, not as it should be. Read it with `CONTEXT.md` and `docs/decisions/`. ADR-008 (read-only/wind-down), ADR-012 (Unit History is separate from the audit log) and ADR-015 (Role Assignments) are the ones that bear on this layer.

Recency caveat: there is no git history, and every controller has the same mtime (2026-10-15), so "most recent" below is inferred from subject matter. The books, Cash & Bank, stock/supplier and bulk-utility-bill code is the newest feature work, as the comments in `routes/admin/index.ts` show.

---

## 1. Application bootstrap (`Backend/src/index.ts`)

Middleware order, top to bottom:

| # | Line | Middleware | Notes |
|---|---|---|---|
| 1 | 44 | `app.set("trust proxy", 1)` | behind nginx |
| 2 | 137 | `helmet({ contentSecurityPolicy: … })` | |
| 3 | 177 | `cors(corsOptions)` | whitelist from `FRONTEND_URL`, `ADMIN_URL`, `AGENCY_URL`, `CORS_ORIGIN` (comma list). Allows the `X-Utility-Company-Id` header |
| 4 | 200 | `morgan(...)` | coloured console line per request |
| 5 | 210 | `limiter` | **100 requests / 15 min / IP for the whole API**, Redis-backed when Redis is up. Skips `/notifications/messages`, `/webhooks/`, `/admin/settings/`, `/global/settings/` |
| 6 | 211 | `express.json({ limit: "50mb", verify })` | keeps `rawBody` only for `/webhooks/waafipay` (signature check) |
| 7 | 222–223 | `urlencoded`, `cookieParser` | |
| 8 | 227 | `sanitizeAll` | HTML-escapes every string in body, query and params (skips webhooks) |
| 9 | 230 | `apiLogger` | |
| 10 | 233 | `GET /health` | `{ status: "OK", timestamp, uptime }` |
| 11 | 242 | `fileUploadErrorHandler` | 4-arg error handler. **Mounted before the routes; see Observations** |
| 12 | 245–257 | route mounts | below |
| 13 | 263 | 404 handler | `{ error: "Route not found", path }`, no `success` key |
| 14 | 277 | global error handler | 500 `{ error: "Something went wrong!", message }`. `message` is `err.message` only in development |

Route mounts (`index.ts:245-257`):

```ts
app.use("/api/v1/webhooks/hormuud", hormuudWebhookRoutes);
app.use("/api/v1/webhooks/waafipay", waafipayWebhookRoutes);
app.use("/api/v1/webhooks/waafipay/platform", waafipayPlatformWebhookRoutes);

app.use("/api/v1/auth", authRouter);
app.use("/api/v1/settings", settingsRoutes);
app.use("/api/v1/global", globalRoutes);
app.use("/api/v1/admin", adminRoutes);
app.use("/api/v1/manager", managerRoutes);
app.use("/api/v1/tenant", tenantPortalRoutes);
app.use("/api/v1/property-owner", propertyOwnerRoutes);
app.use("/api/v1/utility", utilityRoutes);
```

Every API path is under `/api/v1`. There is no other versioning.

---

## 2. Routes organised by audience

### 2.1 The audience routers

Each audience has one root router. The root applies authentication, the read-only guard and the role check once, with `router.use(...)`. Child route files carry **no** auth of their own.

| Audience | Mount | Root file | Guards applied on the root, in order |
|---|---|---|---|
| Company admin | `/api/v1/admin` | `routes/admin/index.ts` | `authenticate` → `requireWritableCompany` → `authorize(UserRole.ADMIN)` |
| Building manager | `/api/v1/manager` | `routes/manager/Manager.Routes.ts` | `authenticate` → `requireWritableCompany` → `checkRole([UserRole.MANAGER])` → `requireManagerScope` |
| Property owner portal | `/api/v1/property-owner` | `routes/property-owner/PropertyOwner.Routes.ts` | `authenticate` → `requireWritableCompany` → `checkRole([UserRole.PROPERTY_OWNER])` |
| Tenant portal | `/api/v1/tenant` | `routes/tenant/TenantPortal.Routes.ts` | `authenticate` → `requireWritableCompany` → `checkRole([UserRole.TENANT])` |
| Utility Provider portal | `/api/v1/utility` | `routes/utility/index.ts` | `authenticate` → `requireWritableCompany` → `checkRole([UserRole.UTILITY_ADMIN])` |
| Platform (global admin) | `/api/v1/global` | `routes/global/index.ts` | `authenticate` → `authorize(UserRole.GLOBAL_ADMIN)` (no read-only guard) |
| Account settings (any logged-in user) | `/api/v1/settings` | `routes/settings/settings.Routes.ts` | `authenticate` plus a per-route `passwordOtpLimiter` (20 / 15 min) |
| Auth | `/api/v1/auth` | `routes/authRoutes.ts` | per route: `authLimiter` (10 / 15 min) on `/login` and `/verify-otp`; `authenticate` on `/profile` and `/refresh`; `optionalAuth` on `/check`; `/logout` is public |
| Public webhooks | `/api/v1/webhooks/*` | `routes/public/*.routes.ts` | none. Each controller authenticates the caller itself (WaafiPay HMAC signature on `rawBody`; Hormuud `?token=` matched against `dlrWebhookSecret`) |

Example (`routes/admin/index.ts:69-76`):

```ts
const adminRoutes = Router();
adminRoutes.use(authenticate);
adminRoutes.use(requireWritableCompany);
adminRoutes.use(authorize(UserRole.ADMIN));
```

Example (`routes/manager/Manager.Routes.ts:58-61`):

```ts
router.use(authenticate);
router.use(requireWritableCompany);
router.use(checkRole([UserRole.MANAGER]));
router.use(requireManagerScope);
```

Two role guards exist that do the same thing and return byte-identical 403 bodies: `authorize(...roles)` in `middlewares/auth.ts:181` (variadic; used by admin and global) and `checkRole([roles])` in `middlewares/roles.ts:7` (array; used by manager, tenant, owner and utility).

### 2.2 Mounting a route file

**Pattern A: sub-router mounted by resource path (majority; admin, manager, global sub-routes, utility sub-routes).** A route file creates `Router()`, wires verbs to controller functions, and `export default`s it. The audience root mounts it:

```ts
// routes/admin/tenant/Tenant.Routes.ts
const router = Router();
router.get("/", listTenants);
router.post("/", createTenant);
router.post("/import", importTenantsBulk);
router.post("/:tenantId/create-user", createTenantUser);
router.get("/:tenantId", getTenant);
router.put("/:tenantId", updateTenant);
router.delete("/:tenantId", deleteTenant);
export default router;

// routes/admin/index.ts:101
adminRoutes.use("/tenants", tenantRoutes);
```

**Nested resources** mount a separate router whose path carries the parent id, and the child uses `Router({ mergeParams: true })`. All ten nested routers checked have `mergeParams`: `LeaseUnderUnit`, `OwnershipUnderUnit`, `OwnerBootstrap`, `UnitOwnerExtras`, `LeaseUnderTenant`, `TenantDocuments`, `LeaseTenant`, `RentSchedule`, `LeaseDocuments`, `BranchUsers`. The parent mounts the specific path before the generic one, and the code says so in a comment:

```ts
// routes/admin/index.ts:82-90
// Units (company-wide read) + ownership — mount specific paths before generic `/units`
adminRoutes.use("/units/:unitId/leases", leaseUnderUnitRoutes);
adminRoutes.use("/units/:unitId/ownerships", ownershipUnderUnitRoutes);
...
adminRoutes.use("/units", unitCompanyRoutes);   // line 108
```

**Pattern B: one route file exports several routers**, either as factory output or as named exports:

```ts
// routes/admin/building/Building.Routes.ts
export const buildingCoreRoutes = buildCoreRoutes(false);
export const managerBuildingCoreRoutes = buildCoreRoutes(false, { allowCreate: false });
export const branchCoreRoutes = buildCoreRoutes(true);   // ":branchId" legacy alias
export const buildingUnitsRoutes = buildUnitsRoutes();
export const buildingMaintenanceRoutes = buildMaintenanceRoutes();
```

`routes/admin/lease/LeaseTenant.Routes.ts` (`leaseTenantsUnderLeaseRouter`, `leaseTenantsByIdRouter`), `routes/admin/rent/RentSchedule.Routes.ts` and `routes/admin/owner/UnitOwnerExtras.Routes.ts` follow the same named-export style.

**Pattern C: verbs wired straight on the audience root (no sub-router).** Used by `routes/global/index.ts` for companies and users, `routes/utility/index.ts`, and all of the tenant and property-owner portals.

**The manager portal reuses the admin route files.** `Manager.Routes.ts` imports some 30 admin routers (`@/routes/admin/tenant/Tenant.Routes`, `@/routes/admin/financial/Financial.Routes`, …) and mounts them at the same relative paths. Manager restriction is therefore *not* in the routes. It happens inside each shared controller through `req.managerScope` (§5.3). The one routing-level difference is `managerBuildingCoreRoutes`, where `POST /` returns 403 `MANAGER_CREATE_BUILDING_FORBIDDEN`.

**Legacy aliases.** "Branch" is the old name for Building. `routes/admin/branch/Branch.Routes.ts` is one line, `export { branchCoreRoutes as default } from "../building/Building.Routes";`, and `controller/admin/branch/Branch.Controller.ts` only re-exports building handlers (`getAllBuildings as getAllBranches`, …). `BranchReport.Controller.ts` is an empty file.

### 2.3 URL style: two conventions

| Style | Where | Example |
|---|---|---|
| REST resource style: plural noun, `:xxxId` param named after the resource, sub-actions as `POST /:id/verb` or `PATCH /:id/verb` | admin, manager, tenant, owner, utility (majority) | `POST /leases/:leaseId/terminate`, `PATCH /leases/:leaseId/archive`, `POST /bills/:billId/send` |
| Verb-in-path RPC style, singular noun, `:id` | `routes/global/index.ts` company and user routes | `POST /company/setup`, `GET /company/get`, `GET /company/get-by-id/:id`, `PUT /company/update/:id`, `DELETE /user/delete/:id` |

Upload routes in the admin area put the verb first: `POST /buildings/upload/:buildingId/image`, `POST /units/upload/:unitId/gallery`.

### 2.4 File naming

| Pattern | Count | Example |
|---|---|---|
| `PascalCase.Routes.ts` | 46 (majority) | `routes/admin/lease/Lease.Routes.ts` |
| `kebab.Routes.ts` | 14 | `routes/admin/setting/company-profile.Routes.ts` |
| `camelRoutes.ts` | 11 | `routes/global/billingRoutes.ts`, `routes/authRoutes.ts` |
| `x.routes.ts` (lower-case) | 3 | `routes/public/hormuudWebhook.routes.ts` |
| `DashboardRoutes.ts` (no dot) | 1 | `routes/admin/dashboard/DashboardRoutes.ts` |
| `index.ts` | 4 | audience roots |

Controllers: `XController.ts` is the majority (100). `X.Controller.ts` appears 8 times (`CompanyUsers.Controller.ts`, `BranchUsers.Controller.ts`, `Chat.Controller.ts`, `settings/*.Controller.ts`). Helpers also live in the controller tree (`controller/utility/utility.helpers.ts`, `controller/admin/utility/utility-company.helpers.ts`). One file name is misspelled: `controller/admin/setting/WaafiIntegrarion.ts`.

Folder layout mirrors the audience: `routes/<audience>/<feature>/` ↔ `controller/<audience>/<feature>/` ↔ `validation/<audience>/<feature>/`.

---

## 3. Controller shape

### 3.1 The standard skeleton (majority)

Every handler is an exported `async (req, res) => { try { … } catch { … } }` arrow function. It never calls `next(err)`. The steps run in this order:

1. `const companyId = getCompanyIdOrRespond(req, res); if (!companyId) return;`. Used in 66 controller files.
2. Check the path param exists (`return res.status(400).json({ success: false, error: "Lease ID required" })`).
3. `schema.safeParse(req.body | req.query)`, and on failure return 400 (§4).
4. Check ownership in the company: `assertXInCompany(id, companyId)` (service or util), 404 when missing.
5. Manager scope check: `denyIfManager…Denied(req, res, …)` (§5.3).
6. The work: Prisma calls, service calls, or both.
7. `createAuditLog({...})` for mutations (§6).
8. `return res.status(200|201).json({ success: true, data, message? })`.
9. `catch`: `logger.error(...)`, then either map known errors to 4xx or return 500 `{ success: false, error: "Failed to …" }`.

Example (`controller/admin/lease/LeaseController.ts:63-160`, `listLeases`): `getCompanyIdOrRespond` → `leaseListQuerySchema.safeParse(req.query)` → builds `Prisma.LeaseWhereInput` with `...(managerLeaseUnitWhere(req) ?? {})` → `prisma.lease.findMany` + `prisma.lease.count` inside `Promise.all` → `{ success, data, pagination }`.

### 3.2 Three controller styles, compared

| Style | Examples | What the controller does itself | What it delegates |
|---|---|---|---|
| **Fat controller** (majority by line count) | `controller/admin/financial/PaymentController.ts` (1279 lines, 22 Prisma call sites), `InvoiceController.ts` (1246), `LeaseController.ts` (1204), `TenantController.ts` (1067), `InventoryController.ts` (1306), `global/system-fee/SystemFeePaymentController.ts` (1519 lines, 55 Prisma call sites, no service imports) | where-clause building, Prisma reads and writes, `$transaction`s, rounding, business rules, audit | a few service helpers (`assertLeaseInCompany`, `runCreateLeaseTransaction`, `computeOutstandingBulk`) |
| **Mixed: local `parse`/`fail` helpers, service-owned writes** | `controller/admin/financial/OwnerInvoiceController.ts` | Zod parse through a local `parse()` helper, list `where` building, response shaping | create, cancel, generate and record-payment all go to `services/owner-invoice/*`; typed `OwnerInvoiceError` is mapped to `error.status` |
| **Thin controller over a service (newest work)** | `controller/admin/accounting/AccountingController.ts` (wraps every handler in `handle(name, work)`), `controller/admin/supplier/SupplierController.ts`, `SupplierAccountController.ts`, `utility/BulkUtilityBillController.ts`, `inventory/UnitsOfMeasureController.ts` | resolve `companyId`, coerce query strings, map rule errors to 400 | all validation and persistence. For example, `create(companyId, req.body ?? {})` passes the **raw body** to `services/supplier/supplier.service.ts`, which throws rule errors that `supplierRuleMessage(error)` turns into 400s |

The thin `handle` wrapper (`AccountingController.ts:55-76`):

```ts
function handle(name, work) {
  return async (req, res) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const out = await work(req, companyId);
      return res.status(out.status ?? 200)
        .json({ success: true, data: out.data, ...(out.message ? { message: out.message } : {}) });
    } catch (error) {
      const message = ruleMessage(error);
      if (message) {
        const status = /^(Ledger Account|Journal Entry|Manual Journal) not found/.test(message) ? 404 : 400;
        return res.status(status).json({ success: false, error: message });
      }
      ...
      return res.status(500).json({ success: false, error: `Failed to ${name}` });
```

Only 16 of the 111 controller files have zero direct `prisma.` calls.

### 3.3 Business logic, rounding and Prisma in controllers

**Prisma `$transaction` opened directly in controllers** (14 files): `BranchUsers.Controller.ts`, `BuildingUnitController.ts`, `FacilityCompanyController.ts`, `PayrollController.ts`, `LeaseController.ts`, `OwnerController.ts`, `UnitAssignmentController.ts`, `TenantController.ts`, `CompanyUsers.Controller.ts`, `UtilityCompanyController.ts`, `AuditLogController.ts`, `CompanyController.ts`, `SystemFeeController.ts`, `SystemFeePaymentController.ts`. Examples:
- `LeaseController.ts:873`: array-form `prisma.$transaction([ prisma.leaseTenant.updateMany(...), ... ])` in delete.
- `TenantController.ts:622`: interactive `prisma.$transaction(async (tx) => { … })` for bulk import. `TenantController.ts:913` creates a User and links it, with `bcrypt.hash` in the controller.

**Money rounding in controllers** (`Math.round(x * 100) / 100`). ADR-010 says this belongs once, at posting:
- `InvoiceController.ts:108`: `function round2(n) { return Math.round(n * 100) / 100; }`
- `PosController.ts:23`: `const roundCurrency = (n: number) => Math.round(n * 100) / 100;`
- `TenantController.ts:726`: `const roundCurrency = (value: number) => Math.round(value * 100) / 100;`
- `PaymentController.ts:1256`: `leaseOutstandingTotal = Math.round(sum * 100) / 100;`
- `OwnerProfileController.ts:188`: `monthlyTotal: Math.round(monthlyServiceCharge * 100) / 100`
- `BuildingUnitController.ts:47`: sq ft → m² conversion rounded to 2 dp.
- Ratio rounding to 3 dp for occupancy: `BuildingController.ts:933`, `DashboardController.ts:331`.

**Business rules in controllers.** Example: the bulk-payment loop in `PaymentController.ts:~700-770` validates each row against the invoice's remaining balance with a float epsilon (`if (body.amount > balanceLeft + 1e-9)`) and decrements an in-memory `remainingBalance` map. That is payment-allocation logic in the HTTP layer.

**Error-message sniffing to choose a status** (`LeaseController.ts:396-405`):

```ts
const msg = error instanceof Error ? error.message : "Failed to create lease";
if (msg.includes("already") || msg.includes("PRIMARY") || msg.includes("not found") ||
    msg.includes("inactive") || msg.includes("not available")) {
  return res.status(400).json({ success: false, error: msg });
}
```

The alternative is typed errors from services with `instanceof`: `WaafiPayInvoiceError` (6 uses), `PlanLimitError` (6), `OwnerInvoiceError` (3), `JournalRuleError` (3), `UtilityChargeError` (2), `StockAccessError`, `PromoCodeError`, `PaymentDeleteError`. Some are also mapped by "rule message" helpers (`cashAndBankRuleMessage`, `supplierRuleMessage`). There is no shared HTTP error class: `utils/errors.ts` (`AppError`) and `utils/errorHandler.ts` (`handleError`) exist but are referenced nowhere.

### 3.4 Request typing

The typing is inconsistent. 32 controller files declare their own `interface Request extends ExpressRequest { user?: {...} }` (e.g. `LeaseDocumentController.ts:9`), 26 import `AuthRequest` from `@/middlewares/auth`, and 7 import from `@/types/authTypes`. Many use plain express `Request` and read `(req as any).user`, as `utils/company-context.ts:4` itself does.

Logging in controllers: `@/utils/logger` (72 files) is the majority. `console.error` still appears in 33 files. `index.ts` and the middlewares use `@/lib/logger`.

---

## 4. Validation

### 4.1 Library and location

- **Zod** (`"zod": "^4.0.17"`) is the only validation library in use. `express-validator` is in `package.json` but referenced only by the dead `utils/errorHandler.ts`.
- Schemas live in `Backend/src/validation/<audience>/<feature>/<Feature>Validation.ts` (29 of the 30 files start with `import { z } from "zod"`). Names follow `<entity><Action>Schema`: `leaseListQuerySchema`, `leaseCreateSchema`, `leaseUpdateSchema`, `buildingListQuerySchema`, `tenantListQuerySchema`.
- **Validation runs inside the controller**, never as route middleware. No route file applies a validation middleware. The controller calls `schema.safeParse(req.body)` or `schema.safeParse(req.query)` (`.parse` with a caught `ZodError` appears twice).
- Some schemas are declared inline in the controller instead: `global/audit/AuditLogController.ts:20-37` (`auditLogSearchSchema`), `UtilityChargeController.ts` (6 inline `z.object`), `SystemFeeController.ts`, `AuthController.ts`, `CompanyUsers.Controller.ts`, `WaafiIntegrarion.ts`.
- The thin service-backed controllers have no Zod at all. They pass `req.body` to a service that validates by throwing rule errors (`SupplierController`, `SupplierAccountController`, `BulkUtilityBillController`, `AccountingController`). Others read `req.body` with no schema at all (`ExpenseController.ts:174` `const { name, description, ledgerAccountId } = req.body;`, `LeaseDocumentController.ts`, `TenantDocumentController.ts`, `PdfSettingsController.ts`, `NotificationSettingsController.ts`, `AutomationSettingsController.ts`, `PlatformWaafiPaySettingsController.ts`, `UtilityPdfSettingsController.ts`).
- Schemas coerce query strings: `z.coerce.number()`, `z.coerce.date()`, and booleans through `z.enum(["true","false"]).transform(...)` (`BuildingValidation.ts:40-45`) or a `boolFromQuery` helper (`LeaseValidation.ts`).
- Apparently unused schema files (no importer found): `validation/complaints/ComplaintValidation.ts`, `validation/global/CommissionValidation.ts`, `validation/global/ReportsValidation.ts`.

### 4.2 Validation error response shapes (status is always 400)

| Shape | Count | Where |
|---|---|---|
| `{ success: false, error: parsed.error.flatten().fieldErrors }`. **`error` is an object** `{ field: string[] }`, not a string | ~162 (majority) | Lease, Building, Tenant, Payment, Invoice, OwnerInvoice (`parse()` helper), most admin controllers |
| `{ success: false, error: "Invalid query", details: parsed.error.flatten() }` | 23 | `AdminReportController.ts`, `AdminCommunicationReportController.ts`, `GlobalReportController.ts` |
| `{ success: false, error: "Validation failed", details: parsed.error.format() }` | ~13 | `controller/utility/*`, `CompanyProfileController.ts` |
| `{ success: false, errors: validation.error.format() }` (plural key, no `error`) | ~13 | `AuditLogController.ts`, `CompanyController.ts`, `UserController.ts`, `AuthController.ts`, `SystemFeeController.ts`, `settings/*` |
| `{ success: false, error: first?.message \|\| "Validation failed", details: validation.error.format(), code: "VALIDATION_ERROR" }` | 1 | `settings/PasswordResetOtp.Controller.ts:152` |
| service rule error → `{ success: false, error: "<human message>" }` | thin controllers | `SupplierController`, `AccountingController` |

So a client must handle `error` as either a string or an object, and look for details under `details` or `errors`.

### 4.3 Other input handling

- `sanitizeAll` (`middlewares/sanitize.ts`) HTML-escapes every string in the JSON body, query and params *before* validation. HTML-bearing keys (email templates) are scrubbed instead of escaped (`lib/sanitize.ts`, `HTML_CONTENT_KEYS`).
- File content is validated by magic bytes in `validateUploadedFileContent` (§7).

---

## 5. Auth, roles and company scoping

### 5.1 `authenticate` (`middlewares/auth.ts:41-175`)

1. The token is read from the `auth_token` cookie first, then `Authorization: Bearer …`.
2. It is checked against the Redis/DB blacklist (`checkTokenBlacklist`).
3. `jwt.verify`. The JWT's `buildingId`/`branchId` are ignored ("hydrated from DB").
4. The user is reloaded from the DB on **every request**, with `company { isActive }`. A deleted user gets 401 `USER_NOT_FOUND`; an inactive one gets 403 `USER_INACTIVE`.
5. `resolveCompanyAccessForUser(...)` sets `req.companyAccess` (the read-only mode, §5.4).
6. `resolveStaffBuildingIdsForUser(user.id)` sets `req.user.buildingIds` from `StaffAssignment`.
7. It sets `req.user = { id, email, name, role, companyId, buildingIds }`.

Each request therefore runs at least three DB lookups before the controller: the user, the company and membership (plus platform settings for `expiringSoonDays`), and the staff assignments.

Auth error envelope, used across all auth/role middleware:

```json
{ "success": false, "error": "Access denied. No token provided.", "code": "NO_TOKEN" }
```

Codes and statuses: `NO_TOKEN` 401, `CONFIG_ERROR` 500, `TOKEN_REVOKED` 401, `USER_NOT_FOUND` 401, `USER_INACTIVE` 403, `INVALID_TOKEN` 401, `TOKEN_EXPIRED` 401, `AUTH_ERROR` 500, `NOT_AUTHENTICATED` 401, `INSUFFICIENT_PERMISSIONS` 403 (+ `required`, `current`), `COMPANY_READ_ONLY` 403 (+ `reason`), `MANAGER_NO_BUILDING` 403, `BUILDING_ACCESS_DENIED` 403.

`optionalAuth` (`auth.ts:254`) is used only on `GET /auth/check`. It skips the blacklist check, the `isDeleted`/`isActive` checks and the company access resolution.

### 5.2 Roles

`User.role` (`UserRole` enum) is the only permission axis: `GLOBAL_ADMIN`, `ADMIN`, `MANAGER`, `PROPERTY_OWNER`, `TENANT`, `UTILITY_ADMIN`. Each audience root admits exactly one role (§2.1). ADMIN cannot call `/manager/*` and MANAGER cannot call `/admin/*`, even though they share handlers. ADR-015's Role Assignments do not exist yet.

### 5.3 Company scoping and manager building scoping

**The company comes from the logged-in user, never from the request.** `utils/company-context.ts`:

```ts
export const getCompanyIdOrRespond = (req: Request, res: Response): string | null => {
  const companyId = (req as any).user?.companyId
  if (!companyId) {
    res.status(400).json({ success: false, error: 'Company ID required' })
    return null
  }
  return companyId
}
```

Every query then adds `companyId` to its `where` (`{ companyId, isDeleted: false, ... }`), or calls an `assertXInCompany(id, companyId)` helper (`assertLeaseInCompany`, `assertUnitInCompany`, `assertTenantInCompany`) and returns 404 on a miss.

The middleware-based alternatives `requireCompanyAccess` (`auth.ts:211`), `checkCompanyAccess` and `checkBranchAccess` (`roles.ts:337`, `:382`) compare a `companyId` taken from params, body or query with the user's. **None of them is mounted anywhere.**

**Manager scope** (`utils/manager-scope.ts`). `requireManagerScope` resolves `req.managerScope = { companyId, buildingIds }` from the user's StaffAssignments, filtered to live buildings of the company. Shared admin controllers then branch on its presence:
- `denyIfManagerBuildingDenied(req, res, buildingId)`, `denyIfManagerUnitDenied`, `denyIfManagerLeaseDenied`, `denyIfManagerTenantDenied`: each returns `true` after sending 403 `BUILDING_ACCESS_DENIED`.
- `managerLeaseUnitWhere(req)`, `managerTenantVisibleWhere(req)`, `managerBuildingIdFilter`, `applyManagerBuildingId`: spread into Prisma `where`s.
- Inline: `if (req.managerScope?.buildingIds?.length) where.id = { in: req.managerScope.buildingIds };` (`BuildingController.ts`, `getAllBuildings`).
- Behaviour switches: `CompanyUsers.Controller.ts:45` `rolesForRequest(req)` returns `MANAGER_CREATABLE_ROLES` when `req.managerScope` is set, and blocks Admin roles with 403 `MANAGER_ADMIN_ROLE_FORBIDDEN`.

These checks are present in 20 admin controllers, the most in `LeaseController` (16), `InvoiceController` (15), `ExpenseController` (15), `UtilityChargeController` (12), `PaymentController` (11) and `BuildingController` (11). They are **absent** from several controllers the manager router still reaches (see Observations).

**Tenant and owner portals** scope by the user: `tenantProfileForUser(userId, companyId)` finds the `Tenant` whose `userId` matches, and `assertLeaseAccessForTenant(leaseId, tenantId, companyId)` goes through `leaseTenant` (`controller/tenant/TenantPortalController.ts`). When there is no profile, the controller returns `200 { success: true, data: { hasProfile: false, … } }` rather than an error.

**Utility portal** scopes by `resolveUtilityContext(req, res)` (`controller/utility/utility.helpers.ts:108`). It loads the UTILITY_ADMIN's assigned `utilityCompanyIds` and picks the active one from the `X-Utility-Company-Id` header (`pickRequestedCompanyId`), falling back to the default. It also backfills `utilityCompanyIds` with a `prisma.user.update`, even on GET requests.

### 5.4 Read-only mode for expired memberships (`auth.ts:126`, `middlewares/company-access.ts`, `utils/company-access.ts`)

`authenticate` computes `req.companyAccess` with `resolveCompanyAccessForUser`:
- `GLOBAL_ADMIN` or no `companyId` → `{ readOnly: false }`.
- Company inactive → `{ readOnly: true, reason: "COMPANY_DISABLED" }`.
- Company missing or deleted → `readOnly: true, reason: "COMPANY_NOT_FOUND"`.
- No `currentMembership` → writable.
- `deriveMembershipStatus(endDate, expiringSoonDays, stored)`: CANCELLED stays CANCELLED; `endDate < now` → EXPIRED → `{ readOnly: true, reason: "MEMBERSHIP_EXPIRED" }`; within `expiringSoonDays` (platform setting, default 5) → EXPIRING_SOON (still writable).

`requireWritableCompany` then blocks POST, PUT, PATCH and DELETE:

```ts
if (req.companyAccess?.readOnly) {
  res.status(403).json({
    success: false,
    error: "Your company account is in read-only mode. Contact your administrator to renew or reactivate.",
    code: "COMPANY_READ_ONLY",
    reason: req.companyAccess.reason,
  });
```

It is mounted on admin, manager, tenant, property-owner and utility. It is not mounted on `/settings` (password change still works), `/auth` or `/global`. A CANCELLED membership whose `endDate` is still in the future stays **writable**, because only EXPIRED sets `readOnly`. The guard is HTTP-only and does not cover background jobs; ADR-008 says enforcement must move into the service layer.

---

## 6. Audit logging, API logging

### 6.1 Audit logging: three mechanisms, one in real use

| Mechanism | File | Used by |
|---|---|---|
| `createAuditLog({...})`, a plain function **exported from a controller** that does `prisma.auditLog.create` | `controller/global/audit/AuditLogController.ts:414` | ~30 controllers (the majority: Building, BuildingUnit, BuildingMaintenance, Facility, Lease, LeaseDocument, BranchUsers, …) and one service, `services/membership.service.ts:13` (a service importing from a controller) |
| `createAuditLogger(req)` → `AuditLogger` class (`.log`, `.logCreate`, `.logPayment`, …) | `lib/audit-logger.ts:67` | 3 financial controllers: `InvoiceController.ts:1000`, `PaymentController.ts:967`, `OwnerInvoiceController.ts:88` |
| `auditMiddleware(entityType)`, `simpleAuditMiddleware`, `financialAuditMiddleware`, which wrap `res.json` and log on 2xx | `middlewares/audit-middleware.ts` | **not mounted on any route**. `lib/audit-logger.ts:334` defines a second `auditMiddleware`, also unused |

Audit is written **after** the business write and outside its transaction. For example, `LeaseController.ts:380` runs `createAuditLog` after `runCreateLeaseTransaction`. Failures are swallowed (`console.error("Error creating audit log:", error)`).

The fields passed to `createAuditLog` differ from caller to caller:

```ts
// BuildingController.ts:493 — full actor
await createAuditLog({ action: "CREATE", entityType: "BUILDING", entityId: building.id, newData: building,
  description: `Created building: ${building.name}`, ipAddress: req.ip, userAgent: req.get("User-Agent"),
  userId: req.user?.id, userName: req.user?.name, userEmail: req.user?.email, userRole: req.user?.role, companyId, ... });

// LeaseController.ts:380 — no actor at all
await createAuditLog({ action: "CREATE", entityType: "LEASE", entityId: created.id, newData: created,
  companyId, metadata: { module: "admin-leases", unitId } });
```

`LeaseDocumentController.ts:136` also omits the actor. Facility passes the full actor.

`action` and `entityType` are free strings (`"CREATE"`, `"LEASE"`) in `createAuditLog`, while `lib/audit-logger.ts` has `AuditAction`/`EntityType` enums.

Reading: `GET /admin/audit-logs` (`AdminAuditController.ts`) filters by the top-level `companyId` column. `GET /global/audit-logs` (`AuditLogController.ts`) is cross-company and has `DELETE /global/audit-logs/:id` (soft delete, `isDeleted: true`).

Per ADR-012, this audit log is technical and is **not** Unit History.

### 6.2 API logging (`middlewares/api-logger.ts`)

- Global, mounted after `sanitizeAll`. It generates a `requestId` (`Date.now()-random`), which is **not** returned in a response header.
- It logs only when `NODE_ENV === 'development'` or `ENABLE_API_LOGGING === 'true'`. Otherwise morgan's one-liner is the only request log.
- It redacts body keys containing `password`, `token`, `secret`, `apiKey`, `cardNumber`, `cvv`, `ssn`, … (`SENSITIVE_FIELDS`), and the `authorization`, `cookie` and `x-api-key` headers.
- It wraps `res.json` and `res.send` to log the status and duration: `logger.error` for 5xx, `warn` for 4xx, `debug` otherwise. Response bodies are logged for errors and in development.

---

## 7. File uploads

Route chain (identical at every upload site: `routes/global/index.ts:199-204`, `routes/admin/building/Building.Routes.ts:51-62`, `routes/admin/unit/UnitCompany.Routes.ts:17-26`, `LeaseDocuments.Routes.ts`, `TenantDocuments.Routes.ts`, `company-profile.Routes.ts`):

```ts
router.post("/upload/:buildingId/image", companyDocumentsUpload, validateUploadedFileContent, uploadBuildingImage);
```

1. `companyDocumentsUpload = upload.any()` (`middlewares/uploadMiddleware.ts:67`). This is multer `memoryStorage`, 20 MB per file. The `fileFilter` allows JPEG, PNG, PDF, DOC and DOCX; `logo` must be JPEG or PNG; `banner` also allows WebP; `document_*` fields use the general list. Every route uses `.any()`. The other exports (`singleFileUpload`, `bannerUpload`, `businessLicenseUpload`, `applicationDocumentUpload`, `complaintDocumentUpload`) are unused by routes.
2. `validateUploadedFileContent` (`middlewares/fileContentValidation.ts`) checks magic bytes for `req.file` or each of `req.files`. On mismatch it returns 400 `{ success:false, error, code:"INVALID_FILE_CONTENT", detectedType, fileName? }` and replaces `mimetype` with the detected type.
3. The controller picks the file (`getUploadedFiles(req).find(f => f.fieldname === "file" || f.fieldname.startsWith("document_"))`, `LeaseDocumentController.ts:82`), calls `uploadFile(file, ownerId, docType, {...})` from `lib/digitalocean-spaces`, then creates the `prisma.document` row itself, then writes the audit entry. Six controllers call Spaces directly: Building, LeaseDocument, CompanyProfile, TenantDocument, UnitCompany and CompanyController. There is no upload service.

Upload success uses status 200 (`LeaseDocumentController.ts:144`), not 201.

---

## 8. Response envelopes and status codes

### 8.1 Success

The majority shape (about 1,330 `res.json({` calls start with `success`):

```json
{ "success": true, "data": <payload>, "message": "Lease created successfully" }
```

`message` is optional and appears on mutations. Exceptions:
- `GET /global/settings/export` (`SettingsController.ts:153`) returns the raw `config` object as a download, with no envelope.
- Webhooks reply with plain text: `res.status(200).send("OK")`, `res.status(400).send("invalid webhook")`.
- `/health` returns `{ status: "OK", ... }`.

Create status: `201` is used 73 times and `200` for many creates (uploads, `createTenantUser`, …). Neither is enforced.

### 8.2 Errors

The majority shape is `{ success: false, error: "<string>" }`, sometimes with `code` (auth, read-only, typed service errors: `{ success:false, error: error.message, code: error.code }` in `OwnerInvoiceController.ts:76`).

Variants:
- `{ success: false, message: "Internal server error" }`, with `message` instead of `error`: `AutomationController.ts:16,40`, `ManagerFinancialsController.ts:48`, `PropertyOwnerFinancialsController.ts`, `UtilityChargeController.ts`, `global/dashboard/DashboardController.ts`, the report controllers, `SystemFeePaymentController.ts`.
- Validation error objects in `error`, `details` or `errors` (§4.2).
- 404 fallback `{ error, path }` and the global 500 `{ error, message }` have no `success` key.
- Multer errors: `{ success:false, error, code: err.code }` (if the handler is reached; see Observations).

Status codes by frequency in controllers: 400 (731), 500 (503), 200 (495), 404 (326), 201 (73), 409 (39, mostly unit-number conflicts in `BuildingUnitController.ts`), 403 (38), 401 (36), 503 (9), 429 (2), 501 (1). Missing company context returns **400** ("Company ID required"), not 403.

---

## 9. List endpoints

There is no shared list helper. Each list endpoint parses its own query, and the parameter and response shapes vary.

### 9.1 Query parameters

| Endpoint | Pagination | Search | Filters | Sort |
|---|---|---|---|---|
| `GET /admin/leases` (`LeaseController.listLeases`, `leaseListQuerySchema`) | `page` (≥1, default 1), `limit` (1–100, default 50) | none | `unitId`, `tenantId`, `status`, `isHistorical`, `isArchived`, `startFrom/startTo`, `endFrom/endTo` | fixed `updatedAt desc` |
| `GET /admin/buildings` (`getAllBuildings`, `buildingListQuerySchema`) | `page`, `limit` (1–100, default 50) | `search` (name, city, address; `contains`, insensitive) | `buildingKind`, `isActive` | fixed `createdAt desc` |
| `GET /admin/tenants` (`tenantListQuerySchema`) | `page`, `limit` (**1–500**, default 50) | `search` | `buildingId`, `unitId`, `leaseStatus` (`active\|ended\|no_lease`), `isActive` | fixed |
| `GET /admin/audit-logs` (`AdminAuditController`) | `page`, `limit` (1–100, default 20), hand-parsed with `Math.max/min` | `search` | `action`, `entityType`, `startDate`, `endDate` | fixed `timestamp desc` |
| `GET /global/audit-logs` (inline Zod) | `page`, `limit` (≤100, default 20) | `search` | `action`, `entityType`, `userId`, `companyId`, `startDate`, `endDate`, `includeDeleted` | **`sortBy`** (`timestamp\|action\|entityType\|userName`), **`sortOrder`** (`asc\|desc`) |
| `GET /admin/pos/products` (`ProductController`, hand-parsed) | **`skip`/`take`** (take ≤500, default 20) | `search` (name) | `categoryId`, `lowStock`, `status` | `sortBy` (whitelisted), `sortOrder` |
| `GET /utility/bills` (`UtilityBillController.listUtilityBills`, hand-parsed) | **none** | | `status`, `customerId`, `type` (upper-cased) | fixed |
| `GET /suppliers` (`SupplierController`) | none | `search` | `includeInactive` | service |

`sortBy`/`sortOrder` appear only in `InventoryController`, `PosController`, `ProductController` and `AuditLogController`. Everywhere else the order is fixed.

### 9.2 Response shapes

1. **Majority, `pagination` block** (16 files; Lease, Invoice, Payment, OwnerInvoice, admin audit, Owner):

   ```json
   { "success": true, "data": [ ... ],
     "pagination": { "page": 1, "limit": 50, "totalItems": 123, "totalPages": 3 } }
   ```

   `totalPages` is `Math.max(Math.ceil(totalItems / limit), 1)` (never 0). In `AuditLogController` (global) it is `Math.ceil(totalCount / limit)`, which can be 0. `OwnerController` adds `meta: { active, withUnits }` next to `pagination`.
2. **Paged but with no totals**: `getAllBuildings` applies `skip/take` and returns only `{ success, data }`, so a client can't tell how many pages exist.
3. **Wrapped in `data`**: `ProductController` returns `{ success, data: { products, total, pages, summary } }`. It loads every product, filters in memory, then slices.
4. **Unpaginated array**: `{ success: true, data: bills }` (`listUtilityBills`, `getSuppliers`, `listLeaseDocuments`).

Counts are taken with `Promise.all([findMany, count])` (Lease, AdminAudit) or with `prisma.$transaction([findMany, count])` (`AuditLogController.ts:200`).

---

## 10. Quick checklist for a new endpoint, following the majority

1. Add a handler in `controller/<audience>/<feature>/<Feature>Controller.ts` with the try/catch skeleton (§3.1).
2. Put the Zod schema in `validation/<audience>/<feature>/<Feature>Validation.ts`, call `safeParse` in the handler, and return `400 { success:false, error: parsed.error.flatten().fieldErrors }`.
3. Take `companyId` only from `getCompanyIdOrRespond`. If the manager router reaches the endpoint, apply the `utils/manager-scope.ts` helpers.
4. Wire it in a `routes/<audience>/<feature>/<Feature>.Routes.ts` sub-router and mount that on the audience root. Don't add auth middleware in the sub-router.
5. Return `{ success: true, data, message? }`, and for lists add `pagination: { page, limit, totalItems, totalPages }`.
6. Call `createAuditLog` with the full actor fields, as `BuildingController.ts:493` does.

The newest work (books, suppliers) moves validation and writes into services and keeps the controller to step 3 and the error mapping. That direction matches ADR-008 (enforcement in the service layer) and ADR-010 (rounding once, at posting).

---

## Observations

Recorded only. Nothing has been changed.

### Apparent bugs

1. **Cross-company job execution.** `controller/admin/automation/AutomationController.ts:31-36` takes `companyId` from `req.query.companyId` before falling back to `req.user.companyId`, then runs `executeJob(jobName, { companyId })`. Any company ADMIN can run automation jobs (invoice generation, reminders) against another company by passing `?companyId=`. This is the only admin controller that takes company identity from the request.
2. **The upload error handler is never reached.** `index.ts:242` mounts the 4-argument `fileUploadErrorHandler` *before* the routes. Express only passes errors to error handlers registered after the failing middleware, so multer errors raised in routes (`LIMIT_FILE_SIZE`, and the fileFilter's "Unsupported file type" errors) fall through to the global handler. They come back as **500** `{ error: "Something went wrong!" }` instead of 400 with a message.
3. **Invoice, payment and owner-invoice audit entries don't appear in the company audit view.** `AuditLogger.log` (`lib/audit-logger.ts:117-137`) writes `companyId`, `userName`, `userEmail` and `userRole` only inside `metadata`. It never sets the top-level `companyId` column, and it writes no metadata when none is passed. `GET /admin/audit-logs` filters `where: { companyId, isDeleted: false }`, so audit rows from `InvoiceController`, `PaymentController` and `OwnerInvoiceController` (the money operations) never show up for the company admin.
4. **Audit rows without an actor.** `LeaseController` (all eight `createAuditLog` calls, e.g. `:380`) and `LeaseDocumentController.ts:136` pass no `userId`, `userName` or `ipAddress`. The lease audit trail can't say who did what.
5. **Manager scope gaps.** The manager router mounts shared admin routers whose controllers have no `managerScope` handling: `LeaseDocumentController` (lists and uploads documents for any lease in the company; only `assertLeaseInCompany` is checked), `TenantDocumentController`, `LeaseTenantController`, `OwnerController`, `OwnerFinanceController`, `FacilityCompanyController`, `UnitTypeCompanyController`, `PosController`, `ProductController`, `SupplierController`, and the financial `AccountController`, `PaymentMethodController`, `BankDepositController` and `WaafiPayInvoiceController`. A building manager can read or mutate company-wide data through these endpoints. Some may be intentionally company-wide (catalogues). Lease and tenant documents and owners almost certainly aren't.
6. **CANCELLED memberships stay writable** while `endDate` is in the future. `utils/company-access.ts:77` sets `readOnly` only for `EXPIRED`.
7. **Multipart fields bypass sanitisation.** `sanitizeAll` runs globally before multer, which only populates `req.body` inside the route, so text fields on upload routes (`name`, `description` on documents, company setup and update fields) are stored unescaped. Meanwhile JSON bodies are HTML-escaped *on input*, so a company called `A & B` is stored as `A &amp; B` through one path and `A & B` through the other.
8. **Building list is paged without totals** (`getAllBuildings`). It also runs one `prisma.user.count` per building (N+1) inside `Promise.all(buildings.map(async …))`.
9. **Product list loads the whole table** (`ProductController`, `findMany` with no `take`), filters and slices in memory. `take` may be up to 500.
10. **A GET mutates.** `resolveUtilityContext` (`controller/utility/utility.helpers.ts:147-156`) runs `prisma.user.update` to backfill `utilityCompanyIds` on read requests. Because `requireWritableCompany` only checks the method, this write also bypasses read-only mode.
11. **`optionalAuth` skips the blacklist and active checks** (`auth.ts:254-298`), so `GET /auth/check` treats a revoked or deactivated user's token as valid.

### Logic in the wrong layer

12. **Money rounding in controllers** (`InvoiceController.ts:108` `round2`, `PosController.ts:23` and `TenantController.ts:726` `roundCurrency`, `PaymentController.ts:1256`, `OwnerProfileController.ts:188`). ADR-010 says PM Floats are rounded to cents exactly once, at posting in `books`. These are ad-hoc roundings in the HTTP layer, three of them duplicate helpers.
13. **Payment-allocation rules in a controller**: bulk-payment balance checks with `1e-9` tolerance and an in-memory remaining-balance map (`PaymentController.ts:~700-770`).
14. **Transactions opened in 14 controllers** (§3.3) instead of in services. `TenantController.ts:913` creates Users with `bcrypt.hash` inside a controller transaction.
15. **The read-only guard is HTTP-only.** ADR-008 requires enforcement in the service layer so it also covers jobs. Today `requireWritableCompany` is the only enforcement. `index.ts:344` leaves the scheduler commented out, but `POST /admin/automation/run/:jobName` runs jobs through HTTP.
16. **`createAuditLog` lives in a controller** (`controller/global/audit/AuditLogController.ts:414`) and is imported by ~30 controllers and by `services/membership.service.ts`. That is a service depending on a controller.
17. **Status chosen by message text**: `LeaseController.ts:396-405` matches `"already"`, `"PRIMARY"`, `"not found"`, … in service error messages.
18. **The audit view's stats aggregate in JS over the first 1,000 rows** (`AdminAuditController.ts:96-107`) instead of a group-by, so the counts are wrong for companies with more than 1,000 log rows.

### Inconsistencies

19. Two role middlewares with identical behaviour (`authorize` in `auth.ts`, `checkRole` in `roles.ts`).
20. Validation error shape: at least five variants (§4.2), and `error` is sometimes a string, sometimes an object.
21. Error key: `error` (majority) vs `message` (automation, manager/owner financials, dashboards, reports, system fee).
22. List pagination: `page/limit` (majority) vs `skip/take` (products) vs none. Limit caps are 100 (majority), 500 (tenants, products) or none. Envelopes are `pagination` (majority) vs `data.{products,total,pages}` vs nothing (§9).
23. URL style: REST (majority) vs verb paths in `routes/global/index.ts`.
24. File naming: `X.Routes.ts` (majority) vs `x.Routes.ts`, `xRoutes.ts` and `x.routes.ts`; `XController.ts` (majority) vs `X.Controller.ts`; misspelled `WaafiIntegrarion.ts`.
25. Request typing: local `interface Request` (32 files) vs `AuthRequest` (26) vs `@/types/authTypes` (7) vs `(req as any).user`.
26. Create status: 201 vs 200.
27. Missing company context returns 400, where the auth middleware returns 403 for every other access problem.
28. The global rate limiter is 100 requests per 15 minutes per IP for the entire API (`index.ts:107-117`), except for settings paths. Several users behind one office NAT share that budget.

### Dead code

29. `middlewares/audit-middleware.ts` (all three exports), `lib/audit-logger.ts` `auditMiddleware`, `middlewares/applicationAuth.ts`, `middlewares/utility-parent-company.ts` (`injectUtilityParentCompany`), `auth.ts` `requireCompanyAccess`, `roles.ts` `checkCompanyAccess`/`checkBranchAccess`, `sanitize.ts` `sanitizeFileUpload`, `utils/errorHandler.ts` and `utils/errors.ts`, and the unused multer variants in `uploadMiddleware.ts`.
30. `controller/global/system-fee/SystemFeeController.ts` (637 lines) and `SystemFeePaymentController.ts` (1,519 lines) are not mounted by any route file.
31. `controller/admin/branch/BranchReport.Controller.ts` is empty. Schemas `validation/complaints/ComplaintValidation.ts`, `validation/global/CommissionValidation.ts` and `validation/global/ReportsValidation.ts` have no importer. `routes/admin/setting/index.ts` mounts `job-demo` marked `// TEMP — remove later`.
