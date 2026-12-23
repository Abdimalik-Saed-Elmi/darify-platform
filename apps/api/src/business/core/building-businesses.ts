import type { Prisma } from "@prisma/client";
import { assertBuilding } from "@/business/core/building-role.service";

/**
 * The building page's "Businesses" read (Brief 16 item 6; BRIEF-16-contracts.md section 3.4): which
 * of the three businesses the Building is, or was, in, each with its own periods.
 *
 * Core: this file reads the Building and nothing else. It names no Module table and imports no
 * Module and no platform code (core reads kernel only). Each business's periods come from that
 * Module's own read function, and the answer to "may this user use that Module right now?" comes
 * from platform; both are handed in as plain callbacks by the composition root
 * (src/routes/admin/building/BuildingBusinesses.Routes.ts), the one place the areas meet.
 *
 * The entitlement is checked HERE, in the service layer, not only at a route: for a switched Module
 * whose use is `none` (the Company is not entitled, or this user was not let in), the entry is
 * LEFT OUT ALTOGETHER and that Module's reader is NEVER called, so none of its data is reached.
 *
 * It used to be answered as a locked entry - the business listed, with no periods - and the owner
 * withdrew that on 16 November 2026 (PLATFORM.md section 4):
 *
 *   "Off means invisible. Sidebar, dashboard, search, reports, quick actions, everything. A product
 *    that shows you three doors and locks two of them is a product that reminds you twice a day of
 *    what you did not buy."
 *
 * A building page listing a business the company cannot open is one of those doors, so it goes. Off
 * never deletes anything: switch the module back on and the entry and its periods return untouched,
 * because nothing here writes. Property Management is not switched (ADR-027): always `full`.
 */

type Db = Prisma.TransactionClient;

export type BuildingBusinessKey = "sales" | "assoc" | "pm";
/** Two states (the owner, PLATFORM.md section 4): a company has a business line or it does not. */
export type BuildingBusinessUse = "full" | "none";

/** What every business's period carries (contract 3.4); each business adds its own fields. */
export type BuildingBusinessPeriod = { id: string; effectiveFrom: string; effectiveTo: string | null; unitCount: number };

/** A Module's own read: every period of the Building in that business, oldest first. */
export type BuildingPeriodReader = (db: Db, companyId: string, buildingId: string) => Promise<BuildingBusinessPeriod[]>;

/** Who is asking: the signed-in user, as the module switch sees them. */
export type BuildingBusinessActor = { id?: string; role?: string; companyId?: string | null };

/** Platform's answer for a SWITCHED Module: the Company's Current Use, narrowed by the user's own grant. */
export type ModuleUseReader = (actor: BuildingBusinessActor, capability: "sales" | "assoc") => Promise<BuildingBusinessUse>;

export type BuildingBusinessSource = {
  business: BuildingBusinessKey;
  /** The Module's catalogue name ("Real Estate", "Association Management", "Property Management"). */
  name: string;
  /** False for Property Management (ADR-027): always `full`, never asked. */
  switched: boolean;
  periods: BuildingPeriodReader;
};

export type BuildingBusinessesDeps = { sources: readonly BuildingBusinessSource[]; moduleUse: ModuleUseReader };

export type BuildingBusinessEntry = { business: BuildingBusinessKey; name: string; use: BuildingBusinessUse; periods: BuildingBusinessPeriod[] };
export type BuildingBusinesses = { building: { id: string; name: string }; businesses: BuildingBusinessEntry[] };

/**
 * `GET /buildings/:buildingId/businesses`. The Building must be the Company's and not deleted
 * (`BuildingNotFoundError` otherwise). No order is imposed on the periods: the screen sorts them.
 */
export async function readBuildingBusinesses(db: Db, deps: BuildingBusinessesDeps, args: { companyId: string; buildingId: string; actor: BuildingBusinessActor }): Promise<BuildingBusinesses> {
  const building = await assertBuilding(db, args.companyId, args.buildingId);
  const businesses: BuildingBusinessEntry[] = [];
  for (const source of deps.sources) {
    const use: BuildingBusinessUse = source.switched && source.business !== "pm" ? await deps.moduleUse(args.actor, source.business) : "full";
    // Off means gone: no entry, and the Module's reader is never called.
    if (use === "none") continue;
    const periods = await source.periods(db, args.companyId, args.buildingId);
    businesses.push({ business: source.business, name: source.name, use, periods });
  }
  return { building: { id: building.id, name: building.name }, businesses };
}
