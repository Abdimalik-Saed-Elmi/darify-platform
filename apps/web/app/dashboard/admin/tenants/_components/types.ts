import { formatMoney as formatCompanyMoney } from "@/lib/money";
import { sortByUnit } from "@/lib/unit-order";
export type { BuildingOption } from "../../buildings/_components/types";

export type TenantLeaseStatus = "active" | "ended" | "no_lease";

export interface TenantUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  isActive: boolean;
}

export interface TenantLeaseRef {
  id: string;
  status: string;
  startDate: string;
  endDate?: string | null;
  unit: {
    id: string;
    unitNumber: string;
    building: { id: string; name: string };
  };
}

export interface TenantLeaseTenantRef {
  id: string;
  lease: TenantLeaseRef;
}

/** List row from GET /api/v1/admin/tenants */
export interface TenantRow {
  id: string;
  companyId: string;
  userId: string | null;
  displayName: string | null;
  title?: string | null;
  gender?: string | null;
  idType?: string | null;
  photoUrl?: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  reference2Name?: string | null;
  reference2Phone?: string | null;
  occupation: string | null;
  employer: string | null;
  nationalId: string | null;
  passportNumber: string | null;
  nationality: string | null;
  dateOfBirth: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  user: TenantUser | null;
  leaseTenants?: TenantLeaseTenantRef[];
  /** Computed client-side for table filtering */
  leaseStatus?: TenantLeaseStatus;
}

export interface TenantFinancialSummary {
  currency?: string;
  rentAmount?: number;
  securityDeposit?: number;
  totalPaid: number;
  totalOutstanding: number;
  totalInvoiced: number;
  amountApplied: number;
  rentOutstanding?: number;
  depositOutstanding?: number;
  invoiceTotal?: number;
  invoicePaid?: number;
  invoiceBalance?: number;
  invoiceDepositBilled?: number;
  leaseCount: number;
  activeLeaseCount?: number;
}

export interface TenantLeaseDetail {
  id: string;
  status: string;
  startDate: string;
  endDate?: string | null;
  rentAmount?: number;
  securityDeposit?: number | null;
  currency?: string | null;
  contractNumber?: string | null;
  paymentFrequency?: string | null;
  outstanding?: number;
  rentOutstanding?: number;
  depositOutstanding?: number;
  unit: {
    id: string;
    unitNumber: string;
    floorNumber: number;
    building: { id: string; name: string };
  };
  leaseTenant: {
    id: string;
    role: string;
    startDate?: string | null;
    endDate?: string | null;
    isActive: boolean;
    createdAt: string;
  };
}

export interface TenantDetailData extends TenantRow {
  leases: TenantLeaseDetail[];
  financialSummary: TenantFinancialSummary;
  /** Payments (recorded against Invoices); receipt is the printed proof. */
  recentPayments: Array<{
    id: string;
    amount: number;
    paidAt: string;
    method: string | null;
    status: string;
    leaseId: string | null;
    receiptNumber: string | null;
  }>;
  documents: Array<{
    id: string;
    name: string;
    type: string;
    url: string;
    fileType?: string | null;
    uploadedAt: string;
    status: string;
  }>;
}

export interface TenantFormData {
  title: string;
  displayName: string;
  contactPhone: string;
  gender: string;
  idType: string;
  idNumber: string;
  dateOfBirth: string;
  nationality: string;
  contactEmail: string;
  notes: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  reference2Name: string;
  reference2Phone: string;
}

export const INITIAL_TENANT_FORM: TenantFormData = {
  title: "",
  displayName: "",
  contactPhone: "",
  gender: "",
  idType: "",
  idNumber: "",
  dateOfBirth: "",
  nationality: "",
  contactEmail: "",
  notes: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
  reference2Name: "",
  reference2Phone: "",
};

export const TENANT_TITLE_OPTIONS = ["Mr", "Mrs", "Ms", "Miss", "Dr", "Prof"] as const;
export const TENANT_GENDER_OPTIONS = ["Male", "Female", "Other"] as const;
export const TENANT_ID_TYPE_OPTIONS = [
  "Passport",
  "National ID",
  "Driver License",
  "Other",
] as const;

export const LEASE_STATUS_LABELS: Record<TenantLeaseStatus, string> = {
  active: "Active",
  ended: "Ended",
  no_lease: "No Lease",
};

export interface TenantImportRow {
  id: string;
  displayName: string;
  contactPhone: string;
  contactEmail: string;
  title: string;
  gender: string;
  idType: string;
  idNumber: string;
  nationality: string;
  dateOfBirth: string;
  notes: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  reference2Name: string;
  reference2Phone: string;
  valid: boolean;
  errors: string[];
}

export interface TenantBulkImportResult {
  created: number;
  failed: number;
  errors: Array<{ index: number; displayName?: string; error: string }>;
}

