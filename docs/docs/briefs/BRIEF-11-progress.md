# Brief 11 — progress

Clock times are local (EAT). Model allocation: the orchestrator and the ledger and architecture reviewers run on Opus; every section and bulk agent runs on Fable.

| Time | What closed | Result |
|---|---|---|
| 21:35 | Read BRIEF-11 and the round 7 answers | The fact that changes this run: there is no production. Section 1 goes first, on Fable |
| 21:38 | Section 1 (re-baseline) launched first; contract written and sent for independent review (Opus); sections 2 (close every question) and 3 (the specification) launched, as docs that don't depend on the contract. All sections on Fable | Contract O-1–O-5: `phase-0/boundaries` = main + the rehearsal's 25 commits cherry-picked unchanged + merge of three-lines-base (Tier 2); modules stay on the spike line until P2-1 closes (R6-0d); sections 5–8 branch from 9043585; the demo from 4c4008d |
| 21:46 | **Section 1 (re-baseline) closed** (Fable) | **ADR-049: 19 void, 16 dormant, 15 unchanged**, every item named; dormant items carry exact triggers (T-IMPORT, T-UPGRADE, T-OBJECTS). Nothing deleted. 13 ADRs, 2 answer files and the gate table amended; gate rows 3, 6 and 8 void; rows 10–12 added (R7-AC-1, R7-AS-4, R7-SA-11 as first-real-data gates). 10 operational docs marked superseded in their first line. **Credential rotation stays on the owner's list.** Gate-open sentences for sections 4, 5, 7 and 8. Brief findings: the code is the predecessor's (only repo and data are fresh); Tier 2 isn't in the rehearsal (same default as contract O-1); **the status page generator would repeat a predecessor deploy headline** (fix given to section 10) |
