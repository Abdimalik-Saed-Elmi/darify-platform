import prisma from "@/lib/prisma";
import type { ReadResult, ReadValue } from "@/kernel/excel/read-rows";
import { normaliseName } from "@/kernel/excel/sheet-declaration";
import type { CellValue } from "@/kernel/excel/workbook";
import { unitCreateSchema } from "@/validation/admin/building/BuildingValidation";
import { ensureBuildingProperty } from "@/areas/core/property/property.service";
import type { BackfillClient } from "@/areas/core/property/property-backfill";
import { createUnitRecord, floorRefusal, unitFieldsFromCreateBody } from "@/areas/core/unit-create.service";
import { UNIT_SHEET } from "./unit.sheet";

/**
 * TURNING READ ROWS INTO UNITS, OR INTO REASONS (item Z, ticket 04).
 *
 * The same two halves as the buildings import - `planUnitImport` decides and writes nothing,
 * `createPlannedUnits` writes - so the dry run and the commit run one decision rather than two that
 * can disagree.
 *
 * WHAT IS NEW HERE IS POINTING AT SOMETHING ELSE. A unit belongs to a building and may have a unit
 * type, and a person writes the names they use. So the names are resolved, once per file rather than
 * once per row, and a name that finds nothing or finds two things is a ROW REASON that says which
 * near matches exist - never a silent null, which would attach four hundred units to no building at
 * all and look like a successful import.
 *
 * A name the person cannot see reads as NOT FOUND, not as forbidden: every lookup is scoped to the
 * Company, so another company's building is simply not among the candidates and the reason says
 * "no building called ...". It does not tell an outsider that the name exists somewhere else.
 */

const headerFor = (field: string): string =>
  UNIT_SHEET.columns.find((c) => c.field === field)?.header ?? field;

/**
 * How two names are compared: the way a person compares them. The kernel's one VALUE comparison -
 * not the heading one, which folds hyphens, and would make unit "A-101" and "A 101" one door.
 */
const nameKey = (name: string): string => normaliseName(name);

interface Candidate {
  id: string;
  name: string;
}

type Resolution = { ok: true; candidate: Candidate } | { ok: false; reason: string };

/**
 * One typed name against the names that exist.
 *
 * Exact first (case and spacing ignored, which is what a person means). Two exact matches is
 * ambiguous and is refused rather than guessed, because picking one would silently attach units to
 * the wrong building. Nothing exact, and the near matches are offered - a near match is a typo a
 * person can fix in a second, while "not found" on its own sends them hunting.
 */
export function resolveName(typed: string, candidates: readonly Candidate[], what: string): Resolution {
  const key = nameKey(typed);
  const exact = candidates.filter((c) => nameKey(c.name) === key);
  if (exact.length === 1) return { ok: true, candidate: exact[0] };
  if (exact.length > 1) {
    return {
      ok: false,
      reason: `There is more than one ${what} called "${typed}", so this row cannot say which. Rename one of them and try again.`,
    };
  }

  /*
   * Near matches have to see a TYPO, because that is what they exist for: "Barakah Apartments" for
   * "Baraka Apartments" shares no containment either way, so a contains-only check offered nothing
   * on the one case that matters. One or two characters out counts as near, on top of containment
   * for the person who typed half the name.
   */
  const near = candidates
    .filter((c) => {
      const other = nameKey(c.name);
      if (other.includes(key) || key.includes(other)) return true;
      const allowed = Math.min(key.length, other.length) >= 5 ? 2 : 1;
      return editDistanceWithin(key, other, allowed);
    })
    .slice(0, 3)
    .map((c) => `"${c.name}"`);

  return {
    ok: false,
    reason: near.length
      ? `There is no ${what} called "${typed}". Did you mean ${near.join(" or ")}?`
      : `There is no ${what} called "${typed}". Check the spelling against the ${what} you already have.`,
  };
}

