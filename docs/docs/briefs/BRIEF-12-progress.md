# Brief 12 — progress

The model policy is the owner's (Brief 12):
- Opus: the ledger and architecture reviewers only.
- Fable: hard work, at most three agents at once.
- Sonnet: building, tests, the demo and documents.
- Haiku: surveys and bookkeeping.

| Time | What closed | Result |
|---|---|---|
| Tue 04:48 | Read BRIEF-12 and the tail of Brief 11 | A's kernel six-relation check is already done (d924d3b). Running on Fable: step 8's ledger fixes and P2-1 |
| Tue 04:49 | **Owner's rulings recorded** | ADR-041 (h)'s merge gate overridden (modules merge this run); **P2-1 is gate item 13**, a first-real-data gate; R8-1 (a) ratified in `PHASE-0-answers-round-8.md`. Integrator launched (Fable, third slot). Brief note: `spike/b11-r7` already contains the switch, the ACL and both modules (built on 4c4008d), so the integrator lands them as distinct steps first |
| Tue 04:50 | **Step 8's six ledger fixes done** (Fable; `spike/b11-s8-step8` @ `8cd581e`) | D1 (money): the four ownership-change routes run in a transaction; a stranded fee row is moved and otherwise refused rather than fee 0. D2: the second active Mandate is a 409 and nothing is saved. D3–D6 fixed. Golden master 31/31 on each of the six commits; mongo live (mandate suite 13/13); merge-tree clean against the kernel and step 9. **R8-2 filed:** D2 changes one frozen response (a PUT that wrote two active Ownerships was 200, now 409); default keep the 409. Narrow Opus confirmation dispatched |
| Tue 04:52 | **P2-1 stopped at the slice 4 boundary** (Fable) | Threshold written before counting; the recount matched the count document exactly (143 sites, 107 entries, 6 paths). **Allowlist 107 → 81 → 77 → 65 → 65** (slice 4 was the ledger's corrections). Each slice: golden master 31/31, mongo live, merge-tree 0 conflicts against the module line, criteria 6 and 7 proven. Ledger: slice 1 ACCEPTED WITH CORRECTIONS (landed in slice 4), slice 2 ACCEPTED, slices 3 and 4 in Opus review. Remaining: 65 entries in 3 slices (pm through the ports, rent-postings plus the trio, accounting and controllers). P2-1 stays gate 13 (first real data) |
| Tue 04:58 | **Step 8 fixes confirmed** (Opus, narrow) | **CONFIRMED 6/6, NEW 0.** D1 holds: the ownership change and Mandate sync roll back together, and a stranded fee row refuses the payment, never fee 0. The integrator was told to merge 8cd581e |
| Tue 04:59 | **P2-1 slices 3 and 4 ledger-ACCEPTED** (Opus) | No behaviour change on any money path; findings Low and Info only. The integrator now lands slices 1–4 (`-4` @ 1f8f34e) after step 9 |
| Tue 05:11 | **Demo phase 1 done** (Sonnet) | `demo:start` now serves the API (4000) and the web app (3000) together; `demo:stop` and `demo:reset` cover both. Web sign-in verified for every role (one demo password for all, already in the seed). **Screens: PM full; assoc one screen (owner statement PDF, no menu entry); sales none, so the walkthrough command covers them.** Brief 11 (a) fixed (same-day handover); (b) listed as by design. `docs/DEMO.md` rewritten and `docs/OWNER-FEEDBACK.md` written. Phase 2 (re-point at the final tip, two cycles) waits for the integration |
