/*
 * THE HARNESS'S MOUNTS FOR M2 WORKER `m2-sales-settings` (26 November 2026).
 *
 * Two groups, 28 read routes: admin/sales (14) and admin/settings (14), at the paths
 * routes/admin/index.ts:213 and :244-249 mount them. Kept in its own file so that four parallel
 * workers do not all edit lane-mounts.ts in the same place; lane-mounts.ts carries one branch per
 * lane that calls into here.
 *
 * `m2-sales-settings`      - THE READ LANE, served on BOTH databases and compared.
 * `m2-sales-settings-seed` - THE FIXTURE BUILDER, MongoDB ONLY, never compared. See below.
 *
 * WHAT IS HARNESS IN THE READ LANE, declared here rather than left to be discovered:
 *
 *   1. `authenticate` is replaced, as in every lane: serve-aggregate.ts sets req.user from headers.
 *      Everything else in the chain is the application's own, in the application's own order:
 *      `requireWritableCompany` and `authorize(ADMIN)` on the admin portal (routes/admin/index.ts),
 *      and `requireModule("sales")` on each of the three sales routers, which is the application's
 *      own module switch reading the application's own Entitlement rows - so the comparison
 *      includes layers 0 to 3 of module access answering the same on both databases.
 *   2. The routers are BUILT HERE from THE APPLICATION'S OWN HANDLER FUNCTIONS, by import, at THE
 *      APPLICATION'S OWN PATHS and in its own registration order, with the write registrations
 *      left out: Sales.Routes.ts registers 9 writes beside its 4 reads, Deal.Routes.ts 9 beside 2,
 *      Title.Routes.ts 6 beside 8, and the eleven settings routers their writes beside 14 reads.
 *      Writes are not in M2 by the owner's ruling, and several of these are MONEY writes (reserve,
 *      withdraw, forfeit, close, deposit-correction). No handler, validation or service is
 *      re-implemented.
 *   3. `registerBooksModulePorts()` is called, because src/index.ts:53 calls it and a missing
 *      registration made four accounting routes 500 on both sides in an earlier lane - identical,
 *      and proving nothing. It is the only composition-root registration src/index.ts makes that a
 *      request handler can depend on (the other two are the process-fault handlers and the scanner
 *      socket).
 *   4. `ENABLED_MODULES` must carry `sales` in BOTH harness processes: layer 0 of the module switch
 *      is the deployment's environment, not a row. run-comparator-sales-settings.sh sets it.
 *
 * THE SEED LANE, and why it exists. The source the earlier lanes copied (`sukaan_b23_test`) holds
 * ZERO rows in all ten `sales_*` collections and its `sales` Entitlement is `suspended`: compared
 * as it stands, the 14 sales routes would be one refusal compared 14 times. So this lane's
 * MongoDB fixture is built by THE OLD SYSTEM'S OWN WRITE HANDLERS - the application's real admin
 * router, whole, on MongoDB, driven over HTTP by scripts/m2/seed-sales-settings.mjs - and the
 * migration then carries what they wrote. Nothing is hand-inserted into a sales collection. The
 * seed lane refuses to mount on PostgreSQL: a write route answering on the PostgreSQL side is
 * exactly what M2 excludes.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { authorize } from "@/middlewares/auth";
import { requireModule } from "@/middlewares/module-switch";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

import { salesController } from "@/routes/admin/sales/Sales.Routes";
import { getSalesDeal, listSalesDeals } from "@/controller/admin/sales/DealController";
import {
  getChain,
  getChainForUnit,
  getCompleteness,
  getHold,
  getRules,
  listHolds,
  previewDoubleSale,
  printHold,
} from "@/controller/admin/sales/TitleController";

import { getAutomationSettings } from "@/controller/admin/setting/AutomationSettingsController";
import { getCompanyProfile, getCompanyTimeZoneOptions } from "@/controller/admin/setting/CompanyProfileController";
import { getSettings as getEmailSettings } from "@/controller/admin/setting/EmailSettingsController";
import { getTemplate, listTemplates } from "@/controller/admin/setting/EmailTemplateController";
import { listJobDemo } from "@/controller/admin/setting/JobDemoController";
import { getLeaseTermsSettings } from "@/controller/admin/lease/LeaseTermsSettingsController";
import { getSettings as getNotificationSettings } from "@/controller/admin/setting/NotificationSettingsController";
import { getPdfContext, getPdfSettings } from "@/controller/admin/setting/PdfSettingsController";
import { getSmsSettings } from "@/controller/admin/setting/SmsSettingsController";
import { getWaafiPaySettings } from "@/controller/admin/setting/WaafiIntegrarion";
import { getWhatsAppSettings } from "@/controller/admin/setting/WhatsAppSettingsController";

/** The 4 reads of Sales.Routes.ts, behind its own module switch, in its own order. */
function salesReadRoutes(): Router {
  const r = Router();
  r.use(requireModule("sales"));
  r.get("/units/:unitId/inventory-items", salesController.listInventory);
  r.get("/buildings/:buildingId/attachments", salesController.listBuildingAttachments);
  r.get("/listings", salesController.list);
  r.get("/listings/:listingId", salesController.getOne);
  return r;
}

