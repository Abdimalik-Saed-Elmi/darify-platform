# 19 — Normalise the Company scope column

**What to build:** Every scoped table carries the company scope under one name, so the guard that comes later is one rule over one column and its model list can be derived from the schema instead of hand-written. Three models carry the scope under another name; eight reach it only through a parent. See ADR-054.

**Blocked by:** 17 - Translate the schema to PostgreSQL.

**Status:** ready-for-agent

- [ ] The three models carrying the scope under another name are renamed to the one name
- [ ] The eight that reach scope only through a parent gain a company column with a real foreign key
- [ ] Each added column is enforced to agree with its parent's - by composite foreign key or by trigger, not by application code
- [ ] The seven genuinely global models are listed as global, in a file a person can read, each with a written reason
- [ ] `BooksRepostGuard` is given a verdict: scoped or global, with the reason written down
