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

**Amendment (2026-11-07, brief 6, Q4-14): one named platform -> core port.** "Platform reads nothing" has **one** decided exception: `src/areas/core/person-identity.port.ts` (`sukaan-api` `spike/p0-q4-14-port`, `15cb0f4`).
- **Why.** Platform's user screens write login identity (name, phone, role, deletion, the link to a tenant profile), and Person is core (ADR-003, ADR-026). Without a way in, those writes leave Person stale (step 5's gap). Flipping the layering instead ("core reads nothing") was measured and needs about 41 exemptions: 2 User links, 6 `companyId` implied links and 33 code dependencies on platform machinery (round 5 R5-B-1). So the port was taken, as Q4-14's second branch says, with its three conditions.
- **What it is.** Three functions, each a call into the step 5 Person service that pm's writers already use: `loginIdentityChanged`, `loginProfilesChanged`, `loginReleased`. It adds no rule, returns nothing (ADR-018) and never syncs email (ADR-026, Q4-15). Only three named files may call it: `CompanyUsers.Controller.ts`, the global `UserController.ts` and the unmapped `BranchUsers.Controller.ts`.
- **The condition.** The architecture test asserts that this is the **only** platform -> core edge, and **a second edge fails the build**: another ruled edge, another file importing the port, a caller importing any other core code, platform touching Person directly, platform reaching core through an unmapped file, a wider port, or a new platform -> core crossing even if someone allowlists it. The 8 platform -> core crossings that predate the port stay on the shrink-only allowlists and are frozen (ADR-041 amendment).
- **Not settled by this.** Whether the layering itself is wrong is Phase 1 task **P1-L** (`docs/plans/PHASE-1-tasks.md`), with the count in hand. If the layering flips, the port becomes an ordinary downward call and the ruled edge is deleted.
