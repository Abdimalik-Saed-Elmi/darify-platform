export type UtilityType = "ELECTRICITY" | "WATER" | "WASTE";

export type UtilityCompanyRow = {
  id: string;
  name: string;
  type: UtilityType;
  email: string | null;
  phone: string | null;
  address: string | null;
  contactPerson: string | null;
  assignedBuildingIds?: string[];
  parentCompanyId?: string;
  parentCompany?: { id: string; name: string } | null;
  isOwnCompanyUtility?: boolean;
  /** Selling rate per unit (metered). */
  ratePerUnit?: number | null;
  /** Selling rate for waste: flat fee per Unit per period. */
  fixedAmount?: number | null;
  unitLabel?: string | null;
  /** In-house only: buying rate (per unit; per Building per period for waste). */
  buyingRate?: number | null;
  supplierId?: string | null;
  supplier?: { id: string; name: string } | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: { users: number };
};

export type UtilityCompanyDetail = UtilityCompanyRow & {
  users: UtilityUserRow[];
};

export type UtilityUserRow = {
  id: string;
  name: string;
  email: string;
  role: string;
  phone: string | null;
  loginEnabled: boolean;
  isActive: boolean;
  lastLogin: string | null;
  createdAt: string;
  updatedAt: string;
  utilityCompanyId?: string | null;
  utilityCompanyIds?: string[];
};

export type AssignableUtilityUser = UtilityUserRow & {
  primaryCompany?: {
    id: string;
    name: string;
    type: UtilityType;
  } | null;
};

export const UTILITY_TYPE_LABELS: Record<UtilityType, string> = {
  ELECTRICITY: "Electricity",
  WATER: "Water",
  WASTE: "Waste management",
};

export type UtilityTypeBadge = {
  label: string;
  className: string;
  tone: string;
};

export const UTILITY_TYPE_BADGE: Record<UtilityType, UtilityTypeBadge> = {
  ELECTRICITY: {
    label: "Electricity",
    className: "bg-amber-100 text-amber-900 border-amber-200",
    tone: "bg-amber-100 text-amber-800 border border-amber-200",
  },
  WATER: {
    label: "Water",
    className: "bg-sky-100 text-sky-900 border-sky-200",
    tone: "bg-sky-100 text-sky-800 border border-sky-200",
  },
  WASTE: {
    label: "Waste",
    className: "bg-emerald-100 text-emerald-900 border-emerald-200",
    tone: "bg-emerald-100 text-emerald-800 border border-emerald-200",
  },
};

const FALLBACK_TYPE_BADGE: UtilityTypeBadge = {
  label: "Service",
  className: "bg-slate-100 text-slate-800 border-slate-200",
  tone: "bg-slate-100 text-slate-700 border border-slate-200",
};

export function isUtilityType(value: unknown): value is UtilityType {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(UTILITY_TYPE_BADGE, value)
  );
}

/** Resolve badge styles for a utility type; never returns undefined. */
export function resolveUtilityTypeBadge(
  type: string | null | undefined,
): UtilityTypeBadge {
  if (isUtilityType(type)) return UTILITY_TYPE_BADGE[type];
  return FALLBACK_TYPE_BADGE;
}
