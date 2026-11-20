import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { normaliseName } from "@/kernel/excel/sheet-declaration";

/**
 * CREATING A UNIT TYPE, IN ONE PLACE (item Z, ticket 07's prefactor).
 *
 * The thinnest of the four services, because a unit type is the thinnest record: a name and some
 * counts, with no related record to create alongside it. It exists anyway, for the same reason as
 * the others - so the form and the spreadsheet import write one shape, and a rule added to one is
 * added to both.
 *
 * THE NAME IS UNIQUE PER COMPANY IN THE DATABASE (`@@unique([companyId, name])`), which is a
 * stronger guarantee than the import could make on its own and is deliberately left where it is: the
 * import checks first so it can give a row a reason a person can read, and the constraint is still
 * there underneath for the race the check cannot see.
 */

type Tx = Prisma.TransactionClient;

export interface UnitTypeCreateFields {
  name: string;
  rooms: number | null;
  bathrooms: number | null;
  laundryRooms: number | null;
  kitchens: number | null;
  unitSizeSm: number | null;
  serviceChargeRate: number | null;
  isActive: boolean;
}

/** The form's own mapping from a validated create body to the record's columns. */
export function unitTypeFieldsFromCreateBody(body: {
  name: string;
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
  unitSizeSm?: number | null;
  serviceChargeRate?: number | null;
  isActive?: boolean;
}): UnitTypeCreateFields {
  return {
    name: body.name,
    rooms: body.rooms ?? null,
    bathrooms: body.bathrooms ?? null,
    laundryRooms: body.laundryRooms ?? null,
    kitchens: body.kitchens ?? null,
    unitSizeSm: body.unitSizeSm ?? null,
    serviceChargeRate: body.serviceChargeRate ?? null,
    isActive: body.isActive ?? true,
  };
}

/** The names this Company already uses, compared the way a person compares them. */
export async function unitTypeNamesInCompany(
  companyId: string,
  db: Pick<Tx, "unitType"> = prisma,
): Promise<Map<string, string>> {
  const existing = await db.unitType.findMany({
    where: { companyId, isDeleted: false },
    select: { name: true },
  });
  const byName = new Map<string, string>();
  for (const t of existing) {
    const name = (t as { name: string | null }).name;
    if (typeof name === "string" && name.trim()) byName.set(normaliseName(name), name);
  }
  return byName;
}

export async function createUnitTypeRecord(
  companyId: string,
  fields: UnitTypeCreateFields,
  options: { tx?: Tx } = {},
): Promise<{ id: string; name: string }> {
  const db = options.tx ?? prisma;
  const created = await db.unitType.create({
    data: { ...fields, companyId },
    select: { id: true, name: true },
  });
  return created;
}
