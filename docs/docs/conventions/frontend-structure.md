# Frontend structure and data flow: conventions

Area: `Frontend/`, a Next.js 16 App Router app (`"next": "^16.2.1"`, React 19.2, `next-auth` 5 beta, `@tanstack/react-query` 5). This report covers routing, server and client components, data fetching, forms, errors and toasts, auth and roles, state, navigation and i18n readiness. Visual components and money, date and status formatting are covered in a separate report and appear here only where they matter for data flow.

Method: read-only survey. The project is not a git repository, and every file has the same modification time (2026-10-15), so **"most recent" cannot be determined from history**. Where this report says a pattern is newer, it infers that from the code itself (richer types, comments that mention newer domain terms, or "legacy" comments) and says so.

Domain terms follow `CONTEXT.md`. Note that the UI still uses legacy names, for example "Owner Service Charge" for a Management Charge (ADR-002), "Units (Apartments)", and `PROPERTY_OWNER`/`TENANT` login roles that are separate from Person (ADR-003).

---

## 1. Top-level layout

```
Frontend/
  auth.ts                  NextAuth v5 instance (handlers, auth, signIn, signOut)
  proxy.ts                 Next 16 "proxy" (formerly middleware): auth gate and role routing
  next.config.ts
  app/
    layout.tsx             Root: ReactQueryProvider > SessionProviderWrapper > children, plus react-hot-toast <Toaster>
    page.tsx               Server component: redirects "/" to the role's dashboard
    api/                   Next route handlers (auth, notifications, proxy-image, tickets)
    auth/                  sign-in, sign-up, forgot-password, reset-password
    dashboard/<role>/      One folder per login role (see §2)
    dashboard/_components/ Shared dashboard pieces (Settings, WaafiPayPayDialog, ...)
    sidebar/               Live shell: sidebar/_components/* (Layout, MainSidebar, SidebarRoutes, Navbar)
                           plus unused shadcn leftovers (app-sidebar.tsx, nav-*.tsx, team-switcher.tsx)
    types/global.d.ts      Role and User types used by the session
  lib/                     Fetch clients, invalidation, toasts, formatting and domain helpers
  hooks/                   useCompanyBranding, useCompanyCurrency, useCompanyTheme, use-mobile, use-toast (unused)
  contexts/ThemeContext.tsx  (unused)
  components/providers/    query-provider, SessionProviderWrapper, company-currency-provider
  components/ui/           shadcn-style primitives (out of scope here)
```

Path alias: `@/` points to `Frontend/`. All 271 `api-client` importers use `@/lib/...`.

---

## 2. Routes and folders

### 2.1 Role folders

Each login role (`User.role`, from `app/types/global.d.ts`) owns one folder under `app/dashboard/`. The mapping is defined **three times**, with the same content each time:

| Role | Folder | Defined in |
|---|---|---|
| `GLOBAL_ADMIN` | `dashboard/global` | `proxy.ts` `rolePaths`, `lib/dashboard-home.ts` `dashboardHomeForRole`, `SidebarRoutes.tsx` `if (role === ...)` chain |
| `ADMIN` | `dashboard/admin` | same three |
| `MANAGER` | `dashboard/building_manager` | same three |
| `PROPERTY_OWNER` | `dashboard/property_owner` | same three |
| `TENANT` | `dashboard/tenant` | same three |
| `UTILITY_ADMIN` | `dashboard/utility` | same three |

Folder names mix `snake_case` (`building_manager`, `property_owner`) with single words. Route segments inside them are `kebab-case` (`rent-schedules`, `unit-types`, `owner-invoices`, `utility-bills`).

Each role folder has a `layout.tsx` that wraps the shared shell `app/sidebar/_components/Layout.tsx`:

```tsx
// app/dashboard/tenant/layout.tsx
export default function TenantLayout({ children }: { children: React.ReactNode }) {
  return <Layout>{children}</Layout>;
}
```

Only `utility/layout.tsx` adds anything, `<UtilityActiveCompanyBootstrap />`, which stores the selected utility company in `localStorage` (`utility_active_company_id`).

**The manager portal reuses admin pages** through one-line re-exports. 89 of the 128 `.tsx` files in `building_manager/` are re-exports like this:

```tsx
// app/dashboard/building_manager/buildings/page.tsx
export { default } from "@/app/dashboard/admin/buildings/page";
```

The admin code then adapts to the portal at runtime (see §4.2 and §7.3):
- `lib/portal.ts` `usePortal()` returns `{ kind, apiBase, basePath, queryKey, canCreateBuilding, userRoles }`, derived from the pathname.
- `lib/portal-link.tsx` is a `Link` drop-in that rewrites `/dashboard/admin` to the current `basePath`. It is used in 124 files.
- `lib/portal-nav.ts` provides a `useRouter()` whose `push` and `replace` rewrite the same way. It is used in 59 files.
- `lib/api-client.ts` rewrites `/api/v1/admin/*` to `/api/v1/manager/*` or `/api/v1/utility/*` based on `window.location.pathname`.

