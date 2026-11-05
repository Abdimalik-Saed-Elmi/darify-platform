import { formatMoney as formatCompanyMoney } from "@/lib/money";
export type UtilityType = "ELECTRICITY" | "WATER" | "WASTE";
export type UtilityBillStatus = "DRAFT" | "SENT" | "PAID" | "CANCELLED";
export type UtilityBillingMode = "METERED" | "FIXED";

export const UTILITY_TYPE_BADGE: Record<
  UtilityType,
  { label: string; tone: string }
> = {
  ELECTRICITY: {
    label: "Electricity",
    tone: "bg-amber-100 text-amber-800 border border-amber-200",
  },
  WATER: {
    label: "Water",
    tone: "bg-sky-100 text-sky-800 border border-sky-200",
  },
  WASTE: {
    label: "Waste",
    tone: "bg-emerald-100 text-emerald-800 border border-emerald-200",
  },
};

/** User-facing utility statuses are Paid / Unpaid only. Backend DRAFT|SENT ≡ unpaid. */
export const BILL_STATUS_BADGE: Record<
  UtilityBillStatus,
  { label: string; tone: string }
> = {
  DRAFT: {
    label: "Unpaid",
    tone: "bg-blue-100 text-blue-800 border border-blue-200",
  },
  SENT: {
    label: "Unpaid",
    tone: "bg-blue-100 text-blue-800 border border-blue-200",
  },
  PAID: {
    label: "Paid",
    tone: "bg-emerald-100 text-emerald-800 border border-emerald-200",
  },
  CANCELLED: {
    label: "Cancelled",
    tone: "bg-red-100 text-red-800 border border-red-200",
  },
};

/** List/filter value: Unpaid maps to backend DRAFT | SENT. */
export type UtilityBillStatusFilter = "ALL" | "UNPAID" | "PAID";

export function isUtilityBillUnpaid(status: UtilityBillStatus): boolean {
  return status === "DRAFT" || status === "SENT";
}

export type UtilityCompanyProfile = {
  id: string;
  name: string;
  type: UtilityType;
  email: string | null;
  phone: string | null;
  address: string | null;
  contactPerson: string | null;
  ratePerUnit: number | null;
  fixedAmount?: number | null;
  unitLabel: string;
  paymentInstructions: string | null;
  isOwnCompanyUtility?: boolean;
  parentCompany?: { id: string; name: string };
};

export type AssignedUtilityCompany = {
  id: string;
  name: string;
  type: UtilityType;
  ratePerUnit: number | null;
  fixedAmount: number | null;
  unitLabel: string;
  isActiveContext?: boolean;
};

export type UtilityCustomer = {
  id: string;
  houseNo: string;
  customerName: string;
  area: string | null;
  isActive: boolean;
  tenantId: string | null;
  unitId: string | null;
  buildingId: string | null;
  tenant?: { id: string; displayName: string | null; contactPhone: string | null } | null;
  unit?: {
    id: string;
    unitNumber: string;
    building?: { id: string; name: string };
  } | null;
  building?: { id: string; name: string } | null;
  _count?: { bills: number };
};

export type UtilityBill = {
  id: string;
  billNumber: string;
  issueDate: string;
  billingPeriodStart: string | null;
  billingPeriodEnd: string | null;
  previousReading: number;
  currentReading: number;
  unitsUsed: number;
  ratePerUnit: number;
  unitLabel: string;
  usageCost: number;
  previousBalance: number;
  totalAmount: number;
  status: UtilityBillStatus;
  dueDate: string | null;
  notes: string | null;
  sentAt: string | null;
  paidAt: string | null;
  utilityCustomer: {
    id: string;
    houseNo: string;
    customerName: string;
    area: string | null;
    tenantId: string | null;
  };
  unit?: {
    id: string;
    unitNumber: string;
    floorNumber: number;
    building: { id: string; name: string };
  } | null;
  utilityCompany: {
    id: string;
    name: string;
    type: UtilityType;
    paymentInstructions: string | null;
  };
};

export function isWasteUtility(type: UtilityType): boolean {
  return type === "WASTE";
}

/** Company-currency amount ("KSh 12,500.00"). */
export function formatMoney(value: number | null | undefined) {
  return formatCompanyMoney(value);
}
