/**
 * A Building's map pin (brief 17; owner's ruling R10-C5). The pin is kept on the Building's core
 * Address (ADR-029) as latitude, longitude, the reading's stated accuracy and the decimals it was typed
 * to. It follows the title chain's rules for a reading, not new ones (coordinates.ts: the range test,
 * the Somalia box, the precision kept at entry).
 *
 * Two things here:
 * - validateBuildingPin / applyBuildingPin: a create or an edit of a Building may carry `pin`
 *   (a reading sets or replaces it, null clears it, absent changes nothing). A refusal is made before
 *   anything is saved.
 * - readBuildingLocation: the ONE new read, GET /admin/buildings/:id/location. No existing response
 *   gains a field (the pin columns are hidden from whole-row reads, FROZEN_RESPONSE_OMIT).
 *
 * Company and manager scope are checked here, in the service, as well as at the route: a Building of
 * another Company, or one outside a manager's assignments, is never read or changed.
 */
import type { Prisma } from "@prisma/client";
import { ForbiddenError, ValidationError } from "@/utils/errors";
import { BuildingNotFoundError } from "../building-role.service";
import { companyCountryOf } from "./company-country-port";
import { countryBox, MAX_COORDINATE_DECIMALS, typedDecimals, validCoordinates, withinCountry } from "./coordinates";

type Db = Pick<Prisma.TransactionClient, "address" | "building">;

/** What Somalia-first Companies see when their own country is not set (R10-C3). */
export const FALLBACK_COUNTRY = "Somalia";

export type BuildingPin = { latitude: number; longitude: number; accuracyM: number | null };
/** What a request may carry: `decimals` is the places the reading was typed to (else read from the numbers). */
export type BuildingPinInput = { latitude: number; longitude: number; accuracyM?: number | null; decimals?: number | null };
export type BuildingLocation = { country: string | null; pin: BuildingPin | null; defaultCountry: string };

/** The Building is outside the caller's assignments (a manager's scope). */
export class BuildingAccessDeniedError extends ForbiddenError {
  readonly code = "BUILDING_ACCESS_DENIED";
  constructor() {
    super("Building not in your assignments");
    this.name = "BuildingAccessDeniedError";
  }
}

/** A pin outside the country the Building is in (the title chain's H-9 rule). */
export class PinOutOfCountryError extends ValidationError {
  readonly code = "PIN_OUT_OF_COUNTRY";
  constructor(message: string) {
    super(message);
    this.name = "PinOutOfCountryError";
  }
}

/** A pin whose own values are wrong (range, accuracy, decimals) when it reaches the service without the route's schema. */
export class PinInvalidError extends ValidationError {
  readonly code = "PIN_INVALID";
  constructor(message: string) {
    super(message);
    this.name = "PinInvalidError";
  }
}

/** A manager's assignments; omitted: the whole Company. */
export type BuildingPinScope = { buildingIds?: readonly string[] | null };

const clean = (s: string | null | undefined) => (typeof s === "string" && s.trim() ? s.trim() : null);

/** The Company's country, else Somalia (R10-C3). Core cannot read the Company: the reader is handed in (company-country-port.ts). */
export async function companyDefaultCountry(companyId: string): Promise<string> {
  return (await companyCountryOf(companyId)) ?? FALLBACK_COUNTRY;
}

/**
 * Refuses a pin that is not a valid reading, or that lies outside the country the Building is in:
 * the Building's own country when it has one, else the Company's (else Somalia). Nothing is written.
 * `buildingCountry` is the country the Building will have once the call is saved.
 */
export async function validateBuildingPin(companyId: string, pin: BuildingPinInput, buildingCountry: string | null | undefined): Promise<void> {
  if (!validCoordinates(pin)) throw new PinInvalidError("Coordinates are out of range");
  const acc = pin.accuracyM;
  if (acc !== undefined && acc !== null && (!Number.isFinite(acc) || acc < 0)) throw new PinInvalidError("Coordinate accuracy must be a positive number of metres");
  const d = pin.decimals;
  if (d !== undefined && d !== null && (!Number.isInteger(d) || d < 0 || d > MAX_COORDINATE_DECIMALS)) {
    throw new PinInvalidError(`Coordinate decimals must be a whole number from 0 to ${MAX_COORDINATE_DECIMALS}`);
  }
  const country = clean(buildingCountry) ?? (await companyDefaultCountry(companyId));
  if (countryBox(country) && !withinCountry(country, pin)) {
    throw new PinOutOfCountryError(
      `Coordinates ${pin.latitude}, ${pin.longitude} are outside ${country}. Enter WGS84 decimal degrees, latitude first (for Mogadishu about 2.04, 45.34).`,
    );
  }
}

