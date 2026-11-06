# ADR-019 — `platform` is the seventh area; maintenance and expenses sit in `pm` provisionally

**Date:** 2026-11-06
**Status:** accepted
**Answers:** Q0.4.

**Question.** The architecture test needs every model in exactly one area. The Company, User, the audit log, messaging, maintenance, expenses and the unit-type catalogue have no area yet.

**Answer.**
- A seventh area, **`platform`**, holds the Company, its settings and branding, User, the audit log, and the messaging machinery (notifications, SMS, WhatsApp, email). Every area may read `platform`, and `platform` reads nothing. Core is about the things being managed. Platform is about who is managing them and the machinery for doing it. They change for different reasons, so they are different areas.
- **The audit log stores the type and id of the record it describes as opaque values**, with no foreign key and no declared relation. Otherwise `platform` would depend on every module from day one.
- **The unit-type catalogue goes to core**, without its Management Charge rate, which goes to `pm` under ADR-005. A unit's type is a physical fact. Its charge rate is a rental concept.
- **Maintenance requests and expenses go to `pm`, provisionally**, because that is where they link today and Phase 0 must not change behaviour. This placement is for continuity only and takes no position. The real question is deferred to Phase 2: when Association Management needs work orders and building expenses, either a shared work-order and expense core is extracted, or separate ones are built in `assoc`. That decision is made with Phase 2's evidence. An association's maintenance and expenses belong to the association, not to the rental line.

**Considered options.**
- Putting the Company and User in core was rejected. Core would then hold things that aren't property records, which goes against the mandate's core list.
- Putting maintenance and expenses in a shared area now was rejected, because it decides a Phase 2 question early.
