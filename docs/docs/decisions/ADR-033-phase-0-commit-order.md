# ADR-033 — Phase 0 commit order: the architecture test comes straight after the new collections

**Date:** 2026-11-06
**Status:** accepted
**Answers:** held-back item 18.

**Order.** harness → new collections → **architecture test** → backfills → repointing → field drops → console.

The architecture test is a guard rail, not a certificate. Run at the end, it tells you whether the rule was broken. Run from the start, it stops the rule being broken across every commit in the riskiest stretch of the phase. On MongoDB it is the only enforcement there is (ADR-020). The collection rename is no longer part of Phase 0 (ADR-021).
