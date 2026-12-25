import { branchUsersBinder } from "./branch-users";
import { inventoryBinder } from "./inventory";
import { payrollBinder } from "./payroll";
import { salarySetupBinder } from "./salary-setup";
import { shopProductsBinder } from "./shop-products";
import { supplierAccountsBinder } from "./supplier-accounts";
import { tillBinder } from "./till";
import type { AreaBinder } from "./index";

/**
 * LANE 3 OF THE STACK CHANGE (ADR-060). The lane's worker appends each module's binder here, in merge order, and never
 * edits ./index.ts. Never insert, never reorder.
 */
export const LANE_3_BINDERS: readonly AreaBinder[] = [
  // The day-1 example: the Supplies (inventory items).
  inventoryBinder,
  supplierAccountsBinder,
  branchUsersBinder,
  shopProductsBinder,
  salarySetupBinder,
  payrollBinder,
  tillBinder,
];
