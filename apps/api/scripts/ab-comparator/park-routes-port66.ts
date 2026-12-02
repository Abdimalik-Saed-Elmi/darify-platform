/*
 * M2 ticket 66 - A ROUTE PARKED ON ITS ISSUE is neither mounted nor planned, and the lane says so.
 *
 * A parked route is not declared: its difference waits for an owner ruling (the issue named), and
 * "do not declare 500-vs-200 without the ruling" is the instruction. lane-mounts.ts mounts the
 * application's router LESS the parked paths (routerParking); this wraps the lane's own plan so it
 * sends no request to a route the harness does not serve - the comparator's coverage check stays
 * exact in both directions. The lane's own file is not edited. A parked route that the plan never
 * named is a boot failure here, never a silent no-op.
 */
import type { Lane } from "./lanes";

export type ParkedRoute = { route: string; issue: string; why: string };

export function parkRoutes(lane: Lane, parked: readonly ParkedRoute[]): Lane {
  return {
    ...lane,
    plan: async (ctx) => {
      const all = await lane.plan(ctx);
      for (const p of parked)
        if (!all.some((r) => r.route === p.route)) throw new Error(`${lane.name}: parked route ${p.route} is in no request of the lane's plan`);
      const kept = all.filter((r) => !parked.some((p) => p.route === r.route));
      console.log(`lane ${lane.name}: ${all.length - kept.length} request(s) on ${parked.length} PARKED route(s), not sent:`);
      for (const p of parked) console.log(`  ${p.route} - parked on ${p.issue}: ${p.why}`);
      console.log("");
      return kept;
    },
  };
}

/** Cause E (BROKEN-81-CAUSES.md): MongoDB itself 500s; parked on issue #32 until the owner's ruling. */
export const SMS_BY_BUILDING_ISSUE_32 = (prefix: string): ParkedRoute => ({
  route: `${prefix}/communication/sms-by-building`,
  issue: "issue #32",
  why: "cause E - the OLD system answers 500 (a Prisma Rust panic in smsMessage.groupBy on an SmsMessage with no buildingId) and the port answers 200; not declared without the owner's ruling",
});
