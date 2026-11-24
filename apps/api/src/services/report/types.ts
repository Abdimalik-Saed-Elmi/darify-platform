import type { Prisma } from "@prisma/client";

export type ReportScope = {
  companyId: string;
  buildingIds?: string[];
  unitIds?: string[];
};

export type DateRange = { from: Date; to: Date };

export type Granularity = "monthly" | "quarterly" | "yearly";

/** Build Prisma filter for leases under scope (company + optional buildings/units). */
export function scopedLeaseWhere(scope: ReportScope): Prisma.LeaseWhereInput {
  const base: Prisma.LeaseWhereInput = {
    companyId: scope.companyId,
    isDeleted: false,
  };
  if (scope.unitIds?.length) {
    return { ...base, unitId: { in: scope.unitIds } };
  }
  if (scope.buildingIds?.length) {
    return {
      ...base,
      unit: { isDeleted: false, buildingId: { in: scope.buildingIds } },
    };
  }
  return base;
}