/** The 2 reads of Deal.Routes.ts. `mergeParams: true` as the application's own Router has it. */
function dealReadRoutes(): Router {
  const r = Router({ mergeParams: true });
  r.use(requireModule("sales"));
  r.get("/", listSalesDeals);
  r.get("/:dealId", getSalesDeal);
  return r;
}

/** The 8 reads of Title.Routes.ts, in its own registration order. */
function titleReadRoutes(): Router {
  const r = Router();
  r.use(requireModule("sales"));
  r.get("/rules", getRules);
  r.get("/units/:unitId/chain", getChainForUnit);
  r.get("/chains/:chainId", getChain);
  r.get("/chains/:chainId/completeness", getCompleteness);
  r.get("/deals/:dealId/double-sale", previewDoubleSale);
  r.get("/holds", listHolds);
  r.get("/holds/:holdId", getHold);
  r.get("/holds/:holdId/print", printHold);
  return r;
}

/** The 14 reads of routes/admin/setting/index.ts's eleven routers, in index.ts's own mount order. */
function settingsReadRoutes(): Router {
  const r = Router();
  r.get("/company-profile", getCompanyProfile);
  r.get("/company-profile/timezones", getCompanyTimeZoneOptions);
  r.get("/notifications", getNotificationSettings);
  r.get("/email", getEmailSettings);
  r.get("/email-templates", listTemplates);
  r.get("/email-templates/:id", getTemplate);
  r.get("/automation", getAutomationSettings);
  r.get("/lease-terms", getLeaseTermsSettings);
  r.get("/sms", getSmsSettings);
  r.get("/whatsapp", getWhatsAppSettings);
  r.get("/pdf", getPdfSettings);
  r.get("/pdf/context", getPdfContext);
  r.get("/waafipay", getWaafiPaySettings);
  r.get("/job-demo", listJobDemo);
  return r;
}

let mountedSettingsRoutes: Router | null = null;
/** The router the coverage plant registers its N+1th GET on: one this lane actually mounts. */
export function salesSettingsCoveragePlantTarget(): { router: Router; prefix: string } | null {
  return mountedSettingsRoutes ? { router: mountedSettingsRoutes, prefix: "/api/v1/admin/settings" } : null;
}

export function mountSalesSettingsReadLane(app: Express): void {
  registerBooksModulePorts();
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  mountedSettingsRoutes = settingsReadRoutes();
  admin.use("/settings", mountedSettingsRoutes); //   admin/index.ts:213
  admin.use("/sales", salesReadRoutes()); //           admin/index.ts:244
  admin.use("/sales/deals", dealReadRoutes()); //      admin/index.ts:246
  admin.use("/sales/title", titleReadRoutes()); //     admin/index.ts:249
  app.use("/api/v1/admin", admin);
}

/**
 * THE FIXTURE BUILDER: the application's own routers, WHOLE, writes included. MongoDB only.
 * `require` rather than `import` so that the read lane's process never evaluates a write router
 * it does not mount.
 */
export function mountSalesSettingsSeedLane(app: Express): void {
  if ((process.env.SUKAAN_DB || "mongo").toLowerCase() === "postgres") {
    throw new Error("the m2-sales-settings-seed lane mounts WRITE routes and refuses to serve on PostgreSQL: writes are not in M2");
  }
  registerBooksModulePorts();
  /* eslint-disable @typescript-eslint/no-require-imports */
  // The three sales routers WHOLE, at routes/admin/index.ts:244-249's paths and order. The admin
  // router itself cannot be mounted whole: its first line is the real `authenticate` (a JWT).
  const salesRoutes = require("@/routes/admin/sales/Sales.Routes").default as Router;
  const salesDealRoutes = require("@/routes/admin/sales/Deal.Routes").default as Router;
  const salesTitleRoutes = require("@/routes/admin/sales/Title.Routes").default as Router;
  const settingsRoutes = require("@/routes/admin/setting").default as Router;
  const entitlementRoutes = require("@/routes/global/entitlementRoutes").default as Router;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  admin.use("/settings", settingsRoutes);
  admin.use("/sales", salesRoutes);
  admin.use("/sales/deals", salesDealRoutes);
  admin.use("/sales/title", salesTitleRoutes);
  app.use("/api/v1/admin", admin);
  const global = Router();
  global.use(authorize(UserRole.GLOBAL_ADMIN));
  global.use("/entitlements", entitlementRoutes);
  app.use("/api/v1/global", global);
}
