Q1 (option 1): the money retry budget gets one name, one place and a reason.
Owner: the scheduled owner-loop, cycle 18:18, 25 Nov 2026 (continuing the 17:18 cycle's work).
Branch: q1-build-lane3, off origin/main 569ead84.
Q5: this worktree is owned by that one worker for the length of its work.

Cycle 18:18 is carrying out the owner's 18:15 brief on this branch:
  - the control matrix (scripts/q1/control-the-machine.mjs) - the OLD constant re-run today,
    and the new code against the OLD assertion;
  - the INVARIANT plant (scripts/q1/plant-the-invariant.mjs);
  - and the one-line defect the 17:18 gate failure was actually pointing at:
    `maxAttempts ?? 1` instead of `?? CASH_AND_BANK_RETRY_MAX_ATTEMPTS`.
Its own mongod: 127.0.0.1:27195, rs0, 8.2.5, dbpath C:\dev\sukaan-wt\.mongo-q1-ctl.
