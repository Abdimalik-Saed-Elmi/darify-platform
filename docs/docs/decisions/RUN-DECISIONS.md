# Run decisions

The standing rule (Brief 8): when the choice is between two safe options and one is smaller, the smaller is taken and recorded here in one line. Anything touching money, the client's real data, anything irreversible, anything contradicting an accepted ADR, or a difference a user would notice goes to the round 6 file instead.

## Brief 8 (2026-11-07)

### Orchestrator
- O-1. One base for all ten sections: merge the rehearsal (628cf7d) and the Tier 2 tip (a083872) into `spike/three-lines-base`, rather than ten sections each picking a base. Source branches unmoved.
- O-2. `DocumentNumberCounter` registered `books` (AT-1's throwaway tree had `pm`; never committed), so assoc and sales can number documents without reading pm.
- O-3. The port branch is left out of the base (it sits on the pre-rehearsal step line; merging it would replay steps 3–7 twice). Only section A touches it.
- O-4. Sections do not write the shared decision, questions or progress files; the orchestrator files them from each section's report, so the round 6 filter is applied once.

### Section F (sales role table, listing)
- F-1. Role periods are half-open `[effectiveFrom, effectiveTo)`; a detach and the next attach may share a date. Smaller than inclusive end dates, which need a day arithmetic convention.
- F-2. The role rules and the attach/detach Unit Event are one core service with the Module's table writes passed as callbacks, so pm, sales and assoc share one implementation and core names no module table.
- F-3. One open listing per inventory item; an inventory item with an open listing cannot be detached. Smaller than cascading a withdraw.
- F-4. Listing states DRAFT/LISTED/UNDER_OFFER/WITHDRAWN/SOLD, with staff moves and deal moves separated; staff cannot withdraw a listing UNDER_OFFER.
- F-5. Asking price is frozen while UNDER_OFFER or SOLD.
- F-6. The listing stores the Company's currency at creation beside `askingPriceMinor`, so a later currency change cannot silently re-denominate a price.
- F-7. The API takes the price as integer cents (`askingPriceMinor`) and rejects decimals with 400; no float conversion on the way in.
- F-8. `Listing.salesInventoryItemId` is a plain scalar with no `@relation`, even within sales, to follow A3 to the letter and add no mirror list anywhere.
- F-9. The module switch is an operator setting, `ENABLED_MODULES` (default: every new Module off), behind `requireModule("sales")`; step 12 swaps `isModuleEnabled` for the Entitlement without touching routes. Smaller than a schema field on CompanySettings, which would also touch a platform model in the golden master.
- F-10. Audit rows use `createAuditLog` (platform-mapped, `src/controller/global/audit/`), not `src/lib/audit-logger.ts` named in A4, because the lib writer leaves `AuditLog.companyId` empty (it puts it in metadata only), so sales rows would vanish from the company's audit screen. The same writer the core Ownership controller uses.
- F-11. Possession is computed at read time, never stored on the listing (no stale copy).
- F-12. An owner-occupier's active lease is not a tenancy encumbrance for a sale (the seller is the occupier): possession reads VACANT_POSSESSION.
- F-13. (Orchestrator filter) R6-F-2, which existing Units get a `RentalUnit` row and from when, is **not** filed in round 6. Nothing is backfilled tonight; it is a step 9 decision, carried with F's recommendation (a) into Brief 9.

### Section J (kernel split design, status page)
- J-1: Took the orchestrator's base golden master (`base-steps`, `t2-seed`) instead of my own. I stopped my own base run when the message came.
- J-2: The proof keeps `454dada` as its own commit, red under the old rules (54/55, exactly as on the held branch). The kernel commit turns it green. One squashed commit would have been green on every commit, but would have hidden the "reused unchanged" evidence.
- J-3: The audit writer's verbatim move (1 new file and 6 import lines) is the only product change beyond `454dada`. It is what lets the proof show 29 legal rather than 23.
- J-4: The kernel is mapped in place, with no file moves (smaller and reversible).
- J-5: Residue is recorded as 9 named allowlist entries in marked blocks. The alternative was leaving the architecture test red, which the brief forbids.
- J-6: `pdfGenerator.ts` (section A deletes it) is mapped to platform, so the "no unmapped util" assertion holds on this branch.
- J-7: The generic unmapped helpers go to kernel, because they have no model and no import.
- J-8: The status page treats "owner" as who owes every open question (see §4).
