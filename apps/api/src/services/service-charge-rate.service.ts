import type { Prisma } from "@prisma/client";
import { readRentalProfiles, rentalValuesFor, type RentalDb } from "@/business/pm/rental-profile/rental-profile.service";

/**
 * Owner Service Charge rate resolution (CONTEXT.md: "Service Charge Rate").
 * Not the Service Fee (UnitFeeSettings), which is taken out of rent income.
 */
export type ServiceChargeRateSource = "OVERRIDE" | "UNIT_TYPE" | "NONE";

export interface ResolvedServiceChargeRate {
  /** Monthly amount; null when source is NONE (enter manually when invoicing). */
  amount: number | null;
  source: ServiceChargeRateSource;
}

export interface ServiceChargeRateUnit {
  serviceChargeOverride?: number | null;
  unitTypeId?: string | null;
  unitTypeCatalog?: { serviceChargeRate?: number | null } | null;
}

/**
 * Prisma select that loads what resolveServiceChargeRate needs FROM THE UNIT. Select `id` beside
 * it and pass the rows through withServiceChargeOverride(): since Phase 0 step 9 (ADR-005) the
 * override lives on the pm RentalProfile, not on the Unit.
 */
export const serviceChargeRateUnitSelect = {
  unitTypeId: true,
  unitTypeCatalog: { select: { serviceChargeRate: true } },
} satisfies Prisma.UnitSelect;

/** Attach each Unit's Management Charge override from its pm RentalProfile (one query for all). */
export async function withServiceChargeOverride<T extends { id: string }>(
  db: RentalDb,
  units: readonly T[],
): Promise<(T & { serviceChargeOverride: number | null })[]> {
  const rentals = await readRentalProfiles(db, units.map((u) => u.id));
  return units.map((u) => ({ ...u, serviceChargeOverride: rentalValuesFor(rentals, u.id).serviceChargeOverride }));
}

function isRate(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

/**
 * A Unit's monthly Owner Service Charge: its own override wins; otherwise its
 * catalog Unit Type's rate; otherwise NONE. Units that only carry the legacy
 * text `unitType` (no unitTypeId) have no Unit Type rate.
 */
export function resolveServiceChargeRate(
  unit: ServiceChargeRateUnit,
): ResolvedServiceChargeRate {
  if (isRate(unit.serviceChargeOverride)) {
    return { amount: unit.serviceChargeOverride, source: "OVERRIDE" };
  }
  const typeRate = unit.unitTypeId
    ? unit.unitTypeCatalog?.serviceChargeRate
    : null;
  if (isRate(typeRate)) {
    return { amount: typeRate, source: "UNIT_TYPE" };
  }
  return { amount: null, source: "NONE" };
}
