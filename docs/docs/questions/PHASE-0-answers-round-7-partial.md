# Phase 0 questions, round 7: answers (partial)

**Date:** 2026-11-07
**From:** the owner, in conversation. Recorded verbatim in substance by the orchestrator.

**R7-SA-1: take (b), the narrowed rule.**
- "Your measurement decides this, not my round 6 wording."
- A rule that holds 25% of clean sales, and 67% with one subdivider, isn't a control. A check that blocks two in three honest sales gets switched off or overridden as routine.
- (b) still catches both known double-sale cases.
- *State:* built at `spike/b9-sa-sales` @ `7452248`, and in `spike/b9-integration` @ `9a78505`. No change needed.

**R7-H-1: agreed.** Read the rule as "any prior or current owner". A seller who still holds title on one of the two chains is exactly the double-seller.
- *State:* built. No change needed.

**N-1, the 7,885 m radius: changed.**
- "This one is mine." Coarse coordinates aren't weak location evidence; they are no location evidence.
- **Below a stated precision, drop the location check for that chain entirely, and let the other checks decide.** Don't widen a circle until it matches the whole book.
- *State:* the built rule is a cap at 50 m. It is to be replaced (Brief 9 follow-up, below).

**N-3: compare people, not logins.** Two logins for one person is the ordinary case, not the attack.
- *State:* built. No change needed.

**A3's H-1** (the seller never compared with the chain's current owner) **"is the single most important defect found this week. Close it before anything else on SA."**
- *State:* closed at `d6ddbfb`, and confirmed FIXED in both orders by the independent re-check (`RECHECK-A3-double-sale.md`).
  - The old owner selling again is refused (SELLER_NOT_TITLE_HOLDER).
  - The buyer's resale closes.

**Other round 7 entries:** still open.
