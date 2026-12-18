/*
 * P2-01 (issue #99) - WHICH WRITE REGISTRATIONS ARE THE buildings/core MODULE'S, TAKEN FROM THE
 * REAL ROUTER, NOT FROM A PATH GUESS.
 *
 * The app below mounts THE APPLICATION'S OWN admin and manager routers at the prefixes
 * src/index.ts mounts them at (`/api/v1/admin`, `/api/v1/manager`), so the outer guard chain and
 * every `adminRoutes.use(...)` / `router.use(...)` mount is the real one. It is walked with the A/B
 * comparator's own walker (scripts/ab-comparator/route-table.ts `walkRouteLayers`, the walk
 * `enumerateRouteTable` is made of) - NOT its GET filter, because what is wanted here is the writes.
 *
 * SELECTION IS BY ROUTER OBJECT. A registration is the module's when the Router it is registered
 * on is one of the module's routers (MODULE_ROUTERS, the routers the plan's section 1.1 names). A
 * path prefix would not do: `/buildings/:buildingId/maintenance-requests` and
 * `/units/:unitId/leases` sit under the module's mounts and are pm's. So a second net is kept: every
 * write under one of the module's mount prefixes that is NOT on a module router is listed as a
 * NEIGHBOUR in the pinned inventory, so a write added beside the module (a new router mounted under
 * /buildings, say) changes the inventory too and cannot slip past either list.
 *
 * Two module-router registrations are carved out BY NAME, each with the plan's reason; a carve-out
 * that no longer matches a registration is itself a failure (a stale exclusion hides nothing, but
 * it says something false).
 */
import express from "express";
import adminRoutes from "@/routes/admin";
import managerRoutes from "@/routes/manager/Manager.Routes";
import {
  branchCoreRoutes,
  buildingCoreRoutes,
  managerBuildingCoreRoutes,
} from "@/routes/admin/building/Building.Routes";
import buildingBusinessesRoutes from "@/routes/admin/building/BuildingBusinesses.Routes";
import ownershipUnderUnitRoutes from "@/routes/admin/unit/OwnershipUnderUnit.Routes";
import { unitHistoryRoutes } from "@/routes/admin/unit/UnitHandover.Routes";
import personRoutes from "@/routes/admin/person/Person.Routes";
import globalRoutes from "@/routes/global";
import pmBuildingAttachmentRoutes from "@/routes/admin/building/PmBuildingAttachment.Routes";
import associationRoutes from "@/routes/admin/association/Association.Routes";
import salesRoutes from "@/routes/admin/sales/Sales.Routes";
import inventoryRoutes from "@/routes/admin/inventory/Inventory.Routes";
import productRoutes from "@/routes/admin/pos/Product.Routes";
import salesTitleRoutes from "@/routes/admin/sales/Title.Routes";
import hrmRoutes from "@/routes/admin/hrm/Hrm.Routes";
import financialRoutes from "@/routes/admin/financial/Financial.Routes";
import settingsNotificationsRoutes from "@/routes/admin/setting/notifications.Routes";
import settingsPdfRoutes from "@/routes/admin/setting/pdf.Routes";
import settingsJobDemoRoutes from "@/routes/admin/setting/job-demo.Routes";
import companyProfileRoutes from "@/routes/admin/setting/company-profile.Routes";
import utilityRoutes from "@/routes/utility";
import utilitySettingsIntegrationRoutes from "@/routes/utility/settings-integration.Routes";
import utilityPdfRoutes from "@/routes/utility/pdf.Routes";
import { assignmentRouter as unitAssignmentRoutes, feeSettingsRouter as unitFeeSettingsRoutes } from "@/routes/admin/owner/UnitOwnerExtras.Routes";
import ownerRoutes from "@/routes/admin/owner/Owner.Routes";
import { walkRouteLayers, type WalkedRegistration } from "../../ab-comparator/route-table";

export const MOUNTS = { admin: "/api/v1/admin", manager: "/api/v1/manager", global: "/api/v1/global", utility: "/api/v1/utility" } as const;

