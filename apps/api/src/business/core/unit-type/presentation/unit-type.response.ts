import type { UnitTypeRecord } from "../domain/unit-type";
import type { BulkCreateResult } from "../application/create-unit-types";

/**
 * THE FROZEN RESPONSE SHAPES of the unit-type routes (ADR-018: every existing response is frozen; ADR-057: the
 * response DTO declares the frozen shape, and the presentation layer's mappers build it).
 *
 * Key order is part of the wire bytes, so each body is built in the order Express built it. `data` is the stored
 * row exactly as the Prisma client returned it - serviceChargeRate included, as stored, unrounded.
 */
export type UnitTypesListedResponse = { success: true; data: UnitTypeRecord[] };
export type UnitTypeFoundResponse = { success: true; data: UnitTypeRecord };
export type UnitTypeCreatedResponse = { success: true; data: UnitTypeRecord; message: "Unit type created successfully" };
export type UnitTypeUpdatedResponse = { success: true; data: UnitTypeRecord; message: "Unit type updated successfully" };
export type UnitTypeDeletedResponse = { success: true; message: "Unit type deleted successfully" };
/** The house 400: zod's flattened fieldErrors under `error`. */
export type UnitTypeValidationResponse = { success: false; error: Record<string, string[] | undefined> };
/** The 404, the 409, and the 500 that hides everything else. */
export type UnitTypeRefusalResponse = { success: false; error: string };

export const unitTypesListed = (data: UnitTypeRecord[]): UnitTypesListedResponse => ({ success: true, data });
export const unitTypeFound = (data: UnitTypeRecord): UnitTypeFoundResponse => ({ success: true, data });
export const unitTypeCreated = (data: UnitTypeRecord): UnitTypeCreatedResponse => ({ success: true, data, message: "Unit type created successfully" });
export const unitTypeUpdated = (data: UnitTypeRecord): UnitTypeUpdatedResponse => ({ success: true, data, message: "Unit type updated successfully" });
export const unitTypeDeleted = (): UnitTypeDeletedResponse => ({ success: true, message: "Unit type deleted successfully" });
export const unitTypeValidationRefused = (fieldErrors: Record<string, string[] | undefined>): UnitTypeValidationResponse => ({ success: false, error: fieldErrors });
export const unitTypeRefused = (error: string): UnitTypeRefusalResponse => ({ success: false, error });

/**
 * DELETE's 409 while live Units use the type (#146 item 1, ruled 7 Dec; RUN.md backlog row 14) - a NEW answer, on
 * PostgreSQL only: the house refusal `{ success, error }` (as the building delete's "remove dependencies first"),
 * with a code to branch on and the number of live Units the user must reassign first.
 */
export type UnitTypeInUseResponse = { success: false; error: string; code: "UNIT_TYPE_IN_USE"; liveUnits: number };
export const unitTypeInUse = (error: string, liveUnits: number): UnitTypeInUseResponse => ({ success: false, error, code: "UNIT_TYPE_IN_USE", liveUnits });

/**
 * POST /unit-types/bulk, as createCompanyUnitTypesBulk built it: the payload { created, errors } (each error
 * { index, name, error }); nothing created -> 409 with the first error's words; some refused -> 207; else 201.
 */
export type BulkPayload = { created: UnitTypeRecord[]; errors: Array<{ index: number; name: string; error: string }> };
export type UnitTypesBulkResponse =
  | { status: 409; body: { success: false; data: BulkPayload; error: string } }
  | { status: 201 | 207; body: { success: true; data: BulkPayload; message: string } };

export function unitTypesBulkAnswered(result: BulkCreateResult): UnitTypesBulkResponse {
  const payload: BulkPayload = {
    created: result.created,
    errors: result.errors.map(({ index, name, error }) => ({ index, name, error })),
  };
  const { created, errors } = payload;
  if (created.length === 0) {
    return { status: 409, body: { success: false, data: payload, error: errors[0]?.error || "Could not create unit types. Check names and try again." } };
  }
  const s = created.length === 1 ? "" : "s";
  return {
    status: errors.length > 0 ? 207 : 201,
    body: {
      success: true,
      data: payload,
      message: errors.length > 0 ? `Created ${created.length} unit type${s}; ${errors.length} failed` : `${created.length} unit type${s} created successfully`,
    },
  };
}

export const UNIT_TYPE_LIST_FAILED = "Failed to list unit types";
export const UNIT_TYPE_FETCH_FAILED = "Failed to fetch unit type";
export const UNIT_TYPE_CREATE_FAILED = "Failed to create unit type";
export const UNIT_TYPE_BULK_CREATE_FAILED = "Failed to create unit types";
export const UNIT_TYPE_UPDATE_FAILED = "Failed to update unit type";
export const UNIT_TYPE_DELETE_FAILED = "Failed to delete unit type";
/** The Express handlers' guard for an absent :unitTypeId - unreachable through a route that has the segment, kept as they had it. */
export const UNIT_TYPE_ID_REQUIRED = "ID required";