/**
 * Is one name within `allowed` single-character edits of the other? Bounded on purpose: it stops as
 * soon as the answer cannot be yes, so a company with five hundred buildings is not a quadratic
 * walk over every row.
 */
function editDistanceWithin(a: string, b: string, allowed: number): boolean {
  if (Math.abs(a.length - b.length) > allowed) return false;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (current[j] < best) best = current[j];
    }
    if (best > allowed) return false;
    previous = current;
  }
  return previous[b.length] <= allowed;
}

export interface PlannedUnitRow {
  rowNumber: number;
  cells: CellValue[];
  reasons: string[];
  /** What would be created, and in which building. Null when the row has reasons. */
  create: {
    buildingId: string;
    unitTypeId: string | null;
    fields: ReturnType<typeof unitFieldsFromCreateBody>;
  } | null;
}

export interface UnitImportPlan {
  rows: PlannedUnitRow[];
  willCreate: number;
  rejected: number;
}

/** A blank cell means "they did not say", which is not the empty string the form's schema refuses. */
function bodyFromValues(values: Record<string, ReadValue>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(values)) {
    if (value === null || value === undefined) continue;
    body[field] = value;
  }
  return body;
}

export async function planUnitImport(companyId: string, read: ReadResult): Promise<UnitImportPlan> {
  /*
   * Three reads for the whole file, not three per row: four hundred rows would otherwise be twelve
   * hundred queries. The comparison has to be the human one - case and spacing ignored - which a
   * database `in` cannot do anyway.
   */
  const [buildings, unitTypes, existing] = await Promise.all([
    prisma.building.findMany({
      where: { companyId, isDeleted: false },
      select: { id: true, name: true, floors: true },
    }),
    prisma.unitType.findMany({
      where: { companyId, isDeleted: false },
      select: { id: true, name: true },
    }),
    prisma.unit.findMany({
      where: { companyId, isDeleted: false },
      select: { buildingId: true, unitNumber: true },
    }),
  ]);

  const buildingCandidates: Candidate[] = buildings.map((b) => ({ id: b.id, name: b.name ?? "" }));
  const typeCandidates: Candidate[] = unitTypes.map((t) => ({ id: t.id, name: t.name ?? "" }));
  const floorsOf = new Map(buildings.map((b) => [b.id, b.floors ?? null]));

  /**
   * `buildingId|unitnumber` to the unit number AS IT IS RECORDED. The reason a row gets must name
   * the unit that already exists, in its own spelling, not echo back what the person typed - "there
   * is already a unit a-101" tells them nothing they did not just write.
   */
  const taken = new Map<string, string>();
  for (const u of existing) {
    const buildingId = (u as { buildingId: string | null }).buildingId;
    const unitNumber = (u as { unitNumber: string | null }).unitNumber;
    if (buildingId && unitNumber) taken.set(`${buildingId}|${nameKey(unitNumber)}`, unitNumber);
  }
  const claimedInFile = new Map<string, number>();

  const rows: PlannedUnitRow[] = read.rows.map((row) => {
    const reasons = [...row.reasons];

    // ---- the references, by the names the person typed
    const typedBuilding = typeof row.values.building === "string" ? row.values.building : "";
    let building: Candidate | null = null;
    if (typedBuilding.trim()) {
      const resolved = resolveName(typedBuilding, buildingCandidates, "building");
      if (resolved.ok) building = resolved.candidate;
      else reasons.push(`${headerFor("building")}: ${resolved.reason}`);
    }

    const typedType = typeof row.values.unitType === "string" ? row.values.unitType : "";
    let unitType: Candidate | null = null;
    if (typedType.trim()) {
      const resolved = resolveName(typedType, typeCandidates, "unit type");
      if (resolved.ok) unitType = resolved.candidate;
      else reasons.push(`${headerFor("unitType")}: ${resolved.reason}`);
    }

    // ---- the form's own schema, so a sheet cannot set what the form would refuse
    const body = bodyFromValues(row.values);
    // The reference columns are not the schema's shape: it takes a type NAME and an id, and the
    // building is not a field of a unit at all.
    delete body.building;
    if (unitType) body.unitType = unitType.name;
    else delete body.unitType;

    const parsed = unitCreateSchema.safeParse(body);
    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors as Record<string, string[] | undefined>;
      for (const [field, messages] of Object.entries(fieldErrors)) {
        for (const message of messages ?? []) reasons.push(`${headerFor(field)}: ${message}`);
      }
    }

    // ---- the building's rule, not the unit's: a unit cannot be on floor 9 of a four-storey block
    if (building && parsed.success) {
      const refusal = floorRefusal(parsed.data.floorNumber, floorsOf.get(building.id) ?? null);
      if (refusal) reasons.push(`${headerFor("floorNumber")}: ${refusal}`);
    }

    // ---- create-only: the unit number within its building
    if (building && parsed.success) {
      const key = `${building.id}|${nameKey(parsed.data.unitNumber)}`;
      const already = taken.get(key);
      if (already !== undefined) {
        reasons.push(
          `There is already a unit ${already} in ${building.name}. This file only creates new units, ` +
            `so this row was not used - nothing about that unit was changed.`,
        );
      }
      const firstRow = claimedInFile.get(key);
      if (firstRow !== undefined) {
        reasons.push(`Row ${firstRow} of this file is the same unit in the same building. Keep one of them.`);
      } else {
        claimedInFile.set(key, row.rowNumber);
      }
    }

    // `building` is tested here rather than through a boolean, so the compiler can see it is there.
    const create =
      reasons.length === 0 && parsed.success && building
        ? {
            buildingId: building.id,
            unitTypeId: unitType?.id ?? null,
            fields: unitFieldsFromCreateBody({ ...parsed.data, unitType: unitType?.name ?? parsed.data.unitType }),
          }
        : null;

    return { rowNumber: row.rowNumber, cells: row.cells, reasons, create };
  });

  return {
    rows,
    willCreate: rows.filter((r) => r.create !== null).length,
    rejected: rows.filter((r) => r.reasons.length > 0).length,
  };
}

