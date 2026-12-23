import type { AreaBinder } from "./index";
import { expensesBinder } from "./expenses";
import { propertyBinder } from "./property";

/**
 * LANE 2 OF THE STACK CHANGE (ADR-060). The lane's worker appends each module's binder here, in merge order, and never
 * edits ./index.ts. Never insert, never reorder.
 */
export const LANE_2_BINDERS: readonly AreaBinder[] = [
  // The rest of buildings, units, unit assignments, persons, pm's building period and tenants (38 routes).
  propertyBinder,
  // Expenses and Expense Categories (26 routes).
  expensesBinder,
];
