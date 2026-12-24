import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { OwnersModule } from "@/business/pm/owners/owners.module";
import {
  OWNER_BY_ID_ROUTES,
  OWNER_DEPOSIT_ROUTES,
  OWNER_LEDGER_ROUTES,
  OWNER_PAYOUT_ROUTES,
  OWNER_SUMMARY_ROUTES,
  OWNER_TOP_UP_ROUTES,
  OWNER_UNIT_SERVICE_CHARGE_ROUTES,
  OWNER_UNITS_ROUTES,
  OWNER_WITHDRAW_ROUTES,
  OWNERS_ROUTES,
} from "@/business/pm/owners/presentation/owners.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

type Mount = "admin" | "manager";
const { DELETE, GET, POST, PUT } = RequestMethod;

/** Every registration of the module on one mount, each pair bound EXACTLY ONCE, HEAD not of its own. */
const routesOf = (mount: Mount): BoundRoute[] => [
  { path: OWNERS_ROUTES[mount], method: GET },
  { path: OWNERS_ROUTES[mount], method: POST },
  { path: OWNER_LEDGER_ROUTES[mount], method: GET },
  { path: OWNER_SUMMARY_ROUTES[mount], method: GET },
  { path: OWNER_UNITS_ROUTES[mount], method: GET },
  { path: OWNER_UNIT_SERVICE_CHARGE_ROUTES[mount], method: PUT },
  { path: OWNER_TOP_UP_ROUTES[mount], method: POST },
  { path: OWNER_PAYOUT_ROUTES[mount], method: POST },
  { path: OWNER_DEPOSIT_ROUTES[mount], method: POST },
  { path: OWNER_WITHDRAW_ROUTES[mount], method: POST },
  { path: OWNER_BY_ID_ROUTES[mount], method: GET },
  { path: OWNER_BY_ID_ROUTES[mount], method: PUT },
  { path: OWNER_BY_ID_ROUTES[mount], method: DELETE },
];
const paramTemplatesOf = (mount: Mount): string[] => [...new Set(routesOf(mount).map((r) => r.path))].filter((path) => path.includes(":"));

/**
 * PM'S OWNERS (ADR-060, lane 2). Owner.Routes.ts was mounted at /admin/owners behind the admin mount's guards and at
 * /manager/owners behind the manager mount's guards, with no gate of its own on either: an Owner is a User, which is
 * platform's (the note on /owners in src/routes/admin/index.ts). Every :param is in the router, which has no middleware, so
 * an undecodable one met the mount's guards alone. POST /owners/:ownerId/ownerships/bulk is ./ownership.ts's.
 */
export const ownersBinder: AreaBinder = {
  area: "lane 2: pm's owners",
  modules: () => [OwnersModule.register()],
  bind(ctx) {
    for (const mount of ["admin", "manager"] as const) {
      ctx.gateway.use(undecodableParamOf(ctx.chains[mount], paramTemplatesOf(mount)));
      ctx.consumer.apply(ctx.chains[mount]).forRoutes(...routesOf(mount));
    }
  },
};
