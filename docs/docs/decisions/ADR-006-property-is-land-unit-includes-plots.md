# ADR-006 — Property is the land; a Unit may be a Plot; derived Units keep their lineage

**Date:** 2026-11-05
**Status:** accepted

**Question.** The mandate's core includes Property, but the code has only Building → Unit, and every Unit requires a Building. Real Estate sells land plots and off-plan units. Where do they fit without duplicating anything?

**Answer.** A **Property** is a site or parcel and holds zero or more Buildings. A **Unit** belongs to a Property and optionally to a Building, and has a kind (`APARTMENT`, `SHOP`, `OFFICE`, `VILLA`, `PLOT`…). A Unit must have a Property; a Building is optional. When a Plot is subdivided or built on, the new Units carry a lineage link to the Plot, and the Plot is end-dated, never deleted. Phase 0 backfills one Property per existing Building (1:1), so nothing visible changes.

**Considered options.**
- A separate Plot entity was rejected, because Real Estate would have to build sale rules, holds, instalments and the title chain twice.
- Treating Property as an alias for Building, with plots stored in a fake "Plots" building, was rejected because the fake building would show up in every report.

**What changed because of it.** The title evidence chain (Phase 3) attaches to the Property and to Units, not to Buildings.
