import type { FacilityRecord } from "../domain/facility";

/**
 * THE FROZEN RESPONSE SHAPES of POST /facilities (ADR-018: every existing response is frozen; ADR-057:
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
