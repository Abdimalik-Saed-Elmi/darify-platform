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