/**
 * Create every planned unit, in ONE transaction, so a file either lands whole or not at all.
 *
 * The Property is resolved once per BUILDING rather than once per unit: a file of four hundred units
 * in three buildings asks three times.
 */
export async function createPlannedUnits(
  companyId: string,
  plan: UnitImportPlan,
): Promise<{ id: string; name: string; rowNumber: number }[]> {
  const creatable = plan.rows.filter(
    (r): r is PlannedUnitRow & { create: NonNullable<PlannedUnitRow["create"]> } => r.create !== null,
  );
  if (creatable.length === 0) return [];

  /*
   * The Properties are ensured BEFORE the transaction opens, once per building, exactly as the bulk
   * screen does it - `ensureBuildingProperty` is a backfill helper that opens a transaction of its
   * own, and Prisma has no nested interactive transaction, so calling it inside one fails outright.
   *
   * A Property created here survives a rolled-back import, and that is right rather than merely
   * tolerable: every Building is meant to have one (ADR-006), whether or not this file lands.
   */
  const propertyOf = new Map<string, string | null>();
  for (const buildingId of new Set(creatable.map((r) => r.create.buildingId))) {
    propertyOf.set(buildingId, await ensureBuildingProperty(prisma as unknown as BackfillClient, buildingId));
  }

  return prisma.$transaction(async (tx) => {
    const made: { id: string; name: string; rowNumber: number }[] = [];
    for (const row of creatable) {
      const { buildingId, unitTypeId, fields } = row.create;
      const unit = await createUnitRecord(companyId, buildingId, fields, {
        unitTypeId,
        propertyId: propertyOf.get(buildingId) ?? null,
        tx,
      });
      made.push({ id: unit.id, name: unit.unitNumber, rowNumber: row.rowNumber });
    }
    return made;
  });
}