export function deriveLeaseStatus(tenant: TenantRow): TenantLeaseStatus {
  const bindings = tenant.leaseTenants ?? [];
  if (bindings.length === 0) return "no_lease";
  if (bindings.some((lt) => lt.lease?.status === "ACTIVE")) return "active";
  return "ended";
}

export function tenantToFormData(tenant: TenantDetailData | TenantRow): TenantFormData {
  const idType =
    tenant.idType ||
    (tenant.passportNumber ? "Passport" : tenant.nationalId ? "National ID" : "");
  const idNumber =
    tenant.idType === "Passport" || (!tenant.idType && tenant.passportNumber)
      ? tenant.passportNumber ?? tenant.nationalId ?? ""
      : tenant.nationalId ?? tenant.passportNumber ?? "";

  return {
    title: tenant.title ?? "",
    displayName: tenant.displayName ?? "",
    contactPhone: tenant.contactPhone ?? tenant.user?.phone ?? "",
    gender: tenant.gender ?? "",
    idType,
    idNumber,
    dateOfBirth: tenant.dateOfBirth
      ? tenant.dateOfBirth.slice(0, 10)
      : "",
    nationality: tenant.nationality ?? "",
    contactEmail: tenant.contactEmail ?? tenant.user?.email ?? "",
    notes: tenant.notes ?? "",
    emergencyContactName: tenant.emergencyContactName ?? "",
    emergencyContactPhone: tenant.emergencyContactPhone ?? "",
    reference2Name: tenant.reference2Name ?? "",
    reference2Phone: tenant.reference2Phone ?? "",
  };
}

export function formToApiPayload(form: TenantFormData): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    displayName: form.displayName.trim(),
    contactPhone: form.contactPhone.trim(),
    title: form.title || undefined,
    gender: form.gender || undefined,
    idType: form.idType || undefined,
    contactEmail: form.contactEmail.trim() || undefined,
    nationality: form.nationality.trim() || undefined,
    notes: form.notes.trim() || undefined,
    emergencyContactName: form.emergencyContactName.trim() || undefined,
    emergencyContactPhone: form.emergencyContactPhone.trim() || undefined,
    reference2Name: form.reference2Name.trim() || undefined,
    reference2Phone: form.reference2Phone.trim() || undefined,
  };

  if (form.dateOfBirth.trim()) {
    payload.dateOfBirth = new Date(form.dateOfBirth).toISOString();
  }

  const id = form.idNumber.trim();
  if (id) {
    if (form.idType === "Passport") {
      payload.passportNumber = id;
      payload.nationalId = undefined;
    } else {
      payload.nationalId = id;
      payload.passportNumber = undefined;
    }
  }

  return payload;
}

export function importRowToApiPayload(row: TenantImportRow): Record<string, unknown> {
  return formToApiPayload({
    title: row.title,
    displayName: row.displayName,
    contactPhone: row.contactPhone,
    gender: row.gender,
    idType: row.idType,
    idNumber: row.idNumber,
    dateOfBirth: row.dateOfBirth,
    nationality: row.nationality,
    contactEmail: row.contactEmail,
    notes: row.notes,
    emergencyContactName: row.emergencyContactName,
    emergencyContactPhone: row.emergencyContactPhone,
    reference2Name: row.reference2Name,
    reference2Phone: row.reference2Phone,
  });
}

export function calcAgeFromDob(dob: string): string {
  if (!dob.trim()) return "—";
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return "—";
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age -= 1;
  return age >= 0 ? String(age) : "—";
}

export function formatTenantCurrency(
  value: number | null | undefined,
  currency?: string | null,
): string {
  if (value == null) return "—";
  return formatCompanyMoney(value, currency);
}

export function formatTenantDate(date?: string | null): string {
  if (!date) return "—";
  return new Date(date).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** The Unit a Tenant lives in now (active Lease first, else their latest). */
export function tenantCurrentUnit(
  tenant: Pick<TenantRow, "leaseTenants">,
): { buildingName: string; unitNumber: string } | null {
  const active = tenant.leaseTenants?.find((lt) => lt.lease?.status === "ACTIVE");
  const lt = active ?? tenant.leaseTenants?.[0];
  const u = lt?.lease?.unit;
  return u ? { buildingName: u.building.name, unitNumber: u.unitNumber } : null;
}

/**
 * Tenant list order: by their current Unit (building, then unit number read
 * naturally); Tenants without a Unit follow, most recently updated first.
 */
export function sortTenantsByUnit<
  T extends Pick<TenantRow, "leaseTenants" | "updatedAt">,
>(tenants: readonly T[]): T[] {
  const housed = tenants.filter((t) => tenantCurrentUnit(t));
  const unhoused = tenants
    .filter((t) => !tenantCurrentUnit(t))
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return [
    ...sortByUnit(
      housed,
      (t) => tenantCurrentUnit(t)?.buildingName,
      (t) => tenantCurrentUnit(t)?.unitNumber,
    ),
    ...unhoused,
  ];
}
