import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { syncTenantPerson } from "@/areas/pm/person-links";

/**
 * CREATING A TENANT, IN ONE PLACE (item Z, ticket 05's prefactor).
 *
 * The third time this prefactor has been needed and the first time the fault it prevents was already
 * real: `importTenantsBulk` writes `tx.tenant.create` in a loop beside `createTenant` in the same
 * file, so every rule added to the form since has been missing from the import
 * (docs/questions/b23/EXCEL-INVENTORY.md section 1). That is the import this ticket replaces.
 *
 * Tenant is pm's model (src/architecture/area-register.ts), so this is pm's service - not core's
 * like the Building and the Unit.
 *
 * What lives here is what a Tenant cannot be created without:
 *   - the Person, which is the identity record every Tenant must have (ADR-026, Phase 0 step 5);
 *   - the optional login link, with its own rules: the User must be linkable, must not already be a
 *     tenant of this Company, and is promoted and moved to the Company when it is linked.
 *
 * NOT here: the HTTP shapes, the audit entry, and the plan limit - there is none for tenants.
 */

type Tx = Prisma.TransactionClient;

/** The Tenant's own columns, exactly as the form's create path writes them. */
export interface TenantCreateFields {
  displayName?: string;
  title?: string;
  gender?: string;
  contactEmail?: string;
  contactPhone?: string;
  idType?: string;
  photoUrl?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  reference2Name?: string;
  reference2Phone?: string;
  occupation?: string;
  employer?: string;
  nationalId?: string;
  passportNumber?: string;
  nationality?: string;
  dateOfBirth?: Date;
  notes?: string;
}

/**
 * The form's own mapping from a validated create body to the Tenant's columns, so the spreadsheet
 * import writes the same fields rather than a second list that agrees with it today.
 */
export function tenantFieldsFromCreateBody(body: {
  displayName?: string;
  title?: string;
  gender?: string;
  contactEmail?: string;
  contactPhone?: string;
  idType?: string;
  photoUrl?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  reference2Name?: string;
  reference2Phone?: string;
  occupation?: string;
  employer?: string;
  nationalId?: string;
  passportNumber?: string;
  nationality?: string;
  dateOfBirth?: Date | null;
  notes?: string;
}): TenantCreateFields {
  return {
    displayName: body.displayName,
    title: body.title,
    gender: body.gender,
    contactEmail: body.contactEmail,
    contactPhone: body.contactPhone,
    idType: body.idType,
    photoUrl: body.photoUrl,
    emergencyContactName: body.emergencyContactName,
    emergencyContactPhone: body.emergencyContactPhone,
    reference2Name: body.reference2Name,
    reference2Phone: body.reference2Phone,
    occupation: body.occupation,
    employer: body.employer,
    nationalId: body.nationalId,
    passportNumber: body.passportNumber,
    nationality: body.nationality,
    dateOfBirth: body.dateOfBirth ?? undefined,
    notes: body.notes,
  };
}

/** The User being linked is already a tenant of this Company. */
export class UserAlreadyTenantError extends Error {
  readonly code = "USER_ALREADY_TENANT";
  constructor() {
    super("This user is already a tenant in your company");
    this.name = "UserAlreadyTenantError";
  }
}

export interface CreatedTenant {
  id: string;
  displayName: string | null;
  [key: string]: unknown;
}

/**
 * Create one Tenant, with its Person, and optionally link a login.
 *
 * `tx` is for the spreadsheet import, which creates a whole file inside one transaction. The link
 * path is not reachable from a sheet - a login is addressed by id, and no sheet carries ids - so the
 * `userId` options below are the form's alone.
 */
export async function createTenantRecord(
  companyId: string,
  fields: TenantCreateFields,
  options: {
    userId?: string;
    /** Checks the User may be given a tenant profile. The form's own guard, handed in to keep this
     * service free of the controller's helpers. */
    validateUser?: (userId: string, companyId: string) => Promise<void>;
    promoteUser?: (userId: string, companyId: string) => Promise<void>;
    include?: Prisma.TenantInclude;
    tx?: Tx;
  } = {},
): Promise<CreatedTenant> {
  const db = options.tx ?? prisma;
  const linkUserId = options.userId;

  if (linkUserId) {
    if (options.validateUser) await options.validateUser(linkUserId, companyId);

    const already = await db.tenant.findFirst({
      where: { companyId, userId: linkUserId, isDeleted: false },
      select: { id: true },
    });
    if (already) throw new UserAlreadyTenantError();

    if (options.promoteUser) await options.promoteUser(linkUserId, companyId);
  }

  const write = async (tx: Tx): Promise<CreatedTenant> => {
    const tenant = await tx.tenant.create({
      data: {
        companyId,
        ...(linkUserId ? { userId: linkUserId } : {}),
        ...fields,
      },
      ...(options.include ? { include: options.include } : {}),
    });

    if (linkUserId) {
      await tx.user.update({ where: { id: linkUserId }, data: { companyId } });
    }

    // Phase 0 step 5: the Person is the identity record (ADR-026).
    await syncTenantPerson(tx, tenant.id);
    return tenant as CreatedTenant;
  };

  return options.tx ? write(options.tx) : prisma.$transaction(write);
}