Only a few manager pages are truly separate: `building_manager/page.tsx` (dashboard), `leases/[id]/page.tsx`, `maintenance/[id]/page.tsx`, `tenants/[id]/page.tsx` and `settings/page.tsx`. They call `/api/v1/manager/...` directly and use `["manager", ...]` query keys.

### 2.2 `_components` colocation

Every feature folder keeps its private pieces in a sibling `_components/` folder. The underscore makes it a private folder, so Next does not route it. The dominant trio is `List.tsx` + `Column.tsx` + `types.ts`: there are 33 `List.tsx` and 30 `Column.tsx` under `app/dashboard/admin/**/_components`.

- `admin/buildings/_components/`: `List.tsx`, `Column.tsx`, `BuildingFormWizard.tsx`, `types.ts`
- `admin/tenants/_components/`: `List.tsx`, `Column.tsx`, `TenantRegistrationForm.tsx`, `TenantDetailView.tsx`, `types.ts`
- `admin/leases/_components/`: `List.tsx`, `Column.tsx`, `LeaseForm.tsx`, `LeaseDetailView.tsx`, `LeaseEditClient.tsx`, `TerminationWizard.tsx`, `types.ts`

Code shared across a role goes in `<role>/_components/` (`admin/_components/AdminDashboardView.tsx`, `tenant/_components`, `utility/_components`). Code shared across roles goes in `app/dashboard/_components/` (`Settings.tsx`, `WaafiPayPayDialog.tsx`). The domain query hook `useBulkBillContext` lives in `admin/utilities/bulk-bills/_components/bulk-bill-api` and is imported by the global sidebar.

`dashboard/global` is different. It nests everything in a route group, `global/(pages)/...`, and a second group inside it, `companies/(pages)/new`. It also uses `user/[view]/page.tsx` where the other roles use `[id]`.

### 2.3 `new`, `[id]` and `edit` pages

The standard CRUD tree, seen in `buildings`, `tenants`, `leases`, `units` and `owners`:

```
<entity>/page.tsx              list: renders _components/List
<entity>/new/page.tsx          create
<entity>/[id]/page.tsx         detail: renders _components/<Entity>DetailView
<entity>/[id]/edit/page.tsx    edit
```

Extra actions become extra segments under `[id]`, for example `leases/[id]/manage`, `leases/[id]/terminate` and `tenants/[id]/create-user`. Bulk actions are siblings, for example `units/bulk` and `financial/payments/bulk-record`.

The **majority pattern** puts one form component in `_components`, used by both the `new` and `edit` pages through a `mode` prop:

```tsx
// app/dashboard/admin/buildings/new/page.tsx
"use client";
export default function NewBuildingPage() {
  return <BuildingFormWizard mode="create" />;
}
```

```tsx
// app/dashboard/admin/tenants/new/page.tsx
export default function NewTenantPage() {
  return <TenantRegistrationForm mode="create" />;
}
```

On edit pages, the page fetches the record with `useQuery`, renders its own loading and error states, and passes the record to the shared form. `buildings/[id]/edit`, `tenants/[id]/edit` and `leases/[id]/edit` all do this:

```tsx
// app/dashboard/admin/leases/[id]/edit/page.tsx
const { data, isLoading, error } = useQuery({
  queryKey: ["lease", id],
  queryFn: async () => {
    const response = await apiFetch<LeaseDetailResponse>(`/api/v1/admin/leases/${id}`);
    if (!response.success) {
      throw new Error(formatApiError(response.error) || "Failed to fetch lease");
    }
    if (!response.data?.lease) throw new Error("Lease not found");
    return response.data;
  },
  enabled: !!id,
});
```

The pattern varies:
- **The loading UI differs per page.** `buildings/[id]/edit` and `leases/[id]/edit` show pulse skeletons (`animate-pulse`). `tenants/[id]/edit` shows a spinner with the text "Loading tenant...".
- **`facilities/[id]/edit/page.tsx` breaks the pattern.** The page holds the whole form inline, with its own `useState` fields, `errors` state, `useMutation` and an `AlertDialog`. There is no shared form component.
- **The dynamic segment name varies.** `expense/[expenseId]/edit`, `inventory/[itemId]/edit` and `hrm/payrolls/[payrollId]/[lineId]/edit` use other names in place of `[id]`.
- **Legacy paths survive as redirect pages**, for example `leases/archive/page.tsx` ("Legacy path — sidebar previously linked here by mistake") redirects to `leases/archived`, and `property-owners/page.tsx` redirects to `owners`.

---

## 3. Server and client components

**The app is almost entirely client-rendered.** Of 323 `page.tsx` files, 193 start with `"use client"`. Most of the rest are either the 89 manager re-exports, which inherit the admin page's directive, or thin server shells that render a client `List`:

```tsx
// app/dashboard/admin/unit-types/page.tsx  (no directive, so a server component)
export default function UnitTypesPage() {
  return (<main ...><UnitTypeList /></main>);
}
```