/** The Address columns for a pin (or all null to clear it). */
export function pinColumns(pin: BuildingPinInput | null) {
  if (!pin) return { latitude: null, longitude: null, coordinateAccuracyM: null, coordinateDecimals: null };
  return {
    latitude: pin.latitude,
    longitude: pin.longitude,
    coordinateAccuracyM: pin.accuracyM ?? null,
    coordinateDecimals: pin.decimals ?? typedDecimals(pin.latitude, pin.longitude),
  };
}

const PIN_SELECT = { latitude: true, longitude: true, coordinateAccuracyM: true } as const;

const pinFrom = (a: { latitude?: number | null; longitude?: number | null; coordinateAccuracyM?: number | null } | null | undefined): BuildingPin | null =>
  a && typeof a.latitude === "number" && typeof a.longitude === "number" ? { latitude: a.latitude, longitude: a.longitude, accuracyM: a.coordinateAccuracyM ?? null } : null;

/** Puts a pin on an Address in the Company by id (a Building that was just created in this transaction). */
export async function setAddressPin(db: Pick<Db, "address">, companyId: string, addressId: string, pin: BuildingPinInput | null): Promise<void> {
  const a = await db.address.findFirst({ where: { id: addressId, companyId, isDeleted: false }, select: { id: true } });
  if (!a) throw new BuildingNotFoundError();
  await db.address.update({ where: { id: a.id }, data: pinColumns(pin), select: { id: true } });
}

/** The Building's own row in the Company, not deleted, inside the caller's scope; else the matching error. */
async function loadBuilding(db: Pick<Db, "building">, companyId: string, buildingId: string, scope?: BuildingPinScope) {
  const b = await db.building.findFirst({ where: { id: buildingId, companyId, isDeleted: false }, select: { id: true, addressId: true, country: true } });
  if (!b) throw new BuildingNotFoundError();
  if (scope?.buildingIds && !scope.buildingIds.includes(b.id)) throw new BuildingAccessDeniedError();
  return b;
}

/**
 * Sets, replaces or clears the pin of an existing Building (the pin of the edit call). The Building's
 * Address must already exist (the edit call syncs it first). Returns the pin before and after, for the
 * audit row. Validate first (validateBuildingPin): this does not re-check the country.
 */
export async function applyBuildingPin(
  db: Db,
  input: { companyId: string; buildingId: string; pin: BuildingPinInput | null; scope?: BuildingPinScope },
): Promise<{ before: BuildingPin | null; after: BuildingPin | null }> {
  const b = await loadBuilding(db, input.companyId, input.buildingId, input.scope);
  if (!b.addressId) throw new BuildingNotFoundError();
  const current = await db.address.findFirst({ where: { id: b.addressId, companyId: input.companyId }, select: { id: true, ...PIN_SELECT } });
  if (!current) throw new BuildingNotFoundError();
  const before = pinFrom(current);
  await db.address.update({ where: { id: current.id }, data: pinColumns(input.pin), select: { id: true } });
  return { before, after: input.pin ? { latitude: input.pin.latitude, longitude: input.pin.longitude, accuracyM: input.pin.accuracyM ?? null } : null };
}

/** GET /admin/buildings/:id/location: the Building's country, its pin, and the Company's default country. */
export async function readBuildingLocation(db: Db, input: { companyId: string; buildingId: string; scope?: BuildingPinScope }): Promise<BuildingLocation> {
  const b = await loadBuilding(db, input.companyId, input.buildingId, input.scope);
  const address = b.addressId
    ? await db.address.findFirst({ where: { id: b.addressId, companyId: input.companyId }, select: { country: true, ...PIN_SELECT } })
    : null;
  return {
    // The Address is kept equal to the Building's own country field (ADR-029); a Building not yet given one keeps the old value.
    country: clean(address ? address.country : b.country) ?? clean(b.country),
    pin: pinFrom(address),
    defaultCountry: await companyDefaultCountry(input.companyId),
  };
}
