import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { buildingCreateSchema } from "@/validation/admin/building/BuildingValidation";
import { createBuildingAddressTx } from "./address/address.service";
import { rebuildBuildingAddressFields } from "./address/building-address-compat";
import { setAddressPin, validateBuildingPin, type BuildingPinInput } from "./address/building-pin.service";
import { createPropertyForBuildingTx } from "./property/property.service";

/**
 * CREATING A BUILDING, IN ONE PLACE (item Z, ticket 03's prefactor).
 *
 * Ticket 03 says the import must go "through the same service layer as the form - never raw to the
 * database". There was no such layer: `createBuilding` in BuildingController.ts did the whole job
 * inline, and the tenant import that already exists shows what happens then - it writes
 * `tx.tenant.create` in a loop beside `createTenant` in the same file, so every rule added to the
 * form since has been missing from the import (docs/questions/b23/EXCEL-INVENTORY.md section 1).
 *
 * So the rules that make a Building a Building live here, and the form and the import both call it:
 *
 *   - one head office per Company;
 *   - a pin is validated before anything is written (brief 17);
 *   - a Building gets its own Property (ADR-006) and its own Address (ADR-029) in ONE transaction,
 *     so there is no moment at which a Building exists without them;
 *   - the ADR-018 address mirror is rebuilt from the Address afterwards.
 *
 * WHAT IS DELIBERATELY NOT HERE, because it is the caller's and not the Building's:
 *   - the manager-scope refusal and the HTTP shapes, which are the controller's;
 *   - the plan limit, because the form asks for one building and an import asks for the whole file
 *     at once (`checkPlanLimit` takes an increment, so the import asks once for all of them);
 *   - auto-generating units, which only the form offers and which carries a default rent - money,
 *     and no money comes in through Excel in v1;
 *   - the audit log, which needs the request for its IP and user agent. Both callers write one.
 */

/** The Building's own columns, exactly as the form's `buildingDataFromBody` produces them. */
export interface BuildingCreateFields {
  name: string;
  code: string | null;
  description: string | null;
  buildingKind: "RESIDENTIAL" | "COMMERCIAL" | "MIXED_USE" | undefined;
  location: string | null;
  address: string | null;
  streetAddress: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
  phone: string | null;
  email: string | null;
  floors: number;
  totalUnits: number | null;
  yearBuilt: number | null;
  yearRenovated: number | null;
  parkingSpaces: number | null;
  propertyManager: string | null;
  managerPhone: string | null;
  managerEmail: string | null;
  notes: string | null;
  amenities: string[];
  isHeadOffice: boolean;
}

/** A Company has at most one head office, and the second one to claim it is refused. */
export class HeadOfficeAlreadyExistsError extends Error {
  readonly code = "HEAD_OFFICE_ALREADY_EXISTS";
  constructor() {
    super("Company already has a head office building");
    this.name = "HeadOfficeAlreadyExistsError";
  }
}

/**
 * Is there already a head office? Separate from the create so a dry-run can ask the question without
 * writing anything - which is what the import's report needs.
 */
export async function headOfficeExists(companyId: string, db: BuildingDb = prisma): Promise<boolean> {
  const existing = await db.building.findFirst({
    where: { companyId, isHeadOffice: true, isDeleted: false },
    select: { id: true },
  });
  return existing !== null;
}

/** Either the client or an open transaction. The import creates its whole file inside one. */
type Tx = Prisma.TransactionClient;
type BuildingDb = Pick<Tx, "building">;

export interface CreatedBuilding {
  building: Record<string, unknown> & { id: string; name: string; isHeadOffice: boolean };
  propertyId: string;
}

/**
 * Create one Building, with its Property and its Address, under the rules above.
 *
 * `omit` is passed through by the caller because the form's response is frozen (ADR-018) and the
 * import's is not; neither should be guessed at here.
 */
export async function createBuildingRecord(
  companyId: string,
  data: BuildingCreateFields,
  options: {
    pin?: BuildingPinInput | null;
    omit?: Record<string, boolean>;
    /**
     * An already-open transaction to create inside.
     *
     * The spreadsheet import passes one, and that is what makes the owner's ruling true rather than
     * nearly true: one bad row rejects the whole file, so if the four hundredth building fails for a
     * reason no validation could see, the three hundred and ninety-nine before it are rolled back
     * too. Without this the import would be exactly the partial commit the existing tenant import
     * is, which is the behaviour being replaced.
     *
     * The form passes nothing and gets its own transaction, as before.
     */
    tx?: Tx;
  } = {},
): Promise<CreatedBuilding> {
  const db = options.tx ?? prisma;

  if (data.isHeadOffice && (await headOfficeExists(companyId, db))) {
    throw new HeadOfficeAlreadyExistsError();
  }

  // A refused pin is refused before anything is saved (brief 17).
  if (options.pin) await validateBuildingPin(companyId, options.pin, data.country);

  const write = async (tx: Tx) => {
    const propertyId = await createPropertyForBuildingTx(tx, { companyId, name: data.name });
    const addressId = await createBuildingAddressTx(tx, { companyId, ...data });
    if (options.pin) await setAddressPin(tx, companyId, addressId, options.pin);
    const building = await tx.building.create({
      data: {
        ...data,
        buildingKind: data.buildingKind ?? undefined,
        isActive: true,
        companyId,
        propertyId,
        addressId,
      },
      ...(options.omit ? { omit: options.omit } : {}),
    });
    return { building, propertyId };
  };

  // Prisma has no nested interactive transaction, so an open one is used as it is.
  const created = options.tx ? await write(options.tx) : await prisma.$transaction(write);

  // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
  await rebuildBuildingAddressFields(db, [created.building]);
  return created as CreatedBuilding;
}

/**
 * The form's own mapping from a validated create body to the Building's columns, moved here from
 * BuildingController so the spreadsheet import uses THE SAME mapping rather than a second one that
 * agrees with it today. It is unchanged, including the quiet details that matter: `streetAddress`
 * falls back to `address`, an empty email becomes null rather than "", `floors` defaults to 1, and
 * `amenities` to an empty list.
 */
export function buildingFieldsFromCreateBody(body: ReturnType<typeof buildingCreateSchema.parse>) {
  const street = body.streetAddress ?? body.address;
  const floors =
    body.floors ??
    (body.autoGenerate?.defaultFloor != null
      ? Math.max(body.autoGenerate.defaultFloor, 1)
      : 1);

  return {
    name: body.name,
    code: body.code ?? null,
    description: body.description ?? null,
    buildingKind: body.buildingKind ?? undefined,
    location: body.location ?? null,
    address: street ?? null,
    streetAddress: body.streetAddress ?? body.address ?? null,
    city: body.city ?? null,
    state: body.state ?? null,
    postalCode: body.postalCode ?? null,
    country: body.country ?? null,
    phone: body.phone ?? null,
    email:
      body.email === undefined || body.email === ""
        ? null
        : String(body.email).trim(),
    floors,
    totalUnits: body.totalUnits ?? null,
    yearBuilt: body.yearBuilt ?? null,
    yearRenovated: body.yearRenovated ?? null,
    parkingSpaces: body.parkingSpaces ?? null,
    propertyManager: body.propertyManager ?? null,
    managerPhone: body.managerPhone ?? null,
    managerEmail: body.managerEmail ?? null,
    notes: body.notes ?? null,
    amenities: body.amenities ?? [],
    isHeadOffice: body.isHeadOffice ?? false,
  };
}