/** The module's routers, by the file and export that build them (plan section 1.1). */
export const MODULE_ROUTERS: Array<[string, unknown]> = [
  ["routes/admin/building/Building.Routes.ts#buildingCoreRoutes", buildingCoreRoutes],
  ["routes/admin/building/Building.Routes.ts#managerBuildingCoreRoutes", managerBuildingCoreRoutes],
  ["routes/admin/building/Building.Routes.ts#branchCoreRoutes", branchCoreRoutes],
  ["routes/admin/building/BuildingBusinesses.Routes.ts#default", buildingBusinessesRoutes],
  ["routes/admin/unit/OwnershipUnderUnit.Routes.ts#default", ownershipUnderUnitRoutes],
  // #207 (P3 M05): OwnershipById.Routes.ts and UnitHandover.Routes.ts#unitHandoverRoutes are deleted - PUT and DELETE
  // /ownerships/:ownershipId and POST /units/:unitId/handover are served by NestJS (src/areas/core/ownership-writes); so
  // is POST /units/:unitId/ownerships (the GET stays on OwnershipUnderUnit.Routes.ts). Observed at the pin (O1-O3, H1).
  ["routes/admin/unit/UnitHandover.Routes.ts#unitHistoryRoutes", unitHistoryRoutes],
  // #108: the units router (Building.Routes.ts#buildingUnitsRoutes) and UnitCompany.Routes.ts are deleted - every
  // unit route is served by NestJS (src/areas/core/unit).
  // #105: the unit-type router is deleted - every unit-type route is served by NestJS (src/areas/core/unit-type).
  // #104: the facility router is deleted - every facility route is served by NestJS (src/areas/core/facility).
  ["routes/admin/person/Person.Routes.ts#default", personRoutes],
  // #153 (P3-1): the Company overrides' router on the GLOBAL mount (`/selling`) was walked here at the pin, so the write
  // comparator could read the two writes' declared models; it is deleted - every /selling route is served by NestJS
  // (src/areas/billing/overrides). The global mount stays walked for the neighbour net: a write that comes back under
  // /global/selling on Express reddens the gate.
  // #110 (P2-12, plan slice 12 "inventory JSON"): the three businesses' building doors. Their eight no-money writes are
  // module writes (the write comparator's DECLARED model sets come from here); the doors' money writes and every
  // other write on the two shared routers are carved out below, each with its reason.
  ["routes/admin/building/PmBuildingAttachment.Routes.ts#default", pmBuildingAttachmentRoutes],
  ["routes/admin/association/Association.Routes.ts#default", associationRoutes],
  ["routes/admin/sales/Sales.Routes.ts#default", salesRoutes],
  // #163 (P2-13, plan 03 slice 2): pm's maintenance-request routers (MaintenanceCompany.Routes.ts, BuildingMaintenance.Routes.ts)
  // are deleted - every maintenance-request route is served by NestJS (src/areas/pm/maintenance). Their fifteen writes
  // were walked here at the pin, and observations.json keeps what each was observed to change (MR1-MR3).
  // #189 (P2-14, plan 03 slice 3): the reference lists. UnitsOfMeasure.Routes.ts and Supplier.Routes.ts are deleted -
  // every route of them is served by NestJS (src/areas/stock/reference-lists) - and so are the category routes of
  // Inventory.Routes.ts and Product.Routes.ts (src/areas/shop/product-category for the shop's). Their twenty writes were
  // walked here at the pin, and observations.json keeps what each was observed to change (RL1-RL10). The two routers
  // that remain are walked for their supplies' and shop products' writes, which are money and carved out below.
  ["routes/admin/inventory/Inventory.Routes.ts#default", inventoryRoutes],
  ["routes/admin/pos/Product.Routes.ts#default", productRoutes],
  // #194 (P2-15, plan 03 slice 4): sales' title chain router (/sales/title). Its four no-money writes (a Unit's chain,
  // its location, an owner, a piece of evidence) and the inventory-item attach and detach on Sales.Routes.ts were walked
  // here at the pin, and observations.json keeps what each was observed to change (SI1, SI2, ST1-ST4); all six are
  // served by NestJS now (src/areas/sales/title-chain). The router stays walked: the two holds that decide whether a sale
  // may close are carved out below, and a write that comes back under /sales/title on Express reddens the gate.
  ["routes/admin/sales/Title.Routes.ts#default", salesTitleRoutes],
  // #205 (P3 M01, cash and bank core): the /financial router, on both mounts (src/routes/admin/index.ts `/financial`,
  // Manager.Routes.ts `/financial`). Books', not core's - walked here at the pin because the write comparator takes every
  // route's declared model set from this inventory (run.ts INVENTORY), as #153 walked `/selling`. Its nine Cash & Bank
  // writes (/accounts 4, /payment-methods 3, /bank-deposits 2) were walked here at the pin, and observations.json keeps
  // what each was observed to change (CB1-CB9); all eighteen registrations are served by NestJS now
  // (src/areas/books/cash-and-bank). The router stays walked: its 26 Property Management writes are carved out below
  // (FINANCIAL_PM_CARVED), each a later money slice, and a Cash & Bank write that comes back on Express reddens the gate.
  ["routes/admin/financial/Financial.Routes.ts#default", financialRoutes],
  // #204 (P3 M25, platform billing A - the catalogue): the plans and promo-codes routers of the GLOBAL mount
  // (src/routes/global/plansRoutes.ts, promoCodesRoutes.ts) were walked here at the pin, and observations.json keeps
  // what each of their fourteen writes was observed to change (PL1-PL10, PC1-PC4); both routers are deleted - every
  // route of both is served by NestJS now (src/areas/billing/catalogue), as #153's `/selling`.
  // #207 (P3 M05, ownership, fee settings, assignment, handover): the routers that carry the slice's other eight writes,
  // walked here at the pin because the write comparator takes every route's declared model set from this inventory
  // (run.ts INVENTORY), as #205 walked /financial. Pm's, not core's: PUT /units/:unitId/assignment and /fee-settings
  // (UnitOwnerExtras.Routes.ts, its GETs are reads), POST /units/:unitId/owners/bootstrap (OwnerBootstrap.Routes.ts) and
  // POST /owners/:ownerId/ownerships/bulk (Owner.Routes.ts, which M06 shares: its other writes are carved out below).
  ["routes/admin/owner/UnitOwnerExtras.Routes.ts#assignmentRouter", unitAssignmentRoutes],
  ["routes/admin/owner/UnitOwnerExtras.Routes.ts#feeSettingsRouter", unitFeeSettingsRoutes],
  // #207 (P3 M05): OwnerBootstrap.Routes.ts is deleted, and the three other writes moved off their routers - every one of
  // the eight is served by NestJS (src/areas/pm/unit-owner-writes); observations.json keeps what each was observed to
  // change (O4-O7). UnitOwnerExtras.Routes.ts keeps its two reads; Owner.Routes.ts keeps M06's writes, carved out below.
  ["routes/admin/owner/Owner.Routes.ts#default", ownerRoutes],
  // #203 (P2-16, plan 03 slice 5): pm's tenant routers (Tenant.Routes.ts, TenantDocuments.Routes.ts) are deleted - every
  // /tenants and /tenants/:tenantId/documents route, on both mounts, is served by NestJS (src/areas/pm/tenants). Their
  // twelve writes were walked here at the pin, and observations.json keeps what each was observed to change (TN1-TN6).
  // The leases under a Tenant (/tenants/:tenantId/leases) are money and stay on Express: the neighbour net lists them.
  // #214 (P2-17, plan 03 slice 6): HRM's router, admin mount only. Its designation and staff writes (six) were walked here
  // at the pin and are served by NestJS now (src/areas/hr/people); observations.json keeps what each was observed to
  // change (HR1-HR6, observe.ts set "staff");
  // its other 21 writes - allowances, deductions, salary structures, advances, payrolls - are money and carved out below.
  // The router stays walked after the port, as Title.Routes.ts does: a designation or staff write that comes back on
  // Express reddens the gate.
  ["routes/admin/hrm/Hrm.Routes.ts#default", hrmRoutes],
  // #221 (P2-18, plan 03 slice 7): the e-mail, e-mail template, SMS and WhatsApp settings routers were walked here at the
  // pin. Their writes are served by NestJS now (src/areas/platform/company-settings) and the router files are deleted;
  // observations.json keeps what each was observed to change (SA1-SA15, observe.ts set "settings-a"). The other settings
  // writes are on the neighbour net ("settings").
  // #233 (P2-19, plan 03 slice 8): Company settings B - the notification, document (PDF) and job-demo settings routers of
  // the admin mount, the logo upload on the company-profile router (its PUT is money-adjacent, carved out below), and the
  // utility portal: the active provider and the settings on its own router, its e-mail, SMS, WhatsApp and PDF settings.
  ["routes/admin/setting/notifications.Routes.ts#default", settingsNotificationsRoutes],
  ["routes/admin/setting/pdf.Routes.ts#default", settingsPdfRoutes],
  ["routes/admin/setting/job-demo.Routes.ts#default", settingsJobDemoRoutes],
  ["routes/admin/setting/company-profile.Routes.ts#default", companyProfileRoutes],
  ["routes/utility/index.ts#default", utilityRoutes],
  ["routes/utility/settings-integration.Routes.ts#default", utilitySettingsIntegrationRoutes],
  ["routes/utility/pdf.Routes.ts#default", utilityPdfRoutes],
];