```tsx
// app/dashboard/admin/settings/page.tsx  (server shell with Suspense, needed for useSearchParams)
<Suspense fallback={<div ...>Loading settings…</div>}><CompanySettingsPage /></Suspense>
```

```tsx
// app/dashboard/admin/accounting/page.tsx  (server redirect)
export default function AccountingIndexPage() { redirect("/dashboard/admin/accounting/chart-of-accounts"); }
```

Only one page is an `async` server component that reads data: `app/page.tsx`, which calls `auth()` and redirects. No dashboard page fetches data on the server. All data loads in the browser through React Query.

The shell `app/sidebar/_components/Layout.tsx` is declared `async` but awaits nothing. Everything interactive inside it (`SidebarLayoutClient`, `MainSidebarWrapper`, `Navbar`, `CompanyCurrencyProvider`) is a client component.

---

## 4. Data fetching

### 4.1 Three ways to call the backend

| Module | Directive | How it authenticates | Importers |
|---|---|---|---|
| `lib/api-client.ts` `apiFetch` | `"use client"` | `getSession()` gives `session.accessToken`, with `getCookie("auth_token")` as a fallback | **271 files: the majority, and the one to use** |
| `lib/api.ts` `apiFetch` | `"use server"` (a **Server Action**) | reads the httpOnly `auth_token` with `cookies()` | 19 files: nearly all `dashboard/global/(pages)/*`, plus `hooks/useCompanyBranding.ts`, `hooks/useCompanyCurrency.ts`, `lib/api/notifications.ts`, `dashboard/_components/Settings.tsx` |
| Raw `fetch(\`${API_URL}...\`)` | n/a | sets headers by hand | about 29 files, for example PDF and report downloads (`admin/reports/*`, `components/pdf/financial/utils.ts`) and auth forms |

Both `apiFetch` functions have the same name and signature, `apiFetch<T>(path, options): Promise<ApiResponse<T>>`. They never throw. On failure they return `{ success: false, status, error }`:

```ts
// lib/api-client.ts
if (!res.ok) {
  return { ...(payload as ApiResponse<T>), success: false, status: res.status,
           error: payload?.error || res.statusText };
}
...
} catch (error) {
  return { success: false, error: `Request failed: ${(error as Error).message}` };
}
```

The two differ in ways that matter:
- `api-client` takes a `RequestInit`, so callers pass `body: JSON.stringify(...)`. It sets `Content-Type: application/json` for every request that isn't `FormData`, including GETs.
- `api.ts` takes `body?: unknown` and serialises it only when it isn't a string, `FormData`, `URLSearchParams`, `Blob` or `ArrayBuffer`.
- Only `api-client` rewrites `/api/v1/admin` paths for the manager and utility portals, and only it adds `X-Utility-Company-Id` from `localStorage`.
- Only the `api-client` `ApiResponse` declares `meta`, `conflictingUnitNumbers`, `existingInvoiceId` and `invoiceNumber`, with comments about bulk unit create and invoice 409s. That suggests `api-client` is the more actively maintained of the two. It is an inference; there is no history to confirm it.

The server-action `apiFetch` came from the starter template: `ticketsFetch` for `/api/v1/tickets/booking/...` sits alongside it, as do `components/ui/DeleteFlightDialog.tsx` and `app/api/tickets/[id]/pdf`. Because it is a Server Action, every call from a client component is an extra POST to the Next server, which then calls the API.

A third, unused `ApiResponse<T>` lives in `lib/auth.ts`, alongside airline roles (`"airlineAdmin" | "ticketAgent" | ...`). Nothing imports it.

### 4.2 The query pattern (majority)

Fetching happens inside `useQuery` with a `queryFn` that calls `apiFetch` and **throws** when `!success`, so React Query's `error` path takes over. This shape repeats almost exactly in `buildings/[id]/edit`, `tenants/[id]/edit`, `leases/[id]/edit` and `building_manager/leases/[id]/page.tsx`:

```ts
if (!response.success) {
  throw new Error(formatApiError(response.error) || "Failed to fetch building");
}
if (!response.data) throw new Error("Building not found");
return response.data;
```

There are 297 files that use `useQuery` and 150 that use `useMutation`. Only two files load data with `useEffect` + `apiFetch` and no React Query: `app/dashboard/_components/Settings.tsx` and `_components/settings/PasswordResetOtpPanel.tsx`.

The client defaults are set in `components/providers/query-provider.tsx`:

```ts
defaultOptions: { queries: { staleTime: 60 * 1000, refetchOnWindowFocus: false } }
```

Pages override `staleTime` freely. For example, `tenants/[id]/edit` uses `60_000`, `units/_components/List.tsx` uses `30 * 1000` plus `gcTime: 5 * 60 * 1000`, `useCompanyBranding` uses 5 minutes and `useCompanyCurrencyQuery` uses 30 minutes.

Lists paginate in two ways:
- **Client-side over a capped fetch.** `admin/tenants/_components/List.tsx` requests `page: "1", limit: "100"` once, and `DataTable` paginates locally. `units/_components/List.tsx` calls `fetchAllUnits`.
- **Server-side.** `admin/maintenance/_components/List.tsx` puts the page, limit and filters into both the URL and the query key, `["maintenance-requests", filters]`, and renders `DataTablePaginationControls`.

