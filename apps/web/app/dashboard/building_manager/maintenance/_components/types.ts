export type MaintenanceStatus =
  | "OPEN"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

export type MaintenancePriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";

export interface BuildingOption {
  id: string;
  name: string;
}

export interface MaintenanceUserRef {
  id: string;
  name: string;
  email: string;
}

export interface MaintenanceUnitRef {
  id: string;
  unitNumber: string;
  floorNumber: number;
}

/** GET /api/v1/manager/maintenance-requests */
export interface MaintenanceRow {
  id: string;
  title: string;
  description: string | null;
  status: MaintenanceStatus;
  priority: MaintenancePriority;
  reportedAt: string;
  scheduledAt: string | null;
  completedAt: string | null;
  companyId: string;
  buildingId: string;
  unitId: string | null;
  reportedById: string;
  assignedToId: string | null;
  createdAt: string;
  updatedAt: string;
  building: { id: string; name: string };
  reportedBy: MaintenanceUserRef;
  assignedTo: MaintenanceUserRef | null;
  unit: MaintenanceUnitRef | null;
}

export const STATUS_LABELS: Record<MaintenanceStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const PRIORITY_LABELS: Record<MaintenancePriority, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  URGENT: "Urgent",
};

export const STATUSES: MaintenanceStatus[] = [
  "OPEN",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
];

export const PRIORITIES: MaintenancePriority[] = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "URGENT",
];
