# 53 — Port the three dead field reads: `parentCompanyId`, `User.utilityCompanyIds`, `assignedBuildingIds`

**What to build:** Shared application code that reads the translated schema's own shape on
PostgreSQL, so the routes these fields break stop answering 500 and start answering
**identically**. Three causes, all of the same class — the schema was translated (ADR-054,
ADR-055/ticket 18) and the call sites were not:

1. `parentCompanyId` → `companyId` on UtilityCompany, UtilityCustomer and UtilityBill reads
   (Prisma rejects the old name before any query runs — `UtilityCompanyController` and the
   bulk-bill context read).
2. `User.utilityCompanyIds` → the `user_utility_company` join table. `resolveUtilityContext`
   selects the old array before any scope check, so **every** utility-portal route fails for
   **every** principal; `listAssignableUtilityAdmins` fails the same way.
3. `User.assignedBuildingIds` → its join table (the same finding in m2-core-manager's lanes).

**Shape:** like the m2-isset-translation branch — provider-aware access through the existing
seams (`src/lib/db-provider.ts`, `src/utils/mongo-filters.ts` pattern), never a per-route fork.
**Preserve behaviour exactly**: where MongoDB answers 403, PostgreSQL answers the same 403;
the port changes *whether PostgreSQL can answer*, never *what the answer is*.

**Blocked by:** None — can start immediately.
**Blocks:** the re-run that completes ticket 47's 11 unreached routes · the earlier lanes'
utility routes (m2-core-manager-hygiene, m2-settings: `utility/my-companies`,
`occupied-units`, `units/:unitId/*`, `utility/settings*`) · **the utility module's entry into
Phase 2** (RUN.md §3: a module enters Phase 2 only when every read route counts in the
coverage gate's ANSWERING IDENTICALLY union).

## Acceptance criteria

- [ ] A sweep names **every** call site reading the three dead fields, produced by at least
      two named searches, with a plant proving the sweep finds an N+1th (a rule's reach is a
      measurement)
- [ ] Every named site reads provider-aware code; `tsc` clean; the harness **boots** (tsc does
      not cover postgres-boot)
- [ ] Lane 47 re-run end to end: all 15 routes status-agreeing with no 5xx, counted by
      `node scripts/coverage-across-refs.mjs` in the ANSWERING IDENTICALLY union
- [ ] The earlier lanes' utility routes re-run the same way (the m2-core-manager and
      m2-settings 403/500 rows go status-clean)
- [ ] **Money on the four cause-1 routes actually compared** this time — UtilityCompany
      `fixedAmount`, `ratePerUnit`, `buyingRate`, context `providers[]` rate and margin — and
      `assert-money-verdicts.mjs` passes for every model touched
- [ ] Known limitation carried, not hidden: the source holds 0 UTILITY_ADMIN users, so
      provider scoping is exercised via the ADMIN-with-role convention and remains unproven
      until real data exists; the report says so
- [ ] Reviewed in a fresh context (shared code near money reads; the comparator alone does not
      cover the refactor's blast radius)
