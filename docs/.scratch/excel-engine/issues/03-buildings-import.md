# 03 — Buildings import: the whole path, on one entity

**What to build:** The tracer bullet. Someone fills in the template, uploads it, and sees a report
before anything is written: how many rows will be created, and for each row that will not be, the
reason in a sentence. They press the button and the buildings exist. If any row was bad, nothing
was written and they download their own file back with a Reason column filled in.

**Blocked by:** 01

**Status:** ready-for-agent

**The two rulings this ticket was given (19 Nov):**

- **Create-only, matched on one natural key per entity.** For buildings that is the building name
  within the company. A matching row is rejected, never merged and never updated — an import cannot
  overwrite a figure a person typed. The rejection names the existing building it clashed with.
  Each later entity names its own key in its own ticket.
- **A partly-bad file is rejected whole.** Ten good rows and two bad ones create nothing. Nobody
  should ever have to work out which half of their file landed. This is the opposite of what the
  tenant import does today (inventory section 1), and that is the behaviour being replaced.

- [ ] The file is parsed and validated in the API. The browser uploads bytes and renders the
      report; it does not decide what is valid. Every import today gets this backwards.
- [ ] Dry-run and commit are the same validation run twice, not two code paths that can disagree.
- [ ] The commit goes through the building service, the same one the form uses. No direct
      prisma.building.create in the import path, and a test asserts the service was the caller.
- [ ] The whole file is rejected if any row is bad, per the ruling above.
- [ ] Rejects come back as a workbook: their original rows, plus a Reason column.
- [ ] An import run is recorded — who uploaded, when, the file name, how many rows created. None of
      the three imports that exist today is attributable to anyone (inventory section 3.4). One
      schema addition, and not a money row.
- [ ] A row cap, so a 90,000-row paste cannot hold a request open. State the number in the ticket
      and say it in the instructions sheet.
- [ ] Off means gone: the endpoint is absent when the module is off.

---

## Built, 20 November.

`POST /sheets/:key/dry-run`, `/import` and `/rejects.xlsx`. All three take the file and hold no
server-side state, so there is no half-finished import in memory waiting for a second request, and
the annotated file can be asked for at any point. The browser already has the file.

**The prefactor the ticket needed and did not name.** There was no building service: `createBuilding`
did the whole job inline, which is exactly how the tenant import ended up writing `tx.tenant.create`
in a loop beside `createTenant` in the same file. Two things moved into
`src/areas/core/building-create.service.ts`:
- the rules - one head office, a pin validated before anything is written, Property and Address
  created with the Building in one transaction, the ADR-018 mirror rebuilt;
- the form's own field mapping (`buildingFieldsFromCreateBody`), moved out of the controller so the
  import uses **the same mapping** rather than one that agrees with it today.

The form's refusals were kept in the same ORDER they were in, because those refusals are pinned by
the recorded answers. The order was not worth a cleverer diff.

**The sheet cannot set what the form would refuse.** Every row is parsed by `buildingCreateSchema` -
the form's own schema - before anything is created, and a failure becomes a row reason named by the
column the person sees ("Year built: ..."). A rule added to the form is added to the import in the
same breath. This is the single biggest difference from the import being replaced.

**The two rulings, as mechanisms:**
- *Create-only, matched on the building name within the company*, compared the way a person compares
  names (case and spacing ignored). A clash names the existing building and says that nothing about
  it was changed. A deleted building does not block its name; another company's building of the same
  name is not a clash. Two rows of one file claiming one name is caught too - the clash the database
  cannot see, because neither row exists yet.
- *A partly-bad file creates nothing.* Enforced in the controller, and again in
  `createPlannedBuildings`, which creates only rows that were plannable even if a caller commits a
  plan with reasons in it.

**And it is one transaction.** `createBuildingRecord` now takes an open transaction, so the whole
file is created inside one: if the four hundredth building fails for a reason no validation could
see, the three hundred and ninety-nine before it roll back. Without that, "nothing was created"
would have been true of validation failures and false of everything else.

**The plan limit is asked once, for the whole file, and the port fails CLOSED.** A plan caps how many
buildings a company may have; billing owns that arithmetic and platform may not import billing, so
the question goes through a port the route wires (as core is handed the Company's country). Left
unwired it **refuses**: the obvious default - allow - would have made a spreadsheet the one way into
this system that ignores a paid limit, silently, with a green suite. A route test asserts the real
router wires it.

**Who imported what.** A new `ImportRun` row: sheet, file name, rows in the file, rows created,
outcome, who and when. Not a money row. A dry run writes none - it changed nothing - but a COMMIT is
recorded either way, because "somebody tried and it was refused" is what a person asking where their
buildings went needs to find. Each created building also gets the same audit entry the form writes,
carrying the run id, the file name and the row it came from.

**The reject file is the WHOLE file back**, not only the bad rows: nothing was created, so every row
still needs uploading, and handing back only the failures would leave somebody merging two files by
hand. Their rows, in their order, their cells untouched, one Reason column, and a second tab saying
in words that nothing was created and what to do next.

**A date typed 03/04/2026 is refused, not guessed.** Half the world reads that as 3 April and half as
4 March. A real date cell or the ISO form; otherwise the row says exactly what is wanted. Buildings
have no date column, so this is the reader's rule earning its place before tenants need it.

**Three defects the tests found while building:**
- a column absent from the file was recorded as an explicit blank, so "they did not say" and "they
  said nothing" were the same value;
- the duplicate-heading check counted header spellings, so "Building name" beside its alias "Name"
  went straight through - the pair that actually does this;
- the reject file gave a file-level refusal a leading empty column before the Reason heading.

**Six defects planted, all caught** - the whole-file rule, create-only, the form's schema, the
in-file duplicate, the port's direction of failure, and the missing-column refusal - baseline green
first, every file restored byte-identical.

**Two residual risks, for the record.** `MAX_IMPORT_ROWS` is 2,000 and the upload is capped at 5 MB,
which bounds the work after the parse and the parse itself, but a deliberately hostile .xlsx is still
an archive being opened. And 2,000 buildings is 6,000 writes in one MongoDB transaction, which may
meet a time limit; it fails in the safe direction (nothing created, upload a smaller file), but if
that happens in practice the cap should come down.
