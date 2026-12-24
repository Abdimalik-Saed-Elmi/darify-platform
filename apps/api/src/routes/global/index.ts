import { Router } from "express";

import { authenticate, authorize } from "../../middlewares/auth";
import { UserRole } from "@prisma/client";

const globalRoutes = Router();

// Apply authentication middleware to all routes
globalRoutes.use(authenticate);

// Apply authorization - only GLOBAL_ADMIN can access these routes
globalRoutes.use(authorize(UserRole.GLOBAL_ADMIN));

// ADR-060: /company, every route of it, is served by NestJS (src/platform/companies), behind this same chain.

// ADR-060: /user, every route of it, is served by NestJS (src/platform/platform-users), behind this same chain.

// Every route of this mount is served by NestJS. The guards above stay, so that an address nobody serves is refused as before.
// ADR-060: /dashboard and /reports are served by NestJS (src/routes/nest/binders/reports.ts).
// ADR-060: /settings, every route of it, is served by NestJS (src/platform/platform-settings, and
// src/platform/billing/platform-waafipay-settings for the platform's WaafiPay), behind this same chain twice, as it was.
// ADR-060: /audit-logs (src/platform/audit-log) and /alarms (src/business/books/alarms) are served by NestJS, every route of
// them, behind this same chain.
// ADR-060: /notifications is served by NestJS (src/platform/messaging), every route of it, behind this same chain and its own.
// #204: /plans and /promo-codes - the plan catalogue and the promo codes - are served by NestJS
// (src/platform/billing/catalogue), behind this same chain.
// Item 3 (the owner, PLATFORM.md section 2): what we gave one company on top of its plan. #153: /selling - the
// company overrides and the bill - is served by NestJS (src/platform/billing/overrides), behind this same chain.
// ADR-060: /companies and /payments - what the platform bills a Company, and what Companies have paid it - are served by
// NestJS (src/platform/billing/company-billing), behind this same chain.
// ADR-060: /entitlements - platform staff hold the Module switches (ADR-027, ADR-043) - is served by NestJS (src/platform/entitlements).

export default globalRoutes;
