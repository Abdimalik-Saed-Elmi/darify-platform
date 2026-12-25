import type { FeeSettingsValue } from "../../_components/FeeSettingsDialog";

export type ProfileTab = "overview" | "units" | "invoices" | "payments" | "ledger";

export const PROFILE_TABS: { value: ProfileTab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "units", label: "Units" },
  { value: "invoices", label: "Owner invoices" },
  { value: "payments", label: "Payments" },
  { value: "ledger", label: "Ledger" },
];

export function parseProfileTab(raw: string | null | undefined): ProfileTab {
  return PROFILE_TABS.some((t) => t.value === raw)
    ? (raw as ProfileTab)
    : "overview";
}

/** Server-derived Occupancy (utils/occupancy.ts on the API). */
export type UnitOccupancy = "RENTED" | "OWNER_OCCUPIED" | "VACANT";

export type OccupancyCounts = {
  total: number;
  rented: number;
  ownerOccupied: number;
  vacant: number;
};

/** GET /owners/:ownerId/summary */
export type OwnerSummary = {
  owner: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    isActive: boolean;
    createdAt: string;
  };
  /** Owner Ledger balance. null for a manager when the owner has an Owner Invoice with units outside his buildings. */
  balance: number | null;
  units: OccupancyCounts;
  buildings: Array<{ id: string; name: string } & OccupancyCounts>;
  serviceCharge: {
    monthlyTotal: number;
    unitsWithoutRate: number;
    /** Balance still owed on unpaid Owner Invoices. null for a manager when one of them also has units outside his buildings. */
    outstanding: number | null;
    /** Number of unpaid Owner Invoices. */
    openInvoices?: number;
    /** Owner Invoice Payments (not cancelled) dated this calendar year. null as `outstanding` is. */
    paidThisYear: number | null;
  };
};

export type ServiceChargeSource = "OVERRIDE" | "UNIT_TYPE" | "NONE";

/** GET /owners/:ownerId/units row */
export type OwnerUnitRow = {
  ownershipId: string;
  startDate: string;
  unit: {
    id: string;
    unitNumber: string;
    floorNumber: number | null;
    building: { id: string; name: string };
    unitType: string | null;
  };
  occupancy: UnitOccupancy;
  leaseId: string | null;
  tenant: { id: string; name: string; phone: string | null } | null;
  feeSettings: FeeSettingsValue | null;
  serviceCharge: {
    amount: number | null;
    source: ServiceChargeSource;
    override: number | null;
    unitTypeRate: number | null;
  };
};

/** GET /owners/:ownerId/ledger transaction */
export type OwnerLedgerRow = {
  id: string;
  type: string;
  amount: number;
  /** Left out for a manager: it counts the Owner's other Buildings. */
  runningBalance?: number;
  note: string | null;
  feeName: string | null;
  createdAt: string;
  unit: {
    id: string;
    unitNumber: string;
    building: { id: string; name: string };
  } | null;
  recordedBy?: { id: string; name: string } | null;
};

export function ownerProfileKey(ownerId: string, ...rest: unknown[]) {
  // Shares the "owner-ledger" prefix so the existing dialogs (top-up, payout,
  // fee settings, bulk assign) refresh every tab when they invalidate it.
  return ["owner-ledger", ownerId, ...rest];
}
