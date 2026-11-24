# ADR-015 — Permissions are dated Role Assignments per Module and scope

**Date:** 2026-11-06
**Status:** accepted

**Question.** Each User has one `role` today, and managers are scoped to Buildings through `StaffAssignment` (role `MANAGER` only). The new lines need board members, treasurers, proxies, sales agents, certifiers and second signatories, and one Person may hold several of these at once. How are permissions modelled?

**Answer.** `StaffAssignment` is generalised into a **Role Assignment**: User, Module, role, scope (Company, Property, Building, Association or Project) and effective dates. The roles for each Module are a fixed set defined in code. Every service-layer check combines the Entitlement check with "does this User hold role R in Module M over scope S today?". `User.role` keeps its existing meaning (platform admin, company admin, portal type). Phase 0 backfills existing `MANAGER` assignments as PM Role Assignments. Second-signature approval is a role plus a threshold setting.

**Considered options.**
- Adding values to `User.role` was rejected, because a User can hold only one role, which contradicts ADR-003.
- Company-configurable fine-grained permissions were rejected for now as a new pattern. They can be layered under Role Assignments later.

**Amendment (2026-11-06, ADR-041 (a)).** The Role Assignment model lives in **platform**, so every Module can read its own grants. StaffAssignment stays in pm until step 11 backfills it.
