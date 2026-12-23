import { AREAS, type Area } from "./areas";

/**
 * Which area a source file belongs to, for the code half of the architecture
 * test (ADR-020: core code may not load module records or import module code).
 *
 * Today's code is organised by HTTP role (controller/routes/services), not by
 * area, so only files whose area is defensible from their name and purpose are
 * mapped. Unmapped files are unchecked and counted in the report. The first
 * matching rule wins, so specific files come before their directories.
 *
 * Any future file in an area's own folder is mapped automatically (first rules): `src/platform/**` for platform,
 * `src/platform/billing/**` for billing, `src/business/<area>/**` for every other area (ADR-060).
 */
export interface CodeAreaRule {
  glob: string;
  area: Area;
}

/** An area's own folder (ADR-060). The kernel has none here: its folder is src/kernel, below. */
export const areaFolder = (area: Exclude<Area, "kernel">): string =>
  area === "platform" ? "src/platform" : area === "billing" ? "src/platform/billing" : `src/business/${area}`;

const r = (area: Area, ...globs: string[]): CodeAreaRule[] => globs.map((glob) => ({ glob, area }));

export const CODE_AREA_MAP: readonly CodeAreaRule[] = [
  // One folder per area. Billing comes first: its folder is inside platform's, and the first matching rule wins.
  ...(["billing", ...AREAS.filter((a) => a !== "billing" && a !== "kernel")] as Exclude<Area, "kernel">[]).map((area) => ({
    glob: `${areaFolder(area)}/**`,
    area,
  })),
  // The kernel's own folder, once the build moves the machinery (KERNEL-SPLIT-design.md §2.3).
  { glob: "src/kernel/**", area: "kernel" },

  // ---- the kernel: machinery with no business meaning, read by every area (KERNEL-SPLIT-design.md §2).
  // Mapped where the files stand today; the build moves them under src/kernel/** (design §2.3).
  ...r("kernel",
    "src/lib/prisma.ts",
    "src/lib/prisma-client-options.ts",
    // Ticket 55: the ADR-018 shim's part 2, the sibling of FROZEN_RESPONSE_OMIT that prisma.ts
    // imports. Pure client-option machinery with no business meaning, so kernel (kernel may not read platform).
    "src/lib/translation-added-omit.ts",
    // The one place SUKAAN_DB is read (money review of m2-isset-translation): kernel, beside
    // prisma.ts, because prisma.ts and mongo-filters.ts both import it and kernel may not read
    // platform. Declared here rather than allowlisted - an undeclared kernel file is a map gap,
    // not a tolerated violation.
    "src/lib/db-provider.ts",
    // Ticket 53: the PostgreSQL-only field translation prisma.ts applies to its own client - kernel
    // for the same reason as db-provider.ts (prisma.ts imports them, and kernel may not read platform).
    "src/lib/postgres-translated-fields.ts",
    "src/lib/postgres-translated-fields-extension.ts",
    // Ticket 64 (the owner's option C): MongoDB's case-insensitive match as a pure function. The
    // kernel's own translation seam above imports it to fold the needle of an insensitive search
    // onto a PostgreSQL-generated folded companion column, and kernel may not read platform - where
    // the src/lib/** catch-all would otherwise put it. It is kernel by the same test as
    // db-provider.ts and translation-added-omit.ts: machinery with NO business meaning (it models
    // one engine's regex semantics), no model, and no import of its own. Declared here rather than
    // allowlisted, because an undeclared kernel file is a map gap and not a tolerated violation.
    "src/lib/case-fold.ts",
    // P2-03: the NestJS gateway shell (create-gateway.ts, gateway.module.ts). Kernel by the same test as
    // prisma.ts: HTTP machinery with no business meaning - it puts Nest in front of the legacy app and
    // imports no area. Mapped, not a composition root, so the kernel rule keeps checking it: the day a
    // file under src/gateway/ imports an area's module, the area check fails here, and that wiring has to
    // be declared as a composition root deliberately (architecture.test.ts COMPOSITION_ROOT_CEILING).
    "src/gateway/**",
    // #104: the legacy global error handler, extracted verbatim from legacy-express-app.ts so the gateway's
    // read harness answers a NestJS route's error with it too. Kernel by the same test: an Express error
    // handler with no business meaning, importing only the logger.
    "src/legacy-global-error-handler.ts",
    "src/lib/logger.ts",
    "src/utils/logger.ts",
    "src/utils/errors.ts",
    "src/utils/errorHandler.ts",
    "src/utils/company-context.ts",
    "src/lib/audit-logger.ts",
    "src/lib/audit-log-writer.ts",
    "src/lib/audit-redaction.ts", // what the two audit writers hide; imports nothing
    "src/lib/digitalocean-spaces.ts",
    "src/lib/file-validation.ts",
    "src/lib/sanitize.ts",
    "src/lib/config.ts",
    "src/lib/env-validation.ts",
    "src/lib/connect-database.ts", // the server's first connection; the logger and db-provider only
    "src/lib/password-rules.ts", // imports zod only
    "src/lib/sign-in-lock.ts", // the lock after wrong passwords; db-provider only
    "src/lib/login-email.ts", // a login address refused by the unique index; imports nothing
    "src/utils/money.ts",
    "src/utils/exact-sum.ts", // Ticket 92: correctly rounded float summation; pure, no model, no import - kernel as money.ts
    "src/utils/mongo-filters.ts",
    "src/utils/record-id.ts", // M2 m2-tenancy-people: the id shape per provider, reads db-provider.ts as mongo-filters.ts does
    "src/utils/business-timezone.ts",
    "src/utils/process-zone.ts", // Brief 15 A: the UTC pin
    // generic helpers with no model and no import (they were unmapped, so unchecked)
    "src/lib/utils.ts",
    "src/utils/date-buckets.ts",
    "src/utils/softDelete.ts",
    "src/utils/validators.ts",
    "src/utils/generateUniqueId.ts",
    "src/utils/pdf-attachment.ts",
    "src/utils/cache-bust-url.ts",
    "src/utils/uploaded-image-url.ts", // brief 17: fallback:// photograph to a data URL, no import
    "src/lib/process-fault.ts", // brief 19: the process-wide catch; imports the logger and the audit writer only
    "src/lib/request-fault.ts", // phase 4: the fault caught at the edge of a request; the logger, the audit writer and process-fault only
  ),
  // Dead code that Brief 8 section A deletes; mapped only so no file under src/lib or src/utils is unchecked.
  ...r("platform", "src/utils/pdfGenerator.ts"),

  // ----- brief 8 section I -----
  // Contract A2: each new file outside the areas' own folders has its own line. The handover's HTTP layer is core
  // (it imports no Module); the Modules' ports are wired in src/routes/admin/unit/UnitHandover.Routes.ts.
  ...r("core", "src/controller/admin/unit/UnitHandoverController.ts", "src/validation/admin/unit/UnitHandoverValidation.ts"),
  // ----- end brief 8 section I -----
  // ----- brief 8 section H -----
  ...r("sales",
    "src/controller/admin/sales/TitleController.ts",
    "src/controller/admin/sales/TitleController.test.ts",
    "src/validation/admin/sales/TitleValidation.ts",
  ),
  ...r("platform", "src/middlewares/module-switch.ts", "src/middlewares/module-switch.test.ts"),
  // ----- brief 9 SW -----
  // Contract §1: each new file outside the areas' own folders and src/services/books/** has its own line. The
  // store, the four layers and the hidden-trace filters are src/platform/** (the first rules);
  // the books check is src/services/books/book-access.ts (the books folder rule); the two route files
  // are under the composition root (CODE_UNCHECKED_GLOBS). The route walker is test support (platform
  // machinery, like the switch), outside load-repo's checked set.
  ...r("platform", "src/test-support/express-routes.ts"),
  // ----- end brief 9 SW -----
  // ----- brief 9 AC -----
  // The ACL-change plan (pure) beside the Spaces storage it plans for; imports no area.
  ...r("platform", "src/lib/private-acl-plan.ts"),
  // ----- end brief 9 AC -----

  // ----- brief 17 P2-1 slice 7 (R9-27 (a), the owner's ruling of 13 November) -----
  // Two files in the otherwise unmapped src/services/report/** are books and stock code in
  // substance, so each has its own line (contract paragraph 1). The rest of the folder stays on
  // the shrink-only unmapped list until P1-T1 maps reports whole.
  ...r("books", "src/services/report/accounting-reports.service.ts"),
  ...r("stock", "src/services/report/stock-valuation.service.ts"),
  // ----- end brief 17 P2-1 slice 7 -----

  // ----- the named reservation link (the owner, 18 November 2026, 15:25 section 1) -----
  // Its service and delivery are src/business/pm/reservation/** (the first rules); its staff controller is
  // under src/controller/admin/lease/** (pm); its public route is in src/routes/authRoutes.ts, a composition root that already existed. The
  // public page's controller is the one file outside those, so it has its own line.
  ...r("pm", "src/controller/public/ReservationLinkPageController.ts"),
  // ----- end the named reservation link -----

  // ---- specific files inside mixed folders (before their folder rules)
  // #163: src/controller/admin/building/BuildingMaintenanceController.ts is deleted (pm's maintenance requests are src/business/pm/maintenance).
  // ----- brief 8 section C ----- the assoc admin controllers (A2)
  ...r("assoc", "src/controller/admin/assoc/**"),
  // ----- end brief 8 section C -----
  ...r("books",
    "src/services/financial/cash-and-bank-*",
    // #205: AccountController, BankDepositController and PaymentMethodController are deleted (src/business/books/cash-and-bank).
    "src/controller/admin/setting/WaafiIntegrarion.ts",
    "src/controller/public/WaafiPayWebhookController.ts",
    "src/services/waafipay.service.ts",
    "src/services/waafipay-webhook.service.ts",
  ),
  ...r("billing",
    "src/controller/public/PlatformWaafiPayWebhookController.ts",
    "src/controller/global/settings/PlatformWaafiPaySettingsController.ts",
    "src/services/membership.service.ts",
    "src/services/platform-payment.service.ts",
    "src/services/promo-code.service.ts",
    "src/services/subscription-plan.service.ts",
    // Item 3 (the owner, PLATFORM.md section 2): overrides on one company, and the one
    // calculation of what that company pays. Platform billing, never the company's books.
    "src/services/company-override.service.ts",
    // Item 4 (the owner, PLATFORM.md section 6): the platform dashboard, which reads the same
    // billing arithmetic over every company at once.
    "src/services/platform-dashboard.service.ts",
    "src/controller/global/dashboard/PlatformDashboardController.ts",
    "src/services/jobs/membership-expiry.job.ts",
    "src/utils/plan-limit*.ts",
  ),
  ...r("pm",
    "src/services/utility/utility-charge*",
    "src/services/lease.service.ts",
    "src/services/rent-schedule.service.ts",
    "src/services/unit-occupancy.service.ts",
    "src/services/ownership-occupancy.service.ts",
    "src/services/owner-charge.service.ts",
    "src/services/rent-payment-unit.service.ts",
    "src/services/rent-invoice-unit.service.ts",
    "src/services/rent-schedule-unit.service.ts", // the owner's ruling C
    "src/services/owner-ledger*.ts",
    "src/services/service-charge-rate*.ts",
    "src/services/maintenance-cost.ts",
    "src/services/jobs/lease-*.job.ts",
    "src/services/jobs/rent-*.job.ts",
    "src/services/jobs/auto-invoice.job.ts",
    "src/services/jobs/maintenance-idle.job.ts",
    "src/services/jobs/owner-invoice-overdue.job.ts",
    "src/utils/occupancy.ts",
    "src/utils/lease-period.ts",
    "src/utils/lease-rent.ts",
    "src/utils/tenant-*.ts",
    "src/utils/staff-assignment.ts",
    "src/utils/manager-scope.ts",
    "src/utils/property-owner-scope.ts",
  ),
  ...r("core",
    "src/services/ownership-creation.service.ts",
    "src/utils/unit-access.ts",
    "src/utils/unit-numbering.ts",
    "src/utils/unit-order.ts",
    "src/utils/unit-place.ts",
    "src/utils/building-access.ts",
  ),
  ...r("platform",
    "src/services/jobs/scheduled-demo-message.job.ts",
    "src/controller/public/HormuudWebhookController.ts",
    "src/services/otpService.ts",
    "src/services/otp-delivery.service.ts",
    "src/services/company-currency.ts",
    "src/utils/company-*.ts",
    // ----- brief 8 section C ----- lifts: pure, module-neutral (contract §2 R1, §5 A2)
    "src/utils/apportion.ts",
    "src/utils/calendar-period.ts",
    "src/utils/due-date.ts",
    // ----- end brief 8 section C -----
    // ----- brief 8 section E -----
    "src/utils/statement-lines.ts",
    // ----- brief 8 section D -----
    "src/utils/payment-application.ts",
    // ----- end brief 8 section D -----
    "src/utils/pdf-settings.ts",
    "src/utils/platform-integration-settings.ts",
    "src/utils/sms-*.ts",
    "src/utils/integration-credentials-crypto.ts",
    // ----- brief 8 integration -----
    "src/types/authTypes.ts", // auth request types (platform); a C controller imports it
    // ----- end brief 8 integration -----
  ),
  ...r("utility", "src/utils/utility-integration-settings.ts", "src/middlewares/utility-parent-company.ts"),
  // ----- brief 8 section G -----
  // The sales Deal controller (its service lives in src/business/sales). src/routes/admin/sales/** is
  // under the composition root (CODE_UNCHECKED_GLOBS). Matches no existing glob.
  ...r("sales", "src/controller/admin/sales/**"),
  // A byte-identical copy of section F's module switch (bb120a0), with F's own map line.
  ...r("platform", "src/middlewares/module-switch.ts"),
  // ----- end brief 8 section G -----

  // ----- brief 8 section F -----
  // Everything else F adds is under src/business/{core,pm,sales}/** (the first rules) or is the
  // composition root src/routes/admin/sales/** (unchecked by design, CODE_UNCHECKED_GLOBS).
  ...r("platform", "src/middlewares/module-switch.ts"),
  // ----- end brief 8 section F -----

  // ---- folders
  ...r("core",
    "src/controller/admin/building/**",
    "src/controller/admin/unit/**",
    "src/controller/admin/unit-type/**",
    "src/controller/admin/facility/**",
    "src/validation/admin/building/**",
    "src/validation/admin/unit/**",
    "src/validation/admin/unit-type/**",
    // #106: the request schemas of /admin/persons (moved out of the Express controller, now deleted).
    "src/validation/admin/person/**",
  ),
  ...r("pm",
    "src/services/financial/**",
    "src/services/owner-invoice/**",
    "src/services/reminders/**",
    "src/controller/admin/financial/**",
    "src/controller/admin/lease/**",
    // #203: src/controller/admin/tenant/** is gone (pm's tenants are src/business/pm/tenants).
    "src/controller/admin/rent/**",
    "src/controller/admin/owner/**",
    "src/controller/admin/maintenance/**",
    "src/controller/admin/expense/**",
    "src/controller/tenant/**",
    "src/controller/property-owner/**",
    "src/controller/manager/**",
    "src/validation/admin/lease/**",
    "src/validation/admin/tenant/**",
    "src/validation/admin/rent/**",
    "src/validation/admin/owner/**",
  ),
  // ----- brief 8 section B: Association Management's HTTP layer (its domain code is src/business/assoc/**) -----
  ...r("assoc", "src/controller/admin/association/**", "src/validation/admin/association/**"),
  // ----- end brief 8 section B -----
  ...r("books", "src/services/books/**", "src/controller/admin/accounting/**", "src/validation/waafipay/**",
    "src/services/jobs/job-alarm.ts", // phase 4: a scheduled job's alarm; it writes the books' PostingFailure for a company-scoped run
  ),
  // ----- the owner's ruling B (14 November 2026): the alarm screens -----
  // books, and not platform, because the Company's alarm store is PostingFailure, which is books.
  // The platform's list reads AuditLog PROCESS_FAULT rows, and every area may read the kernel.
  ...r("books", "src/services/alarms/**", "src/controller/admin/alarm/**", "src/controller/global/alarm/**"),
  // ----- end ruling B -----
  ...r("billing", "src/controller/global/billing/**", "src/controller/global/subscription/**", "src/controller/global/system-fee/**", "src/validation/global/subscription/**"),
  ...r("utility",
    "src/services/utility/**",
    "src/controller/utility/**",
    "src/controller/admin/utility/**",
    "src/validation/utility/**",
    "src/validation/admin/utility/**",
  ),
  ...r("shop", "src/services/shop/**", "src/controller/admin/pos/**"),
  ...r("stock", "src/services/stock/**", "src/services/supplier/**", "src/controller/admin/inventory/**", "src/controller/admin/supplier/**"),
  // #189: SupplierController.ts left src/controller/admin/supplier/ (the Suppliers list is src/business/stock/reference-lists);
  // SupplierAccountController.ts stays there.
  // #214: DesignationController.ts and EmployeeController.ts left src/controller/admin/hrm/ (HRM people are src/business/hr/people);
  // the money controllers (allowances, deductions, salary structures, advances, payroll) stay there.
  ...r("hr", "src/services/hrm/**", "src/controller/admin/hrm/**", "src/validation/admin/hrm/**"),
  ...r("platform",
    "src/lib/**",
    "src/middlewares/**",
    "src/realtime/**",
    "src/constants/**",
    "src/controller/auth/**",
    "src/controller/settings/**",
    "src/controller/global/company/**",
    "src/controller/global/user/**",
    "src/controller/global/audit/**",
    "src/controller/global/settings/**",
    // #221: the e-mail, e-mail template, SMS and WhatsApp controllers left this folder (src/platform/company-settings).
    // #233: the alert, document and job-demo controllers too.
    "src/controller/admin/setting/**",
    "src/controller/admin/user/**",
    "src/controller/admin/audit/**",
    "src/controller/admin/sms/**",
    "src/controller/admin/message/**",
    "src/controller/admin/chat/**",
    "src/controller/admin/communication/**",
    "src/validation/admin/setting/**",
    "src/validation/admin/sms/**",
    "src/validation/admin/message/**",
    "src/validation/admin/chat/**",
    "src/services/messaging/**",
    "src/services/sms/**",
    "src/services/communication/**",
    "src/services/integration/**",
  ),
];