const DOOR_MONEY = "money, stays on Express until Phase 3 (docs/docs/findings/P2-12-business-doors/classification.md";
const NOT_A_DOOR = "on a door's router but not a building door: the business's own write, outside plan slice 12's glob";

/** Registrations ON a module router that the plan (section 1.1) assigns to another area. */
const STOCK_MONEY = "money, stays on Express until Phase 3 (#189: on a reference list's router but not a reference list";
/** #189: the supplies' and shop products' writes on the two routers that also carry the category writes. */
const REF_CARVED: Record<string, string> = Object.fromEntries(
  (["admin", "manager"] as const).flatMap((m) => {
    const X = MOUNTS[m];
    return [
      [`POST ${X}/inventory/items`, `${STOCK_MONEY}; Inventory.Routes.ts: a supply, with its opening stock Batch and unit cost)`],
      [`POST ${X}/inventory/items/:itemId/usages/preview`, `${STOCK_MONEY}; Inventory.Routes.ts: the FIFO draw cost of a usage)`],
      [`POST ${X}/inventory/items/:itemId/usages`, `${STOCK_MONEY}; Inventory.Routes.ts: a usage drawn from Stock Batches at their cost)`],
      [`POST ${X}/inventory/items/:itemId/adjustments`, `${STOCK_MONEY}; Inventory.Routes.ts: a Stock Adjustment, valued)`],
      [`POST ${X}/inventory/items/:itemId/stock-in`, `${STOCK_MONEY}; Inventory.Routes.ts: a Stock Batch with its unit cost)`],
      [`PATCH ${X}/inventory/items/:itemId/batches/:batchId/cost`, `${STOCK_MONEY}; Inventory.Routes.ts: a Stock Batch's unit cost)`],
      [`PUT ${X}/inventory/items/:itemId`, `${STOCK_MONEY}; Inventory.Routes.ts: amend a supply, its cost included)`],
      [`DELETE ${X}/inventory/items/:itemId`, `${STOCK_MONEY}; Inventory.Routes.ts: retire a supply and its stock)`],
      [`POST ${X}/pos/products`, `${STOCK_MONEY}; Product.Routes.ts: a Shop Product, with its selling price and unit cost)`],
      [`POST ${X}/pos/products/:productId/stock-in`, `${STOCK_MONEY}; Product.Routes.ts: a Stock Batch with its unit cost)`],
      [`PATCH ${X}/pos/products/:productId/batches/:batchId/cost`, `${STOCK_MONEY}; Product.Routes.ts: a Stock Batch's unit cost)`],
      [`POST ${X}/pos/products/:productId/adjustments`, `${STOCK_MONEY}; Product.Routes.ts: a Stock Adjustment, valued)`],
      [`PUT ${X}/pos/products/:productId`, `${STOCK_MONEY}; Product.Routes.ts: amend a Shop Product, its selling price included)`],
      [`DELETE ${X}/pos/products/:productId`, `${STOCK_MONEY}; Product.Routes.ts: retire a Shop Product and its stock)`],
    ];
  }),
);
/** #214 (P2-17): HRM's money - the 21 writes on Hrm.Routes.ts beside designations and staff (plan 03 section 2, "HRM": mixed, 6 no-money, 21 money). */
const HRM_MONEY = "money, stays on Express until Phase 3 (plan 03 section 2, 'HRM': 21 money registrations; #214 ports only designations and staff";
const HRM = `${MOUNTS.admin}/hrm`;
const HRM_CARVED: Record<string, string> = {
  [`POST ${HRM}/allowances`]: `${HRM_MONEY}; Hrm.Routes.ts: an Allowance, an amount a payroll line adds)`,
  [`PUT ${HRM}/allowances/:allowanceId`]: `${HRM_MONEY}; Hrm.Routes.ts: amend an Allowance's amount)`,
  [`DELETE ${HRM}/allowances/:allowanceId`]: `${HRM_MONEY}; Hrm.Routes.ts: retire an Allowance)`,
  [`POST ${HRM}/deductions`]: `${HRM_MONEY}; Hrm.Routes.ts: a Deduction, an amount a payroll line subtracts)`,
  [`PUT ${HRM}/deductions/:deductionId`]: `${HRM_MONEY}; Hrm.Routes.ts: amend a Deduction's amount)`,
  [`DELETE ${HRM}/deductions/:deductionId`]: `${HRM_MONEY}; Hrm.Routes.ts: retire a Deduction)`,
  [`POST ${HRM}/salary-structures`]: `${HRM_MONEY}; Hrm.Routes.ts: a Salary Structure, a staff member's basic salary)`,
  [`PUT ${HRM}/salary-structures/:structureId`]: `${HRM_MONEY}; Hrm.Routes.ts: amend a basic salary)`,
  [`DELETE ${HRM}/salary-structures/:structureId`]: `${HRM_MONEY}; Hrm.Routes.ts: retire a Salary Structure)`,
  [`POST ${HRM}/advances`]: `${HRM_MONEY}; Hrm.Routes.ts: a salary advance, paid out and recovered from payroll)`,
  [`DELETE ${HRM}/advances/:advanceId`]: `${HRM_MONEY}; Hrm.Routes.ts: cancel a salary advance, reversed in the books)`,
  [`POST ${HRM}/payrolls`]: `${HRM_MONEY}; Hrm.Routes.ts: a Payroll and its lines)`,
  [`PUT ${HRM}/payrolls/:payrollId`]: `${HRM_MONEY}; Hrm.Routes.ts: amend a Payroll)`,
  [`DELETE ${HRM}/payrolls/:payrollId`]: `${HRM_MONEY}; Hrm.Routes.ts: delete a Payroll)`,
  [`POST ${HRM}/payrolls/:payrollId/process`]: `${HRM_MONEY}; Hrm.Routes.ts: process every line - payslips and salary postings)`,
  [`POST ${HRM}/payrolls/:payrollId/pay-salary`]: `${HRM_MONEY}; Hrm.Routes.ts: pay every line - the salary payment journal)`,
  [`POST ${HRM}/payrolls/:payrollId/lines/:lineId/recalculate`]: `${HRM_MONEY}; Hrm.Routes.ts: recompute a line's net pay)`,
  [`POST ${HRM}/payrolls/:payrollId/lines/:lineId/process`]: `${HRM_MONEY}; Hrm.Routes.ts: process a line - its payslip and salary posting)`,
  [`PUT ${HRM}/payrolls/:payrollId/lines/:lineId`]: `${HRM_MONEY}; Hrm.Routes.ts: amend a line's amounts)`,
  [`POST ${HRM}/payrolls/:payrollId/lines/:lineId/pay-salary`]: `${HRM_MONEY}; Hrm.Routes.ts: pay a line - the salary payment journal)`,
  [`DELETE ${HRM}/payrolls/:payrollId/lines/:lineId`]: `${HRM_MONEY}; Hrm.Routes.ts: delete a payroll line)`,
};
/**
 * #205 (P3 M01): the /financial router's 26 Property Management writes, per mount - every one bills somebody (the
 * owner's cut of 16 November 2026, Financial.Routes.ts) and each is a later money slice of plan phase-3/02 section 3.
 */
