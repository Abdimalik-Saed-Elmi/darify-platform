/**
 * Every Utility Bill goes to a Tenant of a managed Unit — the Unit's current
 * Tenant, i.e. the Primary Tenant of its active Lease. There are no outside
 * customers: a UtilityCustomer row is only the per-Unit billing record and
 * must always follow the Unit's current Tenant.
 *
 * Pure (no Prisma) so it is unit-tested directly.
 */

export type BillableTenant = {
  id: string;
  displayName: string | null;
  contactPhone: string | null;
};

/**
 * The Tenant a Unit's bills go to, from its active Lease's tenant bindings:
 * the Primary Tenant; failing that, any occupying Tenant. Never a Guarantor.
 */
export function selectBillableTenant<T extends BillableTenant>(
  bindings: ReadonlyArray<{ role: string; tenant: T }>,
): T | null {
  const primary = bindings.find((b) => b.role === "PRIMARY");
  if (primary) return primary.tenant;
  const occupant = bindings.find((b) => b.role !== "GUARANTOR");
  return occupant?.tenant ?? null;
}

export type UtilityCustomerSnapshot = {
  tenantId: string | null;
  customerName: string;
  houseNo: string;
  buildingId: string | null;
  area: string | null;
  isActive: boolean;
};

export type UnitBillingTarget = {
  unitNumber: string;
  /** null for a Unit with no Building (ADR-028). */
  buildingId: string | null;
  buildingName: string;
  tenant: BillableTenant | null;
};

/**
 * Fields to update on an existing UtilityCustomer so it matches the Unit's
 * current Tenant and details, or null when it is already up to date.
 */
export function customerRefreshFor(
  existing: UtilityCustomerSnapshot,
  target: UnitBillingTarget,
): Partial<UtilityCustomerSnapshot> | null {
  const next: UtilityCustomerSnapshot = {
    tenantId: target.tenant?.id ?? null,
    customerName: target.tenant?.displayName ?? target.unitNumber,
    houseNo: target.unitNumber,
    buildingId: target.buildingId,
    area: target.buildingName,
    isActive: true,
  };

  const patch: Partial<UtilityCustomerSnapshot> = {};
  for (const key of Object.keys(next) as Array<keyof UtilityCustomerSnapshot>) {
    if (existing[key] !== next[key]) {
      (patch as Record<string, unknown>)[key] = next[key];
    }
  }
  return Object.keys(patch).length ? patch : null;
}
