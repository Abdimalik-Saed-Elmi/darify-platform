# ADR-011 — Existing lines the mandate doesn't mention become their own areas, with a shrinking allowlist

**Date:** 2026-11-06
**Status:** accepted

**Question.** The code has working capabilities that the mandate's area map leaves out: the Utility Provider portal, Shop/POS, Inventory and Suppliers, and HR and Payroll. Several reference `Unit`, `Tenant` and `Building` directly. The Phase 0 architecture test needs every model assigned to an area. Where do these go?

**Answer.** Each becomes a named area outside the three sellable Modules:
- `utility`: the Utility Provider portal. It is live, with paying customers.
- `shop`: POS and sale products.
- `stock`: inventory, suppliers and supplier bills. Shared by all Modules.
- `hr`: employees and payroll. Shared by all Modules.

Like any area, they depend on `core` and `books`. Their existing references into `pm` (`Tenant`, `Lease`) are recorded as known violations in an allowlist that the architecture test tolerates and that may only shrink, never grow.

**Considered options.**
- Folding them all into `pm` was rejected. The Utility Provider portal isn't property management, and Association or Real Estate customers would have to buy PM to get stock or payroll.
- Putting them in `core` was rejected, because core holds nothing with module-specific meaning.

**Note (2026-11-06, ADR-041).** One crossing had no ADR: `UtilityCharge.utilityCompanyId` (pm → utility), the in-house utility charge billed on the rent Invoice. It stays on the shrink-only allowlist and is decided with the utility placement in Phase 1.
