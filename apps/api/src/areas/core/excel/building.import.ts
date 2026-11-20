import prisma from "@/lib/prisma";
import type { ReadResult, ReadValue } from "@/kernel/excel/read-rows";
import type { CellValue } from "@/kernel/excel/workbook";
import { normaliseName } from "@/kernel/excel/sheet-declaration";
import { buildingCreateSchema } from "@/validation/admin/building/BuildingValidation";
import {
  buildingFieldsFromCreateBody,
  createBuildingRecord,
  type BuildingCreateFields,
} from "@/areas/core/building-create.service";
import { BUILDING_SHEET } from "./building.sheet";

/**
 * TURNING READ ROWS INTO BUILDINGS, OR INTO REASONS (item Z, ticket 03).
 *
 * Core owns the Building, so this is core's. It does two things and they are deliberately separate:
 * `planBuildingImport` decides, writing nothing, and `createPlannedBuildings` writes. The dry-run and
 * the commit therefore run THE SAME decision - not two code paths that can disagree, which is the
 * fault that makes a dry run worth less than no dry run at all.
 *
 * CREATE-ONLY, matched on the building name within the Company (the owner's ruling, 19 November).
 * A row whose name already exists is rejected and says which building it clashed with. There is no
 * update path, so an import cannot overwrite a figure somebody typed.
 *
 * AND IT GOES THROUGH THE FORM'S OWN VALIDATION. `buildingCreateSchema` is the form's schema, and
 * every row is parsed by it before anything is created. So the sheet cannot set a field the form
 * cannot, nor a value the form would refuse - a year of 1700, a floor count of zero, an address
 * where an email belongs. When a rule is added to the form it is added to the import in the same
 * breath, which is exactly what the tenant import that exists today cannot say.
 */

const headerFor = (field: string): string =>
  BUILDING_SHEET.columns.find((c) => c.field === field)?.header ?? field;

/**
 * How two building names are compared: the way a person compares them - case and spacing ignored,
 * and nothing else ignored.
 *
 * `normaliseName` is the kernel's one value comparison. It is NOT `normaliseHeader`, which folds
 * punctuation so that a heading can be recognised however it was written; folding punctuation out
 * of a name would make two different records look like one.
 */
const nameKey = (name: string): string => normaliseName(name);

export interface PlannedRow {
  rowNumber: number;
  /** The cells as uploaded, so the reject file can hand somebody their own row back. */
  cells: CellValue[];
  reasons: string[];
  /** What would be created. Null when the row has reasons. */
  create: BuildingCreateFields | null;
}

export interface BuildingImportPlan {
  rows: PlannedRow[];
  willCreate: number;
  rejected: number;
}

/**
 * A blank cell means "they did not say", which is not the same as the empty string: the form's
 * schema trims and refuses "" for some fields, and passing a null through would produce a reason
 * about a field the person deliberately left alone.
 */
function bodyFromValues(values: Record<string, ReadValue>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(values)) {
    if (value === null || value === undefined) continue;
    body[field] = value;
  }
  return body;
}

export async function planBuildingImport(companyId: string, read: ReadResult): Promise<BuildingImportPlan> {
  /*
   * Every name this Company already has, in one query. Names rather than a per-row lookup, because
   * four hundred rows would otherwise be four hundred queries - and because the comparison has to be
   * the human one (case and spacing ignored), which a database `in` cannot do.
   */
  const existing = await prisma.building.findMany({
    where: { companyId, isDeleted: false },
    select: { name: true },
  });
  const taken = new Map<string, string>();
  for (const b of existing) {
    const name = (b as { name: string | null }).name;
    if (typeof name === "string" && name.trim()) taken.set(nameKey(name), name);
  }

  /** The first row in THIS file to claim each name. */
  const claimedInFile = new Map<string, number>();

  const rows: PlannedRow[] = read.rows.map((row) => {
    const reasons = [...row.reasons];

    const parsed = buildingCreateSchema.safeParse(bodyFromValues(row.values));
    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors as Record<string, string[] | undefined>;
      for (const [field, messages] of Object.entries(fieldErrors)) {
        for (const message of messages ?? []) reasons.push(`${headerFor(field)}: ${message}`);
      }
    }

    const name = typeof row.values.name === "string" ? row.values.name : "";
    const key = nameKey(name);
    if (key) {
      const already = taken.get(key);
      if (already) {
        reasons.push(
          `There is already a building called "${already}". This file only creates new buildings, ` +
            `so this row was not used - nothing about that building was changed.`,
        );
      }
      const firstRow = claimedInFile.get(key);
      if (firstRow !== undefined) {
        reasons.push(`Row ${firstRow} of this file has the same building name. Keep one of them.`);
      } else {
        claimedInFile.set(key, row.rowNumber);
      }
    }

    return {
      rowNumber: row.rowNumber,
      cells: row.cells,
      reasons,
      create: reasons.length === 0 && parsed.success ? buildingFieldsFromCreateBody(parsed.data) : null,
    };
  });

  return {
    rows,
    willCreate: rows.filter((r) => r.create !== null).length,
    rejected: rows.filter((r) => r.reasons.length > 0).length,
  };
}

/**
 * Create every planned building, in ONE transaction.
 *
 * The caller only gets here when no row has a reason (the whole-file rule), so the transaction is
 * about the failures validation cannot see: a database that goes away at row 300, a rule a plan
 * change has moved underneath us. Either every building in the file exists afterwards or none does,
 * and nobody has to work out which half landed.
 */
export async function createPlannedBuildings(
  companyId: string,
  plan: BuildingImportPlan,
): Promise<{ id: string; name: string; rowNumber: number }[]> {
  const creatable = plan.rows.filter((r): r is PlannedRow & { create: BuildingCreateFields } => r.create !== null);
  if (creatable.length === 0) return [];

  return prisma.$transaction(async (tx) => {
    const made: { id: string; name: string; rowNumber: number }[] = [];
    for (const row of creatable) {
      const { building } = await createBuildingRecord(companyId, row.create, { tx });
      made.push({ id: building.id, name: building.name, rowNumber: row.rowNumber });
    }
    return made;
  });
}
