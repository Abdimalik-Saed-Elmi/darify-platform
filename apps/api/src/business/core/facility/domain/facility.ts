/**
 * THE FACILITY, AS THE DOMAIN SEES IT (issue #103, the first route served by NestJS).
 *
 * A Facility is a named physical asset or amenity of the Company that Units can be linked to; it is
 * part of the shared core (CONTEXT.md). This file is the domain layer of src/business/core/facility: it
 * imports nothing - no NestJS, no Prisma, no Express, nothing HTTP (ADR-057's dependency rule,
 * src/architecture/layer-rule.ts).
 */

/** Issue #117, owner ruling 6 Dec 2026: the name is at most 200 characters on both systems. */
export const FACILITY_NAME_MAX = 200;
export const FACILITY_NAME_TOO_LONG = `Name must be ${FACILITY_NAME_MAX} characters or fewer`;

/** A stored Facility row, as the Prisma client returns it (field order is the schema's). */
export type FacilityRecord = {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
  companyId: string;
};

/** What a create writes. Nothing else is written: isActive and isDeleted take their defaults. */
export type NewFacility = { companyId: string; name: string; description: string | null };

export type FacilityRuleCode =
  | "NOT_PERMITTED"
  | "COMPANY_READ_ONLY"
  | "NAME_REQUIRED"
  | "NAME_TOO_LONG"
  | "DUPLICATE_NAME"
  | "BATCH_SIZE"
  /* #104: edit, delete and the reads */
  | "NOT_FOUND"
  | "EMPTY_PATCH"
  | "BAD_PAGE";

/** A refusal by rule, with the HTTP status a caller that speaks HTTP answers it with. */
export class FacilityRuleError extends Error {
  constructor(
    readonly code: FacilityRuleCode,
    message: string,
    readonly statusCode = 400,
    readonly reason?: string,
  ) {
    super(message);
    this.name = "FacilityRuleError";
  }
}

/** The name as stored: trimmed, present, and within the cap. */
export function facilityName(raw: string): string {
  const name = String(raw).trim();
  if (!name) throw new FacilityRuleError("NAME_REQUIRED", "Name is required");
  if (name.length > FACILITY_NAME_MAX) throw new FacilityRuleError("NAME_TOO_LONG", FACILITY_NAME_TOO_LONG);
  return name;
}

/** A blank description is no description (the request schema's optionalTrimmed, stated once more here). */
export function facilityDescription(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  return s ? s : null;
}

/** #104: what an edit may change. A key that is absent is left alone. */
export type FacilityPatch = { name?: string; description?: string; isActive?: boolean };

/** #104: the refusal for an id that is not a live Facility of the Company, in the Express handlers' words. */
export const facilityNotFound = (): FacilityRuleError => new FacilityRuleError("NOT_FOUND", "Facility not found", 404);
