# 18 — Join tables for the three array relations

**What to build:** Three relations that MongoDB encoded as arrays of ids become real relations. No foreign key can express an array, and the count of 278 relation attributes does not include them: a utility company's assigned buildings, a user's utility companies, and a promo code's companies.

**Blocked by:** 17 - Translate the schema to PostgreSQL.

**Status:** ready-for-agent

- [ ] Each of the three becomes a join table with real foreign keys both ways
- [ ] Reads and writes through them return what the array returned, proven by the comparator
- [ ] The arrays are gone from the schema, not left beside the tables
