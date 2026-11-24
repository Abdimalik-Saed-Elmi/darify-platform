import type { QueryClient } from "@tanstack/react-query";

/**
 * Central place for React Query invalidations after admin mutations.
 * Uses prefix matching (TanStack Query v5): `queryKey: ["leases"]` invalidates
 * `["leases", filters]` etc.
 *
 * Common key prefixes in admin dashboard:
 * - Buildings: ["buildings"], ["building", id], ["buildings","options"]
 * - Units: ["units"], ["unit", id]
 * - Leases: ["leases"], ["lease", id], schedules ["lease", id, "schedules"], ...
 * - Rent schedules page: ["rent-schedules", ...]
 * - Tenants: ["tenants"], ["tenant", id], pickers ["tenants","picker", ...]
 * - Branch UI: ["branches"], ["branch", id], ["branch-users", branchId]
 * - SMS: ["admin-sms-analytics"], ["admin-sms-messages"]
 * - Financial payments: ["financial-payments"], ["financial-invoices"], ["financial-invoice", id], ...
 */

async function invalidatePrefixes(
  queryClient: QueryClient,
  keys: readonly (readonly unknown[])[],
) {
  await Promise.all(
    keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}

/** After lease create/update, schedules, payments, tenants on lease, unit occupancy pickers. */
export async function invalidateLeaseRelatedCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["leases"],
    ["lease"],
    ["rent-schedules"],
    ["units"],
    ["buildings"],
    ["tenants"],
  ]);
}

export async function invalidateBuildingRelatedCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["buildings"],
    ["building"],
    ["units"],
    ["leases"],
    ["branches"],
    ["branch"],
  ]);
}

export async function invalidateUnitRelatedCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["units"],
    ["unit"],
    ["buildings"],
    ["leases"],
    ["lease"],
    ["maintenance-requests"],
    ["maintenance-request"],
  ]);
}

export async function invalidateTenantRelatedCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["tenants"],
    ["tenant"],
    ["company-users"],
    ["leases"],
    ["lease"],
  ]);
}

export async function invalidateOwnerRelatedCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["owners"],
    ["owner"],
    ["units"],
    ["buildings"],
  ]);
}

export async function invalidateFacilityRelatedCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["facilities"],
    ["facility"],
    ["buildings"],
  ]);
}

export async function invalidateUnitTypeRelatedCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["unit-types"],
    ["unit-type"],
    ["units"],
    ["unit"],
  ]);
}

export async function invalidateExpenseRelatedCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["expenses"],
    ["expense"],
    ["expense-categories"],
    ["financial-expenses"],
    ["financial-expense-categories"],
  ]);
}

export async function invalidateInventoryRelatedCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["inventory-items"],
    ["inventory-item"],
    ["inventory-categories"],
    ["inventory-low-stock"],
    ["inventory-usages"],
    ["inventory-item-history"],
  ]);
}

export async function invalidatePosRelatedCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["pos-catalog"],
    ["pos-sales"],
    ["pos-sale"],
    ["pos-ledgers"],
    ["pos-ledger"],
    ["pos-tenant-units"],
    ["sale-products"],
    ["sale-product"],
    ["sale-product-history"],
    ["sale-product-categories"],
    ["cash-and-bank-accounts"],
  ]);
}

export async function invalidateSaleProductRelatedCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["sale-products"],
    ["sale-product"],
    ["sale-product-history"],
    ["sale-product-categories"],
    ["pos-catalog"],
  ]);
}

export async function invalidateMaintenanceRelatedCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["maintenance-requests"],
    ["maintenance-request"],
    ["units"],
  ]);
}

