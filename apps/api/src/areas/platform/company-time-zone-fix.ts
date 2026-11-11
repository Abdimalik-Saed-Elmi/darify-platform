import { DEFAULT_COMPANY_TIMEZONE, isKnownTimeZone } from "@/utils/business-timezone";

/**
 * The one-time time zone fix (Brief 15 A; round 10 R10-R8(a), R10-R9(a)). Every Company whose
 * `timezone` is missing or not on the list is set to Africa/Mogadishu: the zone its books were
 * already read in (the retired BUSINESS_TZ defaulted to it), so no posted date moves. Each change is
 * recorded per Company in the AuditLog (before, after, why), in the same transaction as the write.
 *
 * Idempotent: a Company already on the list is never touched, so a second run writes nothing. It is
 * a recorded developer correction, so it does not apply the lock (R10-R9(a): "After the lock, only a
 * recorded developer correction can change it"), and it never changes a zone that is on the list.
 */

export const TIMEZONE_FIX_ACTION = "COMPANY_TIMEZONE_FIXED";
export const TIMEZONE_FIX_SOURCE = "brief-15-a-timezone-fix";

type FixTx = {
  company: { update(args: { where: { id: string }; data: { timezone: string } }): Promise<unknown> };
  auditLog: { create(args: { data: Record<string, unknown> }): Promise<unknown> };
};
export type TimeZoneFixDb = {
  company: { findMany(args: { select: { id: true; name: true; timezone: true } }): Promise<{ id: string; name: string; timezone: string | null }[]> };
  $transaction<T>(fn: (tx: FixTx) => Promise<T>): Promise<T>;
};

export type TimeZoneFixLine = { companyId: string; name: string; before: string | null; after: string };
export type TimeZoneFixResult = { checked: number; alreadyValid: number; fixed: TimeZoneFixLine[] };

export async function fixCompanyTimeZones(
  db: TimeZoneFixDb,
  opts: { dryRun: boolean; log: (m: string) => void; now?: Date },
): Promise<TimeZoneFixResult> {
  // Soft-deleted Companies included (ADR-030): a restored Company must not come back with a bad zone.
  const companies = await db.company.findMany({ select: { id: true, name: true, timezone: true } });
  const fixed: TimeZoneFixLine[] = [];
  for (const c of companies) {
    if (typeof c.timezone === "string" && isKnownTimeZone(c.timezone)) continue;
    const line = { companyId: c.id, name: c.name, before: c.timezone ?? null, after: DEFAULT_COMPANY_TIMEZONE };
    fixed.push(line);
    opts.log(`${opts.dryRun ? "would set" : "set"} ${c.name} (${c.id}) time zone ${JSON.stringify(line.before)} -> ${line.after}`);
    if (opts.dryRun) continue;
    await db.$transaction(async (tx) => {
      await tx.company.update({ where: { id: c.id }, data: { timezone: line.after } });
      await tx.auditLog.create({
        data: {
          action: TIMEZONE_FIX_ACTION,
          entityType: "COMPANY",
          entityId: c.id,
          companyId: c.id,
          companyName: c.name,
          oldData: { timezone: line.before },
          newData: { timezone: line.after },
          description: `Time zone set to ${line.after}: ${line.before === null || line.before === "" ? "none was recorded" : `"${line.before}" is not on the time zone list`}. One-time fix; the books were already read in ${line.after}.`,
          metadata: { source: TIMEZONE_FIX_SOURCE },
          ...(opts.now ? { timestamp: opts.now } : {}),
        },
      });
    });
  }
  const result = { checked: companies.length, alreadyValid: companies.length - fixed.length, fixed };
  opts.log(`${result.checked} Companies checked: ${result.alreadyValid} already on the list, ${fixed.length} ${opts.dryRun ? "to fix" : "fixed"}`);
  return result;
}
