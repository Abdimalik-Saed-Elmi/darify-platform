import type express from "express";
import type { DynamicModule, MiddlewareConsumer } from "@nestjs/common";
import type { NodeMiddleware } from "./chain";
import { platformCatalogueBinder } from "./platform-catalogue";
import { cashAndBankBinder } from "./cash-and-bank";
import { ownershipBinder } from "./ownership";
import { tenantsBinder } from "./tenants";
import { hrPeopleBinder } from "./hr-people";
import { companySettingsBinder } from "./company-settings";
import { invoicesBinder } from "./invoices";
import { portalSettingsBinder } from "./portal-settings";
import { LANE_1_BINDERS } from "./lane-1-money";
import { LANE_2_BINDERS } from "./lane-2-property";
import { LANE_3_BINDERS } from "./lane-3-shop-and-staff";
import { LANE_4_BINDERS } from "./lane-4-platform-and-sign-in";
import { LANE_5_BINDERS } from "./lane-5-reports-and-portals";
import { LANE_6_BINDERS } from "./lane-6-utility-associations-sales";

/**
 * ONE BINDER FILE PER AREA (Phase 3 F3, plan 02 §1 Finding F).
 *
 * ../ported-routes.ts is the one composition root of the routes NestJS serves. The areas already ported (facility,
 * building, person, unit type, unit, company overrides, the business doors, the sales title chain, maintenance, the reference
 * lists) keep their exact place in it: their route lists, :param templates, Module registrations and door chains live in this
 * directory, one file per area, and the root composes them in the order it always did - the route-stack dump in
 * docs/docs/findings/P3-F3-parallel-kit/ is identical before and after the split.
 * The sales title chain (sales-title.ts, #194 landed as #201 while this split was open) keeps the place #201 gave it,
 * between the doors and maintenance, rather than going to APPENDED_BINDERS: moving it to the end would reorder its
 * Module, its gateway steps and its bindings against maintenance and the reference lists, and the dump against main
 * c266a474 would no longer be identical. It also reuses the sales door's own chain instance, which BinderContext does
 * not carry. Every area ported from here on appends.
 *
 * A SLICE THAT PORTS A NEW AREA does not edit the root. It writes `binders/<area>.ts` exporting one AreaBinder and
 * appends it to APPENDED_BINDERS below, in merge order:
 *   - `modules()`  the area's Nest Module registrations; the root imports them after every existing one;
 *   - `bind(ctx)`  the area's bindings: `ctx.gateway.use(undecodableParamOf(chain, templates))` for each :param its
 *                  legacy router decoded, then `ctx.consumer.apply(chain).forRoutes(...)` for each route - each pair
 *                  bound EXACTLY ONCE, HEAD not of its own (binders/facility.ts says why). The mount chains are in
 *                  `ctx.chains`; a chain of its own (a router mount's gate, a route's multer) is
 *                  `ctx.legacyChain([...ctx.adminChain, gate])`, as business-doors.ts and maintenance.ts build theirs.
 * The root runs every appended binder after its own bindings, so nothing bound before can move.
 */
export type BinderContext = {
  /** The request front's instances, in its order (src/platform/request-front.ts). */
  front: readonly express.RequestHandler[];
  /** The authentication step at the head of each mount's guards (the real authenticate unless a harness passes one). */
  authn: express.RequestHandler;
  /** The admin mount's guards and the manager mount's, as their router files apply them. */
  adminChain: readonly express.RequestHandler[];
  managerChain: readonly express.RequestHandler[];
  /** The mount chains the root built - the same instances its own bindings use. */
  chains: { admin: NodeMiddleware; manager: NodeMiddleware; adminUpload: NodeMiddleware; managerUpload: NodeMiddleware; global: NodeMiddleware };
  /** A chain of the area's own: `front`, the upload error middleware, then these guards. */
  legacyChain: (guards: readonly express.RequestHandler[]) => NodeMiddleware;
  /** The gateway's own Express instance, for the path-less undecodable-:param steps. */
  gateway: { use: (step: NodeMiddleware) => void };
  consumer: MiddlewareConsumer;
};

export type AreaBinder = {
  /** The area, as plan 02 §3 names its slice (e.g. "M02 invoices"). */
  area: string;
  modules: () => DynamicModule[];
  bind: (ctx: BinderContext) => void;
};

/** Appended in merge order. Never insert, never reorder. */
export const APPENDED_BINDERS: readonly AreaBinder[] = [
  // #203 (P2-16): pm's tenants.
  tenantsBinder,
  // #204 (P3 M25): the platform catalogue - /global/plans and /global/promo-codes.
  platformCatalogueBinder,
  // #205 (P3 M01): the Cash & Bank core.
  cashAndBankBinder,
  // #214 (P2-17): HRM people (designations and staff).
  hrPeopleBinder,
  // #207 (P3 M05): ownership, fee settings, assignment and handover.
  ownershipBinder,
  // #221 (P2-18): Company settings A (e-mail, e-mail templates, SMS, WhatsApp).
  companySettingsBinder,
  // #222 (P3 M02): pm's invoices (reads, cancel, send-reminder, DELETE).
  invoicesBinder,
  // #233 (P2-19): Company settings B and the utility portal's settings.
  portalSettingsBinder,
  // ADR-060: the six lanes of the stack change. Each lane appends to its own file; no two lanes share a route.
  ...LANE_1_BINDERS,
  ...LANE_2_BINDERS,
  ...LANE_3_BINDERS,
  ...LANE_4_BINDERS,
  ...LANE_5_BINDERS,
  ...LANE_6_BINDERS,
];