/**
 * Composition roots: files whose job is to wire every area together (route
 * tables, the app entry point). They are deliberately unchecked, because
 * importing across areas is what they are for. Matched before CODE_AREA_MAP.
 */
export const CODE_UNCHECKED_GLOBS: readonly string[] = [
  "src/index.ts",
  // ----- P2-03 ----- the legacy Express app's factory: the statements src/index.ts held, moved unchanged
  // so a test or harness can build the app without listening. It mounts every area's routes, which is
  // what a composition root is for, so it is one - and stays under R1: no checked file may import it.
  // (The NestJS gateway itself is NOT a root: it imports no area, so it is mapped, to kernel, above.)
  "src/legacy-express-app.ts",
  // ----- end P2-03 -----
  "src/routes/**",
  // ----- brief 9 GU ----- the seed, purge and backfill scripts: run by hand, they touch every area by
  // purpose (decided before counting, GU-report.md). Unchecked as before, but now under the root
  // rules: no checked file may import one (composition-root.ts R1).
  "src/prisma/**",
  // ----- end brief 9 GU -----
];

/** Minimal glob: `**` spans folders, `*` stays within one path segment. */
export function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++;
      if (glob[i + 1] === "/") i++;
    } else if (c === "*") re += "[^/]*";
    else re += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

