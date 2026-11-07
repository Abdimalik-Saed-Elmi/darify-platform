# ADR-038 — Fabricated owner emails are found by a domain report, not a pattern

**Date:** 2026-11-06
**Status:** accepted
**Answers:** round 2 Q6, approved unchanged.
**Amends:** ADR-022 (the email rule) and ADR-024 condition 3.

**Question.** ADR-022 and ADR-024 assume a "placeholder pattern" that marks made-up owner emails. No such pattern exists. Staff typed the addresses by hand, because `User.email` is globally unique and owner creation required an email (`CODE-ANSWERS-ROUND-1.md`). What replaces it?

**Answer.**
- The operator produces, in production, a count of Owner User emails **grouped by domain**. The human marks which domains are fabricated.
- ADR-022: "matches a placeholder pattern" becomes **"is on a domain marked fabricated"**. ADR-024 condition 3 is amended the same way.
- The anonymiser keeps public webmail domains as they are and pseudonymises all other domains consistently, so the grouping survives.
- Until domains are marked, emails are copied as they are and the Persons are flagged for review (the ADR-022 fallback). A domain marked later links nothing already on it.
- Anonymisation question Q-A7 is answered: "no pattern; domain list instead".

**Considered options.**
- Inventing a pattern from samples was rejected. It would guess at data nobody has seen.

**Amendment (2026-11-07, ADR-049).** "In production" is void; there is none. The domain report is **dormant** and runs on the imported owner emails the first time real data is imported (ADR-049 D7). Until then no domain is marked and the ADR-022 fallback (copy as is, flag for review) is what the seed exercises.
