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
 * Any future `src/areas/<area>/**` file is mapped automatically (first rules).
 */
export interface CodeAreaRule {
  glob: string;
  area: Area;
}

const r = (area: Area, ...globs: string[]): CodeAreaRule[] => globs.map((glob) => ({ glob, area }));

export const CODE_AREA_MAP: readonly CodeAreaRule[] = [
  // Future layout: one folder per area.
  ...AREAS.map((area) => ({ glob: `src/areas/${area}/**`, area })),
  // The kernel's own folder, once the build moves the machinery (KERNEL-SPLIT-design.md §2.3).
  { glob: "src/kernel/**", area: "kernel" },

  // ---- the kernel: machinery with no business meaning, read by every area (KERNEL-SPLIT-design.md §2).
  // Mapped where the files stand today; the build moves them under src/kernel/** (design §2.3).
  ...r("kernel",
    "src/lib/prisma.ts",
    "src/lib/prisma-client-options.ts",
    "src/lib/logger.ts",
    "src/utils/logger.ts",
    "src/utils/errors.ts",
    "src/utils/errorHandler.ts",
    "src/utils/company-context.ts",
    "src/lib/audit-logger.ts",
    "src/lib/audit-log-writer.ts",
    "src/lib/digitalocean-spaces.ts",
    "src/lib/file-validation.ts",
    "src/lib/sanitize.ts",
    "src/lib/config.ts",
    "src/lib/env-validation.ts",
    "src/utils/money.ts",
    "src/utils/mongo-filters.ts",
    "src/utils/business-timezone.ts",
    // generic helpers with no model and no import (they were unmapped, so unchecked)
    "src/lib/utils.ts",
    "src/utils/date-buckets.ts",
    "src/utils/softDelete.ts",
    "src/utils/validators.ts",
    "src/utils/generateUniqueId.ts",
    "src/utils/pdf-attachment.ts",
    "src/utils/cache-bust-url.ts",
  ),
  // Dead code that Brief 8 section A deletes; mapped only so no file under src/lib or src/utils is unchecked.
  ...r("platform", "src/utils/pdfGenerator.ts"),

  // ---- specific files inside mixed folders (before their folder rules)
  ...r("pm", "src/controller/admin/building/BuildingMaintenanceController.ts"),
  ...r("books",
    "src/services/financial/cash-and-bank-*",
    "src/controller/admin/financial/AccountController.ts",
    "src/controller/admin/financial/BankDepositController.ts",
    "src/controller/admin/financial/PaymentMethodController.ts",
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
    "src/utils/unit-type-attrs.ts",
    "src/utils/building-access.ts",
  ),
  ...r("platform",
    "src/services/jobs/scheduled-demo-message.job.ts",
    "src/controller/public/HormuudWebhookController.ts",
    "src/services/emailService.ts",
    "src/services/otpService.ts",
    "src/services/otp-delivery.service.ts",
    "src/services/company-currency.ts",
    "src/utils/company-*.ts",
    "src/utils/pdf-settings.ts",
    "src/utils/platform-integration-settings.ts",
    "src/utils/sms-*.ts",
    "src/utils/integration-credentials-crypto.ts",
  ),
  ...r("utility", "src/utils/utility-integration-settings.ts", "src/middlewares/utility-parent-company.ts"),

  // ---- folders
  ...r("core",
    "src/controller/admin/building/**",
    "src/controller/admin/unit/**",
    "src/controller/admin/unit-type/**",
    "src/controller/admin/facility/**",
    "src/validation/admin/building/**",
    "src/validation/admin/unit/**",
    "src/validation/admin/unit-type/**",
  ),
  ...r("pm",
    "src/services/financial/**",
    "src/services/owner-invoice/**",
    "src/services/reminders/**",
    "src/controller/admin/financial/**",
    "src/controller/admin/lease/**",
    "src/controller/admin/tenant/**",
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
  ...r("books", "src/services/books/**", "src/controller/admin/accounting/**", "src/validation/waafipay/**"),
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
  "src/routes/**",
  // ----- brief 9 GU ----- the seed, purge and backfill scripts (as on spike/b9-gu-guards)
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
