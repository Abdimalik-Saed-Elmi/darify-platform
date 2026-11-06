# ADR-023 — Every live Unit gets a Mandate, and the assumed ones are marked

**Date:** 2026-11-06
**Status:** accepted. The number of marked records depends on answers file §4.3, but the approach doesn't.
**Answers:** Q0.8. Amends ADR-007.

**Question.** Which Units get a Management Mandate in the backfill? And ADR-007 assumed that head-office buildings are company-owned. Is that right?

**Answer.**
- **Every Unit that hasn't been deleted gets an open Mandate.**
  - The Representative Owner is the current Owner, or the Company where there is no Owner.
  - The start date is the earliest Ownership or Lease date, or failing that the Unit's creation date.
  - Units created during Phase 0 and at cutover get one automatically.
  - This is the only option that keeps behaviour the same. Leaving some Units out would silently stop them being let.
- **Head office is ignored.** "Head office" is a label on a building, not a statement about who owns it. The demo company's head office is a residential block with privately owned flats.
- **Assumed Mandates are marked.** Where the Representative Owner is the Company only because no Owner was recorded, the Mandate gets **`origin: backfill_assumed`**. Other backfilled Mandates get `origin: backfill`, and new ones get `origin: recorded`. When the real Owner is entered later, the assumed ones are found in one query. Without the marker, within a month a migration's assumption would look the same as a recorded fact.
- **Until management answers §4.3,** Units with no Owner are treated as Units whose Owners were never entered, and they carry the marker.

**Considered options.**
- Giving Mandates only to Units with a recorded Owner or Lease was rejected. It is a behaviour change dressed up as a data rule.
