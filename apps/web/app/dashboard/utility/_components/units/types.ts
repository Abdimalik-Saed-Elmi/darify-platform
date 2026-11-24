import type { UtilityBill, UtilityType } from "../types";

export type PendingUtilityDisplayStatus = "PENDING" | "OVERDUE";

export type UnitStatementProfile = {
  id: string;
  unitNumber: string;
  floorNumber: number;
  unitType: string;
  sizeSqm: number | null;
  rooms: number | null;
  bathrooms: number | null;
  status: string;
  monthlyRent: number | null;
  building: { id: string; name: string; address: string | null };
  tenant: {
    id: string;
    displayName: string | null;
    contactPhone: string | null;
    contactEmail: string | null;
  } | null;
};

export type UnitStatementPendingBill = UtilityBill & {
  displayStatus: PendingUtilityDisplayStatus;
};

export type UnitPendingBillsStatement = {
  unit: UnitStatementProfile;
  bills: UnitStatementPendingBill[];
  billsByType: Record<UtilityType, UnitStatementPendingBill[]>;
  totals: {
    electricity: number;
    water: number;
    waste: number;
    grandTotal: number;
    billCount: number;
  };
  generatedAt: string;
};
