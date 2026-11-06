# Phase 1 tasks (scheduled, with acceptance criteria)

Each task here is scheduled work for Phase 1. It is not a reminder.

---

## P1-T1. Check the surfaces teams forget: routes, reports, exports and jobs (ADR-041 (k))

**Why:** the specification calls reports, exports and jobs "the surfaces teams forget" (Plan:1101). Phase 0 leaves them unchecked, which is defensible only because Phase 0 changes no behaviour. Phase 1 changes access (service-layer role checks, Entitlements), so these surfaces must be checked by then.
**Owner:** abdimalik (accountable). Built by backend, alongside the Phase 1 service-layer role checks. Reviewed by the independent reviewer.
**Scheduled:** in the same Phase 1 milestone as the service-layer role checks (ADR-015, ADR-031, ADR-034 S3), and before any Entitlement can switch a Module off for a client.
**Scope, counted 2026-11-06** (146 of 460 production files are unchecked; the full list is in `ARCHITECTURE-TEST-report.md` revision 2):

| Group | Files |
|---|---|
| `src/routes/**` and `src/index.ts` (composition roots) | 80 |
| `src/services/report/**` | 27 |
| Admin controllers: automation, three branch controllers, dashboard, two report controllers | 7 |
| Global controllers: dashboard, report, reports | 3 |
| `src/services/jobs/**`: registry, runner, scheduler, types | 4 |
| Utils, prisma, types, validation, ai | 25 |
| **Of which, exports producing Excel, CSV or PDF** | 8 (3 unmapped: `utils/pdfGenerator.ts`, `AdminCommunicationReportController.ts`, `global/reports/ReportsController.ts`) |

**Acceptance criteria:**
1. **Every production file is either mapped to an area or listed as a composition root**, with a one-line reason. The architecture test fails on an unmapped file. Today 66 are unmapped; the target is 0.
2. **Reports and exports have a declared convention.** A report may read across areas only through a named read port of each area it reads, never through another area's Prisma delegates. The code check enforces this for `services/report/**` and every export producer. Any remaining crossings go on the shrink-only allowlist, with a basis.
3. **Every route carries both an access check and an Entitlement check.** A test enumerates every mounted route (from the Express router stack) and fails if one lacks either of these:
   - the service-layer role check, or a declared public/platform exemption;
   - the layer-1 Entitlement check through the platform current-use function (ADR-043), or a declared exemption.
4. **Jobs are checked the same way.** Each registered job declares its scope (one Company, or platform-wide with a platform-staff trigger only, ADR-047 C5). A test fails if a Company-triggered job can touch another Company. That is the S1 class, made structural.
5. **Exports respect Current Use.** A test proves that a Company whose Module is `read_only` can still export, and one that is `suspended` or `archived` can't. The archived export path is the exception, if ADR-043's retention allows it.
6. **Mirror use in code is checked outside core.** The code check's mirror-use rule is extended to platform and books files (ADR-041 (i) covered only the schema). It uses type-aware matching instead of name matching, so it doesn't raise a flood of false alarms on Company's 72 mirrors.
7. Both architecture-test failure modes are re-proved with fresh edits after the change (ADR-041, the non-weakening rule).
