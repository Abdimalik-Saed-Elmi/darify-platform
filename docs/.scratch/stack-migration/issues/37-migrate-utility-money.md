# 37 — Migrate utility billing's money sites

**What to build:** Utility billing moves onto integer minor units, and its rates onto the sub-minor scale. This is where the rounding mattered most: a bill is units times rate in exact integers, rounded to minor units once.

**Blocked by:** 34 - Expand: minor-unit columns beside the floats; 33 - Port the financial module.

**Status:** ready-for-agent

- [ ] Every call site in this area reads and writes minor units; no float money value is read
- [ ] The area's reviewed delta against the golden master is declared by name and content
- [ ] Reviewed by somebody who did not write it
- [ ] This area lands alone - no other money area moves in the same change
- [ ] A metered bill computed from a four-decimal rate is exact, proven by a test using a real rate
- [ ] Buying rate and selling rate are both on the sub-minor scale, and the margin between them is exact
