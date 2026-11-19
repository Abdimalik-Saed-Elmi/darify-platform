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
