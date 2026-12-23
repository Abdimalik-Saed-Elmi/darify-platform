import type { AreaBinder } from "./index";

/**
 * LANE 6 OF THE STACK CHANGE (ADR-060). The lane's worker appends each module's binder here, in merge order, and never
 * edits ./index.ts. Never insert, never reorder.
 */
export const LANE_6_BINDERS: readonly AreaBinder[] = [];