### 4.3 Query keys

Query keys are ad hoc array literals. There is no key factory. The prefix styles are:

1. **Entity first, which is the majority.** Lists use the plural and detail views use the singular: `["buildings"]`, `["building", id]`, `["tenants"]`, `["tenant", id]`, `["lease", id]`, `["units"]`, `["maintenance-requests", filters]`. The invalidation helpers (§4.4) are written for this style.
2. **Role first.** For example, `["admin", "reports", "occupancy", f.from, f.to, f.buildingId]` in `admin/reports/*`, and `["manager", "lease", id]`, `["manager", "tenants"]`, `["manager", "units"]` in the separate manager pages.
3. **Area-prefixed kebab-case** for newer areas: `["financial-invoices"]`, `["financial-invoice-kpis"]`, `["hrm-payrolls"]`, `["utility-bills"]`, `["pos-sales"]`, `["sale-products"]`.

The quoting style varies by area. Files written in `'single quotes'` (inventory, POS, suppliers, expense) are the same keys written in another style.

Exported key constants exist in three places:
- `AUTH_PROFILE_BRANDING_QUERY_KEY = ["auth-profile-branding"]` in `hooks/useCompanyBranding.ts`
- `COMPANY_CURRENCY_QUERY_KEY = ["company-currency"]` in `hooks/useCompanyCurrency.ts`
- `COMPANY_BRANDING_QUERY_KEYS` in `lib/admin-query-invalidation.ts`

`PortalConfig.queryKey` (`"admin" | "manager" | "utility"`) exists but is used in only about 6 places.

### 4.4 Cache invalidation (`lib/admin-query-invalidation.ts`)

This is the central module. It relies on TanStack v5 prefix matching, so `["leases"]` also invalidates `["leases", filters]`:

```ts
/** After lease create/update, schedules, payments, tenants on lease, unit occupancy pickers. */
export async function invalidateLeaseRelatedCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["leases"], ["lease"], ["rent-schedules"], ["units"], ["buildings"], ["tenants"],
  ]);
}
```

It has one function per aggregate: Lease, Building, Unit, Tenant, Owner, Facility, UnitType, Expense, Inventory, Pos, SaleProduct, Maintenance, FinancialPayment, FinancialInvoice, Branch, CompanyUser, Sms, UtilityCompany and CompanyBranding. Some take `opts` (`invoiceId`, `tenantId`, `branchId`) and also invalidate keyed detail entries.

The usual mutation shape is toast, then invalidate, then navigate:

```ts
// admin/expense/_components/ExpenseForm.tsx
onSuccess: async () => {
  adminToast({ title: isEditing ? 'Expense updated' : 'Expense recorded' })
  await invalidateExpenseRelatedCaches(queryClient)
  router.push('/dashboard/admin/expense')
},
```

The codebase is split down the middle here:
- 72 files import the helpers.
- 70 files call `queryClient.invalidateQueries` inline and never use the helpers. These include all of `admin/accounting/*`, for example `ChartOfAccounts.tsx`, `ManualJournalForm.tsx` and `system-start/page.tsx`.
- 12 files do both.

Only one file uses `router.refresh()`.

---

## 5. Forms

**Library:** `react-hook-form`, `@hookform/resolvers` and `zod` are installed, but no feature form uses them. `react-hook-form` is imported only in `components/ui/form.tsx` and `components/ui/date-input.tsx`, and no page imports `@/components/ui/form`. There are 0 `zodResolver` uses and 0 `zod` imports in `app/`, `components/` or `lib/`.

**The convention is hand-written controlled forms.** Each field is a separate `useState`, and the submit button calls a `useMutation`. Validation comes in three styles:

1. **An `errors` map and a `validate()` function, with messages shown inline under the field.** This is the most structured style. `admin/tenants/_components/TenantRegistrationForm.tsx`:
   ```ts
   const [errors, setErrors] = useState<Record<string, string>>({});
   const validate = (): boolean => {
     const next: Record<string, string> = {};
     if (!form.displayName.trim()) next.displayName = "Full name is required";
     if (!form.contactPhone.trim()) next.contactPhone = "Phone number is required";
     setErrors(next);
   ```
   ```tsx
   {errors.displayName && (<p className="text-xs text-red-600">{errors.displayName}</p>)}
   ```
   `leases/_components/LeaseForm.tsx` (`errors.unitId`, `errors.ownerId`, `errors.tenantId`) and `facilities/[id]/edit/page.tsx` follow the same style. The field is marked with `border-red-300`.

2. **Checks that throw inside `mutationFn`, so the message appears in a toast.** `admin/expense/_components/ExpenseForm.tsx`:
   ```ts
   if (!title.trim()) throw new Error('Title is required')
   if (!categoryId) throw new Error('Category is required')
   ...
   onError: (e: Error) => adminToast({ title: 'Error', description: e.message, variant: 'destructive' }),
   ```
   This form also shows one static inline hint: `<p className="text-xs text-rose-600">Category is required.</p>`.