const FIN_PM = "money, a later Phase 3 slice (#205: on the /financial router but not Cash & Bank";
const FINANCIAL_PM_CARVED: Record<string, string> = Object.fromEntries(
  (["admin", "manager"] as const).flatMap((m) => {
    const F = `${MOUNTS[m]}/financial`;
    const inv = `${FIN_PM}; M02 invoices)`;
    const pay = `${FIN_PM}; M03 payments)`;
    const waafi = `${FIN_PM}; M04 WaafiPay)`;
    const util = `${FIN_PM}; M12 utility charges)`;
    const oinv = `${FIN_PM}; M07 owner invoices)`;
    return [
      [`POST ${F}/invoices/bulk-generate`, inv],
      [`POST ${F}/invoices/auto-generate`, inv],
      [`POST ${F}/invoices`, inv],
      [`PUT ${F}/invoices/:invoiceId`, inv],
      [`POST ${F}/invoices/:invoiceId/send-reminder`, inv],
      [`POST ${F}/invoices/:invoiceId/cancel`, inv],
      [`DELETE ${F}/invoices/:invoiceId`, inv],
      [`POST ${F}/invoices/:invoiceId/pay-waafi`, waafi],
      [`POST ${F}/invoices/:invoiceId/waafi-cancel/:referenceId`, waafi],
      [`POST ${F}/payments/bulk`, pay],
      [`POST ${F}/payments`, pay],
      [`POST ${F}/payments/:paymentId/cancel`, pay],
      [`DELETE ${F}/payments/:paymentId`, pay],
      [`POST ${F}/payments/:paymentId/send-receipt`, pay],
      [`POST ${F}/payments/:paymentId/refund-waafi`, waafi],
      [`POST ${F}/utility-charges/bulk`, util],
      [`POST ${F}/utility-charges/invoice-pending`, util],
      [`POST ${F}/utility-charges`, util],
      [`DELETE ${F}/utility-charges/:chargeId`, util],
      [`POST ${F}/owner-invoices/generate`, oinv],
      [`POST ${F}/owner-invoices`, oinv],
      [`POST ${F}/owner-invoices/:ownerInvoiceId/cancel`, oinv],
      [`POST ${F}/owner-invoices/:ownerInvoiceId/payments`, oinv],
      [`POST ${F}/owner-invoices/:ownerInvoiceId/send`, oinv],
      [`POST ${F}/owner-invoice-payments/:paymentId/cancel`, oinv],
      [`POST ${F}/owner-invoice-payments/:paymentId/send`, oinv],
    ];
  }),
);
/**
 * #207 (P3 M05): the /owners router's writes other than POST /:ownerId/ownerships/bulk, per mount - the Owner's own
 * record and money (M06, "Owner record, payouts, top-ups"; plan phase-3/02 section 3).
 */
