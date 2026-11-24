# ADR-054 — One database with a normalised `company_id`; database-per-Company is rejected

**Date:** 2026-11-24
**Status:** accepted
**Builds on:** ADR-051. **Bears on:** ADR-021 (no rename in Phase 0), ADR-022 (a Person belongs to one Company).

**Question.** The archive isolates its clients physically: a 44-line platform registry holds `Tenant { slug, name, dbUrl, status, plan }` and each client has its own PostgreSQL database, with **zero `companyId` columns** across 170 models. `STACK-MIGRATION.md` called this "the big one", recommended it, and placed it at P5. The migration brief dropped it and reassigned P5 to a Prisma `$extends` guard over `companyId` on one shared database. Which is it, and what does the guard key on?

**Answer.** **One shared database, with the scope column normalised so that the guard is mechanical.**

Database-per-Company is rejected. Measured against it: **7 of the 9 scheduled jobs iterate every company** (`prisma.company.findMany` in `auto-invoice`, `lease-expiry`, `lease-auto-expire`, `maintenance-idle`, `owner-invoice-overdue`, `rent-due-reminders`, `rent-overdue`), and **30 files under `src/controller/global/`** are the platform console reading across companies. Each becomes a fan-out over N databases, N migrations and N backups. The recorded benefit — last week's cross-company unit-number disclosure could not be written — is bought instead by the guard below.

**The guard as the brief specified it does not do its own job.** It refuses queries on "`companyId`-bearing models when the scope is absent", then names as its first target ten models that do not bear `companyId`. Measured, those are three different problems:

- **Scope under another name (3).** `UtilityCompany`, `UtilityCustomer` and `UtilityBill` carry **`parentCompanyId`**. They are scoped, and invisible to a guard keyed on the literal name.
- **Scope only through a parent (8).** The four `UtilityCompany*Settings` models reach it through `utilityCompanyId`, two hops away; `LeaseTenant` through `leaseId`; `PayrollLine` through `payrollId`; `SalaryStructureAllowance` and `SalaryStructureDeduction` through `salaryStructureId`. A `$extends` hook sees the model and the args, and `where: { salaryStructureId }` tells it nothing about a company.
- **Genuinely global (7), which the brief never names.** `PlatformEmailTemplate`, `PlatformIntegrationSettings`, `PromoCode`, `SubscriptionFeatureDefinition`, `SubscriptionPlan`, `SubscriptionPlanFeature`, and `SubscriptionPlanVersion` on the tip.

So P3 normalises instead of classifying. `parentCompanyId` is renamed `company_id` on the three; a denormalised `company_id` is added to the eight, with a real foreign key and a composite foreign key or trigger enforcing that it agrees with the parent. The guard is then one rule over one column, **and the architecture test derives its model list from the schema** — there is no hand-written list that must agree with the schema, which is the defect family fixed twice this month. The seven globals go on an exempt list, in a file a person can read, each with a written reason.

Beside the guard, the brief's §2.5 stands: a repository method in `infrastructure/` takes the scope as a required parameter, and one that can be called without a scope is a defect. The guard is the runtime backstop; the signature is the design.

**ADR-021 does not forbid this.** Its objections were that a rename *"is the only step that changes the live database itself"* and that *"nobody has confirmed that nothing outside the repo reads collections by name"* — and ADR-049 recorded both as trivially true on a fresh system. P3 rewrites all 146 models with no rows in them, which is the only free moment this will ever have.

**Considered options.**
- A governed scope map — a per-model declaration of the scope key as a shrink-only allowlist with a snapshot, as ADR-020/041 govern the other lists, with the architecture test refusing any unclassified model. Mechanically complete and much cheaper, and rejected only because the eight via-parent models could then be checked for no more than "a parent filter is present", which is weaker than a scope check.
- Repository methods alone, with no runtime guard. Rejected because enforcement would be a build-time test: a query written outside the repository fails the gate but not the request.
- Physical isolation at P3 rather than P5. Rejected with database-per-Company itself.

**What changed because of it.** The word is settled too: a **Tenant** is a party to a Lease (CONTEXT.md), never a client organisation. In this glossary the archive's `Tenant` is a **Company**, and P5 builds a **Company-scope guard**, not a "tenancy guard".
