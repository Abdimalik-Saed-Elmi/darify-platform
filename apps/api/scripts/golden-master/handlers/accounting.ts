import type { Handler } from "./handler";

/** Plan 02 M10: the payment split (P22), the trial balance and the books health check (stage 04). */
export async function accountingHandlers() {
  const ctl = await import("../../../src/controller/admin/accounting/AccountingController");
  return {
    postFixPaymentSplit: ctl.postFixPaymentSplit as Handler,
    getTrialBalance: ctl.getTrialBalance as Handler,
    getHealthCheck: ctl.getHealthCheck as Handler,
  };
}
