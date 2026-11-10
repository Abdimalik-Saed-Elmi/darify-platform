// Follows: app/dashboard/admin/financial/invoices/_components/CreateInvoiceForm.tsx (todayLocal: the viewer's own calendar day for a date
// field's default) and utility-charges/_components/RecordReadingsSheet.tsx (a picked day goes to the API as `${day}T00:00:00.000Z`).
// The DateInput yields the viewer's local day ("YYYY-MM-DD"), so a default must be local too, never `toISOString().slice(0, 10)`
// (UTC). The API reads a date-only value as that UTC day and refuses one after "now".

/** "YYYY-MM-DD" in the viewer's calendar. */
export function todayLocal(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * A picked day as the ISO instant sent to the API: that day at 00:00 UTC, as before. East of UTC, in the first hours of the
 * local day, "today" is still yesterday in UTC and 00:00 UTC of the local day would be in the future; the viewer's own today is then
 * sent as the current instant (the API reads it as the UTC day it is now). Any other day is unchanged.
 */
export function dayToApiInstant(ymd: string, now: Date = new Date()): string {
  const midnight = new Date(`${ymd}T00:00:00.000Z`);
  if (ymd === todayLocal(now) && midnight.getTime() > now.getTime()) return now.toISOString();
  return midnight.toISOString();
}
