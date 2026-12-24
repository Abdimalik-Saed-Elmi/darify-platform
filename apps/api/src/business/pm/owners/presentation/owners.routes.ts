/**
 * The paths NestJS serves for pm's Owners, written ONCE (ADR-060). The controller registers them and the composition root
 * (src/routes/nest/binders/owners.ts) puts each mount's legacy guard chain in front of exactly these paths:
 *
 *   /admin/owners...    the admin mount's guards (no pm write gate: an Owner is a User, which is platform's)
 *   /manager/owners...  the manager mount's guards (requireManagerScope included)
 *
 * (Owner.Routes.ts, one router on both mounts. POST /owners/:ownerId/ownerships/bulk is ../../unit-owner-writes'.)
 */
const on = <P extends string>(rest: P) => ({ admin: `api/v1/admin/owners${rest}`, manager: `api/v1/manager/owners${rest}` }) as const;

export const OWNERS_ROUTES = on("");
export const OWNER_LEDGER_ROUTES = on("/:ownerId/ledger");
export const OWNER_SUMMARY_ROUTES = on("/:ownerId/summary");
export const OWNER_UNITS_ROUTES = on("/:ownerId/units");
export const OWNER_UNIT_SERVICE_CHARGE_ROUTES = on("/:ownerId/units/:unitId/service-charge");
export const OWNER_TOP_UP_ROUTES = on("/:ownerId/top-up");
export const OWNER_PAYOUT_ROUTES = on("/:ownerId/payout");
/** The old names of the two above, kept for older clients. */
export const OWNER_DEPOSIT_ROUTES = on("/:ownerId/deposit");
export const OWNER_WITHDRAW_ROUTES = on("/:ownerId/withdraw");
export const OWNER_BY_ID_ROUTES = on("/:ownerId");
