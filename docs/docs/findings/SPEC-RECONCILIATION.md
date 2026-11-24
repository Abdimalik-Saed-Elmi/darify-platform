# Spec reconciliation: ADR-001 to ADR-035 against `docs/spec/`

**Date:** 2026-11-06
**Method:**
- An independent reviewer read all five PDFs (as extracted text), every ADR, CONTEXT.md, the plan and the area register.
- I re-checked every spec quote cited below against the text, and every design claim against the file it names.

**Short names for the specs:** Plan = *Three-Line Platform Plan*; Review = *System Review and Growth Plan*; Acct = *Accounting Explained*; How = *How The System Works*; Q = *Management Questionnaire*. Line numbers refer to the `pdftotext -layout` extraction.

## Verdict

**Nothing blocks Phase 0.** There are **five conflicts that touch a Phase 0 step**, and they should be settled before those steps start. Four more conflicts concern later phases. Two are pure terminology.

Gate item 2 (ADR-009 against the plan PDF) **passes**. The spec backs a shared ledger area ("Selling a managed unit touches all three modules and the ledger", Plan:1158). The one real conflict is in ADR-001's reading of "enforced in the database" (see L1).

## Conflicts that touch a Phase 0 step

| # | Spec | Design | Step | Proposed resolution |
|---|---|---|---|---|
| **P1** | "Modules may read the shared core. They may never read each other." (Plan:1184). Records are scoped to "their assigned buildings, associations or projects" (Plan:1123). "Move this unit…" is a permission that "belongs to the core, not to either module" (Plan:1132) | StaffAssignment, and so the generalised Role Assignment (ADR-015), is placed in **pm** (`area-register.ts:75`). An association or sales service couldn't read its own Role Assignments, and the core transfer permission has nowhere to live | 2, 11 | Place Role Assignment in **platform** (or core) before step 11. StaffAssignment stays in pm until step 11 backfills it. **This is the only one of the seven judgement-call placements the spec contradicts** (decision D2). The other six stand |
| **P2** | Entitlement is checked in "the service layer inside each module" (Plan:1090) and "must give one answer" (Plan:1162) | The plan and feature models are in **billing** (`areas.ts:40`), and no module may read billing (`areas.ts:41-45`). Step 12 builds Entitlements on those models (PHASE-0-plan.md, step 12), so under the step-2 rules no module service could run the layer-1 check | 2, 12 | Put the **Entitlement store in platform**, which every area may read, and leave the plan catalogue in billing. Billing writes Entitlements, and modules read them. This also answers round-2 D2 (the plan-limit port) |
| **P3** | The Phase 0 entitlement store records "A source of plan, add-on, trial, manual override or grandfathered", "What each company can currently use — Different from what they are entitled to", and "An unchangeable log of every change — With who did it and which payment event caused it" (Plan:1041-1049) | An Entitlement is "a Company's dated right to use a Module" (CONTEXT.md), and step 12 gives it no source, no separate current-use state and no change log. The audit log can be soft-deleted (ADR-012), so it isn't unchangeable | 12 | Add a `source`, an append-only `EntitlementChange` log (actor, reason, optional payment reference) and a derived current-use state to step 12. That is cheap now and costly to retrofit |
| **P4** | "**Ownership share**: Each unit's slice of the whole: by floor area, by title-deed area, or by a share value fixed in the building plan. It decides what each owner pays and how much their vote weighs." (Plan:303-305) | CONTEXT.md: "**Ownership Share**: the fraction of a Unit one Owner holds" (CONTEXT.md:73-74). Step 6 adds it as a core `share` field | 6 | It is **one name for two things**. Keep our meaning, but rename either ours or the spec's before step 6 names the field. A suggestion: ours is *Owner's Share* (of a Unit); the spec's is *Unit Entitlement* or *Participation Quota* (of a building), arriving in Phase 2 with associations |
| **P5** | Phase 0: "Split the database into separate areas: core, rental, association, sales, billing" (Plan:1315) | `AREAS` has no **assoc** or **sales** (`areas.ts:8`), although ADR-004, 007, 009 and 012 refer to both. So the test can't express "assoc may not read pm" until they exist | 2 | Add `assoc` and `sales` to the register now, as empty areas with their rules (they read platform, core and books, and not each other). The rules then exist before the first model arrives |

## Conflicts for later phases (record now, decide later)