3. **HTML `required` only, with server errors shown in a toast.** `admin/users/_components/UserForm.tsx` relies on `<Input required>` and `<Label required>` (the `Label` component shows an asterisk).

The only place server field errors are mapped back onto fields is `dashboard/global/(pages)/companies/(pages)/new/page.tsx`, which reads `error.errors?.[field]?._errors`. `BuildingFormWizard.tsx` reads `response.errors ?? response.error` and flattens it with `formatApiError`. Everywhere else, server validation reaches the user as one toast string.

Required-field markers are drawn two ways: the shared `Label required` prop, or a local `Field` helper that each form redefines (`{required && <span className="ml-0.5 text-red-500">*</span>}`, copied into both `TenantRegistrationForm.tsx` and `LeaseForm.tsx`).

---

## 6. Errors and toasts

### 6.1 `lib/format-api-error.ts`

```ts
export function formatApiError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error == null) return "Request failed";
  // walks nested objects/arrays (Zod `_errors`) collecting strings, de-duplicated, joined by " "
```

There are 678 references across `app/` and `components/`. The standard usage is `throw new Error(formatApiError(response.error) || "<fallback>")`. Many mutation paths skip it and use `res.error || 'Update failed'` instead, as `ExpenseForm.tsx` does. That shows `[object Object]` if the backend ever returns a structured `error`.

### 6.2 Toasts: four systems, one mounted

| Mechanism | Mounted? | Used by |
|---|---|---|
| `react-hot-toast` `<Toaster>` | Yes, in `app/layout.tsx` (`position="top-right"`, colour-coded success, error and loading) | — |
| `lib/admin-toast.ts` `adminToast({ title, description?, variant? })` | renders through react-hot-toast | **159 files: the convention** |
| `react-hot-toast` called directly | renders | 8 files (auth forms, `_components/Settings.tsx`, `global/(pages)/admin/messages`) |
| `sonner` `toast` | **No `<Toaster>` from sonner is mounted** | 6 files: `global/(pages)/companies/(pages)/new`, `companies/(pages)/[id]/edit`, `setting/page.tsx`, `user/new/page.tsx`, `user/new/page-clean.tsx`, `dashboard/_components/Setting.tsx` |
| shadcn `use-toast` (`hooks/use-toast.ts`, `components/ui/use-toast.ts`, `components/ui/toaster.tsx`) | **Not mounted** | none. `hooks/use-toast.ts` has 0 importers, and `toaster.tsx` imports the other copy. |

`adminToast` keeps the shadcn call shape on top of react-hot-toast:

```ts
export function adminToast(input: AdminToastInput): void {
  const msg = input.description ? `${input.title}\n${input.description}` : input.title;
  if (input.variant === "destructive") toast.error(msg); else toast.success(msg);
}
```

The standard error handler is `onError: (error: Error) => adminToast({ title: "Could not save building", description: error.message || "Something went wrong", variant: "destructive" })` (`buildings/_components/BuildingFormWizard.tsx:442`; `buildings/_components/Column.tsx:109` is similar).

Confirmation dialogs are shared components (`components/confirm-action-dialog.tsx`, `cancel-with-reason-dialog.tsx`, `hard-delete-confirm-dialog.tsx`). `sweetalert2` is a dependency with 0 importers.

There is no global error boundary per role (no `error.tsx` was found under `dashboard/`). There is also no global handling of 401 or 403. Each query renders its own error card.

---

## 7. Auth, session and role routing

### 7.1 Login (`app/api/auth/[...nextauth]/AuthOptions.ts`)

There is a single `Credentials` provider with a two-step OTP flow:
- **Step one.** `authorize` without `otp` calls `POST /api/v1/auth/login`. When the backend returns `otpSent`, it **throws** `OTP_REQUIRED:{json}` as a signal, and `app/auth/sign-in/page.tsx` parses it. Rate limits and bad OTPs travel the same way, as `RATE_LIMIT:{json}` and `OTP_ERROR:{json}`.
- **Step two.** With `otp`, it calls `/api/v1/auth/verify-otp`, sets the httpOnly cookie `auth_token` (the backend JWT) for 2 hours plus 30 seconds, and returns `{ ...data.data.user, accessToken }`.
- **Session.** `session: { strategy: "jwt", maxAge: 2h }`. The `jwt` callback stores the user in `token.data`. A session `update` with `company` merges in fresh branding. The `session` callback normalises `buildingIds`, `buildingId`, `branchId`, `building`, `branch` and `company` (`companyName`, `logoUrl`, `themeColors`).

The backend token therefore lives in two places: `session.accessToken`, which `api-client` reads through `getSession()`, and the `auth_token` cookie, which `api.ts` and `proxy.ts` read.

### 7.2 Route gate (`proxy.ts`)

