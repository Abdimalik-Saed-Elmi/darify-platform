# ADR-043 — The Entitlement record carries a source, an append-only change log, a derived current-use state and six statuses

**Date:** 2026-11-06
**Status:** accepted
**Answers:** round 2 Q10(b). **Resolves:** SPEC-RECONCILIATION P3 and L3.
**Amends:** plan step 12 and ADR-027. **Keeps:** ADR-008 (a locked Module is shown, not hidden).
**Area:** platform (ADR-041 (b)).

**Question.** The spec's Phase 0 entitlement store records a source, what each Company can currently use as distinct from what it is entitled to, and an unchangeable log of every change with the actor and the payment event (Plan:1041-1049). It also names six states (Plan:1058-1067). Step 12 had none of this.

**Answer.** Step 12 builds this shape:

**Entitlement**, one per Company per Module:
- **`source`**: `plan`, `add_on`, `trial`, `manual_override` or `grandfathered`. Every Entitlement that Phase 0 backfills is `grandfathered` (ADR-027).
- **`status`**: one of six, all defined now. **Phase 0 writes only `active` and `read_only`.**

| Status | Meaning | Current use |
|---|---|---|
| `trial` | Entitled for a trial period, ending on a date | full |
| `active` | Entitled and in good standing | full |
| `past_due` | Payment is late, inside the grace period | full, with a warning |
| `read_only` | Wind-down or lapsed: data visible, nothing written (ADR-008) | read only |
| `suspended` | Access withdrawn; the Module is shown locked, not hidden (ADR-008; Plan:1098) | none |
| `archived` | Ended; data kept for export and retention | none |

- **Current use** is **derived** from status, dates and any override, and it is never stored. It answers "what can this Company use right now?", where the status answers "what is it entitled to?". There is one function for it in platform, and every check calls it: the layer-1 check "must give one answer" (Plan:1162).

**EntitlementChange**, append-only. One row for every change, written in the same transaction as the change:
- the Entitlement, the before and after of status and source, and the time;
- **the actor** (a User);
- **the reason** (required, free text);
- **an optional payment reference**, the billing event that caused the change.

Rows are never updated or deleted. Platform's entitlement service is the only writer. The architecture test forbids `update`, `upsert` and `delete` calls on the EntitlementChange delegate anywhere in the code. The AuditLog doesn't serve as this log, because it can be soft-deleted (ADR-012).

**Considered options.** A status-only record with history in the AuditLog was rejected. It can't hold the spec's states, and the AuditLog isn't unchangeable. Adding the fields later was rejected, because retrofitting a log onto live entitlements loses the history it exists to keep.