| # | Spec | Design | When |
|---|---|---|---|
| L1 | A ring-fenced bank account per building "with restricted spending enforced in the database" (Plan:1354-1356). "Money cannot move from an association account to a Sukaan account unless it matches an approved fee line, an approved reimbursement, or a resolution." (Plan:456-457) | ADR-001 reads "enforced in the database" as "a native Mongo index … otherwise … the architecture test". Neither can block a payment at runtime | Phase 2. **ADR-001 needs an amendment** saying that runtime money rules are enforced in the posting service (ADR-009) inside a transaction, not by an index or a build test |
| L2 | Billing counts "units with an active management agreement or lease… units belonging to an active association… active listings" nightly (Plan:1201-1205), plus WaafiPay fee share (Review:704-706) | `billing: ["platform"]`, so no permitted direction carries usage counts or collections to billing | Phase 1 (subscriptions). Modules **publish** nightly counts to a platform-owned usage snapshot, and billing reads that, so billing never reads a module |
| L3 | States: "Trial … Active … Past due … Read-only … Suspended — the module disappears from the interface … Archived" (Plan:1058-1067) | Wind-down, then read-only. "Hiding the Module was rejected" (ADR-008) | Phase 1. The step-12 store should be able to *hold* these states, even though Phase 0 only uses on and read-only. (The spec contradicts itself on hiding: Plan:1098 says "show a locked state … rather than hiding it".) |
| L4 | "Multi-currency: Partial" (Review:927); "Multi-currency with revaluation" (Review:1182) | "Each Company has exactly one currency" (ADR-010) | Phase 1. **Check the data first.** The schema already has `currency` fields (`schema.prisma:24, 1357, 2513, 2623`, which default to "USD"). If any Company holds two currencies, ADR-010 is wrong on day one |

## Terminology conflicts (no code impact in Phase 0)

| # | Spec | Design |
|---|---|---|
| T1 | "you take a 10 percent **management fee**" (Acct:106), meaning the commission | The commission is the **Service Fee**, and "Management Charge" is the flat fee (CONTEXT.md; ADR-002). Clients reading the accounting guide will call the Service Fee a "management fee". Either the guide or the glossary should change before the Phase 1 UI rename |
| T2 | "Premium modules: Sales, procurement, payroll, POS, multi-company — Recurring add-on" (Review:708-709) | Shared Capabilities are "not sold as a Module … Avoid: Module, add-on" (CONTEXT.md). The plan PDF (three Modules) agrees with the design; only the Review document conflicts. That's commercial wording, for the human to decide |

## Acknowledged departures (each is already justified in its ADR; listed, no action)

- **Six extra areas.** platform, books, utility, shop, stock and hr sit beside the spec's five (ADR-009, 011, 019).
- **Per-area permissions.** The spec asks for database permissions per area; the design uses the build-time test instead (ADR-001).
- **Ownership is core.** ADR-004 puts Ownership in core, while the spec lists it as an association attachment.
- **The pm role is a Mandate.** The spec says it is "active while a lease exists" (ADR-007). The spec itself also requires "a management mandate … before a rental role can open" (Plan:968-970).
- **No duplicate merge in Phase 0.** Duplicates aren't merged, apart from the ADR-024 owner-occupier link (ADR-003).
- **Layers 2–4 deferred.** These permission layers are folded into today's behaviour until Phase 1 (ADR-015, 031, 034).
- **pm → utility crossing.** `UtilityCharge.utilityCompanyId` is on the shrink-only allowlist, but no ADR covers it. *Note it in ADR-011.*

## Gaps the spec names that no ADR handles (later phases; recorded for completeness)

- **Phase 2 association money.** Account classification (own funds against funds held for an association), the combined owner statement, and the outbox and module contracts (Plan:446, 1365, 1187-1191).
- **Unit Event authoriser.** "Every crossing is recorded as a dated event with the person who authorised it" (Plan:943). **Cheap to add at step 7:** an optional `authorisedByPersonId` on a Unit Event.
- **Mandate terms.** The term, spend limit, notice period and payout cycle on a Mandate (Review:863; How:144).
- **Unchecked report and export paths.** Reports, exports and jobs are "the surfaces teams forget" (Plan:1101), and they're 146 of the files the architecture test doesn't check today.

## Consistent (checked, no conflict)

ADR-002, 005, 006, 009 (except L1), 012, 014, 015 scopes, 019, 022–026, 028, 029, and the process ADRs 013, 016–018, 020, 021, 030–035. The spec doesn't address the process ADRs. The spec's "rental" is our `pm`: a different name, not a conflict.

## Questions this raises (moved into round 2)

The five P items, L1 (amend ADR-001) and L4 (the multi-currency data check).
