# ADR-058 — Switching a Module off is refused while it holds unsettled money; the Wind-down Period becomes a precondition

**Date:** 2026-11-24
**Status:** accepted
**Supersedes:** ADR-008's Wind-down Period and its read-only ending. **Builds on:** Brief 22 item 1 ("off means gone", `697ba14` API, `a56279b` web), ADR-045 (the posting service).

**Question.** ADR-008 gives a switched-off Module a 60-day **Wind-down Period** in which collections against existing documents, Owner payouts, deposit refunds and reversals still run, after which the Module is **read-only with its data still visible**. Brief 22 item 1 then withdrew read-only and made an off Module refuse every method, GET included. So switching off a Module that holds owners' deposits and fund balances now makes that money unreachable — nothing is deleted, and nothing can be seen or paid out. ADR-008 rejected both of the alternatives in terms: an immediate freeze *"strands trust money (deposits, Owner balances) with no lawful way to pay it out"*, and hiding means *"Owners would lose sight of their own money."* What replaces the Wind-down Period?

**Answer.** **A precondition, not a state. Switching a Module off is refused while it holds money that is not settled, and the refusal names what is unsettled** — undrawn deposits, outstanding Owner balances, open Fund positions, anything owed in either direction. Settle, then switch off. Off then genuinely means gone.

This keeps the two states Brief 22 bought at 20 files and 35 test cases, and never reintroduces a half-state. `CurrentUseLevel` stays `full | none`, the five settable statuses stay five, and `read_only` stays unsettable with a row that still holds it reading as full under `READ_ONLY_WITHDRAWN`.

The check belongs **beside ADR-045's posting service**, which is the only code that knows what is unsettled, and it is a refusal on the entitlement change rather than a mode on every read path. It extends the owner's own rule from Brief 22 — *"nothing in this system ever reduces what a paying company can do without a person deciding it and a record of who decided"* — with its companion: **nothing strands money a person has not settled.**

Nothing here has been built. ADR-049 holds ADR-008's wind-down as backlog (U8), which is why the conflict has not bitten.

**Considered options.**
- ADR-008 as written minus its ending: a real 60-day third state with full reads and writes limited to settlement, after which the Module goes to `none`. The money always has a lawful way out and Owners keep sight of it throughout. Rejected because it reintroduces the third state that was just deleted across 20 files and 35 test cases, and every write path would need a second mode again.
- Off means gone with no wind-down, the held money reachable only through the platform console where our staff can always see it. Smallest surface, nothing lost. Rejected because an Owner's own money would be visible only through us, which is precisely the outcome ADR-008 identified as the fault, and it puts our staff in the settlement path for every switch-off.

**What changed because of it.** CONTEXT.md's **Wind-down Period** entry no longer describes a state. The term is retired: what remains is a **settlement precondition** on switching a Module off. ADR-008's two amendments (Brief 11's "shown locked, not hidden" and Brief 13's reversal of it) are history — Brief 22 settled that question by deleting `lockedSection` and nineteen padlocked doors with it.
