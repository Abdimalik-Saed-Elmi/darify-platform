# Lane 47 re-run on the merged tree (ticket 55 + ticket 53), 2 December 2026

**Verdict: exit 0.** Comparator runs 1 and 2 each give PASS and exit 0, the runs are stable, and the reads wrote nothing. 15 of 15 routes, 52 requests: 0 status disagreements, 0 5xx (`route-summary.txt`).

- **Declared:** 2 classes, 3 differences, all enum order (UtilityType). The `legacyId` rule and its 3 classes / 120 differences are deleted, because ticket 55's omit hides the column.
- **Money:** compared exactly, with no epsilon.
- **The live merged-state probe** is in `../M2-utility-billing-1202/merged/probe-translated-fields-merged.txt`: `findFirst()` with no select on UtilityCompany, UtilityCustomer and UtilityBill returns `parentCompanyId`, no `companyId` key and no `legacyId`.
