import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { requireModule } from "@/middlewares/module-switch";
import { singleFileUpload } from "@/middlewares/uploadMiddleware";
import { SalesTitleModule } from "@/business/sales/title-chain/sales-title.module";
import {
  SALES_INVENTORY_ATTACH_ROUTE,
  SALES_INVENTORY_DETACH_ROUTE,
  SALES_INVENTORY_ITEMS_ROUTE,
  SALES_TITLE_CHAIN_ROUTE,
  SALES_TITLE_COMPLETENESS_ROUTE,
  SALES_TITLE_EVIDENCE_ROUTE,
  SALES_TITLE_LINKS_ROUTE,
  SALES_TITLE_RULES_ROUTE,
  SALES_TITLE_UNIT_CHAIN_ROUTE,
} from "@/business/sales/title-chain/presentation/sales-title.routes";
import { legacyChain, type BoundRoute, type NodeMiddleware } from "./chain";

/** #194 (P2-15, landed as #201): the sales title chain's Module. */
export const salesTitleModule = () => SalesTitleModule.register();

/**
 * #194 (P2-15): sales' title chain and inventory items - the six no-money writes and the five reads of Sales.Routes.ts
 * (a Unit's inventory periods, its attach and detach) and Title.Routes.ts (the rules, a Unit's chain, a chain, its
 * completeness, and the chain's create, edit, owner and evidence). Each pair bound EXACTLY ONCE, HEAD not of its own.
 * The listings and the title holds (the double-sale check, its resolution and the holds' reads) decide money and stay
 * on Express.
 */
export const SALES_INVENTORY_ROUTES: BoundRoute[] = [
  { path: SALES_INVENTORY_ITEMS_ROUTE, method: RequestMethod.GET },
  { path: SALES_INVENTORY_ATTACH_ROUTE, method: RequestMethod.POST },
  { path: SALES_INVENTORY_DETACH_ROUTE, method: RequestMethod.POST },
];
export const SALES_TITLE_ROUTES: BoundRoute[] = [
  { path: SALES_TITLE_RULES_ROUTE, method: RequestMethod.GET },
  { path: SALES_TITLE_UNIT_CHAIN_ROUTE, method: RequestMethod.GET },
  { path: SALES_TITLE_UNIT_CHAIN_ROUTE, method: RequestMethod.POST },
  { path: SALES_TITLE_CHAIN_ROUTE, method: RequestMethod.GET },
  { path: SALES_TITLE_CHAIN_ROUTE, method: RequestMethod.PATCH },
  { path: SALES_TITLE_LINKS_ROUTE, method: RequestMethod.POST },
  { path: SALES_TITLE_COMPLETENESS_ROUTE, method: RequestMethod.GET },
];
export const SALES_TITLE_EVIDENCE: BoundRoute = { path: SALES_TITLE_EVIDENCE_ROUTE, method: RequestMethod.POST };

/** The :param templates Sales.Routes.ts's inventory route layers decoded (after the sales door's switch). */
export const salesInventoryParamTemplates = (): string[] => [SALES_INVENTORY_ITEMS_ROUTE, SALES_INVENTORY_ATTACH_ROUTE, SALES_INVENTORY_DETACH_ROUTE];
/** The :param templates Title.Routes.ts's route layers decoded (after both switches, before the evidence's multer). */
export const salesTitleParamTemplates = (): string[] => [
  SALES_TITLE_UNIT_CHAIN_ROUTE,
  SALES_TITLE_CHAIN_ROUTE,
  SALES_TITLE_LINKS_ROUTE,
  SALES_TITLE_EVIDENCE_ROUTE,
  SALES_TITLE_COMPLETENESS_ROUTE,
];

/**
 * #194: a /sales/title request passed adminRoutes.use("/sales", salesRoutes) first - its router.use(requireModule("sales"))
 * ran, no route of it matched - and then adminRoutes.use("/sales/title", salesTitleRoutes), which opens with its own
 * router.use(requireModule("sales")). So the switch is asked twice, as on Express; the evidence route then ran
 * singleFileUpload (multer, field "file") before its handler, and a multer error went on to the legacy global handler.
 * The inventory routes ride the sales door's own chain (business-doors.ts), so they are not built here.
 */
export function salesTitleChains(
  front: readonly express.RequestHandler[],
  adminChain: readonly express.RequestHandler[],
): { salesTitle: NodeMiddleware; salesTitleEvidence: NodeMiddleware } {
  const salesTitle = legacyChain(front, [...adminChain, requireModule("sales") as express.RequestHandler, requireModule("sales") as express.RequestHandler]);
  const salesTitleEvidence = legacyChain(front, [
    ...adminChain,
    requireModule("sales") as express.RequestHandler,
    requireModule("sales") as express.RequestHandler,
    singleFileUpload as express.RequestHandler,
  ]);
  return { salesTitle, salesTitleEvidence };
}
