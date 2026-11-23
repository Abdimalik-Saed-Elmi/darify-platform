import { LeaseStatus, LeaseTenantRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import { unitPlaceNamer } from "@/utils/unit-place";
import {
  deriveOccupancy,
  isOccupied,
  occupancyLabel,
  occupancyWire,
  type OccupancyWire,
  type Occupancy,
} from "@/utils/occupancy";
import type { ReportScope } from "./types";
import { readRentalProfiles, rentalValuesFor } from "@/areas/pm/rental-profile/rental-profile.service";
import { unitIdsOutsidePm } from "@/areas/pm/pm-unit-scope";

export type OccupancyVacancyRow = {
  id: string;
  unitNumber: string;
  building: string;
  tenantName: string;
  /**
   * The WIRE word, which is RENTED | VACANT - not the internal OCCUPIED | VACANT. This is a frozen
   * response (ADR-018) and the web app keys its labels off this exact string; see occupancyWire in
   * utils/occupancy.ts for why the name outlives the concept.
   */
  occupancy: OccupancyWire;
  /** Human label (Rented / Vacant), read from the wire word so one row cannot say two things. */
  status: string;
  rentAmount: number | null;
};

export type OccupancyVacancyResult = {
  kpis: {
    totalApartments: number;
    /*
     * ONE OCCUPANCY PATH (the owner, 23 November 2026, 17:00 section 1): `occupied` is the figure - a
     * Unit with a running Lease, and nothing else. It was already here before the ruling, beside the
     * two kinds the ruling withdrew.
     *
     * REVERSED 23 November 2026, after an independent review. This comment used to say `rented` and
     * `ownerOccupied` were "REMOVED from this report, not kept at a duplicate and a zero". **They
     * stay.** This is a frozen response (ADR-018) and the proof that no screen changed is that the
     * JSON is identical - and because `occupied` was ALREADY here, keeping the other two makes it
     * exactly identical: `rented` is the same figure under its old name, `ownerOccupied` has always
     * been 0. There is nothing to weigh: removing them bought tidiness and risked a report screen for
     * it. They go with the web cutover, which is where ADR-018 always put them.
     */
    occupied: { count: number; percentage: number };
    /** The same figure as `occupied`, under the name this report has always used. */
    rented: { count: number; percentage: number };
    /** Always 0. Kept so this frozen response is byte-identical on real data. */
    ownerOccupied: { count: number; percentage: number };
    vacant: { count: number; percentage: number };
  };
  rows: OccupancyVacancyRow[];
};

/** Vacancy report — Occupancy is derived from each Unit's active Lease. */
export async function getOccupancyVacancyReport(
  scope: ReportScope,
): Promise<OccupancyVacancyResult> {
  // Brief 17 (the owner's ruling of 13 November 2026): a vacancy is a Unit in Property Management
  // with no tenant. In a Building with a Property Management period, a Unit with no role in force
  // today is not listed and not counted. No such Building in scope: no clause, the query sent before.
  const outsidePm = await unitIdsOutsidePm(prisma, scope.companyId, scope.buildingIds?.length ? scope.buildingIds : null);
  const unitWhere = {
    companyId: scope.companyId,
    isDeleted: false,
    ...(scope.buildingIds?.length ? { buildingId: { in: scope.buildingIds } } : {}),
    ...(outsidePm.length ? { id: { notIn: outsidePm } } : {}),
  };

  const units = await prisma.unit.findMany({
    where: unitWhere,
    include: {
      building: { select: { name: true } },
      leases: {
        where: {
          isDeleted: false,
          status: LeaseStatus.ACTIVE,
        },
        orderBy: { startDate: "desc" },
        take: 1,
        include: {
          tenants: {
            where: { isDeleted: false, role: LeaseTenantRole.PRIMARY },
            take: 1,
            include: { tenant: { select: { displayName: true } } },
          },
        },
      },
    },
    orderBy: [{ building: { name: "asc" } }, { unitNumber: "asc" }],
  });

  const counts: Record<Occupancy, number> = {
    OCCUPIED: 0,
    VACANT: 0,
  };
  // Phase 0 step 9 (ADR-005): the Unit's asking rent comes from the pm RentalProfile.
  const rentals = await readRentalProfiles(prisma, units.map((u) => u.id));
  const place = await unitPlaceNamer(prisma, units);

  const rows: OccupancyVacancyRow[] = units.map((u) => {
    const activeLease = u.leases[0] ?? null;
    const occupancy = deriveOccupancy(activeLease);
    counts[occupancy]++;

    const tenantName =
      activeLease?.tenants[0]?.tenant.displayName ??
      (isOccupied(occupancy) ? occupancyLabel(occupancy) : "—");

    return {
      id: u.id,
      unitNumber: u.unitNumber,
      building: place(u),
      tenantName,
      occupancy: occupancyWire(occupancy),
      status: occupancyLabel(occupancy),
      rentAmount: activeLease?.rentAmount ?? rentalValuesFor(rentals, u.id).monthlyRent,
    };
  });

  const total = units.length;
  const kpi = (count: number) => ({
    count,
    percentage: total > 0 ? round1((count / total) * 100) : 0,
  });

  return {
    kpis: {
      totalApartments: total,
      occupied: kpi(counts.OCCUPIED),
      rented: kpi(counts.OCCUPIED),
      ownerOccupied: kpi(0),
      vacant: kpi(counts.VACANT),
    },
    rows,
  };
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}
