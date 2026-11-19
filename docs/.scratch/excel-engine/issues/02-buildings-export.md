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

---

## Built, 20 November.

`GET /sheets/buildings/export.xlsx`, taking the list screen's filters.

**The claim is now a mechanism.** "The export shows what the screen shows" was going to be two
copies of one filter that agree today. Instead the list endpoint was changed to call the same
`buildingExportWhere`, and the filters are parsed by the list's own schema - so a fourth building
kind, or a change to how `search` is trimmed, moves both at once. The 448 recorded answers in
`pm-routes-characterisation.test.ts` pin that the list behaves exactly as before.

**Two export-only columns**, Status and Units, which a sheet may not set. Units is counted, which is
why Total units stays beside it: that one is what somebody told you, this one is what the system
holds. They also prove the export-only rule end to end - the round trip test asserts the import
columns are the template's, so the computed columns cannot be read back in.

**The bug this found.** `addressId` is hidden by default (FROZEN_RESPONSE_OMIT), and
`rebuildBuildingAddressFields` needs it. Without the `omit`, the rebuild is a no-op and the export
ships the ADR-018 mirror - the half that goes stale. Worse, the in-memory client **does not** hide
the field, so the value test stayed green when the omit was planted away. The query is therefore
asserted directly. The honest lesson: when the fake cannot reproduce what makes the real thing
wrong, assert the query, not the answer.

**The cap is 10,000 rows and is refused out loud**, with the count and the limit in the words. A file
that silently holds the first ten thousand of eleven thousand is worse than no file, because
somebody reconciles against it.

**One thing is knowingly not the screen's.** The list leaves units outside Property Management out of
a *building manager's* unit count (brief 17); that helper takes a Request and is mapped to `pm`,
which platform may not import. So for an administrator - the only role that can create buildings,
and so the only one who round-trips the file - the figures are the screen's exactly; for a building
manager the Units column counts every unit of their buildings. Written in the controller rather than
left for somebody to find by subtracting two numbers.

**Not exercisable here:** "money copied, never recomputed". Buildings carry no money on the list. It
bites in tickets 09 to 11, where the reports do.

**Four defects planted, all caught**, baseline green first, every file restored byte-identical.
