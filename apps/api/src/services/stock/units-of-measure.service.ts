import type { Prisma, UnitOfMeasure } from "@prisma/client";
import prisma from "@/lib/prisma";
import { nullOrUnsetArms } from "@/utils/mongo-filters";
import { planItemUnits, StockRuleError, type ItemUnits } from "./stock-rules";
import {
  DEFAULT_UNITS_OF_MEASURE,
  mapFreeTextUnit,
  missingDefaultUnits,
  normalizeUnitName,
  unitNameKey,
} from "./units-of-measure-rules";

/**
 * A Company's Units of Measure: seeded with DEFAULT_UNITS_OF_MEASURE when the
 * Company is created (or lazily, for Companies created before them), extended
 * by admins, and deactivated rather than deleted.
 */

type Db = Prisma.TransactionClient;

const isUniqueViolation = (err: unknown) =>
  !!err && typeof err === "object" && (err as { code?: unknown }).code === "P2002";

/**
 * Create whichever seeded units the Company lacks. Safe to re-run. Inside a
 * transaction (new Company) it must be the only writer of the Company's units.
 */
export async function seedUnitsOfMeasure(db: Db, companyId: string): Promise<number> {
  const existing = await db.unitOfMeasure.findMany({
    where: { companyId },
    select: { name: true },
  });
  const missing = missingDefaultUnits(existing);
  if (missing.length === 0) return 0;
  try {
    const { count } = await db.unitOfMeasure.createMany({
      data: missing.map((name) => ({ companyId, name })),
    });
    return count;
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
  }
  // A concurrent seed got some in first: add the rest one by one.
  let created = 0;
  for (const name of missing) {
    try {
      await db.unitOfMeasure.create({ data: { companyId, name } });
      created++;
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }
  return created;
}

/*
 * "No base unit": baseUnitId null or never written (MongoDB keeps the two apart). Each query names its
 * own model, because the PostgreSQL arm is decided per measured column (utils/mongo-filters.ts; both
 * measured in M2 ticket 59, docs/docs/findings/M2-inline-isset-1202/measure-clean/09-isset-measure.json).
 */

/**
 * Give items made before Units of Measure a base unit: Shop Products' old
 * free-text unit is mapped onto the list (creating a unit if nothing matches),
 * Supplies get "piece". Safe to re-run.
 */
export async function mapLegacyItemUnits(
  db: Db,
  companyId: string,
): Promise<{ shopProducts: number; supplies: number; unitsCreated: number }> {
  const units = await db.unitOfMeasure.findMany({
    where: { companyId },
    select: { id: true, name: true },
  });
  let unitsCreated = 0;
  const unitIdFor = async (text: string | null) => {
    const mapped = mapFreeTextUnit(text, units);
    if ("unitId" in mapped) return mapped.unitId;
    let unit: { id: string; name: string } | null;
    try {
      unit = await db.unitOfMeasure.create({
        data: { companyId, name: mapped.createName },
        select: { id: true, name: true },
      });
      unitsCreated++;
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      unit = await db.unitOfMeasure.findFirst({
        where: { companyId, name: mapped.createName },
        select: { id: true, name: true },
      });
      if (!unit) throw err;
    }
    units.push(unit);
    return unit.id;
  };
  const nameOf = (id: string) => units.find((u) => u.id === id)!.name;

  const products = await db.saleProduct.findMany({
    where: { companyId, OR: nullOrUnsetArms("baseUnitId", "SaleProduct") },
    select: { id: true, unitOfMeasure: true },
  });
  for (const product of products) {
    const baseUnitId = await unitIdFor(product.unitOfMeasure);
    await db.saleProduct.update({
      where: { id: product.id },
      data: { baseUnitId, unitOfMeasure: nameOf(baseUnitId) },
    });
  }

  const supplies = await db.inventoryItem.updateMany({
    where: { companyId, OR: nullOrUnsetArms("baseUnitId", "InventoryItem") },
    data:{ baseUnitId: await unitIdFor("piece") },
  });

  return { shopProducts: products.length, supplies: supplies.count, unitsCreated };
}

const setUpCompanies = new Set<string>();

/**
 * Lazily bring a Company created before Units of Measure up to date, so it
 * works without the migration script: seed its list and map its items' units.
 * Runs its queries once per Company per process.
 */
export async function ensureStockSetup(companyId: string, db: Db = prisma): Promise<void> {
  if (setUpCompanies.has(companyId)) return;
  const count = await db.unitOfMeasure.count({ where: { companyId } });
  if (count === 0) await seedUnitsOfMeasure(db, companyId);
  await mapLegacyItemUnits(db, companyId);
  setUpCompanies.add(companyId);
}

export async function listUnitsOfMeasure(
  companyId: string,
  options: { includeInactive?: boolean } = {},
): Promise<UnitOfMeasure[]> {
  await ensureStockSetup(companyId);
  const units = await prisma.unitOfMeasure.findMany({
    where: { companyId, ...(options.includeInactive ? {} : { isActive: true }) },
  });
  const seededOrder = (name: string) => {
    const i = (DEFAULT_UNITS_OF_MEASURE as readonly string[]).indexOf(unitNameKey(name));
    return i === -1 ? DEFAULT_UNITS_OF_MEASURE.length : i;
  };
  return units.sort(
    (a, b) => seededOrder(a.name) - seededOrder(b.name) || a.name.localeCompare(b.name),
  );
}

export async function createUnitOfMeasure(companyId: string, rawName: unknown): Promise<UnitOfMeasure> {
  await ensureStockSetup(companyId);
  const name = normalizeUnitName(rawName);
  const existing = await prisma.unitOfMeasure.findMany({
    where: { companyId },
    select: { name: true },
  });
  if (existing.some((u) => unitNameKey(u.name) === unitNameKey(name))) {
    throw new StockRuleError(`"${name}" is already in your Units of Measure`);
  }
  try {
    return await prisma.unitOfMeasure.create({ data: { companyId, name } });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new StockRuleError(`"${name}" is already in your Units of Measure`);
    }
    throw err;
  }
}

