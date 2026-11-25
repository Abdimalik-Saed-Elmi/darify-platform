# 02 — Make the whole-suite gate answer for itself

**What to build:** The whole-suite gate stops returning a verdict nobody can act on. Today item I is built and pushed at `origin/spike/b24-prisma-align` `6977d46` and cannot land: the gate returned `pass: false` with exit 1 while 317 of 317 files and 3,392 tests passed, two shards exiting 1 with green JSON on `[vitest-worker]: Timeout calling "onTaskUpdate"`. The reporter and the exit code disagreeing is a failure, not a question, and this is the first stop condition in the plan.

**Blocked by:** Nothing - **SUPERSEDED BY 45**, and this ticket is not built. The owner's ruling of 25 November 2026, 05:10: *"Ticket 02 -> Tier 2. It leaves the critical path now. Its three defects become the ticket's specification, as with 41-44. It is old-stack gate work and link 4 replaces that gate."* The attempt is at `spike/b26-gate-says-which` `a3f4b44`, refused by an independent reviewer that wrote none of it (`eb06033`), and those three defects are ticket 45's specification. **The one piece carved out of it already landed** and is not in 45: `verdict.json` is deleted at the start of every run, in `darify-platform` `apps/api/scripts/suite-shards.js` with the prover `apps/api/scripts/prove-verdict-is-this-runs.mjs`. Kept in place because the ADRs and the findings cite it by number.

- [ ] **The gate can tell a starved worker from a failing test, and says which.** Four named classes, and **every one of them still fails**: naming a class is not forgiving it
- [ ] The class comes from an **artifact**, not from parsing console output - vitest's JSON reporter has no field for an unhandled error, so a reporter that does write one supplies the missing channel
- [ ] **An absent artifact is `UNEXPLAINED`, not innocence.** A gate that cannot answer says so and fails
- [ ] The classifier is **one module the gate requires**, not a copy, so the prover exercises the code the gate runs
- [ ] A plant on the side of each claim: an unhandled rejection beside passing tests → `STARVED_WORKER`; a failing test → `FAILING_TEST`; the artifact removed → `UNEXPLAINED`. Each asserts the plant landed before the result is believed
- [ ] A planted failure still reddens the whole-suite gate afterwards

## What X3 closed, and what survives

The three F7 criteria this ticket carried - F7a's pinned-suite re-run, F7b's control gate, F7c's
parent `package.json` - **are closed, not done.** The owner's 14:15 freeze put F7 / the Prisma skew
in **Tier 3**: PostgreSQL deletes the problem, the finding is kept, the item closes (ticket 44). And
F7c was settled on its own terms - the capture was the parent's `node_modules` and not its
`package.json`, 13 worktrees and not two, and the whole thing was deleted and proved gone from the
side of the claim (`docs/findings/L5-renewed-count-and-F7c-the-parent-package.md`).

**What survives is the half the owner named at 18:20: the reporter/exit-code disagreement.** A green
JSON report beside exit 1, which is what `docs/findings/U-exit-code-disagrees-with-the-reporter.md`
explained and nobody had yet made the gate *say*.
