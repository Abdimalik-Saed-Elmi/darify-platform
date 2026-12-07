import type { BuildingDependencies, BuildingRecord } from "../domain/building";

/**
 * THE FROZEN RESPONSE SHAPES of the Building edits (ADR-018: every existing response is frozen; ADR-057:
 * the response DTO declares the frozen shape, and the presentation layer's mappers build it).
 *
 * Key order is part of the wire bytes, so each body is built in the order Express built it. `data` is the
 * stored row exactly as the Prisma client returned it, with its address fields rebuilt by the ADR-018 shim.
 *
 * The label is the mount's: the Express handlers called a Building a "Branch" whenever the request's
 * originalUrl contained "/branches" (resourceLabel, BuildingController.ts) - the legacy alias's own word.
 */
export type BuildingLabel = "Branch" | "Building";

/** 200: the toggled row, and whether it is now active, in the label's words. */
export type BuildingToggledResponse = { success: true; data: BuildingRecord; message: string };
export const buildingToggled = (data: BuildingRecord, label: BuildingLabel): BuildingToggledResponse => ({
  success: true,
  data,
  message: `${label} ${data.isActive ? "activated" : "deactivated"}`,
});

/** Every refusal the handler made itself: { success: false, error } (with a code where it had one). */
export type BuildingRefusalResponse = { success: false; error: string; code?: string };
export const buildingRefused = (error: string, code?: string): BuildingRefusalResponse => (code ? { success: false, error, code } : { success: false, error });
export const buildingNotFound = (label: BuildingLabel): BuildingRefusalResponse => buildingRefused(`${label} not found`);
export const BUILDING_ID_REQUIRED = "ID required";
export const BUILDING_TOGGLE_FAILED = "Failed to toggle building status";
export const BUILDING_DELETE_FAILED = "Failed to delete building";

/** 200: a deleted Building, in the label's words. */
export type BuildingDeletedResponse = { success: true; message: string };
export const buildingDeleted = (label: BuildingLabel): BuildingDeletedResponse => ({ success: true, message: `${label} deleted successfully` });

/** 400: something still stands on the Building; the counts, in the handler's words. */
export const buildingHasDependencies = (label: BuildingLabel, d: BuildingDependencies): BuildingRefusalResponse =>
  buildingRefused(
    `Cannot delete ${label.toLowerCase()}: remove dependencies first (staff assignments: ${d.staffAssignments}, units: ${d.units}, maintenance: ${d.maintenanceRequests}).`,
  );

/** 200: the edited row, in the label's words. */
export type BuildingUpdatedResponse = { success: true; data: BuildingRecord; message: string };
export const buildingUpdated = (data: BuildingRecord, label: BuildingLabel): BuildingUpdatedResponse => ({ success: true, data, message: `${label} updated successfully` });
export const BUILDING_UPDATE_FAILED = "Failed to update building";

/** 400: the request schema's refusal, its field errors as zod's flatten() names them. */
export type BuildingValidationRefusalResponse = { success: false; error: Record<string, string[] | undefined> };
export const buildingValidationRefused = (error: Record<string, string[] | undefined>): BuildingValidationRefusalResponse => ({ success: false, error });

/** 200: the cover's URL (B2). */
export type BuildingCoverUploadedResponse = { success: true; url: string; message: string };
export const buildingCoverUploaded = (url: string): BuildingCoverUploadedResponse => ({ success: true, url, message: "Building image uploaded successfully" });
export const BUILDING_PICTURE_ID_REQUIRED = "Building ID required";
export const BUILDING_COVER_FAILED = "Failed to upload building image";

/** 200: each gallery picture's Document (B3). */
export type BuildingGalleryUploadedResponse = { success: true; data: Array<{ id: string; url: string; name: string }>; message: string };
export const buildingGalleryUploaded = (data: Array<{ id: string; url: string; name: string }>): BuildingGalleryUploadedResponse => ({
  success: true,
  data,
  message: `${data.length} gallery image(s) uploaded successfully`,
});
export const BUILDING_GALLERY_FAILED = "Failed to upload gallery images";

/** 201: the registered row and how many Units were generated, in the label's words (#109, B1). */
export type BuildingCreatedResponse = { success: true; data: BuildingRecord; message: string; unitsCreated: number };
export const buildingCreated = (data: BuildingRecord, label: BuildingLabel, unitsCreated: number): BuildingCreatedResponse => ({
  success: true,
  data,
  message: `${label} created successfully`,
  unitsCreated,
});
export const BUILDING_CREATE_FAILED = "Failed to create building";

/** 403: the subscription's limit, every field of it, in the order createBuilding answered them. */
export type BuildingPlanLimitResponse = { success: false; error: string; code: string; limit: number; current: number; planName: string | null; requested: number };
export const buildingPlanLimitRefused = (r: { message: string; code: string; limit: number; current: number; planName: string | null; requested: number }): BuildingPlanLimitResponse => ({
  success: false,
  error: r.message,
  code: r.code,
  limit: r.limit,
  current: r.current,
  planName: r.planName,
  requested: r.requested,
});