export async function setUnitOfMeasureActive(
  companyId: string,
  unitId: string,
  isActive: boolean,
): Promise<UnitOfMeasure> {
  const unit = await prisma.unitOfMeasure.findFirst({ where: { id: unitId, companyId } });
  if (!unit) throw new StockRuleError("Unit of Measure not found");
  return prisma.unitOfMeasure.update({ where: { id: unit.id }, data: { isActive } });
}

/**
 * Check an item's chosen base and buying units against the Company's list. A
 * deactivated unit can stay on an item that already has it, but not be newly picked.
 */
export async function resolveItemUnits(
  db: Db,
  companyId: string,
  input: { baseUnitId?: unknown; buyingUnitId?: unknown; buyingUnitSize?: unknown },
  current: { baseUnitId?: string | null; buyingUnitId?: string | null } = {},
): Promise<ItemUnits & { baseUnitName: string }> {
  const asId = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const units = planItemUnits({
    baseUnitId: asId(input.baseUnitId),
    buyingUnitId: asId(input.buyingUnitId),
    buyingUnitSize: input.buyingUnitSize,
  });
  const ids = [units.baseUnitId, units.buyingUnitId].filter((id): id is string => !!id);
  const found = await db.unitOfMeasure.findMany({
    where: { companyId, id: { in: ids } },
    select: { id: true, name: true, isActive: true },
  });
  const check = (id: string, label: string, currentId?: string | null) => {
    const unit = found.find((u) => u.id === id);
    if (!unit) throw new StockRuleError(`${label} not found`);
    if (!unit.isActive && id !== currentId) {
      throw new StockRuleError(`${label} "${unit.name}" is deactivated`);
    }
    return unit;
  };
  const base = check(units.baseUnitId, "Base unit", current.baseUnitId);
  if (units.buyingUnitId) check(units.buyingUnitId, "Buying unit", current.buyingUnitId);
  return { ...units, baseUnitName: base.name };
}
