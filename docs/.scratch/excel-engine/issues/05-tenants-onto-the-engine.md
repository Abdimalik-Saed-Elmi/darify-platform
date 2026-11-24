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

---

## Built, 20 November - as 05a. The ticket splits, and it was wrong to assume it would not.

**This ticket says the old dialog, controller, route and schema are deleted here. They cannot be.**
The only caller of `POST /tenants/import` is that dialog in the web app, so deleting the endpoint
while the dialog ships breaks the deployed product. The split:

- **05a (done):** tenants on the engine. Additive - nothing existing changes behaviour.
- **05b (blocked):** delete the endpoint and the dialog *together*, in one coordinated change. It
  needs the web worktree, whose gate is still blocked on the diff-guard self-protection proof.

While the old path lives it goes through the **same service** as the form and the new sheet, so a
Tenant has one create path rather than two. Its own behaviour is deliberately untouched: its per-row
catch still commits the rows that worked, because the dialog reads that errors array and changing it
now would change the product without being asked.

**The prefactor, a third time - and here the fault it prevents was already real.**
`importTenantsBulk` writes `tenant.create` in a loop beside `createTenant` in the same file, which is
why the two have been drifting for as long as the import has existed. What a Tenant cannot be created
without - its Person (ADR-026), and the rules for linking a login - now lives in
`src/areas/pm/tenant-create.service.ts`.

**The registry had to learn something first.** Tenant is pm's model, and platform reads kernel and
core only (`src/architecture/areas.ts`) - a Module may read platform, never the reverse. So the
registry could not import this declaration at all, and as built the engine would have stopped at
ticket 04. The composition root hands Module sheets in now, and the folder scan that makes that safe
moved to where it can load the wiring before it looks. **Tickets 07 (plots, sales) and 08 (the quota
basis, assoc) depend on the same mechanism.**

**The aliases are the old dialog's, almost exactly.** People have been uploading files against
headings kept in a React component the API has never seen; an engine that rejected them would be a
regression dressed as progress. `normaliseHeader` folds underscores, dots, slashes and hyphens
because that dialog did, so `id_number` still matches.

One difference is written down rather than discovered: the dialog had a single "ID number" field
whose aliases covered both *national id* and *passport number*, so one heading could land in either
column depending on the row. They are two columns now. A passport number has never belonged in a
national ID field.

**The match rule, which this ticket asked to be decided - and the only one in the engine with two
halves:**
- *With a phone:* the row clashes with an existing tenant who has that number.
- *With no phone:* it clashes only with an existing tenant who has the **same name and no phone** - a
  record it is genuinely indistinguishable from.

Matching a phoneless row on name alone would refuse two real people who share a name, which here is
an everyday name. Not matching it at all would let one file uploaded twice double everybody in it.

Phones compare as **digits only, and deliberately no cleverer**: a local `061...` and an
international `+25261...` stay two numbers. Under the whole-file rule a FALSE match rejects the
entire upload with a reason its owner cannot act on, while a missed duplicate is one person to merge.
The error directions are not equal.

**The export claims less than the others, and says so.** Buildings and units share their screen's
exact `where`; the tenants register's filters reach through leases into units and buildings, so this
export is the tenant's own record. A lease filter is **refused**, not accepted and silently ignored -
otherwise somebody exports "the tenants in Baraka Apartments", gets all four hundred, and does not
notice.

**Tenants are the first sheet with a date**, so `cellForKind` lands in the kernel and buildings and
units stop carrying a text/number pair each. A date goes out as a real date cell, which sorts in
Excel and reads straight back in.

**One hole found by planting and closed.** No tenant test depended on the form's schema being
consulted at all: for tenants the reader already enforces everything the schema does today, so
stubbing the schema out changed nothing any test could see. That is exactly when a claim needs
holding down - the point of parsing with the form's schema is the rule the form gains *tomorrow* - so
the call itself is asserted now. **41 planted defects across the engine, 41 caught.**
