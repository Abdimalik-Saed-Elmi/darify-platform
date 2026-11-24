# 12 — Contract: one engine, and nothing else

**What to build:** The last step of the expand and contract. With every screen migrated, the old
writers are deleted and the web app no longer carries a spreadsheet library at all — the engine is
in the API, and the browser only uploads bytes and downloads files.

**Blocked by:** 09, 10, 11

**Status:** ready-for-agent

- [ ] The browser CSV writer, the per-report Excel helpers, and the per-controller escape and
      header-and-line pairs are all deleted.
- [ ] Both spreadsheet libraries are removed from the web app's dependencies, and the lockfile
      change is exactly that.
- [ ] A test or gate asserts that no workbook is written outside the engine, so the ninth writer
      cannot quietly come back.
