import {
  LeaseStatus,
  UtilityBillStatus,
  UtilityType,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { sortByUnitPlace, unitPlaceNamer, unitPlaceOf } from "@/utils/unit-place";
import {
  BUILDING_ADDRESS_ID_SELECT,
  rebuildBuildingAddressFields,
} from "@/business/core/address/building-address-compat";
import {
  deriveOccupancy,
  unitStatusCache,
  type Occupancy,
} from "@/utils/occupancy";
import {
  customerRefreshFor,
  selectBillableTenant,
} from "@/services/utility/utility-customer-rules";
import { unitServedByProviders } from "@/services/utility/utility-building.service";

export type OccupiedUnitRow = {
  id: string;
  unitNumber: string;
  floorNumber: number;
  /** null for a Unit with no Building (ADR-028); its place is then the Property, see unit-place.ts. */
  building: { id: string; name: string } | null;
  tenant: {
    id: string;
    displayName: string | null;
    contactPhone: string | null;
  } | null;
};

const activeLeaseFilter = {
  status: LeaseStatus.ACTIVE,
  isDeleted: false,
  isArchived: false,
} as const;

function occupiedUnitWhere(
  parentCompanyId: string,
  filters: {
    buildingId?: string;
    assignedBuildingIds?: string[];
  },
) {
  const assigned = filters.assignedBuildingIds ?? [];
  const buildingScope =
    filters.buildingId
      ? { buildingId: filters.buildingId }
      : assigned.length
        ? { buildingId: { in: assigned } }
        : {};

  return {
    companyId: parentCompanyId,
    isDeleted: false,
    ...buildingScope,
    leases: {
      some: activeLeaseFilter,
    },
  };
}

/**
 * Same definition as listOccupiedUnits — Units with an active Lease (rented or
 * owner-occupied; Occupancy is derived, never read from Unit.status).
 */
export async function countOccupiedUnits(
  parentCompanyId: string,
  filters: {
    buildingId?: string;
    assignedBuildingIds?: string[];
  },
): Promise<number> {
  return prisma.unit.count({
    where: occupiedUnitWhere(parentCompanyId, filters),
  });
}

export async function listOccupiedUnits(
  parentCompanyId: string,
  filters: {
    buildingId?: string;
    assignedBuildingIds?: string[];
  },
): Promise<OccupiedUnitRow[]> {
  const units = await prisma.unit.findMany({
    where: occupiedUnitWhere(parentCompanyId, filters),
    orderBy: { unitNumber: "asc" },
    select: {
      id: true,
      unitNumber: true,
      floorNumber: true,
      propertyId: true,
      building: { select: { id: true, name: true } },
      leases: {
        where: {
          status: LeaseStatus.ACTIVE,
          isDeleted: false,
          isArchived: false,
        },
        take: 1,
        orderBy: { startDate: "desc" },
        select: {
          tenants: {
            where: { isActive: true, isDeleted: false },
            select: {
              role: true,
              tenant: {
                select: {
                  id: true,
                  displayName: true,
                  contactPhone: true,
                },
              },
            },
          },
        },
      },
    },
  });

  return sortByUnitPlace(units, (u) => u, (u) => u.unitNumber).map((u) => ({
    id: u.id,
    unitNumber: u.unitNumber,
    floorNumber: u.floorNumber,
    building: u.building,
    tenant: selectBillableTenant(u.leases[0]?.tenants ?? []),
  }));
}

export async function getOccupiedUnitById(
  parentCompanyId: string,
  unitId: string,
) {
  const unit = await prisma.unit.findFirst({
    where: {
      id: unitId,
      companyId: parentCompanyId,
      isDeleted: false,
      leases: {
        some: {
          status: LeaseStatus.ACTIVE,
          isDeleted: false,
          isArchived: false,
        },
      },
    },
    select: {
      id: true,
      unitNumber: true,
      floorNumber: true,
      buildingId: true,
      propertyId: true,
      building: { select: { id: true, name: true } },
      leases: {
        where: {
          status: LeaseStatus.ACTIVE,
          isDeleted: false,
          isArchived: false,
        },
        take: 1,
        orderBy: { startDate: "desc" },
        select: {
          tenants: {
            where: { isActive: true, isDeleted: false },
            select: {
              role: true,
              tenant: {
                select: {
                  id: true,
                  displayName: true,
                  contactPhone: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (!unit) return null;

  return {
    id: unit.id,
    unitNumber: unit.unitNumber,
    floorNumber: unit.floorNumber,
    buildingId: unit.buildingId,
    building: unit.building,
    tenant: selectBillableTenant(unit.leases[0]?.tenants ?? []),
  };
}

/**
 * The UtilityCustomer billing record for a Unit, always pointing at the Unit's
 * current Tenant (Primary Tenant of the active Lease). An existing record is
 * refreshed when the Tenant changed, so bills never go to a previous Tenant.
 */
export async function resolveCustomerForUnit(
  utilityCompanyId: string,
  parentCompanyId: string,
  unitId: string,
) {
  const occupied = await getOccupiedUnitById(parentCompanyId, unitId);
  if (!occupied) {
    throw new Error("Unit is not occupied or not available for billing");
  }
  if (!occupied.tenant) {
    throw new Error("Unit has no current tenant to bill");
  }

  const existing = await prisma.utilityCustomer.findFirst({
    where: {
      utilityCompanyId,
      unitId,
      isDeleted: false,
    },
  });

  if (existing) {
    const patch = customerRefreshFor(existing, {
      unitNumber: occupied.unitNumber,
      buildingId: occupied.buildingId,
      buildingName: await unitPlaceOf(prisma, occupied),
      tenant: occupied.tenant,
    });
    if (!patch) return existing;
    return prisma.utilityCustomer.update({
      where: { id: existing.id },
      data: patch,
    });
  }

  return prisma.utilityCustomer.create({
    data: {
      utilityCompanyId,
      parentCompanyId,
      unitId: occupied.id,
      buildingId: occupied.buildingId,
      tenantId: occupied.tenant.id,
      houseNo: occupied.unitNumber,
      customerName: occupied.tenant.displayName ?? occupied.unitNumber,
      area: await unitPlaceOf(prisma, occupied),
    },
  });
}

export async function getUnitPreviousReading(
  utilityCompanyId: string,
  unitId: string,
): Promise<number> {
  const lastBill = await prisma.utilityBill.findFirst({
    where: {
      utilityCompanyId,
      unitId,
      status: { not: "CANCELLED" },
    },
    orderBy: { issueDate: "desc" },
    select: { currentReading: true },
  });
  return lastBill?.currentReading ?? 0;
}

/**
 * What the Unit's current Tenant still owes on earlier bills: each unpaid
 * bill's own usage (its total already carries earlier balances, so summing
 * totals would count arrears twice). A previous tenant's arrears never move
 * onto the new Tenant.
 */
export async function getUnitPreviousBalance(
  utilityCompanyId: string,
  unitId: string,
  tenantId: string | null,
): Promise<number> {
  if (!tenantId) return 0;
  const unpaid = await prisma.utilityBill.aggregate({
    where: {
      utilityCompanyId,
      unitId,
      tenantId,
      status: { in: [UtilityBillStatus.DRAFT, UtilityBillStatus.SENT] },
    },
    _sum: { usageCost: true },
  });
  return Math.round((unpaid._sum.usageCost ?? 0) * 100) / 100;
}

const pendingBillSelect = {
  id: true,
  billNumber: true,
  issueDate: true,
  billingPeriodStart: true,
  billingPeriodEnd: true,
  previousReading: true,
  currentReading: true,
  unitsUsed: true,
  ratePerUnit: true,
  unitLabel: true,
  usageCost: true,
  previousBalance: true,
  totalAmount: true,
  status: true,
  dueDate: true,
  notes: true,
  sentAt: true,
  paidAt: true,
  paidAmount: true,
  paidMethod: true,
  paidReference: true,
  utilityCustomer: {
    select: {
      id: true,
      houseNo: true,
      customerName: true,
      area: true,
      tenantId: true,
    },
  },
  unit: {
    select: {
      id: true,
      unitNumber: true,
      floorNumber: true,
      building: { select: { id: true, name: true } },
    },
  },
  utilityCompany: {
    select: {
      id: true,
      name: true,
      type: true,
      paymentInstructions: true,
    },
  },
} as const;

export type UnitStatementProfile = {
  id: string;
  unitNumber: string;
  floorNumber: number;
  unitType: string;
  sizeSqm: number | null;
  rooms: number | null;
  bathrooms: number | null;
  /** Derived from the active Lease (legacy AVAILABLE / OCCUPIED). */
  status: "AVAILABLE" | "OCCUPIED";
  occupancy: Occupancy;
  monthlyRent: number | null;
  /** null for a Unit with no Building (ADR-028). */
  building: { id: string; name: string; address: string | null } | null;
  tenant: {
    id: string;
    displayName: string | null;
    contactPhone: string | null;
    contactEmail: string | null;
  } | null;
};

export type PendingUtilityDisplayStatus = "PENDING" | "OVERDUE";

function pendingDisplayStatus(
  dueDate: Date | null,
  now = new Date(),
): PendingUtilityDisplayStatus {
  if (dueDate && dueDate.getTime() < now.getTime()) return "OVERDUE";
  return "PENDING";
}

/** Unit profile for the combined utility statement (any non-deleted unit). */
export async function getUnitStatementProfile(
  parentCompanyId: string,
  unitId: string,
): Promise<UnitStatementProfile | null> {
  const unit = await prisma.unit.findFirst({
    where: {
      id: unitId,
      companyId: parentCompanyId,
      isDeleted: false,
    },
    select: {
      id: true,
      unitNumber: true,
      floorNumber: true,
      unitType: true,
      sizeSqm: true,
      rooms: true,
      bathrooms: true,
      status: true,
      monthlyRent: true,
      building: {
        select: { id: true, name: true, address: true, ...BUILDING_ADDRESS_ID_SELECT },
      },
      leases: {
        where: {
          status: LeaseStatus.ACTIVE,
          isDeleted: false,
          isArchived: false,
        },
        take: 1,
        orderBy: { startDate: "desc" },
        select: {
          occupantType: true,
          tenants: {
            where: { isActive: true, isDeleted: false },
            select: {
              role: true,
              tenant: {
                select: {
                  id: true,
                  displayName: true,
                  contactPhone: true,
                  contactEmail: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (!unit) return null;
  // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
  await rebuildBuildingAddressFields(prisma, [unit.building]);

  const occupancy = deriveOccupancy(unit.leases[0] ?? null);

  return {
    id: unit.id,
    unitNumber: unit.unitNumber,
    floorNumber: unit.floorNumber,
    unitType: unit.unitType,
    sizeSqm: unit.sizeSqm,
    rooms: unit.rooms,
    bathrooms: unit.bathrooms,
    status: unitStatusCache(occupancy),
    occupancy,
    // Phase 0 step 9 (ADR-005): this reads the ADR-018 mirror column, not pm's RentalProfile,
    // because utility -> pm is not a decided direction (ADR-011). Repoint or drop at step 13.
    monthlyRent: unit.monthlyRent,
    building: unit.building,
    tenant: selectBillableTenant(unit.leases[0]?.tenants ?? []),
  };
}

/**
 * Pending (unpaid) utility bills for a unit across assigned utility companies.
 * Utility unpaid ≡ DRAFT | SENT (not paid). Display OVERDUE when past due date.
 * null: the Unit is not found, or none of the providers serves its Building.
 */
export async function getUnitPendingUtilityStatement(
  parentCompanyId: string,
  unitId: string,
  assignedUtilityCompanyIds: string[],
) {
  /*
   * THE BUILDING IS CHECKED HERE, in the service, and not only by a route: the statement carries the tenant's name,
   * phone and e-mail, the rent and the Building's address, and every read of it goes through this function - the
   * pending-bills read, the statement reminder context and the statement send. A Unit in a Building none of the given
   * providers serves is answered as not found, the same answer as another Company's Unit, so nothing about it is
   * revealed. No provider serves nothing. A Unit with no Building (ADR-028) is served only by a provider with no
   * Building restriction.
   */
  if (!(await unitServedByProviders(parentCompanyId, unitId, assignedUtilityCompanyIds))) return null;

  const unit = await getUnitStatementProfile(parentCompanyId, unitId);
  if (!unit) return null;

  const bills = await prisma.utilityBill.findMany({
    where: {
      parentCompanyId,
      unitId,
      utilityCompanyId: { in: assignedUtilityCompanyIds },
      status: {
        in: [UtilityBillStatus.DRAFT, UtilityBillStatus.SENT],
      },
    },
    select: pendingBillSelect,
    orderBy: [{ dueDate: "asc" }, { issueDate: "desc" }],
  });

  const now = new Date();
  const enriched = bills.map((bill) => ({
    ...bill,
    displayStatus: pendingDisplayStatus(bill.dueDate, now),
  }));

  const emptyByType: Record<UtilityType, typeof enriched> = {
    ELECTRICITY: [],
    WATER: [],
    WASTE: [],
  };

  for (const bill of enriched) {
    emptyByType[bill.utilityCompany.type].push(bill);
  }

  const sum = (rows: typeof enriched) =>
    rows.reduce((acc, b) => acc + (b.totalAmount ?? 0), 0);

  return {
    unit,
    bills: enriched,
    billsByType: emptyByType,
    totals: {
      electricity: sum(emptyByType.ELECTRICITY),
      water: sum(emptyByType.WATER),
      waste: sum(emptyByType.WASTE),
      grandTotal: sum(enriched),
      billCount: enriched.length,
    },
    generatedAt: now.toISOString(),
  };
}
