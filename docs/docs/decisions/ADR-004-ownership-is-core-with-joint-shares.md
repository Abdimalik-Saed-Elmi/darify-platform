# ADR-004 — Ownership is core and supports joint Owners with shares

**Date:** 2026-11-05
**Status:** accepted. Amended 2026-11-06 by ADR-042: "Ownership Share" is renamed **Owner's Share** (field `ownerShare`). Amended 2026-11-06 (round 4 Q4-11): representation and the thirds problem.

**Question.** Ownership is not on the mandate's core list, yet Property Management uses it, Association Management is built on it, and Real Estate creates it. The no-cross-module rule would hide it from two of the three lines. Where does it live, and can a Unit have several Owners?

**Answer.** Ownership is core: Unit, Person, share, from and to. It is effective-dated and never deleted. Changes go through one core service with its own permission check and audit. Any module may call it (`sales` at completion, staff by hand), and every module may read it. Meaning specific to a module (rent split and fees in `pm`, voting weight and share-schedule entry in `assoc`) lives in that module and references the Ownership. A Unit may have several concurrent Owners whose Owner's Shares sum to exactly 100%. (The specification's "ownership share", a Unit's slice of a building, is **Participation Quota**: ADR-042.)

**Considered options.**
- One ownership role per module was rejected. The same legal fact would be stored three times and could disagree, for example PM paying rent to the previous owner after a sale completes.

**What changed because of it.** Today `createOwnershipRecord` (`Backend/src/services/ownership-creation.service.ts:21`) allows exactly one active Owner per Unit and ends the previous one. Phase 0 backfills every existing Ownership with `ownerShare` at 100% and keeps the single-active-Owner behaviour. Joint ownership is allowed by the model, but the behaviour that uses it is not switched on until PM's rules for joint Owners are decided.

**Follow-up (2026-11-05): PM's joint-owner rule.** Property Management deals with one **Representative Owner** per jointly owned Unit. That Owner receives all rent and payouts and is billed every charge, exactly as a sole Owner is today. The other Owners exist in core, matter to Association voting and Real Estate title, and are ignored by PM. Splitting by share (crediting each Owner pro-rata) was rejected for now, because it multiplies every posting and statement. It stays possible later as a per-Unit option, since the shares are stored. The risk taken: if co-owners dispute payouts, the Company holds no split record.

**Amendment (2026-11-06, round 4 Q4-11): how Owner's Share is held, and its known limit.**
- **Representation.** `ownerShare` is an integer in **basis points**: 10000 = 100%. The shares of a Unit's concurrent Owners must sum to exactly 10000. A Float can't guarantee an exact sum, for the same reason ADR-010 holds money in integer minor units. Phase 0 backfills every Ownership at 10000 (step 6, `spike/p0-step6-ownership`).
- **The known limit: thirds can't be held.** Three equal joint Owners is common, for example siblings inheriting a Unit. 10000 ÷ 3 isn't an integer.
- **The resolution, recorded now and not built until joint ownership is switched on:**
  - **Largest-remainder allocation.** This is the same method as levy apportionment. Each Owner gets the floor of their exact share in basis points, and the leftover basis points go one at a time to the largest remainders.
  - **Ties go to a designated owner.** Where remainders tie, as in exact thirds (3333 + 3333 + 3333 = 9999, with 1 left), the leftover basis point goes to **a designated owner recorded on the Ownership** (a field such as `residualShareHolder`). So the same Owner carries it every period, and it doesn't move unpredictably between statements.
  - The designated owner defaults to the Representative Owner (see the follow-up above).

  Whoever switches on joint ownership implements this. They don't rediscover it.
