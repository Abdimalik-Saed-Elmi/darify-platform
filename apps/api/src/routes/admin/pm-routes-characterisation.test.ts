import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import path from "path";
import http from "http";
import net from "net";
import type { AddressInfo } from "net";
import type express from "express";
import { Prisma } from "@prisma/client";

/**
 * Brief 9 SW, characterisation outside the golden master (contract §4; CONTRACT-REVIEW 4.5, 24).
 * The golden master calls controllers directly, so it never runs middleware: a store read or a gate
 * added on PM's routes would pass 31/31 and could still refuse PM requests in production. This drives
 * EVERY admin route that is not assoc's, sales' or the new module-access API through the REAL Express
 * app (only `authenticate` is stubbed), for a Company with no Entitlement rows, and compares each
 * answer (status and body) with the answers recorded by this same file (at 9fad621; since the Brief 12 integration,
 * on the integrated line, see FIXTURE below).
 *
 * Self-contained on purpose: it imports nothing brief 9 added except the route walker, so the same
 * file runs on the base tree. To re-record: SW_CHAR_OUT=<file> npx vitest run <this file> on the base.
 *
 * Deterministic: a fixed clock (Date only), the in-memory client with sequential ids, no network (any
 * socket to a non-loopback host is refused), and a fresh, identically seeded database per request.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = Array.from({ length: 48 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/middlewares/auth", async (importActual) => {
  const actual = await importActual<typeof import("@/middlewares/auth")>();
  return {
    ...actual,
    authenticate: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
      const raw = req.header("x-test-user");
      if (raw) (req as unknown as { user: unknown }).user = JSON.parse(raw);
      next();
    },
  };
});
// whatsapp-web.js launches a headless Chrome child process (out of this guard's reach) that dials
// web.whatsapp.com: replace it with a client that never starts, so the route answers its own error.
vi.mock("whatsapp-web.js", () => {
  class Client {
    on() {
      return this;
    }
    async initialize() {
      throw new Error("no browser in characterisation");
    }
    async destroy() {}
    async logout() {}
  }
  class LocalAuth {}
  class MessageMedia {}
  return { Client, LocalAuth, MessageMedia, default: { Client, LocalAuth, MessageMedia } };
});
// The WhatsApp Web connect path also spawns a PowerShell to kill stale browsers (whatsapp-web.service.ts,
// its only importer of child_process). Nothing in its answer depends on that, and under a full-suite
// load the spawn alone outran this file's 20 s request timeout. No child process either.
vi.mock("child_process", async (importActual) => {
  const actual = await importActual<typeof import("child_process")>();
  const execSync = () => Buffer.alloc(0);
  return { ...actual, execSync, default: { ...actual, execSync } };
});
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined, http: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { fillPath, listRoutesUnder, type ListedRoute } from "@/test-support/express-routes";
import { FACILITY_BULK_CREATE_ROUTES, FACILITY_BY_ID_ROUTES, FACILITY_CREATE_ROUTES, FACILITY_LIST_ROUTES } from "@/business/core/facility/presentation/facility.routes";
import { BUILDING_BY_ID_ROUTES, BUILDING_CREATE_ROUTES, BUILDING_PICTURE_ROUTES, BUILDING_TOGGLE_STATUS_ROUTES } from "@/business/core/building/presentation/building.routes";
import { PERSON_BY_ID_ROUTE, PERSON_CREATE_ROUTE, PERSON_LIST_ROUTE } from "@/business/core/person/presentation/person.routes";
import { UNIT_TYPE_BULK_ROUTES, UNIT_TYPE_BY_ID_ROUTES, UNIT_TYPE_ROUTES } from "@/business/core/unit-type/presentation/unit-type.routes";
import { PM_BUILDING_ATTACHMENTS_ROUTE, PM_BUILDING_OWNER_ROUTE } from "@/business/pm/building-door/presentation/pm-building-door.routes";
import {
  MAINTENANCE_BUILDING_BY_ID_ROUTES,
  MAINTENANCE_BUILDING_ROUTES,
  MAINTENANCE_COMPANY_BY_ID_ROUTES,
  MAINTENANCE_COMPANY_ROUTES,
  MAINTENANCE_COSTS_ROUTES,
} from "@/business/pm/maintenance/presentation/maintenance.routes";
import {
  TENANT_BY_ID_ROUTES,
  TENANT_CREATE_USER_ROUTES,
  TENANT_DOCUMENTS_ROUTES,
  TENANT_IMPORT_ROUTES,
  TENANTS_ROUTES,
} from "@/business/pm/tenants/presentation/tenants.routes";
import { DESIGNATION_BY_ID_ROUTE, DESIGNATIONS_ROUTE, STAFF_BY_ID_ROUTE, STAFF_ROUTE } from "@/business/hr/people/presentation/people.routes";
import * as SETTINGS from "@/platform/company-settings/presentation/company-settings.routes";
import {
  INVENTORY_CATEGORIES_ROUTES,
  INVENTORY_CATEGORY_BY_ID_ROUTES,
  SUPPLIER_BY_ID_ROUTES,
  SUPPLIERS_ROUTES,
  UNIT_OF_MEASURE_BY_ID_ROUTES,
  UNITS_OF_MEASURE_ROUTES,
} from "@/business/stock/reference-lists/presentation/reference-lists.routes";
import { PRODUCT_CATEGORIES_ROUTES, PRODUCT_CATEGORY_BY_ID_ROUTES } from "@/business/shop/product-category/presentation/product-category.routes";
import {
  BUILDING_UNIT_BY_ID_ROUTES,
  BUILDING_UNITS_BULK_ROUTES,
  BUILDING_UNITS_ROUTES,
  COMPANY_UNIT_BY_ID_ROUTES,
  COMPANY_UNITS_ROUTES,
  UNIT_GALLERY_UPLOAD_ROUTES,
  UNIT_IMAGE_UPLOAD_ROUTES,
  UNITS_BULK_ASSIGN_TYPE_ROUTES,
} from "@/business/core/unit/presentation/unit.routes";
import { OWNERSHIP_BY_ID_ROUTES, UNIT_OWNERSHIPS_ROUTES } from "@/business/core/ownership-writes/presentation/ownership-writes.routes";
import { movedAdminRoutes } from "@/gateway/moved-routes";
import {
  OWNER_BULK_OWNERSHIPS_ROUTES,
  UNIT_ASSIGNMENT_ROUTES,
  UNIT_FEE_SETTINGS_ROUTES,
  UNIT_OWNER_BOOTSTRAP_ROUTES,
} from "@/business/pm/unit-owner-writes/presentation/unit-owner-writes.routes";

/**
 * Brief 12 integration: re-recorded by this file (SW_CHAR_OUT) on the integrated line, with the seed at the
 * line's invariants (one RentalProfile and one open Mandate per Unit; the books' module ports registered).
 * Against pm-routes-at-9fad621.json (kept beside it): 428 of 430 routes byte-identical; GET /unit-assignments
 * and GET /units/:unitId/assignment gained the key `monthlyRent: null`, Phase 0 step 9's explicit rent field
 * (attachRentalFields), which real Prisma answered as null at 9fad621 too; only the in-memory row lacked it.
 * Brief 15 A: GET /dashboard (maintenanceTrend) and GET /sms/analytics (timeline) re-recorded. They had
 * been recorded in a UTC+3 process, so their day buckets were local midnights (21:00Z) labelled a day
 * early; with the process zone pinned to UTC (src/utils/process-zone.ts) they are what production gives.
 */
