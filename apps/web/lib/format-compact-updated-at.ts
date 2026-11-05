import {
  differenceInDays,
  differenceInHours,
  differenceInMinutes,
  format,
  isThisYear,
} from "date-fns";

/** Compact relative/absolute timestamp for DataTable "Updated" columns. */
export function formatCompactUpdatedAt(
  value?: string | Date | null,
): string {
  if (value == null || value === "") return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  const now = new Date();
  const mins = differenceInMinutes(now, date);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;

  const hours = differenceInHours(now, date);
  if (hours < 24) return `${hours}h ago`;

  const days = differenceInDays(now, date);
  if (days < 7) return `${days}d ago`;

  if (isThisYear(date)) return format(date, "d MMM");
  return format(date, "d MMM yyyy");
}

/** Full timestamp for native title tooltips on compact Updated cells. */
export function formatUpdatedAtTitle(
  value?: string | Date | null,
): string | undefined {
  if (value == null || value === "") return undefined;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return format(date, "MMM d, yyyy HH:mm");
}