```ts
const rolePaths: Record<string, string> = {
  "GLOBAL_ADMIN": "/dashboard/global", "ADMIN": "/dashboard/admin", ...
};
...
if (!session || !authToken) return NextResponse.redirect(new URL("/auth/sign-in", request.url));
const expectedPath = rolePaths[userRole];
if (expectedPath && !pathname.startsWith(expectedPath)) {
  return NextResponse.redirect(new URL(expectedPath, request.url));
}
```

The matcher covers `/auth/sign-in` and the six `/dashboard/<role>/:path*` prefixes. A user who opens another role's URL is sent to the **root** of their own dashboard, not to the matching page. After login, `sign-in/page.tsx` redirects to `callbackUrl || "/dashboard/global"` with `window.location.href`, and the proxy then moves the user to their own dashboard.

### 7.3 Role checks inside the UI

Role checks in the UI are coarse and scattered:
- **The sidebar section chooses by role.** `SidebarRoutes.tsx` runs `if (role === "GLOBAL_ADMIN") ... else if (role === "ADMIN") ...`, with the role taken from `useSession()` in `MainSidebarWrapper.tsx`.
- **Portal kind.** The `usePortal()` flags gate UI: `canCreateBuilding` (`admin/buildings/_components/List.tsx:152`), `portal.kind === "admin"` (`RecordReadingsSheet.tsx:956`), `kind === "manager"` (`users/_components/List.tsx:126`), and `userRoles` (`UserForm.tsx:72`).
- **One permission hook.** `admin/pos/_components/shop-permissions.ts` defines `useShopPermissions()` with role lists (`SHOP_DISCOUNT_ROLES = ['ADMIN']`) and the comment "Mirrors server/src/services/shop/shop-permissions.ts (the server is the real check)".

Nothing in the frontend models Role Assignments, Modules or Entitlements (ADR-015, ADR-008) yet.

### 7.4 Read-only membership mode

The backend has a read-only mode for companies whose membership is inactive or expired. `Backend/src/middlewares/auth.ts` attaches `req.companyAccess`. Then `requireWritableCompany` (`Backend/src/middlewares/company-access.ts`) rejects mutations:

```ts
res.status(403).json({ success: false,
  error: "Your company account is in read-only mode. Contact your administrator to renew or reactivate.",
  code: "COMPANY_READ_ONLY", reason: req.companyAccess.reason });
```

Login also returns `data.companyAccess` (`AuthController.ts:116`).

**The frontend has no read-only handling.**
- `authorize` copies only `data.data.user` into the session, so `companyAccess` is dropped.
- There are 0 occurrences of `companyAccess`, `COMPANY_READ_ONLY` or `readOnly`-for-company in `Frontend/`.
- No banner, disabled buttons or hidden actions exist. The shell does reserve a CSS variable for a banner (`top: 'var(--banner-height, 0px)'` in `sidebar/_components/Layout.tsx`), but nothing sets it.

So today, read-only mode appears only after a user submits a form: the 403's English `error` string comes back through `formatApiError` or `res.error` and is shown in an `adminToast` error toast. This is the place to start for the per-Module Wind-down and read-only UI in ADR-008.

---

## 8. State and context

Server state lives in React Query (§4). Global client state is minimal:

| Provider or context | Where mounted | Holds |
|---|---|---|
| `ReactQueryProvider` | `app/layout.tsx` | the `QueryClient` |
| `SessionProviderWrapper`, a next-auth `SessionProvider` | `app/layout.tsx` | the session |
| `CompanyCurrencyProvider` (`components/providers/company-currency-provider.tsx`) | `sidebar/_components/Layout.tsx`, inside `<main>` | the Company's ISO currency. It also calls the module-level `setActiveCurrency()` so that the plain `formatMoney()` helper sees it, and caches it in `localStorage` under `skyproperty.companyCurrency`. The subtree is keyed on the currency code. |
| `SidebarContextProvider` (`sidebar/_components/SidebarContextProvider.tsx`) | `SidebarLayoutClient` | `isCollapsed` (persisted) and `isMobileOpen` |
| `contexts/ThemeContext.tsx` | **not mounted, 0 importers** | — |
| `LayoutClientProvider` (a second `SessionProvider`) | not used by the live layout | — |

Company branding and theme are hooks, not context: `useCompanyBranding()` (React Query on `/api/v1/auth/profile`, falling back to the session) and `useCompanyTheme()`. Feature-local state is plain `useState`. `localStorage` is used in six files, for auth lockout data (`rateLimitInfo`, `lockoutTime`, `lockoutTimestamp`), the POS view, the utility active company and the currency.

---

## 9. Nav and sidebar definitions

**The live source is `app/sidebar/_components/SidebarRoutes.tsx`** (806 lines). It holds six hard-coded `SectionType[]` arrays: `GlobalRoutes`, `adminRoutes`, `managerRoutes`, `propertyOwnerRoutes`, `utilityRoutes` and `tenantRoutes`. Each route looks like this:

```ts
{ id: 2, icon: FileText, label: "Leases", href: "dashboard/tenant/leases", isShare: false }
```

