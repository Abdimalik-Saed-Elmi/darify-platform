import { associationsBinder } from "./associations";
import type { AreaBinder } from "./index";
import { salesBinder } from "./sales";
import { utilityBinder } from "./utility";

/**
 * LANE 6 OF THE STACK CHANGE (ADR-060). The lane's worker appends each module's binder here, in merge order, and never
 * edits ./index.ts. Never insert, never reorder.
 */
export const LANE_6_BINDERS: readonly AreaBinder[] = [
  // ADR-060: the service provider portal, the Service Providers and the Bulk Bills.
  utilityBinder,
  // ADR-060: Real Estate sales: a Building in sales, the listings, the deals and the double-sale holds.
  salesBinder,
  // ADR-060: Association Management.
  associationsBinder,
];
