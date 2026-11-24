# 38 — Migrate HR and payroll's money sites

**What to build:** Payroll, payslips, salary structures, allowances, deductions and salary advances move onto integer minor units.

**Blocked by:** 34 - Expand: minor-unit columns beside the floats; 33 - Port the financial module.

**Status:** ready-for-agent

- [ ] Every call site in this area reads and writes minor units; no float money value is read
- [ ] The area's reviewed delta against the golden master is declared by name and content
- [ ] Reviewed by somebody who did not write it
- [ ] This area lands alone - no other money area moves in the same change
- [ ] Gross, net, total allowances and total deductions reconcile exactly on every payslip in the fixture set
- [ ] A salary advance's remaining balance is exact across a full repayment schedule
