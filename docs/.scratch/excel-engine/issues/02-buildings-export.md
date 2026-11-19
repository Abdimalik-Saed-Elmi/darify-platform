# 02 — Buildings export, from the same declaration

**What to build:** From the Buildings list, with filters applied, the user downloads a workbook
holding exactly the rows and columns the screen is showing — generated from the same declaration
that produced the template in 01, so the two can never drift apart. The export round-trips: the
file that comes out can be edited and fed back to the importer.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] The export endpoint takes the same filters as the list endpoint, so "what the screen shows"
      is a fact and not a hope. The four existing server CSVs already work this way.
- [ ] Columns come from the declaration. Adding a column to the declaration adds it to both the
      template and the export, proven by one test that reads both.
- [ ] Where a figure is money, the export copies the figure the screen was given and does not
      recompute it.
- [ ] Formula-safe cells, as 01.
- [ ] Off means gone, as 01.
