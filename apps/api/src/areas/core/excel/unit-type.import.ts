import prisma from "@/lib/prisma";
import type { ReadResult, ReadValue } from "@/kernel/excel/read-rows";
import { normaliseName } from "@/kernel/excel/sheet-declaration";
import type { CellValue } from "@/kernel/excel/workbook";
import { unitTypeCreateSchema } from "@/validation/admin/unit-type/UnitTypeValidation";
import {
  createUnitTypeRecord,
  unitTypeFieldsFromCreateBody,
  unitTypeNamesInCompany,
  type UnitTypeCreateFields,
} from "@/areas/core/unit-type-create.service";
import { UNIT_TYPE_SHEET } from "./unit-type.sheet";

/**
 * TURNING READ ROWS INTO UNIT TYPES, OR INTO REASONS (item Z, ticket 07).
 *
 * The simplest of the four, and worth having anyway: this is the catalogue a company must fill in
 * before its units sheet will go in, and typing twenty unit types into a form one at a time is the
 * kind of task that makes somebody give up on a migration.
 *
 * The name is unique per Company in the DATABASE as well, so a row that slips past the check below -
 * two uploads at the same moment - still cannot create a second "2 Bed Deluxe". The check is here so
 * a person gets a reason they can read; the constraint is there so the data cannot be wrong.
 */

const headerFor = (field: string): string =>
  UNIT_TYPE_SHEET.columns.find((c) => c.field === field)?.header ?? field;

export interface PlannedUnitTypeRow {
  rowNumber: number;
  cells: CellValue[];
  reasons: string[];
  create: UnitTypeCreateFields | null;
}

export interface UnitTypeImportPlan {
  rows: PlannedUnitTypeRow[];
  willCreate: number;
  rejected: number;
}

function bodyFromValues(values: Record<string, ReadValue>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(values)) {
    if (value === null || value === undefined) continue;
    body[field] = value;
  }
  return body;
}

export async function planUnitTypeImport(companyId: string, read: ReadResult): Promise<UnitTypeImportPlan> {
  const taken = await unitTypeNamesInCompany(companyId);
  const claimedInFile = new Map<string, number>();

  const rows: PlannedUnitTypeRow[] = read.rows.map((row) => {
    const reasons = [...row.reasons];

    const parsed = unitTypeCreateSchema.safeParse(bodyFromValues(row.values));
    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors as Record<string, string[] | undefined>;
      for (const [field, messages] of Object.entries(fieldErrors)) {
        for (const message of messages ?? []) reasons.push(`${headerFor(field)}: ${message}`);
      }
    }

    if (parsed.success) {
      const key = normaliseName(parsed.data.name);
      const already = taken.get(key);
      if (already !== undefined) {
        reasons.push(
          `There is already a unit type called "${already}". This file only creates new ones, so this ` +
            `row was not used - nothing about that type was changed.`,
        );
      }
      const firstRow = claimedInFile.get(key);
      if (firstRow !== undefined) {
        reasons.push(`Row ${firstRow} of this file has the same name. Keep one of them.`);
      } else {
        claimedInFile.set(key, row.rowNumber);
      }
    }

    return {
      rowNumber: row.rowNumber,
      cells: row.cells,
      reasons,
      create:
        reasons.length === 0 && parsed.success
          ? unitTypeFieldsFromCreateBody({ ...parsed.data, serviceChargeRate: null })
          : null,
    };
  });

  return {
    rows,
    willCreate: rows.filter((r) => r.create !== null).length,
    rejected: rows.filter((r) => r.reasons.length > 0).length,
  };
}

/** Create every planned type, in one transaction: the catalogue lands whole or not at all. */
export async function createPlannedUnitTypes(
  companyId: string,
  plan: UnitTypeImportPlan,
): Promise<{ id: string; name: string; rowNumber: number }[]> {
  const creatable = plan.rows.filter(
    (r): r is PlannedUnitTypeRow & { create: UnitTypeCreateFields } => r.create !== null,
  );
  if (creatable.length === 0) return [];

  return prisma.$transaction(async (tx) => {
    const made: { id: string; name: string; rowNumber: number }[] = [];
    for (const row of creatable) {
      const created = await createUnitTypeRecord(companyId, row.create, { tx });
      made.push({ id: created.id, name: created.name, rowNumber: row.rowNumber });
    }
    return made;
  });
}
