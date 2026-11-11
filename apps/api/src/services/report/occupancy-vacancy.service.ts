import { LeaseStatus, LeaseTenantRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import { unitPlaceNamer } from "@/utils/unit-place";
import {
  deriveOccupancy,
  isOccupied,
  occupancyLabel,
  type Occupancy,
} from "@/utils/occupancy";
import type { ReportScope } from "./types";
import { readRentalProfiles, rentalValuesFor } from "@/areas/pm/rental-profile/rental-profile.service";

export type OccupancyVacancyRow = {
  id: string;
  unitNumber: string;
  building: string;
  tenantName: string;
  /** Derived Occupancy: RENTED | OWNER_OCCUPIED | VACANT. */
  occupancy: Occupancy;
  /** Human label for the Occupancy (Rented / Owner-occupied / Vacant). */
  status: string;
  rentAmount: number | null;
};

export type OccupancyVacancyResult = {
  kpis: {
    totalApartments: number;
    /** Rented + owner-occupied. */
    occupied: { count: number; percentage: number };
    rented: { count: number; percentage: number };
    ownerOccupied: { count: number; percentage: number };
    vacant: { count: number; percentage: number };
  };
  rows: OccupancyVacancyRow[];
};

/** Vacancy report — Occupancy is derived from each Unit's active Lease. */
export async function getOccupancyVacancyReport(
  scope: ReportScope,
): Promise<OccupancyVacancyResult> {
  const unitWhere = {
    companyId: scope.companyId,
    isDeleted: false,
    ...(scope.buildingIds?.length ? { buildingId: { in: scope.buildingIds } } : {}),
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
    RENTED: 0,
    OWNER_OCCUPIED: 0,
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
      occupancy,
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
      occupied: kpi(counts.RENTED + counts.OWNER_OCCUPIED),
      rented: kpi(counts.RENTED),
      ownerOccupied: kpi(counts.OWNER_OCCUPIED),
      vacant: kpi(counts.VACANT),
    },
    rows,
  };
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}
