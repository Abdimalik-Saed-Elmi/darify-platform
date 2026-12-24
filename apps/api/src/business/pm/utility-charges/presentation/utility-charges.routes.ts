/**
 * The paths NestJS serves for Utility Charges, written ONCE. The controller registers them and the composition root
 * (src/routes/nest/binders/utility-charges.ts) puts each mount's legacy guard chain in front of exactly these paths.
 *
 * Express mounted one router, Financial.Routes.ts, on both mounts, and ran requirePmForWrites("/financial/utility-charges")
 * on /utility-charges before any handler.
 */
const on = <P extends string>(rest: P) =>
  ({ admin: `api/v1/admin/financial/utility-charges${rest}`, manager: `api/v1/manager/financial/utility-charges${rest}` }) as const;

export const UTILITY_CHARGE_UNITS_ROUTES = on("/units");
export const UTILITY_CHARGE_REPORT_ROUTES = on("/report");
export const UTILITY_CHARGES_ROUTES = on("");
export const UTILITY_CHARGE_BULK_ROUTES = on("/bulk");
export const UTILITY_CHARGE_INVOICE_PENDING_ROUTES = on("/invoice-pending");
export const UTILITY_CHARGE_BY_ID_ROUTES = on("/:chargeId");
