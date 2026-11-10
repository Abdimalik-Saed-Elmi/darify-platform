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