- `href` has no leading slash. `SidebarItem` adds it and marks an item active only on an exact match (`normalizedPathName === normalizedHref`).
- Admin options that depend on features are spliced in by numeric id. `withInHouseUtilityRoutes()` appends to `route.id === 58` and `route.id === 6` when `useBulkBillContext(role === "ADMIN").data?.enabled`.
- `managerRoutes` is a separate copy with `dashboard/building_manager/...` hrefs. It is not generated from `adminRoutes`.
- Section titles `"__dashboard__"` and `"__nav__"` are sentinels for unlabelled groups.

**`lib/nav.ts` is dead.** It has 0 importers. Its `getNavForRole` uses shadcn-style `{ title, url, icon: "SquareTerminal" }` entries pointing at routes that don't exist (`/global/users`, `/global/system/logs`). Likewise, `app/sidebar/app-sidebar.tsx`, `nav-main.tsx`, `nav-projects.tsx`, `nav-user.tsx` and `team-switcher.tsx`, `app/dashboard/shadcn_components/*`, `app/dashboard/_components/Layout.tsx` and `app/dashboard/global/_components/Layout.tsx` are not used by any role layout. They are leftovers from the template.

---

## 10. i18n readiness (Somali, Arabic and RTL in Phase 1)

**There is no i18n infrastructure.** That means no `next-intl`, `i18next`, `react-intl` or `lingui`, and no message catalogues (0 matches). All user-facing text is inline English, including:

- Nav labels: `label: "Units (Apartments)"`, `"Maintenance Requests"` in `SidebarRoutes.tsx`
- Validation messages: `"Full name is required"` (`TenantRegistrationForm.tsx`), `'Title is required'` (`ExpenseForm.tsx`)
- Toasts: `adminToast({ title: "Could not save building", ... })`, `'Expense recorded'`
- Fallbacks: `formatApiError` returns `"Request failed"`, and `apiFetch` returns `` `Request failed: ${message}` ``
- Backend error strings, which are shown verbatim (for example the `COMPANY_READ_ONLY` message), so localising them needs backend `code`s mapped on the client
- Role labels: `{ value: "PROPERTY_OWNER", label: "Property owner" }` in `lib/portal.ts`, and `String(user.role).replace(/_/g, " ")` in `NavbarUserAvatar.tsx`
- Metadata: `BRAND` and `description` in `app/layout.tsx`
- Pluralisation built from English strings: `` `${minutes} minute${minutes !== 1 ? 's' : ''}` `` in `AuthOptions.ts`

