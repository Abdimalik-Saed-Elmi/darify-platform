import type { MaintenanceStatus } from "./types";

export const MAINTENANCE_STATUS_ORDER: MaintenanceStatus[] = [
  "OPEN",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
];

export const MAINTENANCE_STATUS_COLORS: Record<MaintenanceStatus, string> = {
  OPEN: "#ea580c",
  IN_PROGRESS: "#f59e0b",
  COMPLETED: "#10b981",
  CANCELLED: "#94a3b8",
};

export const MAINTENANCE_STATUS_LABELS: Record<MaintenanceStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const chartTooltipContentStyle = {
  backgroundColor: "white",
  border: "none",
  borderRadius: "8px",
  boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
} as const;
