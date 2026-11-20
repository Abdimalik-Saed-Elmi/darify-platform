import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { UserRole } from "@prisma/client";
import { cellForKind } from "@/kernel/excel/sheet-declaration";
import type { CellValue } from "@/kernel/excel/workbook";
import { OWNER_SHEET } from "./owner.sheet";

/**
 * THE ROWS BEHIND THE OWNERS EXPORT (item Z, ticket 06).
 *
 * The owners register is the screen this mirrors (`GET /admin/owners`), and the filters it shares
 * are the ones about the OWNER: a search over the name, the email and the phone, and the active
 * flag. What it does not share is that register's `buildingId` filter, which reaches through
 * Ownership into Unit - a filter about their units rather than about them. Asked for, it is refused
 * with a reason rather than accepted and ignored, which is the line the tenants export takes: the
 * file that answers "which owners are in Block B" is the unit owners sheet, filtered by building.
 *
 * Brief 17's manager scope is not applied, and that is honest rather than overlooked: a list of
 * PEOPLE is not narrowed by a list of buildings, exactly as the tenants export says. No manager can
 * reach this router anyway - `/admin` is `authorize(ADMIN)`.
 */

export interface OwnerExportFilters {
  /** Over the name, the email and the phone - what a person searches an owners list by. */
  search?: string;
  isActive?: boolean;
}

export const OWNER_EXPORT_ROW_CAP = 20_000;

export class OwnerExportTooLargeError extends Error {
  readonly code = "EXPORT_TOO_LARGE";
  constructor(
    readonly count: number,
    readonly cap: number = OWNER_EXPORT_ROW_CAP,
  ) {
    super(`This export would hold ${count} rows, and the limit is ${cap}. Narrow it with a filter and try again.`);
    this.name = "OwnerExportTooLargeError";
  }
}

/** Every live owner login of the Company. The role IS what makes a User an owner. */
export function ownerExportWhere(companyId: string, filters: OwnerExportFilters): Prisma.UserWhereInput {
  return {
    companyId,
    role: UserRole.PROPERTY_OWNER,
    isDeleted: false,
    ...(filters.isActive !== undefined ? { isActive: filters.isActive } : {}),
    ...(filters.search
      ? {
          OR: [
            { name: { contains: filters.search, mode: "insensitive" as const } },
            { email: { contains: filters.search, mode: "insensitive" as const } },
            { phone: { contains: filters.search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
}

/**
 * The schema fields this file reads, by model. Checked against `prisma/schema.prisma` in the test,
 * because two of this sheet's columns are computed rather than read off the row and the usual
 * "is it a field of the model" check would say nothing about the other three.
 */
export const OWNER_EXPORT_READS: Readonly<Record<string, readonly string[]>> = {
  User: ["id", "companyId", "role", "isDeleted", "isActive", "name", "email", "phone"],
  Ownership: ["ownerId", "isDeleted"],
};

/** One row of the file, before it becomes cells. Its keys are the declaration's fields. */
export interface OwnerExportRow {
  name: string | null;
  email: string | null;
  phone: string | null;
  unitsOwned: number;
  status: string;
}

export function ownerExportCells(row: OwnerExportRow): CellValue[] {
  const values = row as unknown as Record<string, unknown>;
  return OWNER_SHEET.columns.map((c) => cellForKind(c.kind, values[c.field]));
}

/** Declared columns this file has nowhere to read from. The test expects none. */
export function ownerColumnsWithoutAValue(): string[] {
  const known = new Set<string>(["name", "email", "phone", "unitsOwned", "status"]);
  return OWNER_SHEET.columns.filter((c) => !known.has(c.field)).map((c) => c.field);
}

/** Header row, then one owner per row, by name - which is how a person reads a list of people. */
export async function readOwnerExportRows(
  companyId: string,
  filters: OwnerExportFilters = {},
  cap: number = OWNER_EXPORT_ROW_CAP,
): Promise<CellValue[][]> {
  const where = ownerExportWhere(companyId, filters);
  const count = await prisma.user.count({ where });
  if (count > cap) throw new OwnerExportTooLargeError(count, cap);

  const owners = await prisma.user.findMany({
    where,
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      isActive: true,
      // The owners register counts their units the same way, and counting them here rather than
      // loading the Ownerships keeps a file of five hundred owners one query.
      _count: { select: { ownerships: { where: { isDeleted: false } } } },
    },
    orderBy: [{ name: "asc" }],
    take: cap,
  });

  const rows: CellValue[][] = [OWNER_SHEET.columns.map((c) => c.header)];
  for (const owner of owners) {
    const counted = (owner as { _count?: { ownerships?: number } })._count?.ownerships ?? 0;
    rows.push(
      ownerExportCells({
        name: owner.name ?? null,
        email: owner.email ?? null,
        phone: owner.phone ?? null,
        unitsOwned: counted,
        status: owner.isActive ? "Active" : "Inactive",
      }),
    );
  }
  return rows;
}

/**
 * The export's filters.
 *
 * `buildingId` is the owners register's own parameter and is REFUSED here rather than ignored: it
 * selects owners by their units, and this file is about the people. The question it asks is answered
 * by the unit owners sheet, which is a list of units and filters by building properly.
 */
export function parseOwnerExportQuery(
  query: unknown,
): { ok: true; filters: OwnerExportFilters } | { ok: false; errors: Record<string, string[] | undefined> } {
  const q = (query ?? {}) as Record<string, unknown>;
  const errors: Record<string, string[] | undefined> = {};

  if (q.buildingId !== undefined && q.buildingId !== "") {
    errors.buildingId = [
      "The owners export does not filter by building: it is a list of people. For the owners of one " +
        "building's units, export the unit owners sheet with this building instead.",
    ];
  }

  let isActive: boolean | undefined;
  if (q.isActive !== undefined && q.isActive !== "") {
    if (q.isActive === "true" || q.isActive === true) isActive = true;
    else if (q.isActive === "false" || q.isActive === false) isActive = false;
    else errors.isActive = ["Use true or false."];
  }

  const search = typeof q.search === "string" ? q.search.trim() : "";
  if (Object.keys(errors).length) return { ok: false, errors };

  return {
    ok: true,
    filters: {
      ...(search ? { search } : {}),
      ...(isActive !== undefined ? { isActive } : {}),
    },
  };
}
