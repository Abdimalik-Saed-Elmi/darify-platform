# 07 — The 169-field money verdict list, reviewed

**What to build:** A list of all 169 `Float` fields on the tip, each with a verdict: money (integer minor units), percentage (integer basis points), rate (integer in a named sub-minor scale), or quantity. It is the document the money migration is written from, and ADR-056 rules the categories. It needs no code and can start today.

**Blocked by:** None - can start immediately.

**Status:** ready-for-agent

- [ ] All 169 fields listed, counted from the schema on `origin/phase-0/boundaries`, with the ref and date stamped on the list
- [ ] Each field carries its verdict and, where the name misleads, the reason - `UnitType.serviceChargeRate` is money despite being called a rate
- [ ] The three fields whose meaning depends on a sibling enum are marked for splitting, not given one verdict
- [ ] Money found inside `Json` is listed as money, including the fee-terms snapshot kept on a closed Mandate
- [ ] Reviewed by somebody who did not write it, and the review recorded with a path
