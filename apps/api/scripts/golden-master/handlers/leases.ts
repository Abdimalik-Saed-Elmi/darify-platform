import type { Handler } from "./handler";

/** Plan 02 M08: a lease's create (set-up S08, S10) and its termination (P23). */
export async function leaseHandlers() {
  const ctl = await import("../../../src/controller/admin/lease/LeaseController");
  return {
    createLeaseForUnit: ctl.createLeaseForUnit as Handler,
    processLeaseTermination: ctl.processLeaseTermination as Handler,
  };
}
