# ADR-014 — A core Document is only the file; modules attach it through their own links

**Date:** 2026-11-06
**Status:** accepted

**Question.** `Document` moves to core, but today it carries `tenantId` and `leaseId` links into `pm`, which reverses the dependency direction. Phases 2 and 3 need documents on Levies, minutes, sale agreements and title evidence. How do documents attach?

**Answer.** A core `Document` holds the file and its metadata, plus links to core things only: Property, Building, Unit and Person. Each module keeps its own attachment links to core Documents (a Lease's documents in `pm`, a sale agreement's in `sales`). One Document may be linked from several places. Phase 0 moves the existing `leaseId` links into `pm` attachment rows and turns `tenantId` links into Person links.

**Considered options.**
- A polymorphic owner reference on the Document was rejected, because core would hold opaque references to module records.
- A document collection per module was rejected, because title evidence would be split and files uploaded twice.

**What changed because of it.** Evidence about land and people stays visible whatever Modules are switched off.
