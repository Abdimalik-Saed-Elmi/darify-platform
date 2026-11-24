# ADR-057 — The migration is proved by one A/B route comparator used twice, and P4's gate is the dependency rule, not a folder census

**Date:** 2026-11-24
**Status:** accepted
**Builds on:** ADR-018 (existing API responses are frozen), ADR-051, ADR-056.

**Question.** P3 builds a comparison harness and calls it *"the proof, and it is most of the work"*. P4 moves every module to NestJS and its done-when is structural: no Express route left, four layers present. Measured, there are **428 `router.<verb>` registrations across 107 route files**, and the behavioural oracle covers **8 characterisation snapshots in 2 test files plus about 12 endpoints** exercised by the golden master — **roughly 20 routes of 428**. ADR-018 freezes every response. What proves a ported route still answers the same?

**Answer.** **The comparison harness is not a Mongo-versus-Postgres tool. It is an A/B route comparator, built once and used twice.**

- **At P3** it runs the same request against Mongo and against Postgres, comparing answers by name and content, and is clean across the route table.
- **At P4**, before a module is touched, it **records** that module's routes' answers on Express + Postgres. The module is ported, and the NestJS answers are compared against the recording.

Because the comparison is against a recording rather than a live twin, **the Express route is still deleted the same day** and no route is ever live twice — the thing the brief rightly warns about. Coverage goes from twenty routes to the route table, and P4's done-when becomes a verdict instead of a judgement.

**P4's other gate is the dependency rule.** "Every module has its four layers" is satisfied by an empty `domain/` folder and proves nothing — and it is a rule the archive it came from neither keeps nor checks: there is no architecture test and no `no-restricted-imports` in its `packages/eslint`, and its layers are not uniform (`general-ledger` has only `application/` and `presentation/`, `accounting-setup` no `domain/`, `manual-journals` no `infrastructure/`). So the census is dropped and `src/architecture/` enforces the invariant instead:

- nothing under `domain/` imports NestJS, Prisma, Express or anything HTTP;
- `presentation/` never imports `infrastructure/`;
- a Prisma delegate is reachable only from `infrastructure/`;
- and a planted violation reddens each rule.

A module grows a layer when it needs one. What is never allowed is an import pointing the wrong way.

**The frozen shape is the DTO.** P6 generates `packages/types` from Swagger, and Swagger describes the DTO — so if a compatibility shim rebuilt the old shape *after* the DTO, the generated type would describe something the wire does not carry, which is worse than a hand-written type. Therefore **the response DTO declares the frozen shape**, and the rebuilding happens in the application-to-presentation mapping behind it. Swagger then describes the wire exactly, `packages/types` is correct by construction, and ADR-018's "one named place" becomes the presentation layer's response mappers — a place the architecture suite can already see. The new shapes surface only when ADR-018's exit condition is deliberately exercised.

**Considered options.**
- Growing the characterisation suites module by module before each port. Uses machinery that exists and needs no comparator, and was rejected because 428 routes of hand-written snapshots is exactly what §5 means by rewriting by hand what a translation can do, and each module's coverage would depend on whoever wrote its snapshots.
- P4's structural done-when as written. Fastest and parallelises best across agents, and rejected because ADR-018 freezes every response while nothing would check the freeze on 95% of the route table: a shape change ships whenever a module's own tests happen not to cover the field that moved.
- All four folders in every module, with a README in the empty ones. Uniform and trivial to check, and rejected as a census rather than a gate.
- Two type sets with the shim between them, and a hand-written `packages/types`. Both rejected as a type defined twice that must agree, with nothing that reddens when they drift.

**What changed because of it.** P4's done-when is: the comparator clean for the module against its recording, the dependency rule green with its plants reddening, the old Express route gone, and the module's own tests green. "Four layers" is a description of how modules are usually shaped, not a gate.
