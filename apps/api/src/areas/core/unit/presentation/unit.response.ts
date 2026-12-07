import type { UnitRow } from "../application/unit-ports";
import type { BulkCreateResult } from "../application/create-units";
import type { BulkAssignResult } from "../application/edit-units";

/**
 * THE FROZEN RESPONSE SHAPES of the unit routes (ADR-018: every existing response is frozen; ADR-057: the
 * response DTO declares the frozen shape, and the presentation layer's mappers build it).
 *
 * Key order is part of the wire bytes, so each body is built in the order Express built it. `data` is the stored
 * row exactly as the Prisma client returned it with the handler's include - the rents and serviceChargeOverride
 * included, as stored, unrounded; the lists, the read by id and the update add pm's derived occupancy (status,
 * occupancy) as withDerivedOccupancy did, the create does not (it never did).
 */
export type UnitsListedResponse = { success: true; data: UnitRow[] };
export type UnitFoundResponse = { success: true; data: Record<string, unknown> };
export type UnitCreatedResponse = { success: true; data: UnitRow; message: "Unit created successfully" };
export type UnitsBulkCreatedResponse = { success: true; data: BulkCreateResult; message: string };
export type UnitUpdatedResponse = { success: true; data: UnitRow; message: "Unit updated successfully" };
export type UnitDeletedResponse = { success: true; message: "Unit deleted successfully" };
export type UnitTypeAssignedResponse = { success: true; data: BulkAssignResult; message: string };
export type UnitImageUploadedResponse = { success: true; url: string; message: "Unit image uploaded successfully" };
export type UnitGalleryUploadedResponse = { success: true; data: Array<{ id: string; url: string; name: string }>; message: string };
/** The house 400: zod's flattened fieldErrors under `error`. */
export type UnitValidationResponse = { success: false; error: Record<string, string[] | undefined> };
/** The handlers' refusals: `{ success: false, error }` plus, for some, the keys they added after it. */
export type UnitRefusalResponse = { success: false; error: string } & Record<string, unknown>;

export const unitsListed = (data: UnitRow[]): UnitsListedResponse => ({ success: true, data });
export const unitFound = (data: Record<string, unknown>): UnitFoundResponse => ({ success: true, data });
export const unitCreated = (data: UnitRow): UnitCreatedResponse => ({ success: true, data, message: "Unit created successfully" });
export function unitsBulkCreated(result: BulkCreateResult): UnitsBulkCreatedResponse {
  const { created, skipped } = result;
  const message = skipped.length > 0 ? `${created.length} units created, ${skipped.length} skipped` : `${created.length} units created successfully`;
  return { success: true, data: { created, skipped }, message };
}
export const unitUpdated = (data: UnitRow): UnitUpdatedResponse => ({ success: true, data, message: "Unit updated successfully" });
export const unitDeleted = (): UnitDeletedResponse => ({ success: true, message: "Unit deleted successfully" });
export const unitTypeAssigned = (r: BulkAssignResult): UnitTypeAssignedResponse => ({
  success: true,
  data: { updatedCount: r.updatedCount, unitTypeId: r.unitTypeId, unitTypeName: r.unitTypeName },
  message: `Assigned ${r.unitTypeName} to ${r.updatedCount} unit(s)`,
});
export const unitImageUploaded = (url: string): UnitImageUploadedResponse => ({ success: true, url, message: "Unit image uploaded successfully" });
export const unitGalleryUploaded = (data: Array<{ id: string; url: string; name: string }>): UnitGalleryUploadedResponse => ({
  success: true,
  data,
  message: `${data.length} gallery image(s) uploaded successfully`,
});
export const unitValidationRefused = (fieldErrors: Record<string, string[] | undefined>): UnitValidationResponse => ({ success: false, error: fieldErrors });
export const unitRefused = (error: string, extra: Record<string, unknown> = {}): UnitRefusalResponse => ({ success: false, error, ...extra });

export const UNIT_LIST_FAILED = "Failed to list units";
export const UNIT_FETCH_FAILED = "Failed to fetch unit";
export const UNIT_CREATE_FAILED = "Failed to create unit";
export const UNITS_BULK_CREATE_FAILED = "Failed to create units";
export const UNIT_UPDATE_FAILED = "Failed to update unit";
export const UNIT_DELETE_FAILED = "Failed to delete unit";
export const UNIT_TYPE_ASSIGN_FAILED = "Failed to assign unit type";
export const UNIT_IMAGE_UPLOAD_FAILED = "Failed to upload unit image";
export const UNIT_GALLERY_UPLOAD_FAILED = "Failed to upload unit gallery";
/** The handlers' guards for an absent path id - unreachable through a route that has the segment, kept as they had them. */
export const BUILDING_ID_REQUIRED = "Building ID required";
export const IDS_REQUIRED = "IDs required";
export const UNIT_ID_REQUIRED = "Unit ID required";