const OWNER_M06 = "money, a later Phase 3 slice (#207: on the /owners router but not an ownership write; M06 owner record and money)";
const OWNER_M06_CARVED: Record<string, string> = Object.fromEntries(
  (["admin", "manager"] as const).flatMap((m) => {
    const O = `${MOUNTS[m]}/owners`;
    return [
      [`POST ${O}`, `${OWNER_M06}: create an Owner login`],
      [`PUT ${O}/:ownerId/units/:unitId/service-charge`, `${OWNER_M06}: a Unit's Management Charge override`],
      [`POST ${O}/:ownerId/top-up`, `${OWNER_M06}: an Owner Top-up into a Cash & Bank Account`],
      [`POST ${O}/:ownerId/payout`, `${OWNER_M06}: an Owner Payout from a Cash & Bank Account`],
      [`POST ${O}/:ownerId/deposit`, `${OWNER_M06}: the Top-up's legacy alias`],
      [`POST ${O}/:ownerId/withdraw`, `${OWNER_M06}: the Payout's legacy alias`],
      [`PUT ${O}/:ownerId`, `${OWNER_M06}: amend an Owner`],
      [`DELETE ${O}/:ownerId`, `${OWNER_M06}: delete an Owner`],
    ];
  }),
);
/** #233 (P2-19): the writes beside the slice's own on the company-profile router and the utility portal's router. */
const UTILITY_BILLS = "money, a later Phase 3 slice (#233: on the utility portal's router but not a setting; M12 utility bills";
const U = MOUNTS.utility;
const SETTINGS_B_CARVED: Record<string, string> = {
  [`PUT ${MOUNTS.admin}/settings/company-profile`]: "money, a later Phase 3 slice (#233: company-profile writes the Company's currency and time zone; CompanyProfile.Routes.ts; M14 company settings)",
  [`POST ${U}/bills/bulk`]: `${UTILITY_BILLS}: bills many Units)`,
  [`POST ${U}/bills`]: `${UTILITY_BILLS}: bills a Unit)`,
  [`PUT ${U}/bills/:billId`]: `${UTILITY_BILLS}: amends a bill)`,
  [`POST ${U}/bills/:billId/send`]: `${UTILITY_BILLS}: sends a bill)`,
  [`POST ${U}/bills/:billId/mark-paid`]: `${UTILITY_BILLS}: marks a bill paid)`,
  [`POST ${U}/bills/:billId/send-reminder`]: `${UTILITY_BILLS}: reminds about a bill)`,
  [`DELETE ${U}/bills/:billId`]: `${UTILITY_BILLS}: voids or deletes a bill)`,
  [`POST ${U}/units/:unitId/send-pending-statement`]: `${UTILITY_BILLS}: sends a Unit's statement of unpaid bills)`,
};
export const CARVED_OUT: Record<string, string> = {
  ...SETTINGS_B_CARVED,
  ...REF_CARVED,
  ...FINANCIAL_PM_CARVED,
  ...HRM_CARVED,
  ...OWNER_M06_CARVED,
  "POST /api/v1/admin/persons/:personId/owner-login":
    "platform's: Person.Routes.ts:16 -> areas/platform/owner-login/owner-login.controller.ts (plan 1.1)",
  // #110: the doors' seven money writes (classification.md rows 2-5, 8, 12, 14-15).
  "POST /api/v1/admin/pm/buildings/:buildingId/attachment": `${DOOR_MONEY} row 2: opens RentalUnit roles, which decide what the Owner Service Charge run bills)`,
  "POST /api/v1/admin/pm/buildings/:buildingId/attachment/units": `${DOOR_MONEY} row 3: attaches and detaches billed Units)`,
  "POST /api/v1/admin/pm/buildings/:buildingId/attachment/end": `${DOOR_MONEY} row 4: takes every Unit out of the charge run)`,
  "POST /api/v1/admin/pm/buildings/:buildingId/attachment/start": `${DOOR_MONEY} row 5: moves billed days)`,
  "POST /api/v1/admin/associations/buildings/:buildingId/attachment": `${DOOR_MONEY} row 8: writes the Participation Quota schedule levies are apportioned by)`,
  "POST /api/v1/admin/associations/buildings/:buildingId/attachment/end": `${DOOR_MONEY} row 12: closes the quota schedule)`,
  "POST /api/v1/admin/sales/buildings/:buildingId/attachment": `${DOOR_MONEY} row 14, TERM: writes costMinor, askingPriceMinor and currency)`,
  "PATCH /api/v1/admin/sales/buildings/:buildingId/attachment": `${DOOR_MONEY} row 15, TERM: amends costMinor and askingPriceMinor)`,
  // #110: the other writes on the two shared routers (Association.Routes.ts, Sales.Routes.ts).
  "POST /api/v1/admin/associations": `${NOT_A_DOOR} (Association.Routes.ts: create an Association)`,
  "POST /api/v1/admin/associations/quota-preview": `${NOT_A_DOOR} (Association.Routes.ts: the quota tool's preview)`,
  "PATCH /api/v1/admin/associations/:associationId": `${NOT_A_DOOR} (Association.Routes.ts: amend an Association)`,
  "POST /api/v1/admin/associations/:associationId/membership": `${NOT_A_DOOR} (Association.Routes.ts: the membership and quota schedule, money)`,
  "POST /api/v1/admin/sales/listings": `${NOT_A_DOOR} (Sales.Routes.ts: a Listing, with its price)`,
  "PATCH /api/v1/admin/sales/listings/:listingId": `${NOT_A_DOOR} (Sales.Routes.ts: amend a Listing)`,
  "POST /api/v1/admin/sales/listings/:listingId/state": `${NOT_A_DOOR} (Sales.Routes.ts: a Listing's state)`,
  // #194 (P2-15): the two title holds decide whether a sale may close: doubtful, so money (plan 03 section 2, "Sales,
  // outside the doors"). Phase 3.
  "POST /api/v1/admin/sales/title/deals/:dealId/double-sale":
    "money, Phase 3 (plan 03 section 2): a Deal's closing check, which raises the hold that decides whether the sale may close (Title.Routes.ts)",
  "POST /api/v1/admin/sales/title/holds/:holdId/resolve":
    "money, Phase 3 (plan 03 section 2): clears or upholds the hold that decides whether a sale may close (Title.Routes.ts)",
};

