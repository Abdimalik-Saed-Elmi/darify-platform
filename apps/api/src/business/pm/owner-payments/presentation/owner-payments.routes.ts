/**
 * The path NestJS serves for the Owners' balances, written ONCE: the controller registers it and the composition root
 * (src/routes/nest/binders/owner-payments.ts) puts each mount's legacy guard chain in front of exactly this path.
 */
export const OWNER_PAYMENTS_ROUTES = { admin: "api/v1/admin/financial/owner-payments", manager: "api/v1/manager/financial/owner-payments" } as const;
