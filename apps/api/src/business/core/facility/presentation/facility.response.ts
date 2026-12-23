import type { FacilityRecord } from "../domain/facility";

/**
 * THE FROZEN RESPONSE SHAPES of the facility routes (ADR-018: every existing response is frozen; ADR-057:
 * the response DTO declares the frozen shape, and the presentation layer's mappers build it).
 *
 * Key order is part of the wire bytes, so each body is built in the order Express built it. `data` is
 * the stored row exactly as the Prisma client returned it - its field order and its omissions (the
 * ADR-018 omit, the PostgreSQL translation omit) are the client's, as they were for the Express handler.
 */
export type FacilityCreatedResponse = { success: true; data: FacilityRecord; message: "Facility created successfully" };
/** The house 400: zod's flattened fieldErrors under `error`. */
export type FacilityValidationResponse = { success: false; error: Record<string, string[] | undefined> };
/** The 409, and the 500 that hides everything else. */
export type FacilityRefusalResponse = { success: false; error: string };

export const facilityCreated = (data: FacilityRecord): FacilityCreatedResponse => ({ success: true, data, message: "Facility created successfully" });
export const facilityValidationRefused = (fieldErrors: Record<string, string[] | undefined>): FacilityValidationResponse => ({ success: false, error: fieldErrors });
export const facilityRefused = (error: string): FacilityRefusalResponse => ({ success: false, error });
export const FACILITY_CREATE_FAILED = "Failed to create facility";

/** POST /facilities/bulk (#104): every created row in order, and the count in the message, as Express built it. */
export type FacilitiesCreatedResponse = { success: true; data: FacilityRecord[]; message: string };
export const facilitiesCreated = (data: FacilityRecord[]): FacilitiesCreatedResponse => ({ success: true, data, message: `${data.length} facilities created` });
export const FACILITY_BULK_CREATE_FAILED = "Failed to create facilities";

/* #104: GET /facilities, GET, PUT and DELETE /facilities/:facilityId - each body in the order its Express handler built it. */
export type FacilitiesListedResponse = { success: true; data: FacilityRecord[] };
export type FacilityFoundResponse = { success: true; data: FacilityRecord };
export type FacilityUpdatedResponse = { success: true; data: FacilityRecord; message: "Facility updated successfully" };
export type FacilityDeletedResponse = { success: true; message: "Facility deleted successfully" };
export const facilitiesListed = (data: FacilityRecord[]): FacilitiesListedResponse => ({ success: true, data });
export const facilityFound = (data: FacilityRecord): FacilityFoundResponse => ({ success: true, data });
export const facilityUpdated = (data: FacilityRecord): FacilityUpdatedResponse => ({ success: true, data, message: "Facility updated successfully" });
export const facilityDeleted = (): FacilityDeletedResponse => ({ success: true, message: "Facility deleted successfully" });
export const FACILITY_LIST_FAILED = "Failed to list facilities";
export const FACILITY_FETCH_FAILED = "Failed to fetch facility";
export const FACILITY_UPDATE_FAILED = "Failed to update facility";
export const FACILITY_DELETE_FAILED = "Failed to delete facility";
/** The Express handlers' guard for an absent :facilityId - unreachable through a route that has the segment, kept as they had it. */
export const FACILITY_ID_REQUIRED = "ID required";
