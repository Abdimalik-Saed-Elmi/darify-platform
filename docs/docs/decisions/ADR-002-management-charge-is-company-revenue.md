# ADR-002 — The existing Owner Service Charge is a Management Charge, and it is separate from a Levy

**Date:** 2026-11-05
**Status:** accepted

**Question.** The existing Owner Service Charge is a flat per-Unit monthly bill to Owners, posted as "Owner Service Charge Income" (`Backend/src/services/owner-invoice/owner-invoice.service.ts:457`). It looks like an association levy. Is it a Company fee that stays in Property Management, or the beginning of Association Management?

**Answer.** It is a Company fee and stays in `pm`. It is renamed **Management Charge** in the domain language. Phase 2 Levies are a separate concept in `assoc` and are booked to the Association's own book. A Building may carry both.

**Considered options.** Treating it as an early Levy and rebooking it to association funds was rejected. That would reclassify already-issued invoices and reports (§5 stop list).

**What changed because of it.** No existing document, posting or total changes. Phase 0 must produce byte-identical output, so code and UI labels keep saying "Owner Service Charge" through Phase 0. Renaming them to "Management Charge" is a Phase 1 item.