/** The module's mount prefixes, for the neighbour net (a write under one of these, off the module's routers). */
export const MODULE_MOUNT_SEGMENTS = ["buildings", "branches", "units", "ownerships", "unit-types", "facilities", "persons", "pm", "associations", "sales", "maintenance-requests", "units-of-measure", "suppliers", "inventory", "pos", "financial", "tenants", "hrm", "owners", "settings"];

/** #153, #204: the module's prefixes on the global mount, for the same neighbour net. */
export const GLOBAL_MOUNT_SEGMENTS = ["selling", "plans", "promo-codes"];

/** A path under one of the module's mount prefixes, on any mount; the whole utility portal (#233), whose every write is a setting or a carved-out bill. */
export const MODULE_PREFIX_RE = new RegExp(
  `^((${MOUNTS.admin}|${MOUNTS.manager})/(${MODULE_MOUNT_SEGMENTS.join("|")})|${MOUNTS.global}/(${GLOBAL_MOUNT_SEGMENTS.join("|")})|${MOUNTS.utility})(/|$)`,
);

export function buildApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ extended: true, limit: "50mb" }));
  app.use(MOUNTS.admin, adminRoutes);
  app.use(MOUNTS.manager, managerRoutes);
  app.use(MOUNTS.global, globalRoutes);
  app.use(MOUNTS.utility, utilityRoutes);
  return app;
}

