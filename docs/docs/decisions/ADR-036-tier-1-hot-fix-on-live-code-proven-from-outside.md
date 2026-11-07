# ADR-036 — Tier 1 ships as a hot-fix on the live code, and is live only when observed from outside

**Date:** 2026-11-06
**Status:** accepted. The deploy itself waits for Q1 (the server facts).
**Answers:** round 2 Q2 (`docs/questions/PHASE-0-answers-round-2.md` §Q2).
**Amends:** ADR-017 (when the bake clock starts).

**Question.** Production runs `aebf690` of `aksitsinc/server-skyproperty`, which is 20 commits and 218 files behind the Sukaan baseline (`docs/findings/DEPLOY-PATH.md`). Should Tier 1 ship on what is live, or on the baseline?

**Answer.** On what is live (option a).
- S1 and S4 are re-cut on `aebf690`, each with a red test and a green fix on that commit. *Observed 2026-11-06:* every file they touch is identical at `aebf690` and `bb33179`, so the fix code is unchanged. Only the tests were re-cut (no `fake-prisma.ts` there). The branches are `fix/s1-automation-company-scope-live` and `fix/s4-optional-auth-blacklist-live`. **The deployable branch is `release/tier1-live`**, `aebf690` plus both pairs, in `aksitsinc/server-skyproperty`. S2 is **`fix/s2-proxy-image-served`** on `aksitsinc/fr-skyproperty`, re-cut onto **`72fd83c`**. *Observed 2026-11-06* (`docs/findings/WEB-APP-HOSTING.md`): the web app is served by a hand-run `next start` behind nginx on the droplet, at `property.skynova.dev` (through Cloudflare) and `property.elitews.so` (direct). Both serve a build of `72fd83c`, not `04602d2`. CI has never deployed it: the repo has no secrets.
- The process restarted is the one Q1 identifies, **by id**. `deploy.sh`'s `PM2_ID=property-server` names a stopped process.
- `sukaan-api` and `sukaan-web` get no deploy secrets, and their deploy workflows stay disabled until the baseline cutover (ADR-037).
- Not deployed between the 1st and the 3rd of a month.

**A green deploy proves nothing.** The fix counts as live only when it is observed from outside, against the public URL:
1. A signed-in company ADMIN, not platform staff, calls the S1 endpoint with another Company's `companyId`. It must be refused, or must act only on the caller's own Company.
2. An unauthenticated call to `/api/proxy-image` must be refused, on all three web paths: Cloudflare, `property.elitews.so`, and the origin IP.
3. A logged-out (blacklisted) token sent to an optional-auth route must be treated as anonymous (S4).

All three outputs go into the bake log (`docs/plans/TIER-1-bake-log.md`). **The ADR-017 bake clock starts at the first observed refusal, not at the deploy.**

**Considered options.**
- Cutting over to the baseline now (option b) was rejected. It would ship six weeks of money code, and the `db push` of 11 new unique indexes, inside the security bake that ADR-017 is meant to keep clean.

**What changed because of it.** The Tier 1 branches on `sukaan-api` stay as the baseline's version of the fixes, and they ship with the cutover in ADR-037. Production gets the `-live` branches.

**Amendment (2026-11-07, ADR-049). This ADR is void in full** (ADR-049 V7). `aebf690`, `release/tier1-live`, `fix/s2-proxy-image-served`, the droplet, the three hostnames and the bake clock all belong to the predecessor system; this system has no production. The S1, S2, S4 and S6 fixes stay in `sukaan-api` as code (ADR-049 U7). "A fix is live only when observed from outside" is kept as a dormant rule for this system's first real deploy (ADR-049 D10). The `sukaan-api`/`sukaan-web` deploy workflows stay disabled (D16).
