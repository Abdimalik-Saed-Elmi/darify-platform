/**
 * Brief 9 GU: a file that maps to no area FAILS the architecture test (contract §2 GU).
 *
 * Before this, an unmapped file was silently unchecked: a new file under, say, src/types/ could
 * re-export another area's code and nothing saw it (ARCH-REVIEW-J-F J-2). Now every checked source
 * file (load-repo.ts: production .ts under src/, outside src/architecture and src/test-support)
 * must either map to an area in code-area-map.ts, match a composition-root glob
 * (CODE_UNCHECKED_GLOBS), or be listed here.
 *
 * This list is the files that were unmapped on 345758a (the kernel proof). It replaces the
 * machinery-folder-only assertion's blind spot (ARCH-REVIEW-J-F J-2: a hop through src/types).
 * The mapping itself is held on spike/b9-gu-guards's report (37 entries over GU's threshold). **The list may only shrink:** a file not on it
 * fails, and an entry whose file is now mapped, or gone, fails as stale.
 *
 * `basis`: why the file is listed rather than mapped.
 */
export interface KnownUnmappedFile {
  file: string;
  basis: string;
}

export const KNOWN_UNMAPPED_FILES: readonly KnownUnmappedFile[] = [
  // ----- brief 9 GU -----
  { file: "src/config/uniqueness-cutoff.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/controller/admin/automation/AutomationController.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/controller/admin/branch/Branch.Controller.ts", basis: "held for a decision: spike/b8-a-branch-map-held (Brief 8 A)" },
  { file: "src/controller/admin/branch/BranchReport.Controller.ts", basis: "held for a decision: spike/b8-a-branch-map-held (Brief 8 A)" },
  { file: "src/controller/admin/branch/BranchUsers.Controller.ts", basis: "held for a decision: spike/b8-a-branch-map-held (Brief 8 A)" },
  { file: "src/controller/admin/dashboard/DashboardController.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/controller/admin/report/AdminCommunicationReportController.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/controller/admin/report/AdminReportController.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/controller/global/dashboard/DashboardController.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/controller/global/report/GlobalReportController.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/controller/global/reports/ReportsController.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/ai/Gemini.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/ai/QueryExecutor.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/jobs/registry.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/jobs/runner.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/jobs/scheduler.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/jobs/types.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/account-statement.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/accounting-reports.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/billing-month-attribution.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/building-performance.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/collected-income.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/dashboard-financials.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/expense-analysis.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/expenses-report.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/lease-analytics.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/maintenance-costs.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/maintenance-summary.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/manager-financials.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/monthly-income.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/occupancy-vacancy.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/occupancy.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/outstanding.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/overdue.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/platform-report.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/property-owner-financials.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/rent-collection-report.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/rent-collection.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/stock-valuation.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/tenant-history.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/tenant-statement.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/types.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/utility-profit-rules.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/services/report/utility-profit.service.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/types/authTypes.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/types/companySettings.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/types/scaa.types.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/validation/admin/financial/FinancialValidation.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/validation/admin/financial/OwnerInvoiceValidation.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/validation/admin/report/ReportValidation.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/validation/complaints/ComplaintValidation.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/validation/global/CommissionValidation.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/validation/global/CompanyValidation.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/validation/global/PlatformEmailTemplateValidation.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  { file: "src/validation/global/ReportsValidation.ts", basis: "unmapped on 345758a; listed, not mapped (brief 9 GU J-2; the mapping is held, GU-report.md)" },
  // ----- end brief 9 GU -----
];

/** Failures for unmapped files not on the list, and for stale or duplicate list entries. */
export function unmappedFileFailures(
  paths: readonly string[],
  areaOfFile: (path: string) => string | undefined,
  isCompositionRoot: (path: string) => boolean,
  known: readonly KnownUnmappedFile[] = KNOWN_UNMAPPED_FILES,
): string[] {
  const out: string[] = [];
  const listed = new Set(known.map((k) => k.file));
  const present = new Set(paths);
  for (const p of paths) {
    if (isCompositionRoot(p) || areaOfFile(p) || listed.has(p)) continue;
    out.push(`${p} maps to no area, so the code check would skip it. Map it in code-area-map.ts (in your section's marked block, above GU's folder rules), or put it under a composition root if wiring is its job. The unmapped list (known-unmapped.ts) may only shrink.`);
  }
  for (const k of known) {
    if (!present.has(k.file)) out.push(`Listed unmapped file no longer exists: ${k.file}. Delete it from known-unmapped.ts (the list may only shrink).`);
    else if (isCompositionRoot(k.file) || areaOfFile(k.file)) out.push(`Listed unmapped file is now mapped: ${k.file}. Delete it from known-unmapped.ts (the list may only shrink).`);
  }
  if (listed.size !== known.length) out.push("known-unmapped.ts has duplicate entries.");
  for (const k of known) if (!k.basis.trim()) out.push(`known-unmapped.ts entry without a basis: ${k.file}`);
  return out;
}