/*
 * DEEP EQUALITY, WHATEVER THE KEY ORDER (17 November 2026).
 *
 * This file compared `JSON.stringify(now[k]) !== JSON.stringify(recorded[k])`, which is sensitive to
 * the ORDER of a row's keys. Giving FakePrisma.seed a value for `unit.floorNumber` moved that key from
 * late in the object (where the test's own `doc` put it) to early (where the fill puts it), and three
 * routes reported "was ... now ..." with byte-different, semantically identical bodies.
 *
 * That is worse than a nuisance: a diff that means nothing teaches whoever reads it to re-record, and
 * a re-record is how a characterisation stops being a characterisation. I nearly re-recorded on it, and
 * what stopped me was a leaf-by-leaf walk reporting no semantic difference while a byte compare
 * reported one - then checking the walker against four known differences before believing it.
 *
 * Its sibling, company-core-lists.characterisation.test.ts, had this from the start: "JSON with sorted
 * keys: a snapshot match is deep equality, whatever the key order."
 */
const sortKeys = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sortKeys)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v as Record<string, unknown>).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]))
      : v;
/** The comparable form of one recorded answer: key order cannot make two equal bodies differ. */
const canon = (v: unknown) => JSON.stringify(sortKeys(v));

/*
 * THIS FIXTURE DEPENDS ON SERVER ENVIRONMENT VARIABLES, and nothing said so until it cost an hour.
 *
 * Seven recorded answers move if the process has a developer `.env` loaded:
 *
 *   /settings/sms and /settings/waafipay report `cryptoConfigured: true` instead of false;
 *   their PUTs answer 400 with a real validation error instead of 503 "SMS_CREDENTIALS_KEY is not
 *   set on the server"; and the WaafiPay webhook hint carries whatever PORT is set rather than 3000.
 *
 * Found 17 November 2026 after running the app locally: the `.env` written to start the API was still
 * in the worktree, and the suite read it. `.env` is gitignored, so it could never be COMMITTED - but
 * the gate runs in this worktree, and it would have failed with two characterisation mismatches that
 * look exactly like behaviour drift.
 *
 * So: if these two cases fail on settings routes, check for a `.env` before you check the code.
 */
