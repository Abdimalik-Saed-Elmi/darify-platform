# 05 — Tenants, and the old import deleted

**What to build:** Tenants import through the engine, and the import that exists today stops
existing. Two import paths for one entity is worse than the bad one alone, so the browser dialog
with its hardcoded alias table and the controller that writes tenants in a loop both go in this
ticket, not a later one.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Match rule: contact phone within the company. Decide and record what happens to a row with no
      phone at all — the sheet people arrive with often has names and nothing else.
- [ ] The commit goes through the tenant service. The Person identity record is synced the way the
      form syncs it, not re-implemented.
- [ ] The eighteen column aliases the old dialog accepted are preserved in the declaration where
      they are reasonable, so a file that imported last month still imports.
- [ ] The old dialog, the old controller, its route and its validation schema are deleted here.
- [ ] The whole-file-rejected ruling now applies to tenants, replacing today's partial commit.
