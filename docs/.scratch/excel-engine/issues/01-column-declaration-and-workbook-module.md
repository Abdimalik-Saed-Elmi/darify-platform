# 01 — One column declaration, one workbook module

**What to build:** A property manager with Excel open can download a real buildings template from
the Buildings screen — a workbook whose header row, order, help text and example row all come from
one declaration held in the API, with **no id column**. That same declaration is the only place a
column is ever described; the export (02) and the validator (03) are generated from it, not written
twice. If the buildings module is off for that company, the template is not there to download.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

- [ ] One declaration format: per entity, an ordered list of columns, each with the header a human
      sees, the field it fills, whether it is required, and how a bad value reads back in English.
- [ ] One spreadsheet library in the API, pinned to an exact version, reached through a single
      module. Both candidates are already installed in the web app — `xlsx@0.18.5`, the abandoned
      SheetJS npm line, and `exceljs@4.4.0`, maintained. The engine parses files people upload,
      so record in the ticket which was chosen and why before writing the wrapper.
- [ ] The buildings declaration, and a template endpoint that renders it.
- [ ] The template carries an instructions sheet: what each column means, what the match rule is
      (see 03), and that a row matching an existing building will be rejected rather than merged.
- [ ] **No import declaration may carry a money column** in v1 — no payment, invoice, journal entry
      or lease amount. A test enumerates every declaration and fails if one does.
- [ ] **Off means gone covers templates.** The endpoint answers as if it does not exist when the
      module is off, and a drift test enumerates the declarations so a later entity cannot be added
      without the switch being honoured.
- [ ] A cell whose text begins with an equals, plus, minus or at sign cannot execute when the file
      is opened. Today none of the nine existing writers guard this (inventory §3.6).

---

## Built, 19 November. Two things this ticket asked for were wrong.

**The library is exceljs, pinned at 4.4.0**, in the API and not the browser. `xlsx@0.18.5` is the
abandoned SheetJS npm line and it is what parses uploaded files today; exceljs is maintained, writes
a real workbook, and can stream, which ticket 11 needs for the SMS export. It is imported in exactly
one file, `src/kernel/excel/workbook.ts`.

**Wrong 1 - "off means gone covers templates" does not bite here.** Only `sales` and `assoc` are
switched Modules. **pm has no switch at all** - it is on for every Company (ADR-027, and
`src/middlewares/module-switch.ts` says so in as many words) - and a Building is `core`. So a test
asserting that the buildings template disappears when a module is off could never fail, and a gate on
the route would have gated nothing while forcing a live pin in `module-switch-proof.test.ts` to be
weakened ("no route outside assoc, sales, the handover and Property Management's own mounts may carry
a gate at all"). Instead the declaration records its Module, the route carries no gate, and
`sheet-registry.test.ts` fails the moment a declaration arrives with a Module on it, naming in the
failure the two things that must land in the same change. **The quota basis, ticket 08, is the one
that will trip it.**

**Wrong 2 - the formula guard as written would have corrupted real data.** Escaping a leading `=`,
`+`, `-` or `@` with an apostrophe buys nothing in a `.xlsx`, where a string cell cannot execute, and
it costs the leading plus on the phone number of every tenant in Somalia. What is enforced instead is
that a user value is never written as a formula cell, and the test asserts both halves - the text
survives, and the cell carries no formula. CSV is the format where the risk is real, because Excel
parses it on open; when a CSV writer lands in this module it gets its own escape and its own test.

**Found while building:** `row.values` from exceljs is a sparse array, so mapping it left `undefined`
where a cell was empty. A blank Code column would have read as a missing one and shifted every later
column left - importing every building into the wrong town, cleanly and with no error. The
empty-cell-in-the-middle case caught it.

**Proved both ways.** Four defects were planted against the drift tests - the registry forgetting a
declaration that exists on disk, an import column marked money, an id column, and a sheet put behind
a Module with no gate on the route - after first confirming the suite was green, so a failure meant
something. All four were caught; every file was restored byte-identical.
