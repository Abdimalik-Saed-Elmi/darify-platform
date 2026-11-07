# Re-check of review A3 (H-1 to H-16) on `spike/b9-sa-sales` @ `d6ddbfb`

**Reviewer:** the A3 reviewer, read-only.
**Setup:** worktree `C:\dev\sukaan-wt\b9-rev-h2` (detached, left clean); mongod 127.0.0.1:27165 (stopped at the end).
**Scripts:** `C:\dev\sukaan-wt\.rev-h2-scripts\`. These are my original probes, re-run with one change: every deal now names the chain's current owner as its seller. Without it, H-1's new rule would block every probe for the wrong reason. `v2-probes.as-run.test.ts` is the file exactly as run.
**Also run:**
- H-1 in both orders, through G's real `close` and H's real check (`v2-money.test.ts`);
- a false-hold fixture of 120 plots;
- P10 on the real mongod.

**Result: 15 fixed, 1 partly (H-9), 0 not fixed. 4 new defects (N-1 to N-4).**

| Defect | Probe now | State |
|---|---|---|
| H-1 | P6 SELLER_NOT_TITLE_HOLDER, P6b SAME_UNIT. Real close, order A: SELLER to BUYER closes, the chain becomes `1:SELLER:ended 2:BUYER:open`, and the resale BUYER to Q **closes**. A deal with the default seller (still the old owner on core Ownership) is refused. Order B: the old owner first is refused; the buyer's resale is then held SAME_UNIT while that deal is live, and stays held by its OPEN hold after the deal falls through (a person must clear it, as designed) | FIXED |
| H-2 | P7 NO_TITLE_CHAIN | FIXED |
| H-3 | P10 SAME_COORDINATES on FakePrisma, and on the real mongod after two edits | FIXED |
| H-4 | G2: forfeit refused (DOUBLE_SALE_BLOCKED), held 25000, owed 0 | FIXED |
| H-5 | P11 and P12 SHARED_PRIOR_OWNER | FIXED (but see N-2) |
| H-6 | P14a: the creator is refused (HOLD_SELF_CLEARANCE_REFUSED). A body naming a resolver Person is a 400. P14c: the buyer's login is refused | FIXED (residual: N-3) |
| H-7 | P4 and P4b SHARED_PRIOR_OWNER | FIXED |
| H-8 | P13 SAME_UNIT again, with the new key `:CLOSED` | FIXED |
| H-9 | P1, P2 and P3b match. **P3 (another datum, 150 m) still passes**: that radius is the owner's call | PARTLY (and see N-1) |
| H-10 | P8, P8b, P9 and P16 SAME_PLOT | FIXED |
| H-11 | P17 SAME_UNIT_NUMBER | FIXED |
| H-12 | P15 now 55/100 PARTLY_EVIDENCED. A 2099 receipt is refused at entry | FIXED (residual: N-4) |
| H-13 | G1 `raisedByUserId` = the closing user | FIXED |
| H-14 | `double-sale.mongo.test.ts` **24/24** on my mongod 27165 | FIXED |
| H-15 | `writeHoldEvents` runs on every reuse, idempotent (`double-sale.ts:646-654`, `703-727`). Code read only; I did not inject a failure | FIXED |
| H-16 | P5b SHARED_PRIOR_OWNER | FIXED |

## New defects the fixes introduce

### N-1. High. The rounding allowance has no cap, and is read from the Float, so one round reading matches the whole city
- **Where:** `title-match-rules.ts:359-378` (`recordedDecimals` uses `String(n)`, takes the fewer decimals of the two axes, and drops trailing zeros) and `:386-400` (the allowance is added to the radius with no cap).
- **On the fixture:**
  - one chain at `2.03, 45.3` gets a radius of **7,885 m** and is matched by **every other chain in the Company**: 120 of 120 clean sales held;
  - readings at 4 dp, on plots 25 m apart: **119/120** clean sales held on SAME_COORDINATES;
  - readings at 5 dp: 10/120 held, wherever a value happened to end in 0.
- **Minimal fix:** cap the total radius (at `maxLocationRadiusM`, or a named cap near 100 m). Record a reading's precision at entry instead of inferring it from the Float. Report a coarse reading in the completeness score instead of widening for it.

### N-2. Medium (it follows from R7-H-1(a); R7-SA-1). "Any shared owner, whatever the dates" holds every sale by a multi-unit owner
- **Where:** `double-sale.ts:524-557`.
- **Fixture:** 120 clean plots, 15 people who each own 2 of them, coordinates at 6 dp:
  - **30/120 (25%) of clean sales are held**, every one on SHARED_PRIOR_OWNER. That is all 30 sales by a two-plot owner, and nothing else.
  - Add one subdivider, first owner of 80 of the plots, as is common for land sold off a parcel: **80/120 (67%)** are held on SHARED_PRIOR_OWNER.
- **Narrowest change that keeps P11 and P12 caught:** match whatever the dates only when the shared owner **gave up** title on at least one of the two chains. An owner who is current on both chains (a multi-unit owner) matches only on close dates. The subdivider case is still held, and needs the owner's decision.

### N-3. Low. R6-H-5 compares logins, not humans
- **Where:** `double-sale.ts:778-790`.
- **Failure (P14b):** a second login of the same human, with no Person (`Person.userId` holds one login), never touched the deal and clears the hold, with `resolvedByPersonId` null. A resolver with no Person also skips the buyer-or-seller check.
- **Minimal fix:** refuse a CLEARED from a login that has no Person. Compare the resolver's Person with the Persons of every user who opened or moved the deal.

### N-4. Low. Sharing is detected by Document id only
- **Where:** `title-completeness.ts:122-124`.
- **Failure (code read, not probed):**
  - uploading the same file twice makes two Documents, and both count, so the gaming in P15 still works with duplicate uploads;
  - a genuine paper that backs two items (one deed carrying the witnesses' signatures) now scores zero for both, so attaching a chain's real document to a second row lowers its score.
- **Minimal fix:** compare by content hash or stored object. Treat only reuse across unrelated kinds as suspect.

## Still open, as SA reported
- P3, the datum: the owner's call.
- The printed resolution shows ids, not names.
- A3 Q1's condition (SAME_UNIT inside the closing transaction) and Q2's condition (a CHECK_FAILED hold on a read error): neither was built.
- Not a defect, but users will notice: after a sale closes, core Ownership still names the old owner until I's handover. So the next offer's **default seller is the old owner**, and every resale must name its seller explicitly (H1-A, deal 3).