const FIXTURE = path.join(__dirname, "__fixtures__", "pm-routes-at-b12-integration.json");
/** #103, #104: admin routes served by NestJS since, named as this sweep names them (relative to /api/v1/admin). */
const relative = (p: string) => `/${p.replace(/^api\/v1\/admin\//, "")}`;
/* #104's rest: GET /facilities and GET, PUT, DELETE /facilities/:facilityId left too (facilities-rest-handover.test.ts). */
const HANDED_OVER_TO_NEST = [
  ...[FACILITY_CREATE_ROUTES.admin, FACILITY_BULK_CREATE_ROUTES.admin].map((p) => `POST ${relative(p)}`),
  `GET ${relative(FACILITY_LIST_ROUTES.admin)}`,
  `GET ${relative(FACILITY_BY_ID_ROUTES.admin)}`,
  `PUT ${relative(FACILITY_BY_ID_ROUTES.admin)}`,
  `DELETE ${relative(FACILITY_BY_ID_ROUTES.admin)}`,
  // #107: toggle-status left the canonical /buildings router and its legacy /branches alias together.
  ...[BUILDING_TOGGLE_STATUS_ROUTES.admin, BUILDING_TOGGLE_STATUS_ROUTES.branches].map((p) => `PATCH ${relative(p)}`),
  // #107 (B6): DELETE /buildings/:buildingId left the same two admin routers.
  ...[BUILDING_BY_ID_ROUTES.admin, BUILDING_BY_ID_ROUTES.branches].map((p) => `DELETE ${relative(p)}`),
  // #107 (B5): PUT /buildings/:buildingId left the same two admin routers.
  ...[BUILDING_BY_ID_ROUTES.admin, BUILDING_BY_ID_ROUTES.branches].map((p) => `PUT ${relative(p)}`),
  // #107 (B2/B3): the cover and gallery uploads left the same two admin routers.
  ...[BUILDING_PICTURE_ROUTES.cover.admin, BUILDING_PICTURE_ROUTES.cover.branches, BUILDING_PICTURE_ROUTES.gallery.admin, BUILDING_PICTURE_ROUTES.gallery.branches].map((p) => `POST ${relative(p)}`),
  /* #106: GET /persons, POST /persons and GET /persons/:personId left too (persons-handover.test.ts). */
  `GET ${relative(PERSON_LIST_ROUTE)}`,
  `POST ${relative(PERSON_CREATE_ROUTE)}`,
  `GET ${relative(PERSON_BY_ID_ROUTE)}`,
  /* #105: every unit-type route left too (unit-types-handover.test.ts). */
  `GET ${relative(UNIT_TYPE_ROUTES.admin)}`,
  `POST ${relative(UNIT_TYPE_ROUTES.admin)}`,
  `POST ${relative(UNIT_TYPE_BULK_ROUTES.admin)}`,
  `GET ${relative(UNIT_TYPE_BY_ID_ROUTES.admin)}`,
  `PUT ${relative(UNIT_TYPE_BY_ID_ROUTES.admin)}`,
  `DELETE ${relative(UNIT_TYPE_BY_ID_ROUTES.admin)}`,
  /* #108: every unit route of the admin mount left too - the building units, their /branches alias, and /units (units-handover.test.ts). */
  ...(["admin", "branches"] as const).flatMap((m) => [
    `GET ${relative(BUILDING_UNITS_ROUTES[m])}`,
    `POST ${relative(BUILDING_UNITS_BULK_ROUTES[m])}`,
    `POST ${relative(BUILDING_UNITS_ROUTES[m])}`,
    `GET ${relative(BUILDING_UNIT_BY_ID_ROUTES[m])}`,
    `PUT ${relative(BUILDING_UNIT_BY_ID_ROUTES[m])}`,
    `DELETE ${relative(BUILDING_UNIT_BY_ID_ROUTES[m])}`,
  ]),
  `GET ${relative(COMPANY_UNITS_ROUTES.admin)}`,
  `POST ${relative(UNITS_BULK_ASSIGN_TYPE_ROUTES.admin)}`,
  `POST ${relative(UNIT_IMAGE_UPLOAD_ROUTES.admin)}`,
  `POST ${relative(UNIT_GALLERY_UPLOAD_ROUTES.admin)}`,
  `GET ${relative(COMPANY_UNIT_BY_ID_ROUTES.admin)}`,
  /* #109: POST /buildings left too (building-post-handover.test.ts) - and its /branches twin is RETIRED, not handed
     over (the owner's ruling of 6 Dec): nothing serves it, so it leaves this router as well. */
  `POST ${relative(BUILDING_CREATE_ROUTES.admin)}`,
  "POST /branches",
  /* #110: pm's two no-money building-door routes left too (business-doors-handover.test.ts); its four money routes stay. */
  `GET ${relative(PM_BUILDING_ATTACHMENTS_ROUTE)}`,
  `POST ${relative(PM_BUILDING_OWNER_ROUTE)}`,
  /* #163: every maintenance-request route of the admin mount left too - /maintenance-requests with its costs read, a
     Building's requests and their /branches alias (maintenance-handover.test.ts). */
  `GET ${relative(MAINTENANCE_COMPANY_ROUTES.admin)}`,
  `POST ${relative(MAINTENANCE_COMPANY_ROUTES.admin)}`,
  `GET ${relative(MAINTENANCE_COSTS_ROUTES.admin)}`,
  ...(["GET", "PUT", "DELETE"] as const).map((v) => `${v} ${relative(MAINTENANCE_COMPANY_BY_ID_ROUTES.admin)}`),
  ...(["admin", "branches"] as const).flatMap((m) => [
    `GET ${relative(MAINTENANCE_BUILDING_ROUTES[m])}`,
    `POST ${relative(MAINTENANCE_BUILDING_ROUTES[m])}`,
    ...(["GET", "PUT", "DELETE"] as const).map((v) => `${v} ${relative(MAINTENANCE_BUILDING_BY_ID_ROUTES[m])}`),
  ]),
  /* #189: the reference lists left too - /units-of-measure and /suppliers (every route of them), and the category routes
     of /inventory and /pos/products (reference-lists-handover.test.ts). Their neighbours /inventory/items and
     /pos/products stay. */
  ...(["GET", "POST"] as const).map((v) => `${v} ${relative(UNITS_OF_MEASURE_ROUTES.admin)}`),
  `PATCH ${relative(UNIT_OF_MEASURE_BY_ID_ROUTES.admin)}`,
  ...(["GET", "POST"] as const).map((v) => `${v} ${relative(SUPPLIERS_ROUTES.admin)}`),
  `PATCH ${relative(SUPPLIER_BY_ID_ROUTES.admin)}`,
  ...(["GET", "POST"] as const).map((v) => `${v} ${relative(INVENTORY_CATEGORIES_ROUTES.admin)}`),
  ...(["GET", "PUT", "DELETE"] as const).map((v) => `${v} ${relative(INVENTORY_CATEGORY_BY_ID_ROUTES.admin)}`),
  ...(["GET", "POST"] as const).map((v) => `${v} ${relative(PRODUCT_CATEGORIES_ROUTES.admin)}`),
  ...(["PUT", "DELETE"] as const).map((v) => `${v} ${relative(PRODUCT_CATEGORY_BY_ID_ROUTES.admin)}`),
  /* #205: the Cash & Bank core left too - every route of /financial/accounts, /financial/payment-methods and
     /financial/bank-deposits (src/business/books/cash-and-bank). Judged pin against head by the write comparator's M01
     scenarios, whose read-backs are these GETs, and by the golden master (stage 04, step C1). The rest of /financial
     stays. */
  "GET /financial/accounts",
  "POST /financial/accounts",
  "GET /financial/accounts/:accountId",
  "PUT /financial/accounts/:accountId",
  "DELETE /financial/accounts/:accountId",
  "POST /financial/accounts/:accountId/opening-balance",
  "GET /financial/payment-methods",
  "POST /financial/payment-methods",
  "PUT /financial/payment-methods/:methodId",
  "DELETE /financial/payment-methods/:methodId",
  "GET /financial/bank-deposits",
  "POST /financial/bank-deposits",
  "DELETE /financial/bank-deposits/:depositId",
  /* #222: pm's invoice reads, send-reminder, cancel and DELETE left too (src/business/pm/invoices). Judged pin against head
     by the write comparator's M02 scenarios and by the golden master (stage 01, the M9 probe). The other four invoice
     writes stay. */
  "GET /financial/invoices/kpis",
  "GET /financial/invoices",
  "GET /financial/invoices/bulk-generate/preview",
  "GET /financial/invoices/:invoiceId",
  "DELETE /financial/invoices/:invoiceId",
  "GET /financial/invoices/:invoiceId/reminder-context",
  "POST /financial/invoices/:invoiceId/send-reminder",
  "POST /financial/invoices/:invoiceId/cancel",
  /* #203: pm's tenants left too - every route of /tenants and /tenants/:tenantId/documents (tenants-handover.test.ts).
     Their neighbour /tenants/:tenantId/leases stays (money). */
  ...(["GET", "POST"] as const).map((v) => `${v} ${relative(TENANTS_ROUTES.admin)}`),
  `POST ${relative(TENANT_IMPORT_ROUTES.admin)}`,
  `POST ${relative(TENANT_CREATE_USER_ROUTES.admin)}`,
  ...(["GET", "PUT", "DELETE"] as const).map((v) => `${v} ${relative(TENANT_BY_ID_ROUTES.admin)}`),
  ...(["GET", "POST"] as const).map((v) => `${v} ${relative(TENANT_DOCUMENTS_ROUTES.admin)}`),
  /* #214: HRM's designations and staff left too - every route of /hrm/designations and /hrm/staff (hr-people-handover.test.ts).
     Their neighbours (allowances, deductions, salary structures, advances, payrolls, payslips) stay (money). */
  ...(["GET", "POST"] as const).map((v) => `${v} ${relative(DESIGNATIONS_ROUTE)}`),
  ...(["GET", "PUT", "DELETE"] as const).map((v) => `${v} ${relative(DESIGNATION_BY_ID_ROUTE)}`),
  ...(["GET", "POST"] as const).map((v) => `${v} ${relative(STAFF_ROUTE)}`),
  ...(["GET", "PUT", "DELETE"] as const).map((v) => `${v} ${relative(STAFF_BY_ID_ROUTE)}`),
  /* #207 (P3 M05): the seven ownership writes of the admin mount left too - POST /units/:unitId/ownerships, PUT and DELETE
     /ownerships/:ownershipId, PUT /units/:unitId/assignment and /fee-settings, the owner bootstrap and the bulk assignment
     (the write comparator; ownership-writes.postgres.test.ts in src/business/core/ownership-writes drives the gateway with pm suspended:
     403 MODULE_DISABLED on the assignment and the fee settings, the two that carry the pm gate). The handover is not pm's (NOT_PM). */
  `POST ${relative(UNIT_OWNERSHIPS_ROUTES.admin)}`,
  `PUT ${relative(OWNERSHIP_BY_ID_ROUTES.admin)}`,
  `DELETE ${relative(OWNERSHIP_BY_ID_ROUTES.admin)}`,
  `PUT ${relative(UNIT_ASSIGNMENT_ROUTES.admin)}`,
  `PUT ${relative(UNIT_FEE_SETTINGS_ROUTES.admin)}`,
  `POST ${relative(UNIT_OWNER_BOOTSTRAP_ROUTES.admin)}`,
  `POST ${relative(OWNER_BULK_OWNERSHIPS_ROUTES.admin)}`,
  /* #221: the e-mail, e-mail template, SMS and WhatsApp settings left too (company-settings-a-handover.test.ts). The
     other /settings routers stay. */
  ...(["GET", "PUT"] as const).map((v) => `${v} ${relative(SETTINGS.EMAIL_SETTINGS_ROUTE)}`),
  `POST ${relative(SETTINGS.EMAIL_SETTINGS_TEST_ROUTE)}`,
  ...(["GET", "POST"] as const).map((v) => `${v} ${relative(SETTINGS.EMAIL_TEMPLATES_ROUTE)}`),
  `POST ${relative(SETTINGS.EMAIL_TEMPLATE_PREVIEW_ROUTE)}`,
  ...(["GET", "PUT", "DELETE"] as const).map((v) => `${v} ${relative(SETTINGS.EMAIL_TEMPLATE_BY_ID_ROUTE)}`),
  `POST ${relative(SETTINGS.EMAIL_TEMPLATE_ACTIVATE_ROUTE)}`,
  `POST ${relative(SETTINGS.EMAIL_TEMPLATE_RESTORE_ROUTE)}`,
  ...(["GET", "PUT"] as const).map((v) => `${v} ${relative(SETTINGS.SMS_SETTINGS_ROUTE)}`),
  `POST ${relative(SETTINGS.SMS_SETTINGS_TEST_ROUTE)}`,
  `POST ${relative(SETTINGS.SMS_SETTINGS_SEND_TEST_ROUTE)}`,
  ...(["GET", "PUT"] as const).map((v) => `${v} ${relative(SETTINGS.WHATSAPP_SETTINGS_ROUTE)}`),
  `POST ${relative(SETTINGS.WHATSAPP_CONNECT_ROUTE)}`,
  `POST ${relative(SETTINGS.WHATSAPP_DISCONNECT_ROUTE)}`,
  `POST ${relative(SETTINGS.WHATSAPP_SEND_TEST_ROUTE)}`,
  /* #233: the alert, document, job-demo and logo settings left too (company-settings-b-handover.test.ts). */
  ...(["GET", "PUT"] as const).map((v) => `${v} ${relative(SETTINGS.ALERT_SETTINGS_ROUTE)}`),
  ...(["GET", "PUT"] as const).map((v) => `${v} ${relative(SETTINGS.DOCUMENT_SETTINGS_ROUTE)}`),
  `GET ${relative(SETTINGS.DOCUMENT_CONTEXT_ROUTE)}`,
  ...(["GET", "POST"] as const).map((v) => `${v} ${relative(SETTINGS.JOB_DEMO_ROUTE)}`),
  `POST ${relative(SETTINGS.COMPANY_LOGO_ROUTE)}`,
];
const C = "665f0000000000000000c001";
const ADMIN = { id: "665f0000000000000000a001", email: "a@x.test", name: "Ayan", role: "ADMIN", companyId: C };
const IDS = {
  buildingId: "665f0000000000000000b001",
  branchId: "665f0000000000000000b001",
  unitId: "665f0000000000000000d001",
  tenantId: "665f0000000000000000e001",
  leaseId: "665f0000000000000000f001",
  ownerId: "665f0000000000000000a0b1",
  invoiceId: "665f00000000000000001001",
  accountId: "665f00000000000000002001",
};
/** Brief 8's and brief 9's switched routes, and the new layer-2 API: not PM, and changed on purpose. */
// Brief 15 A: the Company time zone list (R10-R10(a)) is a new platform read, not PM.
// The owner's ruling B (14 November 2026): the alarm list and its seen-mark are books' — they read
// the PostingFailure store and write AlarmSeen — and they touch no PM route, so the recorded 448
// answers stay pinned exactly as they are rather than being re-recorded around two new entries.
const NOT_PM = [/^\/associations(\/|$)/, /^\/assoc\//, /^\/sales(\/|$)/, /^\/units\/:unitId\/handover$/, /^\/module-access(\/|$)/, /^\/settings\/company-profile\/timezones$/, /^\/buildings\/:buildingId\/businesses$/, /^\/buildings\/:buildingId\/location$/, /^\/alarms(\/|$)/];

function seed(db: FakePrisma, withEntitlements: boolean) {
  db.seed("company", { id: C, name: "Demo", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  db.seed("user", { ...ADMIN, isDeleted: false, isActive: true });
  db.seed("user", { id: IDS.ownerId, companyId: C, role: "PROPERTY_OWNER", name: "Owner One", email: "o@x.test", isDeleted: false, isActive: true });
  db.seed("building", { id: IDS.buildingId, companyId: C, name: "Waberi Heights", isDeleted: false, isActive: true });
  db.seed("unit", { id: IDS.unitId, companyId: C, buildingId: IDS.buildingId, unitNumber: "101", floorNumber: 1, status: "OCCUPIED", rentAmount: 500, isDeleted: false });
  db.seed("tenant", { id: IDS.tenantId, companyId: C, displayName: "Hodan Ali", isActive: true, isDeleted: false });
  db.seed("lease", { id: IDS.leaseId, companyId: C, unitId: IDS.unitId, startDate: new Date("2025-01-01T00:00:00Z"), endDate: new Date("2025-12-31T00:00:00Z"), rentAmount: 500, status: "ACTIVE", occupantType: "TENANT", isDeleted: false });
  db.seed("leaseTenant", { companyId: C, leaseId: IDS.leaseId, tenantId: IDS.tenantId, isDeleted: false });
  db.seed("ownership", { companyId: C, unitId: IDS.unitId, ownerId: IDS.ownerId, startDate: new Date("2024-01-01T00:00:00Z"), isActive: true, isDeleted: false });
  db.seed("invoice", { id: IDS.invoiceId, companyId: C, unitId: IDS.unitId, tenantId: IDS.tenantId, leaseId: IDS.leaseId, invoiceNumber: "INV-25-000001", totalAmount: 500, rentAmount: 500, paidAmount: 0, balance: 500, status: "PENDING", isDeleted: false, invoiceDate: new Date("2025-03-01T00:00:00Z"), dueDate: new Date("2025-03-05T00:00:00Z") });
  db.seed("account", { id: IDS.accountId, companyId: C, name: "Cash", type: "CASH", balance: 0, openingBalance: 0, isActive: true, isDeleted: false });
  db.seed("auditLog", { companyId: C, action: "CREATE", entityType: "UNIT", entityId: IDS.unitId, description: "Unit created", isDeleted: false, timestamp: new Date("2025-01-01T00:00:00Z") });
  // Brief 12 integration: the line's invariants that did not exist at 9fad621, seeded with the counters
  // given back afterwards (as the Entitlement rows below), so every row a route creates keeps its id and time.
  {
    const counters = db as unknown as { seq: number; clock: number };
    const saved = { seq: counters.seq, clock: counters.clock };
    // Phase 0 step 9 (ADR-005): every Unit has exactly one RentalProfile; a Unit without one is refused, never defaulted.
    db.seed("rentalProfile", { companyId: C, unitId: IDS.unitId, status: "OCCUPIED" });
    // Phase 0 step 8 (ADR-025): every live Unit has one open Management Mandate; the fee-settings PUT would otherwise open one.
    db.seed("managementMandate", { companyId: C, unitId: IDS.unitId, representativeOwnerUserId: IDS.ownerId, startDate: new Date("2024-01-01T00:00:00Z"), endDate: null, isActive: true, origin: "RECORDED", feesAreAssumed: false, periodApportionment: "WHOLE_PERIOD", isDeleted: false });
    Object.assign(counters, saved);
  }
  if (withEntitlements) {
    // The in-memory client numbers ids and ticks its clock in sequence; these two rows give both back
    // afterwards, so every row a route creates gets the same id and time as in the recording.
    const counters = db as unknown as { seq: number; clock: number };
    const saved = { seq: counters.seq, clock: counters.clock };
    // Brief 9 only: rows in the store must not change any PM answer either.
    db.seed("entitlement", { companyId: C, capability: "assoc", status: "suspended", source: "manual_override", startsOn: new Date("2025-01-01T00:00:00Z"), endsOn: null, trialEndsOn: null });
    db.seed("entitlement", { companyId: C, capability: "sales", status: "active", source: "manual_override", startsOn: new Date("2025-01-01T00:00:00Z"), endsOn: null, trialEndsOn: null });
    Object.assign(counters, saved);
  }
}

let base = "";
let server: http.Server;
let routes: ListedRoute[] = [];
const realConnect = net.Socket.prototype.connect;
const refusedHosts = new Set<string>();

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2025-03-18T09:00:00.000Z") });
  // No network beyond this test's own loopback server.
  // Fail closed: only an explicit loopback host (or a local pipe) connects. Node's own callers (tls,
  // http) pass the normalised form `[options, cb]`, so both shapes are read.
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
    const opts = (typeof first === "object" && first ? first : {}) as { host?: string; path?: string };
    const host = opts.host ?? (typeof args[1] === "string" ? (args[1] as string) : undefined);
    const loopback = !!opts.path || (!!host && ["127.0.0.1", "localhost", "::1"].includes(host));
    if (!loopback) {
      refusedHosts.add(String(host ?? "unknown"));
      process.nextTick(() => this.destroy(new Error(`network refused in characterisation: ${host ?? "unknown"}`)));
      return this;
    }
    return (realConnect as (...a: unknown[]) => net.Socket).apply(this, args);
  } as typeof net.Socket.prototype.connect;
  // As src/index.ts does (P2-1 slice 1): the books' module ports, which the health check reads through.
  (await import("@/routes/books-module-ports")).registerBooksModulePorts();
  // ADR-060: the Express admin router is gone, so the gateway's last step is walked: a route that comes back under this mount, on
  // whatever router, is swept again - and is not in `recorded` less the routes handed over, which fails below.
  const { createGatewayInput } = await import("@/routes/gateway-input");
  const { lastStep: app } = createGatewayInput();
  routes = listRoutesUnder(app, "/api/v1/admin").filter((r) => !NOT_PM.some((re) => re.test(r.path)));
  await new Promise<void>((resolve) => (server = app.listen(0, "127.0.0.1", resolve)));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/admin`;
}, 180_000);
afterAll(() => {
  if (refusedHosts.size) console.info(`[pm characterisation] refused connections to: ${[...refusedHosts].sort().join(", ")}`);
  server?.close();
  net.Socket.prototype.connect = realConnect;
  vi.useRealTimers();
});

/*
 * A ROUTE THAT NOW DEMANDS A FIELD GETS IT HERE, SO ITS RECORDED ANSWER STAYS THE RECORDED ANSWER.
 *
 * The sweep posts `{}` to every write route, which is the point: it proves the answer to the same
 * call has not drifted. When the owner rules that a call must carry something - 16 November 2026,
 * 01:00 and 01:50, on cancelling an invoice: "Both require a reason... it is a money path and I am
 * not guessing on your behalf" - the honest move is to send it, NOT to re-record the route's answer
 * as the new refusal. Re-recording would quietly throw away the pin on the successful cancel's whole
 * body, which is the only place that shape is frozen. The refusal itself is pinned by its own five
 * cases in src/business/pm/invoices/invoice-cancel-reason.test.ts.
 */
const BODY_FOR: Record<string, string> = {
  "POST /financial/invoices/:invoiceId/cancel": JSON.stringify({ reason: "Characterisation sweep" }),
};

function call(method: string, p: string, key = ""): Promise<{ status: number; body: unknown }> {
  const payload = method === "GET" || method === "DELETE" ? undefined : (BODY_FOR[key] ?? "{}");
  return new Promise((resolve) => {
    const req = http.request(`${base}${p}`, { method, headers: { "content-type": "application/json", "x-test-user": JSON.stringify(ADMIN), ...(payload ? { "content-length": Buffer.byteLength(payload) } : {}) } }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => {
        let body: unknown = text;
        try {
          body = text ? JSON.parse(text) : null;
        } catch {
          /* keep the text */
        }
        resolve({ status: res.statusCode ?? 0, body });
      });
    });
    req.setTimeout(20_000, () => {
      req.destroy();
      resolve({ status: -1, body: "timeout" });
    });
    req.on("error", (e) => resolve({ status: -2, body: String(e.message) }));
    if (payload) req.write(payload);
    req.end();
  });
}

async function sweep(withEntitlements: boolean): Promise<Record<string, { status: number; body: unknown }>> {
  const out: Record<string, { status: number; body: unknown }> = {};
  for (const r of routes) {
    h.db = new FakePrisma({ schema: true });
    seed(h.db, withEntitlements);
    const key = `${r.method} ${r.path}`;
    out[key] = await call(r.method, fillPath(r.path, IDS), key);
  }
  return out;
}

/*
 * RE-RECORDED 16 NOVEMBER 2026, 20:30, FOR THE PROPERTY MANAGEMENT WRITE GATE - and reviewed one
 * answer at a time, because the owner refused to let it be reviewed as a single diff:
 *
 *   "Reviewing 126 changed answers as one diff instead of one by one is exactly where an
 *    accidentally gated core route hides - and a core route gated by mistake is the association-only
 *    company losing a screen it paid for. Seven hours to read them one at a time is the cheapest
 *    insurance in this plan."
 *
 * 448 routes swept. 49 answers changed. Every one of the 49:
 *   - is a WRITE (no GET, HEAD or OPTIONS answer moved by a single byte);
 *   - now answers 403 MODULE_DISABLED at layer 1, and nothing else;
 *   - sits under a mount the area register calls Property Management's.
 * No route was added or removed, so nothing became unreachable.
 *
 * THREE OF THE 49 WERE SUCCEEDING (200) for a Company with no Entitlement rows at all, which is the
 * only place the gate changes an outcome rather than swapping one error for another:
 *   DELETE /leases/:leaseId, PATCH /leases/:leaseId/unarchive, PUT /units/:unitId/fee-settings.
 *
 * AND ONE FINDING THE REVIEW TURNED UP THAT IS NOT ABOUT THE GATE: `POST /tenants` answered 500 here
 * before tonight, and now answers 403 - so the gate HIDES a pre-existing 500 rather than fixing it.
 * That is recorded in TO-OWNER as its own fault, because a gate that conceals a crash is how a crash
 * stops being noticed.
 *
 * SIX of the 49 are maintenance writes reached through `/branches/...` and `/buildings/...`, which is
 * where two of his rulings pointed opposite ways. He settled it at 23:25: "your call was right, keep
 * them gated. My 'all 16' was written against your prefix census, and that census was wrong."
 *
 * RE-RECORDED AGAIN AT 23:25 FOR /financial, route by route, on the line he gave: "anything the books
 * need to exist is core; anything that bills a tenant is Property Management."
 *
 * 26 further answers changed, which is exactly the 26 Property Management writes that router has of
 * its 35. Reviewed one at a time, as before: every one a write, every one now 403 MODULE_DISABLED at
 * layer 1, and **not one of the nine core writes moved** - `/financial/accounts`,
 * `/financial/payment-methods` and `/financial/bank-deposits` answer exactly as they did, which is
 * the half of the cut that matters. An association-only company can still bank its own cash.
 *
 * Two of the 26 are worth naming:
 *   POST /financial/invoices/:invoiceId/cancel answered 200 - it was SUCCEEDING for a company with no
 *     entitlement rows at all;
 *   POST /financial/invoices/auto-generate answered 500, so the gate now HIDES a second pre-existing
 *     crash (the first was POST /tenants). Both are in TO-OWNER as their own fault.
 */
/*
 * RE-RECORDED A THIRD TIME, 17 NOVEMBER 2026, 05:45 - AND THIS ONE IS NOT A BEHAVIOUR CHANGE AT ALL.
 *
 * `FakePrisma.seed` now fills the required fields it may honestly invent, on his ruling of 05:30 about
 * the 799 failing tests: a Company gets a phone, an e-mail, a city, a country, a timezone and a
 * currency, because the schema declares all six required with no default and real Mongo refuses a
 * company without them.
 *
 * SIXTEEN LEAVES MOVED AND EVERY ONE IS THAT, checked leaf by leaf against the old fixture before this
 * was installed: eight are the company's own four details on /settings/company-profile, and eight are
 * the PDF settings falling back to the company's phone and e-mail. No status code, amount, count or
 * list moved. undefined and null became the detail a real company has.
 *
 * AND IT SAYS SOMETHING WORTH KEEPING: `pdfContactPhone` and the whole effective contact block were
 * null in every recorded answer, which is a letterhead with no way to reach the company on it. That
 * was not a bug in the PDF settings - they were faithfully reporting a company that could not exist.
 * It is his point about the fake exactly: "a fake that accepts rows the schema forbids means every
 * test on top of it is testing a world that cannot exist."
 */
const hasStore = Prisma.dmmf.datamodel.models.some((m) => m.name === "Entitlement");

describe("PM's admin routes answer exactly as on the base commit, for a Company with no Entitlement rows", () => {
  it("every PM route: same status and same body as recorded at 9fad621", async () => {
    const now = await sweep(false);
    if (process.env.SW_CHAR_OUT) {
      fs.mkdirSync(path.dirname(process.env.SW_CHAR_OUT), { recursive: true });
      fs.writeFileSync(process.env.SW_CHAR_OUT, `${JSON.stringify(now, null, 1)}\n`);
      /*
       * A RECORDING RUN IS NEVER GREEN (row 25 of the gate audit, closed 17 November 2026).
       *
       * This branch used to `return`, so the test PASSED having compared nothing - and the case
       * below is skipped whenever SW_CHAR_OUT is set, so the WHOLE SUITE went green over no
       * comparison at all. One environment variable left set in a shell, and a landing was gated by
       * a characterisation that had characterised and checked nothing.
       *
       * Recording is not verifying, so it fails on purpose and says what it did. I re-recorded
       * twice tonight and read the written file both times; nothing in that workflow needed a green
       * run, which is the point - the green was worth nothing to a person and everything to a gate.
       */
      throw new Error(
        `RECORDED, NOT VERIFIED: ${Object.keys(now).length} route answers were written to ` +
          `${process.env.SW_CHAR_OUT}. This run compared nothing, so it is a FAILURE by design - ` +
          `unset SW_CHAR_OUT and run again to verify against the fixture.`,
      );
    }
    const recorded = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as typeof now;
    // #103: a route the legacy app HANDED OVER to NestJS is no longer on this router - it is judged by its
    // own recording (src/gateway/post-facilities-handover.test.ts). It leaves this sweep BY NAME, and the
    // routes missing from the sweep must be exactly the handed-over ones, so nothing else can vanish here.
    const missing = Object.keys(recorded).filter((k) => !(k in now)).sort();
    // ADR-060: and the routes the six lanes have moved since, where the fixture holds them (src/gateway/moved-routes).
    const handedOver = [...HANDED_OVER_TO_NEST, ...movedAdminRoutes().filter((r) => r in recorded)];
    expect(missing, "routes gone from the legacy admin router").toEqual([...handedOver].sort());
    for (const k of handedOver) delete recorded[k];
    const statuses: Record<string, number> = {};
    for (const v of Object.values(now)) statuses[v.status] = (statuses[v.status] ?? 0) + 1;
    console.info(`[pm characterisation] ${Object.keys(now).length} PM routes; statuses ${JSON.stringify(statuses)}`);
    expect(Object.keys(now).sort()).toEqual(Object.keys(recorded).sort());
    const differ = Object.keys(now).filter((k) => canon(now[k]) !== canon(recorded[k]));
    expect(differ, differ.map((k) => `${k}\n  was ${JSON.stringify(recorded[k]).slice(0, 300)}\n  now ${JSON.stringify(now[k]).slice(0, 300)}`).join("\n")).toEqual([]);
  }, 600_000);

  it.skipIf(!hasStore || !!process.env.SW_CHAR_OUT)("...and the same again with Entitlement rows for assoc (suspended) and sales (active) in the store", async () => {
    const now = await sweep(true);
    const recorded = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as typeof now;
    const differ = Object.keys(now).filter((k) => canon(now[k]) !== canon(recorded[k]));
    expect(differ, differ.map((k) => `${k}\n  was ${JSON.stringify(recorded[k]).slice(0, 300)}\n  now ${JSON.stringify(now[k]).slice(0, 300)}`).join("\n")).toEqual([]);
  }, 600_000);
});
