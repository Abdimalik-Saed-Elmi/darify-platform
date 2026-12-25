import type { OccupancyType } from "../../owners/_components/occupancy";
import type { FeeSettingsValue } from "../../owners/_components/FeeSettingsDialog";

export type AssignmentTenant = {
  id: string;
  displayName: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
};

export type AssignmentRow = {
  id: string;
  unitNumber: string;
  floorNumber: number;
  status: string;
  monthlyRent: number | null;
  buildingId?: string;
  building: { id: string; name: string };
  updatedAt?: string;
  assignment: {
    id: string;
    occupancyType: OccupancyType;
    ownerId: string;
    startDate?: string;
    endDate?: string | null;
    isActive?: boolean;
    createdAt?: string;
    updatedAt?: string;
    owner: {
      id: string;
      name: string;
      email: string;
      phone?: string | null;
    };
  } | null;
  activeLease?: {
    id: string;
    occupantType: string;
    status: string;
    rentAmount?: number;
    tenant?: AssignmentTenant | null;
  } | null;
  feeSettings: FeeSettingsValue | null;
};

export type AssignmentMeta = {
  assigned: number;
  rental: number;
  ownerOccupied: number;
  vacant: number;
  unassigned: number;
  totalUnits: number;
};

export type OwnerOption = {
  id: string;
  name: string;
  email: string;
};

export type BuildingOption = { id: string; name: string };

export type UnitOption = {
  id: string;
  unitNumber: string;
  floorNumber: number;
  status: string;
  building: { id: string; name: string };
  assignment: { id: string; ownerId: string } | null;
  activeLease?: { occupantType: string } | null;
};

export type AssignmentLease = {
  id: string;
  contractNumber: string | null;
  status: string;
  occupantType: string;
  rentAmount: number;
  securityDeposit: number | null;
  startDate: string;
  endDate: string | null;
  paymentFrequency: string;
  tenants: Array<{
    id: string;
    role: string;
    isActive: boolean;
    tenant: AssignmentTenant & {
      user?: {
        id: string;
        name: string;
        email: string;
        phone: string | null;
      } | null;
    };
  }>;
};

export type AssignmentDetail = {
  unit: {
    id: string;
    unitNumber: string;
    floorNumber: number;
    status: string;
    monthlyRent: number | null;
    rooms: number | null;
    bathrooms: number | null;
    sizeSqm: number | null;
    unitType: string;
    building: {
      id: string;
      name: string;
      address?: string | null;
      location?: string | null;
    };
  };
  assignment: {
    id: string;
    occupancyType: OccupancyType;
    startDate: string;
    endDate: string | null;
    isActive: boolean;
    ownerId: string;
    createdAt: string;
    updatedAt: string;
    owner: {
      id: string;
      name: string;
      email: string;
      phone: string | null;
      isActive: boolean;
      createdAt: string;
    };
  } | null;
  /** null with no owner, and for a manager when the owner has units outside his buildings. */
  ownerBalance: number | null;
  feeSettings: FeeSettingsValue | null;
  activeLease: AssignmentLease | null;
  leases: AssignmentLease[];
  ledgerTransactions: Array<{
    id: string;
    type: string;
    amount: number;
    /** Left out for a manager: it counts the Owner's other Buildings. */
    runningBalance?: number;
    note: string | null;
    feeName: string | null;
    createdAt: string;
    recordedBy?: { id: string; name: string } | null;
  }>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    status: string;
    totalAmount: number;
    paidAmount: number;
    balance: number;
    dueDate: string;
    invoiceDate: string;
    periodStartDate: string;
    periodEndDate: string;
    tenant: { id: string; displayName: string };
    payments: Array<{
      id: string;
      amount: number;
      receiptNumber: string;
      paidAt: string;
      paymentMethod: { id: string; name: string };
    }>;
  }>;
  locked: boolean;
};
