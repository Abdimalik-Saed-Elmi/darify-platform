# ADR-041 — Architecture-test rules, revision 2

**Date:** 2026-11-06
**Status:** accepted
**Answers:** round 2 Q9 (a) to (l), approved with additions to (h) and (k).
**Resolves:** SPEC-RECONCILIATION P1, P2 and P5.
**Amends:** ADR-015 (where Role Assignment lives), ADR-019, and ADR-011 (it now records the pm → utility crossing).
**Code:** `src/architecture/` on `spike/architecture-test`. **Report:** `docs/findings/ARCHITECTURE-TEST-report.md`, revision 2.

**Answer.**
- **(a) Role Assignment lives in platform.** StaffAssignment stays in pm until step 11 backfills it. The register **reserves** the platform placement for the planned models, so the build fails if one arrives in any other area.
- **(b) The Entitlement store lives in platform; the plan catalogue stays in billing.** Billing writes Entitlements, and Modules read them. The plan-limit check becomes a platform port in step 12. Until then, today's core and hr → billing plan-limit crossings stay on the allowlist, tagged for removal in step 12. The spec treats the entitlement store as the access source of truth, read on every request, and billing as the commercial system. Those are different concerns, so they get different areas.
- **(c) `assoc` and `sales` exist now, as empty areas.** Each reads platform, core, books, stock and hr. They don't read each other or pm, and pm doesn't read them.
- **(d) Modules, utility and shop may read stock and hr.** The allowlist entries this makes stale are deleted. Stock and hr may not read a Module, utility or shop. Stock ↔ hr stays denied (not decided).
- **(e) SmsBatch and SmsMessage will refer to a Building opaquely.** Platform reads nothing. They stay on the allowlist until a schema change drops the relation. The checker gains a declared **opaque-reference list** (each entry a field and its rationale) for id-named fields deliberately left untyped.
- **(f)** `User.utilityCompany` and `User.utilityCompanyIds` stay on the allowlist and move in Phase 1.
- **(g)** Journal-line dimensions that point at core (Unit, Owner) stay typed. Those that point at a Module or a Shared Capability (`JournalLine.supplierId`) are opaque, like `sourceId`.
- **(h)** Books' read-only reconciliation reads of module Source Documents are tolerated on the shrink-only allowlist in Phase 0. **Inverting them is a named Phase 2 prerequisite with an owner and an estimate** (`docs/plans/PHASE-2-prerequisites.md`, P2-1). It is not an intention. No `assoc` code merges until it is done.
- **(i)** The mirror snapshot also covers platform and books models.
- **(j)** An id-named `@db.ObjectId` field with no declared relation counts as a stored link.
- **(k)** Routes, reports and exports stay unchecked in Phase 0. **A Phase 1 task with acceptance criteria exists now** (`docs/plans/PHASE-1-tasks.md`, P1-T1). It is scheduled, not merely remembered.
- **(l)** Stale allowlist and snapshot entries fail the build.

**The non-weakening rule.** A revision of the test may remove an allowlist entry only because an accepted rule now permits the crossing. It may add an entry only as a snapshot of mirrors newly brought under the check. Each revision re-proves both failure modes (a new cross-area stored link, a new mirror list) with fresh edits made by someone other than its author, and records the before/after allowlist diff.

**Considered options.** Placing Role Assignment in pm was rejected, because the spec says modules may never read each other (Plan:1184) and an `assoc` service must read its own Role Assignments. Putting Entitlements in billing was rejected, because no Module may read billing, so no Module could run the layer-1 check (Plan:1090, 1162).

**Amendment (2026-11-07, brief 6, Q4-14): ruled edges, and the one there is.** The rules gain a third kind of list beside the shrink-only allowlists and the opaque-reference list: **ruled edges** (`src/architecture/ruled-edges.ts`), named exceptions that were decided rather than inherited. There is exactly one, the Person identity port (ADR-019 amendment). Report: `docs/findings/ARCHITECTURE-TEST-report.md`, Revision 4.
- **How the check treats it.** The code check exempts one thing only: an import of `src/areas/core/person-identity.port.ts` from one of its named callers. Everything else is checked as before.
- **What fails the build** (`ruledEdgeFailures`, with 7 permanent negative tests):
  - a second ruled edge, or one that isn't platform -> core through that file;
  - any other file, in any area or none, importing the port; a caller importing other core code;
  - platform or a caller using the Person delegate or naming `core_persons`;
  - platform reaching core through unmapped files (the code check can't see through them);
  - the port exporting anything beyond its three functions;
  - **a new platform -> core crossing, even if it is added to an allowlist.** The 8 crossings that predate the port (6 code, 2 schema) are frozen in `PRE_PORT_PLATFORM_TO_CORE` and may only shrink;
  - a stale caller (the caller list may only shrink).
- **The non-weakening rule holds.** No allowlist, snapshot or opaque entry was added or removed; `areas.ts` and `code-area-map.ts` are unchanged. Both failure modes were re-proved with fresh edits and reverted, but by the author, not by someone else as this ADR asks; the orchestrator should re-prove them.
- **Callers are restricted.** That makes "imported from a second platform file" a failure of its own, with its own message.
