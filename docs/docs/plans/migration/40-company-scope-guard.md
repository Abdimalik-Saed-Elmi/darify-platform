# 40 — The Company-scope guard

**What to build:** A query that should be scoped to a company cannot run without one. It is a Company-scope guard, not a tenancy guard - a tenant is a party to a lease. The guard refuses at runtime; the repository signature is the design, and a repository method callable without a scope is a defect. Measured: 2,757 Prisma delegate calls in non-test code, 175 of them on the eleven models that carried no company column. See ADR-054.

**Blocked by:** 19 - Normalise the Company scope column, whose one name this guard's schema-derived model list consumes directly. The edge on 23 was deleted on 25 November 2026: these are two different rules - this one a runtime query extension refusing an unscoped read or write, 23 a static rule about imports - and this guard consumes nothing 23 produces (`DEPENDENCIES.md`).

- [ ] A query extension refuses any read or write on a scoped model when the scope is absent
- [ ] The guard's model list is derived from the schema, not hand-written - add a scoped model and the gate fails until it is scoped or exempted
- [ ] The seven global models sit on an exempt list in a file a person can read, each with a written reason
- [ ] All 175 calls on the eleven previously unscoped models pass a scope, or are exempt with a reason
- [ ] A repository method cannot be called without a scope, and the architecture suite proves no delegate is reached from outside an infrastructure layer
- [ ] A planted unscoped query reddens the gate, and the plant is asserted to have landed
