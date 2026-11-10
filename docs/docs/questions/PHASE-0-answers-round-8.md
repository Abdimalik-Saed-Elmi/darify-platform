# Phase 0 questions, round 8: answers

**Date:** 2026-11-10 (the owner, through Brief 12)

**R8-1: (a), ratified.** The single core → pm crossing added by step 9 (`src/areas/core/unit-rental-compat.ts` importing pm's rental-profile service) stays as a held allowlist entry.
- It was pre-registered at a threshold of 1.
- It carries its removal condition: it goes when step 13 shims the 60 response paths and drops the Unit's rental columns.
- In the owner's words: "That is the discipline working, not eroding."
