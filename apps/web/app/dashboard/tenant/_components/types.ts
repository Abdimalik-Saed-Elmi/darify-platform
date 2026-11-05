export function formatTenantDate(date?: string | null): string {
  if (!date) return "—";
  return new Date(date).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function formatTenantDateTime(date?: string | null): string {
  if (!date) return "—";
  return new Date(date).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function leaseStatusTone(status: string): string {
  const s = status.toUpperCase();
  if (s === "ACTIVE") return "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15";
  if (s === "ENDED" || s === "TERMINATED") {
    return "bg-rose-100 text-rose-700 ring-1 ring-rose-600/15";
  }
  return "bg-amber-100 text-amber-800 ring-1 ring-amber-600/15";
}

export function scheduleStatusTone(status: string): string {
  const s = status.toUpperCase();
  if (s === "PAID" || s === "COMPLETED") {
    return "bg-emerald-100 text-emerald-700";
  }
  if (s === "OVERDUE" || s === "PARTIAL") {
    return "bg-red-100 text-red-700";
  }
  return "bg-slate-100 text-slate-700";
}

export function maintenanceStatusTone(status: string): string {
  const s = status.toUpperCase();
  if (s === "OPEN") return "bg-orange-100 text-orange-800";
  if (s === "IN_PROGRESS") return "bg-amber-100 text-amber-800";
  if (s === "COMPLETED") return "bg-emerald-100 text-emerald-800";
  return "bg-slate-200 text-slate-700";
}