/** After recording a financial (invoice) payment — lists, invoice balance/KPIs, accounts, dashboard. */
export async function invalidateFinancialPaymentCaches(
  queryClient: QueryClient,
  opts?: { invoiceId?: string; tenantId?: string; paymentId?: string },
) {
  await invalidatePrefixes(queryClient, [
    ["financial-payments"],
    ["financial-payment"],
    ["financial-invoices"],
    ["financial-invoice-kpis"],
    ["financial-invoice"],
    ["tenant-payment-context"],
    ["financial-accounts"],
    ["dashboard", "admin"],
    ["admin", "reports", "dashboard-financials"],
    // Lease payments tab and Rent Schedule periods mirror the covering Invoice.
    ["lease"],
    ["rent-schedules"],
  ]);
  if (opts?.invoiceId) {
    await queryClient.invalidateQueries({
      queryKey: ["financial-invoice-reminder-context", opts.invoiceId],
    });
  }
  if (opts?.tenantId) {
    await queryClient.invalidateQueries({
      queryKey: ["tenant", opts.tenantId],
    });
  }
  if (opts?.paymentId) {
    await queryClient.invalidateQueries({
      queryKey: ["financial-payment", opts.paymentId],
    });
  }
}

export async function invalidateBranchRelatedCaches(
  queryClient: QueryClient,
  opts?: { branchId?: string },
) {
  await invalidatePrefixes(queryClient, [
    ["branches"],
    ["branch"],
    ["branch-users"],
    ["buildings"],
    ["leases"],
    ["units"],
  ]);
  if (opts?.branchId) {
    await queryClient.invalidateQueries({
      queryKey: ["branch-users", opts.branchId],
    });
    await queryClient.invalidateQueries({ queryKey: ["branch", opts.branchId] });
    await queryClient.invalidateQueries({
      queryKey: ["branch-report", opts.branchId],
    });
  }
}

export async function invalidateCompanyUserCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["admin-company-users"],
    ["admin-company-user"],
    ["buildings"],
    ["users"],
    ["tenants"],
    ["tenant"],
  ]);
}

export async function invalidateSmsCaches(queryClient: QueryClient) {
  await invalidatePrefixes(queryClient, [
    ["admin-sms-analytics"],
    ["admin-sms-messages"],
    ["admin-sms-batches"],
    ["admin-sms-settings"],
  ]);
}

export async function invalidateUtilityCompanyCaches(
  queryClient: QueryClient,
  opts?: { companyId?: string },
) {
  await invalidatePrefixes(queryClient, [
    ["utility-companies"],
    ["utility-company"],
    ["utility-company-users"],
    ["bulk-utility-bills"],
  ]);
  if (opts?.companyId) {
    await queryClient.invalidateQueries({
      queryKey: ["utility-company", opts.companyId],
    });
    await queryClient.invalidateQueries({
      queryKey: ["utility-company-users", opts.companyId],
    });
  }
}

/** After invoice create, cancel, or auto-generate — lists, KPIs, detail, tenant context. */
export async function invalidateFinancialInvoiceCaches(
  queryClient: QueryClient,
  opts?: { invoiceId?: string; tenantId?: string },
) {
  await invalidatePrefixes(queryClient, [
    ["financial-invoices"],
    ["financial-invoice-kpis"],
    ["financial-invoice"],
    ["tenant-payment-context"],
    ["dashboard", "admin"],
    ["admin", "reports"],
  ]);
  if (opts?.invoiceId) {
    await queryClient.invalidateQueries({
      queryKey: ["financial-invoice", opts.invoiceId],
    });
    await queryClient.invalidateQueries({
      queryKey: ["financial-invoice-reminder-context", opts.invoiceId],
    });
  }
  if (opts?.tenantId) {
    await queryClient.invalidateQueries({
      queryKey: ["tenant", opts.tenantId],
    });
  }
}

/**
 * After company logo / profile save. Call this from Company Profile logo
 * upload, crop-save, and profile PUT so sidebar, dashboard, and PDF context refetch.
 */
export const COMPANY_BRANDING_QUERY_KEYS = [
  ["auth-profile-branding"],
  ["company-profile"],
  ["company-pdf-context"],
  ["admin", "pdf-settings"],
] as const;

export async function invalidateCompanyBrandingCaches(
  queryClient: QueryClient,
) {
  await invalidatePrefixes(queryClient, COMPANY_BRANDING_QUERY_KEYS);
}
