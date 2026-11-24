# 39 — Contract: drop every floating-point money column

**What to build:** The old representation is removed, now that no caller remains. This is the contract step of the expand-contract sequence, and after it there is one money representation in the system.

**Blocked by:** 35 - Split the fields that are two things at once; 36 - Migrate Property Management's money sites; 37 - Migrate utility billing's money sites; 38 - Migrate HR and payroll's money sites.

**Status:** ready-for-agent

- [ ] No column holding money, a percentage or a rate is floating-point anywhere in the schema
- [ ] A check proves it from the schema rather than by inspection, and fails if one is reintroduced
- [ ] The golden master is green, with every difference across the whole sequence declared by name and content
- [ ] The money-writer register still pins every writer, and the architecture suite still proves it
