import type { AreaBinder } from "./index";
import { paymentsBinder } from "./payments";

/**
 * LANE 1 OF THE STACK CHANGE (ADR-060). The lane's worker appends each module's binder here, in merge order, and never
 * edits ./index.ts. Never insert, never reorder.
 */
export const LANE_1_BINDERS: readonly AreaBinder[] = [
  paymentsBinder, // tenant Payments: every /financial/payments route
];
