import prisma from "@/lib/prisma";
import type { ReadResult, ReadValue } from "@/kernel/excel/read-rows";
import { normaliseName } from "@/kernel/excel/sheet-declaration";
import type { CellValue } from "@/kernel/excel/workbook";
import { tenantCreateSchema } from "@/validation/admin/tenant/TenantValidation";
import {
  createTenantRecord,
  tenantFieldsFromCreateBody,
  type TenantCreateFields,
} from "@/areas/pm/tenant-create.service";
import { TENANT_SHEET } from "./tenant.sheet";

/**
 * TURNING READ ROWS INTO TENANTS, OR INTO REASONS (item Z, ticket 05).
 *
 * This is the one the whole item was really about. The import it replaces reads the file in the
 * BROWSER, validates it there, posts a JSON array, and writes `tx.tenant.create` in a loop with a
 * per-row catch that commits whatever worked. Everything that is different about this one is a
 * consequence of that: the file is read on the server, every row is parsed by the form's own schema,
 * the whole file is rejected if any row cannot be used, and there is one create path.
 *
 * THE MATCH RULE, which the ticket asked to be decided and recorded.
 *
 * A tenant is matched on their phone number. But the sheets people actually arrive with often have
 * names and nothing else - the ticket says so - so a phone cannot be required. The rule is therefore
 * in two parts:
 *
 *   with a phone: the row clashes with an existing tenant who has the same number;
 *   with no phone: the row clashes only with an existing tenant who has the SAME NAME AND NO PHONE
 *                  - that is, with a record it is genuinely indistinguishable from.
 *
 * The second part is the interesting one. Matching a nameless-phone row on name alone would refuse
 * two real people who happen to share a name, which in Somalia is common. Not matching it at all
 * would let the same file be uploaded twice and double every person in it. "Indistinguishable from
 * something that already exists" is the line, and it is the only one that refuses nothing real.
 *
 * ON COMPARING PHONE NUMBERS. Digits only: "+252 61 500 0000" and "252615000000" are one number.
 * Deliberately NOT cleverer than that - a local "061..." and an international "+25261..." are left
 * as two numbers, even though a person would read them as one. Under the whole-file rule a FALSE
 * match rejects the entire upload, so the error directions are not equal: a missed duplicate is one
 * person to merge, while a wrong match is a migration that will not go in and a reason its owner
 * cannot act on. The export hands back the number as it is stored, so a round trip matches exactly.
 */

const headerFor = (field: string): string =>
  TENANT_SHEET.columns.find((c) => c.field === field)?.header ?? field;

/** Digits only. Everything a person might put between them - spaces, dashes, brackets, a plus. */
export const phoneKey = (phone: string): string => phone.replace(/\D+/g, "");

const nameKey = (name: string): string => normaliseName(name);

export interface PlannedTenantRow {
  rowNumber: number;
  cells: CellValue[];
  reasons: string[];
  create: TenantCreateFields | null;
}

export interface TenantImportPlan {
  rows: PlannedTenantRow[];
  willCreate: number;
  rejected: number;
}

/** A blank cell means "they did not say", which the form's schema refuses as an empty string. */
function bodyFromValues(values: Record<string, ReadValue>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(values)) {
    if (value === null || value === undefined) continue;
    body[field] = value;
  }
  return body;
}

export async function planTenantImport(companyId: string, read: ReadResult): Promise<TenantImportPlan> {
  const existing = await prisma.tenant.findMany({
    where: { companyId, isDeleted: false },
    select: { displayName: true, contactPhone: true },
  });

  /** Phone digits to the name that holds them, so a reason can name who it clashed with. */
  const byPhone = new Map<string, string>();
  /** Names held by someone with NO phone: the only rows a phoneless row can be confused with. */
  const namesWithoutPhone = new Map<string, string>();
  for (const t of existing) {
    const name = (t as { displayName: string | null }).displayName ?? "";
    const phone = (t as { contactPhone: string | null }).contactPhone ?? "";
    const digits = phoneKey(phone);
    if (digits) byPhone.set(digits, name);
    else if (name.trim()) namesWithoutPhone.set(nameKey(name), name);
  }

  const phonesInFile = new Map<string, number>();
  const namelessInFile = new Map<string, number>();

  const rows: PlannedTenantRow[] = read.rows.map((row) => {
    const reasons = [...row.reasons];

    const parsed = tenantCreateSchema.safeParse(bodyFromValues(row.values));
    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors as Record<string, string[] | undefined>;
      for (const [field, messages] of Object.entries(fieldErrors)) {
        for (const message of messages ?? []) reasons.push(`${headerFor(field)}: ${message}`);
      }
    }

    if (parsed.success) {
      const name = parsed.data.displayName ?? "";
      const digits = phoneKey(parsed.data.contactPhone ?? "");

      if (digits) {
        const already = byPhone.get(digits);
        if (already !== undefined) {
          reasons.push(
            `${already || "Somebody"} already has the phone number ${parsed.data.contactPhone}. This file ` +
              `only creates new tenants, so this row was not used - nothing about that tenant was changed.`,
          );
        }
        const firstRow = phonesInFile.get(digits);
        if (firstRow !== undefined) {
          reasons.push(`Row ${firstRow} of this file has the same phone number. Keep one of them.`);
        } else {
          phonesInFile.set(digits, row.rowNumber);
        }
      } else if (name.trim()) {
        const key = nameKey(name);
        const already = namesWithoutPhone.get(key);
        if (already !== undefined) {
          reasons.push(
            `There is already a tenant called ${already} with no phone number, so this row cannot be ` +
              `told apart from them. Add a phone number to this row if they are a different person.`,
          );
        }
        const firstRow = namelessInFile.get(key);
        if (firstRow !== undefined) {
          reasons.push(
            `Row ${firstRow} of this file has the same name and no phone number either, so the two ` +
              `cannot be told apart. Add a phone number to one of them.`,
          );
        } else {
          namelessInFile.set(key, row.rowNumber);
        }
      }
    }

    return {
      rowNumber: row.rowNumber,
      cells: row.cells,
      reasons,
      create: reasons.length === 0 && parsed.success ? tenantFieldsFromCreateBody(parsed.data) : null,
    };
  });

  return {
    rows,
    willCreate: rows.filter((r) => r.create !== null).length,
    rejected: rows.filter((r) => r.reasons.length > 0).length,
  };
}

/**
 * Create every planned tenant, in ONE transaction: a file of four hundred people either all exist
 * afterwards or none do.
 *
 * Each one gets its Person (ADR-026) inside that transaction, because the service does it - which is
 * the difference between this and the loop it replaces.
 */
export async function createPlannedTenants(
  companyId: string,
  plan: TenantImportPlan,
): Promise<{ id: string; name: string; rowNumber: number }[]> {
  const creatable = plan.rows.filter(
    (r): r is PlannedTenantRow & { create: TenantCreateFields } => r.create !== null,
  );
  if (creatable.length === 0) return [];

  return prisma.$transaction(async (tx) => {
    const made: { id: string; name: string; rowNumber: number }[] = [];
    for (const row of creatable) {
      const tenant = await createTenantRecord(companyId, row.create, { tx });
      made.push({ id: tenant.id, name: tenant.displayName ?? "(no name)", rowNumber: row.rowNumber });
    }
    return made;
  });
}
