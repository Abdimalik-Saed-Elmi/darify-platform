import { LeaseStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import type { UnitLeaseDetail, UnitPmFacts, UnitRow } from "@/business/core/unit/application/unit-ports";
import { OCCUPANCY_LEASE_SELECT, deriveOccupancy, occupancyUnitWhere, unitStatusCache, withDerivedOccupancy } from "@/utils/occupancy";
import { unitIdsOutsidePm } from "@/business/pm/pm-unit-scope";
import { documentIdsInBuildings } from "@/utils/manager-scope";
import { tenantWithUserSelect } from "@/utils/tenant-payload";
import { getOutstandingBreakdownForLease } from "@/services/report/outstanding.service";

/**
 * PROPERTY MANAGEMENT'S ANSWERS TO CORE'S QUESTIONS ABOUT A UNIT (issue #108).
 *
 * Occupancy, Leases, tenants, maintenance and the PM periods are pm's (ADR-005: "No module other than pm may ask
 * core whether a Unit is occupied"), and core reads only kernel (src/architecture/areas.ts). So core's unit module
 * declares the port (UnitPmFacts) and pm implements it here; the composition root (src/routes/nest/ported-routes.ts)
 * binds the two, as it binds pmBuildingDependents (#107). Every answer is what the Express unit handlers computed
 * inline (BuildingUnitController.ts and UnitCompanyController.ts at the pinned ref), with the same queries.
 */
const currentLeaseSelect = {
  id: true,
  contractNumber: true,
  status: true,
  occupantType: true,
  startDate: true,
  endDate: true,
  rentAmount: true,
  securityDeposit: true,
  currency: true,
  paymentFrequency: true,
  billingPeriodMonths: true,
  tenants: {
    where: { isDeleted: false },
    select: { id: true, role: true, isActive: true, tenant: { select: tenantWithUserSelect } },
  },
} as const;

export const pmUnitFacts: UnitPmFacts = {
  occupancyInclude: OCCUPANCY_LEASE_SELECT,
  occupancyWhere: (filter) => occupancyUnitWhere(filter as Parameters<typeof occupancyUnitWhere>[0]) as Record<string, unknown>,
  withDerivedOccupancy: (unit) => withDerivedOccupancy(unit as UnitRow & { leases?: [] }) as unknown as UnitRow,
  unitIdsOutsidePm: (companyId, buildingIds) => unitIdsOutsidePm(prisma, companyId, buildingIds),
  unitDocumentIdsInBuildings: (companyId, unitId, buildingIds) => documentIdsInBuildings({ companyId, unitId }, buildingIds),
  maintenanceCountSelect: { maintenanceRequests: { where: { isDeleted: false } } },
  liveMaintenanceCount: (unitId) => prisma.maintenanceRequest.count({ where: { unitId, isDeleted: false } }),

  /** getCompanyUnitById's Lease half: the 8 latest Leases, the ACTIVE one, its tenants (active first), its outstanding balance. */
  async leaseDetail(unitId: string, companyId: string): Promise<UnitLeaseDetail> {
    const leases = await prisma.lease.findMany({ where: { unitId, companyId, isDeleted: false }, orderBy: { startDate: "desc" }, take: 8, select: currentLeaseSelect });
    const currentLease = leases.find((lease) => lease.status === LeaseStatus.ACTIVE) ?? null;
    // Occupancy comes only from the active Lease; a vacant Unit has none.
    const occupancy = deriveOccupancy(currentLease);
    const active = (currentLease?.tenants ?? []).filter((binding) => binding.isActive);
    const bindings = active.length > 0 ? active : (currentLease?.tenants ?? []);
    const primary = bindings.find((binding) => binding.role === "PRIMARY") ?? bindings[0] ?? null;
    const outstanding = currentLease ? await getOutstandingBreakdownForLease(currentLease.id) : { rentOutstanding: 0, depositOutstanding: 0, total: 0 };
    return {
      status: unitStatusCache(occupancy),
      occupancy,
      leaseCurrency: currentLease?.currency || null,
      currentLease,
      currentTenant: primary?.tenant ?? null,
      occupancyTenants: bindings.map((binding) => ({ role: binding.role, isActive: binding.isActive, tenant: binding.tenant })),
      outstandingBalance: outstanding.total,
      rentOutstanding: outstanding.rentOutstanding,
      depositOutstanding: outstanding.depositOutstanding,
    };
  },
};
