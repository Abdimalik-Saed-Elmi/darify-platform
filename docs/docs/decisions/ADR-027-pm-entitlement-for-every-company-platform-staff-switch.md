# ADR-027 — Every active Company gets a PM Entitlement; only platform staff hold the switches

**Date:** 2026-11-06
**Status:** accepted
**Answers:** Q0.12.

**Question.** What Entitlements do existing Companies get, how does switch-off work in Phase 0, and who may flip a switch?

**Answer.**
- Every active Company gets a Property Management Entitlement dated from its creation, whatever business type is recorded against it.
- In Phase 0, switching PM off reuses the existing whole-Company read-only lock. The full ADR-008 Wind-down, enforced in the service layer, comes in Phase 1. For a Company whose only Module is PM, the two behave the same.
- **Only platform staff hold the module switches. This is the design, not a Phase 0 shortcut.** Whether a Company has bought a Module (layer 1 in Part 8 of the plan) is Sukaan's business. Whether a user may enter a Module (layer 2) is the Company administrator's. A Company administrator must never be able to grant their own Company a Module it hasn't paid for.

**Considered options.**
- Building Wind-down enforcement through every PM service in Phase 0 was rejected. It would be new behaviour in a phase whose rule is that behaviour doesn't change.

**A note for the human, commercial rather than engineering.** The Companies recorded as "Real Estate" or "Developer" all use Property Management today. They are the first prospect list for the Real Estate Module, so the business-type field is kept, and a separate report on them is worth writing.