export type ModuleWrite = {
  key: string;
  method: string;
  path: string;
  mount: "admin" | "manager" | "global" | "utility";
  router: string;
  handler: string;
  middleware: string[];
};

const nameOf = (layer: unknown): string => {
  const l = layer as { name?: string; handle?: { name?: string } };
  const n = l.handle?.name || l.name || "";
  return n && n !== "<anonymous>" ? n : "<anonymous>";
};

export type Walk = {
  writes: ModuleWrite[];
  carvedOut: Array<{ key: string; reason: string }>;
  neighbours: string[];
  staleCarveOuts: string[];
};

export function walkModule(app: express.Express): Walk {
  const all: WalkedRegistration[] = walkRouteLayers(app as never);
  const routerName = new Map<unknown, string>(MODULE_ROUTERS.map(([n, r]) => [r, n]));
  const writes: ModuleWrite[] = [];
  const carvedOut: Walk["carvedOut"] = [];
  const neighbours: string[] = [];
  const mountRe = MODULE_PREFIX_RE;
  for (const r of all) {
    if (r.method === "GET" || r.method === "HEAD") continue;
    const key = `${r.method} ${r.path}`;
    const owner = r.routers[r.routers.length - 1];
    const router = routerName.get(owner);
    if (!router) {
      if (mountRe.test(r.path)) neighbours.push(key);
      continue;
    }
    if (CARVED_OUT[key]) {
      carvedOut.push({ key, reason: CARVED_OUT[key] });
      continue;
    }
    const mount = r.path.startsWith(`${MOUNTS.admin}/`) ? "admin" : r.path.startsWith(`${MOUNTS.manager}/`) ? "manager" : r.path.startsWith(`${MOUNTS.global}/`) ? "global" : r.path.startsWith(`${MOUNTS.utility}/`) ? "utility" : null;
    if (!mount) throw new Error(`a module router is mounted outside admin, manager, global and utility: ${key}`);
    const stack = (r.route.stack ?? []) as unknown[];
    writes.push({
      key,
      method: r.method,
      path: r.path,
      mount,
      router,
      handler: nameOf(stack[stack.length - 1]),
      middleware: stack.slice(0, -1).map(nameOf),
    });
  }
  const staleCarveOuts = Object.keys(CARVED_OUT).filter((k) => !carvedOut.some((c) => c.key === k));
  const byKey = (a: { key: string }, b: { key: string }) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  writes.sort(byKey);
  carvedOut.sort(byKey);
  neighbours.sort();
  return { writes, carvedOut, neighbours, staleCarveOuts };
}