export function makeAreaResolver(rules: readonly CodeAreaRule[], unchecked: readonly string[] = CODE_UNCHECKED_GLOBS): (path: string) => Area | undefined {
  const compiled = rules.map((rule) => ({ re: globToRegExp(rule.glob), area: rule.area }));
  const skip = unchecked.map(globToRegExp);
  return (path) => (skip.some((re) => re.test(path)) ? undefined : compiled.find((c) => c.re.test(path))?.area);
}

export function isCompositionRoot(path: string, unchecked: readonly string[] = CODE_UNCHECKED_GLOBS): boolean {
  return unchecked.some((g) => globToRegExp(g).test(path));
}

/**
 * The machinery folders (kernel split, KERNEL-SPLIT-design.md §2.4): every file in them must
 * resolve to an area. A file that resolves to none is silently unchecked by the code check,
 * which is the hole contract amendment A2 names. Composition roots are not in these folders.
 */
export const MACHINERY_FOLDERS: readonly string[] = ["src/lib/**", "src/utils/**", "src/kernel/**"];

export function unmappedMachineryFiles(paths: readonly string[], resolve: (path: string) => Area | undefined): string[] {
  const inFolders = MACHINERY_FOLDERS.map(globToRegExp);
  return paths
    .filter((p) => inFolders.some((re) => re.test(p)) && !resolve(p))
    .map((p) => `${p} is in a machinery folder but maps to no area, so the code check skips it. Map it in code-area-map.ts (kernel if it has no business meaning).`);
}
