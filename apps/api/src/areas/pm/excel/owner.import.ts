import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import type { ReadResult, ReadValue } from "@/kernel/excel/read-rows";
import { normaliseName } from "@/kernel/excel/sheet-declaration";
import type { CellValue } from "@/kernel/excel/workbook";
import { ownerCreateSchema } from "@/validation/admin/owner/OwnerValidation";
import {
  createOwnerRecord,
  ownerEmailsTaken,
  ownerFieldsFromCreateBody,
  unguessablePassword,
  type OwnerCreateFields,
} from "@/areas/pm/owner-create.service";
import { OWNER_SHEET } from "./owner.sheet";

/**
 * TURNING READ ROWS INTO OWNERS, OR INTO REASONS (item Z, ticket 06).
 *
 * THE FORM'S SCHEMA, MINUS THE ONE FIELD A FILE MAY NOT CARRY. Every other sheet hands its row
 * straight to the form's own schema; this one hands it to `ownerCreateSchema.omit({ password: true })`,
 * and the omission is the point rather than a shortcut. The form requires a password because an
 * administrator typing one into a form is typing it into one field on one screen. A file is copied,
 * e-mailed and kept in a Downloads folder, so an imported owner's password is
 * `unguessablePassword()` and the owner sets their own through phase 6's invitation. Every other
 * rule the form grows - the shape of a name, what counts as an e-mail - still arrives here the day
 * it is added.
 *
 * THE MATCH RULE IS THE E-MAIL, AND IT CANNOT BE SCOPED TO THE COMPANY. `User.email` is unique
 * across the whole platform, so an address in use by another company's login cannot be created here
 * however much this company would like it. A row like that is refused WITHOUT saying whose it is:
 * the reason names no company and no person, because an administrator of one company must not be
 * able to read another's address book one upload at a time. The refusal for an address inside this
 * company does name what it is - already an owner, or a tenant login - because that is their own
 * data and it is what tells them what to do next.
 *
 * WHY THE HASHING HAPPENS BEFORE THE TRANSACTION. One bcrypt hash costs about a sixth of a second.
 * Doing them inside the transaction would hold it open for the length of the whole file; doing them
 * first means the transaction is only the writes. The sheet's own row cap (`maxRows: 250` on the
 * declaration) exists for the same arithmetic.
 */

const headerFor = (field: string): string =>
  OWNER_SHEET.columns.find((c) => c.field === field)?.header ?? field;

/** The form's schema with the one field a file may not carry taken out. */
const sheetSchema = ownerCreateSchema.omit({ password: true });

/** How an e-mail is compared: the kernel's value comparison, which lower-cases and trims. */
const emailKey = (email: string): string => normaliseName(email);

export interface PlannedOwnerRow {
  rowNumber: number;
  cells: CellValue[];
  reasons: string[];
  create: OwnerCreateFields | null;
}

export interface OwnerImportPlan {
  rows: PlannedOwnerRow[];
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

/** A role, as a person would say it. The same words the unit owners sheet uses. */
function roleInWords(role: string): string {
  if (role === "TENANT") return "a tenant login";
  if (role === "PROPERTY_OWNER") return "already one of your owners";
  return "a staff login";
}

export async function planOwnerImport(companyId: string, read: ReadResult): Promise<OwnerImportPlan> {
  // Parse first, so the e-mails asked about are the ones that survived reading.
  const parsedRows = read.rows.map((row) => ({ row, parsed: sheetSchema.safeParse(bodyFromValues(row.values)) }));
  const emails = parsedRows
    .filter((r) => r.parsed.success)
    .map((r) => (r.parsed.success ? r.parsed.data.email.trim() : ""))
    .filter(Boolean);
  const taken = await ownerEmailsTaken(emails);

  const claimedInFile = new Map<string, number>();

  const rows: PlannedOwnerRow[] = parsedRows.map(({ row, parsed }) => {
    const reasons = [...row.reasons];

    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors as Record<string, string[] | undefined>;
      for (const [field, messages] of Object.entries(fieldErrors)) {
        for (const message of messages ?? []) reasons.push(`${headerFor(field)}: ${message}`);
      }
      return { rowNumber: row.rowNumber, cells: row.cells, reasons, create: null };
    }

    const key = emailKey(parsed.data.email);
    const already = taken.get(key);
    if (already) {
      if (already.companyId === companyId) {
        reasons.push(
          `${headerFor("email")}: "${parsed.data.email}" is ${roleInWords(already.role)} on your system. This ` +
            `file only creates new owners, so this row was not used - nothing about that record was changed.`,
        );
      } else {
        /*
         * Another company's login, or a platform one. The reason says that the address cannot be
         * used and NOTHING about who has it: an email address is unique across the whole platform,
         * and an administrator must not be able to read somebody else's address book by uploading
         * a list of guesses. It is the same answer the form gives ("Email already registered"),
         * with the same silence about whose.
         */
        reasons.push(
          `${headerFor("email")}: "${parsed.data.email}" cannot be used - that address already belongs to a ` +
            `login. If it is theirs, they are on the system already and this file does not create anybody ` +
            `twice. If it is not, use the address they actually use.`,
        );
      }
    }

    const firstRow = claimedInFile.get(key);
    if (firstRow !== undefined) {
      reasons.push(`Row ${firstRow} of this file has the same email address. Keep one of them.`);
    } else {
      claimedInFile.set(key, row.rowNumber);
    }

    return {
      rowNumber: row.rowNumber,
      cells: row.cells,
      reasons,
      create: reasons.length === 0 ? ownerFieldsFromCreateBody(parsed.data) : null,
    };
  });

  return {
    rows,
    willCreate: rows.filter((r) => r.create !== null).length,
    rejected: rows.filter((r) => r.reasons.length > 0).length,
  };
}

/**
 * Create every planned owner, in ONE transaction, so a file lands whole or not at all.
 *
 * The passwords are hashed BEFORE the transaction opens: one hash costs about a sixth of a second,
 * and hashing inside would hold the transaction open for the length of the file. Each owner gets
 * their own - `unguessablePassword()` is called once per row, never once per file, so one recovered
 * plaintext could never open more than one account.
 */
export async function createPlannedOwners(
  companyId: string,
  plan: OwnerImportPlan,
): Promise<{ id: string; name: string; rowNumber: number }[]> {
  const creatable = plan.rows.filter(
    (r): r is PlannedOwnerRow & { create: OwnerCreateFields } => r.create !== null,
  );
  if (creatable.length === 0) return [];

  const hashed: { fields: OwnerCreateFields; password: string; rowNumber: number }[] = [];
  for (const row of creatable) {
    hashed.push({
      fields: row.create,
      password: await bcrypt.hash(unguessablePassword(), 10),
      rowNumber: row.rowNumber,
    });
  }

  return prisma.$transaction(async (tx) => {
    const made: { id: string; name: string; rowNumber: number }[] = [];
    for (const row of hashed) {
      const created = await createOwnerRecord(companyId, row.fields, {
        password: row.password,
        passwordIsHashed: true,
        tx,
      });
      made.push({ id: created.id, name: row.fields.name, rowNumber: row.rowNumber });
    }
    return made;
  });
}
