# 36 — Migrate Property Management's money sites

**What to build:** Property Management's money moves onto integer minor units. The largest of the three batches, and the one with rents, invoices, deposits and owner balances in it. Measured across the whole codebase, 69 money and rate field names appear 8,544 times in 420 of 1,015 files with about 344 references beside an arithmetic operator - indicative, not a verdict, since it is a name match.

**Blocked by:** 34 - Expand: minor-unit columns beside the floats; 33 - Port the financial module.

**Status:** ready-for-agent

- [ ] Every call site in this area reads and writes minor units; no float money value is read
- [ ] The area's reviewed delta against the golden master is declared by name and content
- [ ] Reviewed by somebody who did not write it
- [ ] This area lands alone - no other money area moves in the same change
- [ ] Deposit deductions, refunds and owner balances sum exactly, with no epsilon comparison left in the area
- [ ] The zero-rent handover still blocks a deliberate zero and still names no floor, and the buyer is still told the rent of a lease he inherits
