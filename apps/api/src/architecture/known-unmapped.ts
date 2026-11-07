/**
 * Brief 9 GU: a file that maps to no area FAILS the architecture test (contract §2 GU).
 *
 * Before this, an unmapped file was silently unchecked: a new file under, say, src/types/ could
 * re-export another area's code and nothing saw it (ARCH-REVIEW-J-F J-2). Now every checked source
 * file (load-repo.ts: production .ts under src/, outside src/architecture and src/test-support)
 * must either map to an area in code-area-map.ts, match a composition-root glob
 * (CODE_UNCHECKED_GLOBS), or be listed here.
 *
 * This list is the files that were unmapped on 9fad621. Mapping them all surfaced 37 new
 * allowlist entries, over GU's pre-registered erosion threshold of 20 (GU-report.md), so the
 * mapping is held and the files are listed instead. **The list may only shrink:** a file not on it
 * fails, and an entry whose file is now mapped, or gone, fails as stale.
 *
 * `basis`: the area the held mapping proposes, and how many entries mapping the file surfaces.
 */
export interface KnownUnmappedFile {
  file: string;
  basis: string;
}

export const KNOWN_UNMAPPED_FILES: readonly KnownUnmappedFile[] = [
  // ----- brief 9 GU -----
  { file: "src/config/uniqueness-cutoff.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/controller/admin/automation/AutomationController.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/controller/admin/branch/Branch.Controller.ts", basis: "held for a decision: the branch-folder mapping is on spike/b8-a-branch-map-held (Brief 8 A; ADR-041 amendment, R5-C-8)" },
  { file: "src/controller/admin/branch/BranchReport.Controller.ts", basis: "held for a decision: the branch-folder mapping is on spike/b8-a-branch-map-held (Brief 8 A; ADR-041 amendment, R5-C-8)" },
  { file: "src/controller/admin/branch/BranchUsers.Controller.ts", basis: "held for a decision: the branch-folder mapping is on spike/b8-a-branch-map-held (Brief 8 A; ADR-041 amendment, R5-C-8)" },
  { file: "src/controller/admin/dashboard/DashboardController.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/controller/admin/report/AdminCommunicationReportController.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/controller/admin/report/AdminReportController.ts", basis: "proposed pm; mapping it surfaces 1 entry (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/controller/global/dashboard/DashboardController.ts", basis: "proposed platform; mapping it surfaces 3 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/controller/global/report/GlobalReportController.ts", basis: "proposed platform; mapping it surfaces 1 entry (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/controller/global/reports/ReportsController.ts", basis: "proposed platform; mapping it surfaces 4 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/ai/Gemini.service.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/ai/QueryExecutor.service.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/jobs/registry.ts", basis: "proposed platform; mapping it surfaces 8 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/jobs/runner.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/jobs/scheduler.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/jobs/types.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/account-statement.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/accounting-reports.service.ts", basis: "proposed pm; mapping it surfaces 1 entry (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/billing-month-attribution.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/building-performance.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/collected-income.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/dashboard-financials.service.ts", basis: "proposed pm; mapping it surfaces 3 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/expense-analysis.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/expenses-report.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/lease-analytics.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/maintenance-costs.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/maintenance-summary.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/manager-financials.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/monthly-income.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/occupancy-vacancy.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/occupancy.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/outstanding.service.ts", basis: "proposed pm; mapping it surfaces 1 entry (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/overdue.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/platform-report.service.ts", basis: "proposed platform; mapping it surfaces 7 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/property-owner-financials.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/rent-collection-report.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/rent-collection.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/stock-valuation.service.ts", basis: "proposed stock; mapping it surfaces 2 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/tenant-history.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/tenant-statement.service.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/types.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/utility-profit-rules.ts", basis: "proposed utility; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/services/report/utility-profit.service.ts", basis: "proposed utility; mapping it surfaces 2 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/types/companySettings.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/types/scaa.types.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/utils/cache-bust-url.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/utils/date-buckets.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/utils/generateUniqueId.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/utils/pdf-attachment.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/utils/softDelete.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/utils/validators.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/validation/admin/financial/FinancialValidation.ts", basis: "proposed pm; mapping it surfaces 3 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/validation/admin/financial/OwnerInvoiceValidation.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/validation/admin/report/ReportValidation.ts", basis: "proposed pm; mapping it surfaces 1 entry (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/validation/complaints/ComplaintValidation.ts", basis: "proposed pm; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/validation/global/CommissionValidation.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/validation/global/CompanyValidation.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/validation/global/PlatformEmailTemplateValidation.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
  { file: "src/validation/global/ReportsValidation.ts", basis: "proposed platform; mapping it surfaces 0 entries (GU threshold tripped at 37 > 20, so held)" },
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
