import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { cellForKind, type SheetColumn } from "@/kernel/excel/sheet-declaration";
import type { CellValue } from "@/kernel/excel/workbook";
import { TENANT_SHEET } from "./tenant.sheet";

/**
 * THE ROWS BEHIND THE TENANTS EXPORT (item Z, ticket 05).
 *
 * WHAT THIS DOES NOT CLAIM. The buildings and units exports share the exact `where` their list
 * screens use, so "the export shows what the screen shows" is one function. The tenants register's
 * filters are lease-joined - building, unit, lease status all reach through leaseTenants into leases
 * and units - and extracting that from a live query to serve an export would be a large change to a
 * screen nobody asked me to touch. So this export is **the tenant's own record**, filtered on the
 * tenant's own fields, and it says so rather than implying the stronger thing.
 *
 * That is the right file for the job it has: the round trip. A company brings a list of people, the
 * import creates them, the export hands the same people back with whatever was filled in. Who lives
 * where is a lease, and a lease is money.
 */

export interface TenantExportFilters {
  /** Matched against the name, the phone and the email - what a person searches a tenant list by. */
  search?: string;
  isActive?: boolean;
  /** Tenants left out, for a caller that has a narrower view than the company. */
  excludeIds?: readonly string[];
}

export const TENANT_EXPORT_ROW_CAP = 20_000;

export class TenantExportTooLargeError extends Error {
  readonly code = "EXPORT_TOO_LARGE";
  constructor(
    readonly count: number,
    readonly cap: number = TENANT_EXPORT_ROW_CAP,
  ) {
    super(`This export would hold ${count} rows, and the limit is ${cap}. Narrow it with a filter and try again.`);
    this.name = "TenantExportTooLargeError";
  }
}

export function tenantExportWhere(companyId: string, filters: TenantExportFilters): Prisma.TenantWhereInput {
  const where: Prisma.TenantWhereInput = {
    companyId,
    isDeleted: false,
    ...(filters.isActive !== undefined ? { isActive: filters.isActive } : {}),
    ...(filters.search
      ? {
          OR: [
            { displayName: { contains: filters.search, mode: "insensitive" as const } },
            { contactPhone: { contains: filters.search, mode: "insensitive" as const } },
            { contactEmail: { contains: filters.search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  if (filters.excludeIds?.length) where.id = { notIn: [...filters.excludeIds] };
  return where;
}

type TenantForExport = Record<string, unknown> & { id: string };

/**
 * Nothing. Every declared column is a field of the Tenant, which is what makes this sheet's round
 * trip exact - and the test below proves it against `prisma/schema.prisma` rather than this comment.
 */
const EXCEPTIONS: Record<string, (t: TenantForExport) => CellValue> = {};

export function tenantColumnsWithoutAValue(modelFields: readonly string[]): string[] {
  const known = new Set(modelFields);
  return TENANT_SHEET.columns.filter((c) => !(c.field in EXCEPTIONS) && !known.has(c.field)).map((c) => c.field);
}

export function tenantExportCell(column: SheetColumn, tenant: TenantForExport): CellValue {
  const exception = EXCEPTIONS[column.field];
  if (exception) return exception(tenant);
  return cellForKind(column.kind, tenant[column.field]);
}

/** Header row, then one row per tenant, by name - which is how a person reads a list of people. */
export async function readTenantExportRows(
  companyId: string,
  filters: TenantExportFilters = {},
  cap: number = TENANT_EXPORT_ROW_CAP,
): Promise<CellValue[][]> {
  const where = tenantExportWhere(companyId, filters);
  const count = await prisma.tenant.count({ where });
  if (count > cap) throw new TenantExportTooLargeError(count, cap);

  const tenants = await prisma.tenant.findMany({
    where,
    orderBy: [{ displayName: "asc" }],
    take: cap,
  });

  const rows: CellValue[][] = [TENANT_SHEET.columns.map((c) => c.header)];
  for (const tenant of tenants) {
    rows.push(TENANT_SHEET.columns.map((c) => tenantExportCell(c, tenant as TenantForExport)));
  }
  return rows;
}

/**
 * The export's filters.
 *
 * Parsed here rather than by the register's schema, because that schema's other parameters -
 * `buildingId`, `unitId`, `leaseStatus` - are lease filters this export does not offer, and
 * accepting them only to ignore them would promise a narrowing that does not happen. A filter this
 * export cannot honour is refused, which is the honest answer.
 */
export function parseTenantExportQuery(
  query: unknown,
): { ok: true; filters: TenantExportFilters } | { ok: false; errors: Record<string, string[] | undefined> } {
  const q = (query ?? {}) as Record<string, unknown>;
  const errors: Record<string, string[] | undefined> = {};

  const unsupported = ["buildingId", "unitId", "leaseStatus"].filter((k) => q[k] !== undefined && q[k] !== "");
  for (const key of unsupported) {
    errors[key] = [
      "The tenants export does not filter on leases. Export them all, or search by name, phone or email.",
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
