# 55 — Translation-added columns never reach a frozen response body

**What to build:** One shim, at the serialisation boundary, that keeps ADR-018's frozen
responses frozen on PostgreSQL: columns the translation **added** are stripped before a body
leaves a frozen route. Today every lane declares the same leak instead: `legacyId` on whole
rows (m2-leases, m2-core-manager, m2-utility-billing, m2-tenancy-people — 9 classes and
hundreds of members in the tenancy lane alone) and `LeaseTenant.companyId` (ADR-054's
denormalised scope; declared by m2-leases and m2-tenancy-people). The declarations are
honest, but each one is a difference a client could see, and the pile grows with every lane.

**Scope:** `legacyId` everywhere · `LeaseTenant.companyId` (and any other ADR-054
denormalisation that reaches a body) · the **predicted, unmeasured** classes on Facility and
Document (PR #24's empty-premise routes: handlers return whole rows with no `select`; the
fixture had no rows to prove it).

**Blocked by:** None — can start immediately. (It consumes only the schema, which is on main.)
**Unblocks:** re-running affected lanes without their legacyId/companyId declarations; every
future lane starts clean.

## Acceptance criteria

- [ ] The shim's reach is a **measurement**: a sweep names every frozen route whose handler
      returns rows without a `select`, produced by named searches with per-file counts, and a
      plant proves the sweep finds an N+1th
- [ ] A planted translation-added column in a frozen response is caught by a test the gate
      actually runs — and the plant is asserted to have landed before the result is believed
- [ ] At least one affected lane re-runs with its legacyId and companyId declarations
      **deleted** and still passes status-clean — the declarations become unnecessary, which
      is the proof the shim works
- [ ] A verbatim record is untouched: audit images and gateway responses are not run through
      the shim (they are evidence, not responses)
- [ ] MongoDB behaviour is byte-identical (the shim strips only what MongoDB never had)
- [ ] Reviewed in a fresh context (it touches the serialisation path of every frozen route)
