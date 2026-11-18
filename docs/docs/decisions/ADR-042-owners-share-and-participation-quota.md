# ADR-042 — "Owner's Share" is one Owner's fraction of a Unit; "Participation Quota" is a Unit's slice of a building

**Date:** 2026-11-06
**Status:** accepted
**Answers:** round 2 Q10(a). **Resolves:** SPEC-RECONCILIATION P4.
**Amends:** ADR-004 and CONTEXT.md, and the field name in plan step 6.

**Question.** The spec's "Ownership share" (Plan:303-305) is each Unit's slice of the whole building, which decides levies and voting weight. Our "Ownership Share" was the fraction of a Unit that one Owner holds. That is one name for two things.

**Answer.**
- Ours is renamed **Owner's Share**, field **`ownerShare`** on Ownership. It is the fraction of a Unit that one Owner holds. The Owner's Shares of a Unit's concurrent Ownerships sum to exactly 100%.
- The spec's concept is **Participation Quota**. It is a Unit's slice of a building and it arrives with associations in Phase 2. **Amended 18 November 2026 by ADR-050**, when the tool was actually built: the bases are **area, equal shares and value**. The wording reserved here - "set by floor area, by title-deed area or by a fixed share value" - named a title-deed-area basis that does not exist and omitted equal shares. The name is reserved now, and no Phase 0 field carries it.
- "Unit Entitlement" is not used, because it collides with **Entitlement**.

**What changed because of it.** ADR-004, CONTEXT.md and plan step 6 use `ownerShare`. Nothing in the code uses either name yet.