**Locale and direction are hard-coded:**
- `<html lang="en">` in `app/layout.tsx`. There is no `dir` attribute anywhere.
- Explicit locales are mixed: `toLocaleDateString("en-GB")` ×17, `("en-US")` ×16, `toLocaleString("en-US")` ×9, `Intl.NumberFormat("en-US")` ×4 (including `lib/money.ts:81`), plus one `"default"`.
- Layout uses physical CSS. There are about 1,516 physical direction classes (`ml-`, `mr-`, `pl-`, `pr-`, `text-left`, `text-right`, `left-`, `right-`) against 2 logical ones (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`). The shell itself is physical: `md:pl-[var(--sidebar-width,15.625rem)]`, a sidebar fixed on the left, `<Toaster position="top-right">`, and `SidebarItem` `gap-3 px-4`.
- Fonts: `Inter` and `Playfair_Display` load `subsets: ["latin"]` only, so Arabic script falls back to system fonts.

Conclusion: every string and every directional class will need to be touched. The cheapest seams are `SidebarRoutes.tsx` (labels in one place), `adminToast` (one call shape), `formatApiError` (one place to map backend `code`s) and the root layout (`lang`, `dir`, fonts).

---

## Observations: inconsistencies and apparent bugs (recorded, not fixed)

1. **sonner toasts never render.** Six global-admin files `import { toast } from "sonner"`, but only the react-hot-toast `<Toaster>` is mounted (`app/layout.tsx`). Success and error feedback on company create and edit, global settings and global user create is silent.
2. **The read-only membership mode is invisible.** `companyAccess` is returned at login and dropped by `authorize`, and no UI reacts to `COMPANY_READ_ONLY`. Users find out only after a failed submit (§7.4).
3. **The manager portal bounces off admin redirects.** Shared admin pages that call `redirect("/dashboard/admin/...")` send a `MANAGER` user to `/dashboard/admin`, and `proxy.ts` then redirects them to the manager **root**. This happens through `building_manager/leases/archive/page.tsx`, which re-exports admin `leases/archive` (redirects to `/dashboard/admin/leases/archived`), and through `building_manager/financial/payments/record/page.tsx`, which re-exports admin `payments/record` (redirects to `/dashboard/admin/financial/invoices?status=UNPAID` when there is no `invoiceId`). `redirect` is not rewritten by `portal-nav`.
4. **Manager query keys escape the invalidation helpers.** Separate manager pages use `["manager", "lease", id]`, `["manager", "tenants"]` and `["manager", "units"]`, but the shared admin mutations call `invalidateLeaseRelatedCaches` and similar, which invalidate `["lease"]`, `["tenants"]` and `["units"]`. Prefix matching does not reach `["manager", ...]`, so manager detail pages can show stale data for up to `staleTime`. `ChangeUnitDialog.tsx:104` and `SwapUnitsDialog.tsx:124` patch this by hand.
5. **Dead manager components.** `building_manager/{buildings,maintenance,rent-schedules,tenants,units}/_components/List.tsx` (and `FloorUnitsView.tsx`, `Column.tsx`) are never imported, because the matching `page.tsx` re-exports the admin page. They still contain their own `["manager", ...]` queries, which can mislead anyone who edits them.
6. **Tenant list silently truncates at 100.** `admin/tenants/_components/List.tsx` fetches `page: "1", limit: "100"` once and paginates locally. A Company with more than 100 Tenants won't see the rest, and nothing says so.
7. **Two `apiFetch`s with the same name and different behaviour.** The global-admin area uses the server-action `lib/api.ts`, which does not apply the portal path rewrite or the utility company header and costs an extra server hop. `useCompanyBranding` and `useCompanyCurrency` (mounted in every layout) also use it. A wrong auto-import silently changes the behaviour.
8. **`api-client` calls `getSession()` on every request.** That is a `/api/auth/session` round trip before each API call. It also sets `Content-Type: application/json` on GETs and on non-JSON bodies such as `Blob` and `URLSearchParams`.
9. **Session lifetimes disagree.** NextAuth `maxAge` and the `auth_token` cookie in `AuthOptions.ts` last 2 hours. `app/api/auth/set-cookie/route.ts` sets `auth_token` for 24 hours ("to match NextAuth JWT", which it doesn't). `lib/auth/helper.ts` says `SESSION_COOKIE_MAX_AGE = 7 days`. `set-cookie` has no callers.
10. **`lib/auth/edge-session-auth.ts` and `server-session-auth.ts`** decode `auth_token` with a homemade, non-cryptographic `simpleHash` "JWT", which would never verify the backend's real JWT. They have no importers (dead), but they are dangerous to revive.
11. **`/api/proxy-image` uses a loose allowlist.** `url.hostname.includes(domain)` accepts hosts like `digitaloceanspaces.com.attacker.tld`. The route sits outside the `proxy.ts` matcher, so it is unauthenticated. This is a possible SSRF and open proxy.
12. **`next.config.ts` has a debug beacon.** In development it `fetch`es `http://127.0.0.1:7918/ingest/...` on every config load (an `// #region agent log` block). `allowedDevOrigins` hard-codes a LAN IP, and `images.remotePatterns` includes `example.com`, `github.com` and placeholder hosts.
13. **Dead and template code.** This includes `lib/nav.ts`, `lib/auth.ts` (airline roles), `lib/server/branch-*.ts`, `lib/master-data-api.ts`, `lib/api/global/systemFeePayments.ts`, `contexts/ThemeContext.tsx`, `hooks/use-toast.ts` (and the unmounted shadcn toaster), `app/sidebar/{app-sidebar,nav-*,team-switcher}.tsx`, `app/dashboard/shadcn_components/*`, `app/dashboard/_components/Layout.tsx`, `global/_components/Layout.tsx`, `global/(pages)/user/new/page-clean.tsx`, `components/ui/DeleteFlightDialog.tsx`, `app/api/tickets/[id]/pdf`, `ticketsFetch`, and `app/api/notifications/booking-confirmation`. Packages with no use include `sweetalert2`, `zod` and resolvers in feature code, and `jsonwebtoken`.
14. **Duplicated features.** `admin/expense/_components/ExpenseForm.tsx` and `admin/financial/expenses/_components/ExpenseForm.tsx` are separate forms (about 800 diff lines), behind separate routes (`/admin/expense` and `/admin/financial/expenses`). `dashboard/_components/Setting.tsx` and `Settings.tsx` both exist.
15. **Invalidation is half-centralised.** 72 files use `admin-query-invalidation.ts`, 70 call `invalidateQueries` inline, and 12 do both. All of `admin/accounting/*` bypasses the helpers.
16. **Error extraction is inconsistent.** `formatApiError(res.error)` is the convention, but mutation paths often use `res.error || '...'` directly (for example `ExpenseForm.tsx`), which shows `[object Object]` for structured errors.
17. **Some admin-only areas bypass the portal link and router wrappers.** `hrm/*`, `branch/*`, `settings/CompanySettingsPage.tsx` and others use raw `next/link` and `next/navigation` `useRouter`. That is harmless today, but those pages would break if the manager portal ever re-exports them.
18. **The role-to-path mapping is defined three times** (`proxy.ts`, `lib/dashboard-home.ts`, `SidebarRoutes.tsx`), and the sign-in default `callbackUrl` is `/dashboard/global` for every role, which relies on the proxy to correct it. `proxy.ts` also checks `expectedPath && !pathname.startsWith(expectedPath)` twice. The second block can never trigger.
19. **The sidebar marks items active only on an exact path match.** `SidebarItem` compares `normalizedPathName === normalizedHref`, so a parent item is not highlighted on `[id]`, `new` or `edit` sub-pages.
