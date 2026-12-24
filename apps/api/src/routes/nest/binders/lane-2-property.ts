import type { AreaBinder } from "./index";
import { expensesBinder } from "./expenses";
import { leasesBinder } from "./leases";
import { ownersBinder } from "./owners";
import { propertyBinder } from "./property";
import { reservationsBinder } from "./reservations";

/**
 * LANE 2 OF THE STACK CHANGE (ADR-060). The lane's worker appends each module's binder here, in merge order, and never
 * edits ./index.ts. Never insert, never reorder.
 */
export const LANE_2_BINDERS: readonly AreaBinder[] = [
  // The rest of buildings, units, unit assignments, persons, pm's building period and tenants (38 routes).
  propertyBinder,
  // Expenses and Expense Categories (26 routes).
  expensesBinder,
  // Reservations, the tenants of a Lease by id, and the public reservation link (11 routes).
  reservationsBinder,
  // Owners: their record, ledger, Units, top-ups and payouts (26 routes).
  ownersBinder,
  // Leases, with their tenants, rent schedules and documents, and rent schedules by id (36 routes).
  leasesBinder,
];
