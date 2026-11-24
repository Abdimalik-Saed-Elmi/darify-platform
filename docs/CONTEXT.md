# Sukaan Platform

A multi-tenant property platform with three independently sellable business lines (Property Management, Association Management and Real Estate) built over a shared core of property records.

## Language

### Property

**Property**:
A site or parcel of land, with its title evidence and location. It holds zero or more Buildings and Units.
_Avoid_: Site, compound, project (reserved for a Real Estate development)

**Building**:
A structure on a Property.
_Avoid_: Block, tower (as model names)

**Unit**:
The smallest thing that can be owned, let or sold: an apartment, shop, office, villa or land plot. It belongs to a Property and optionally to a Building, and its identity never changes.
_Avoid_: Apartment, flat, plot (as the generic term)

**Plot**:
A Unit of kind PLOT: land with no Building of its own.
_Avoid_: Land unit, parcel (a parcel is a Property)

**Unit Lineage**:
The link from new Units to the Unit they were derived from, when a Plot is subdivided or built on. The original Unit is end-dated, never deleted.
_Avoid_: Parent unit, split history

**Unit History**:
The permanent, append-only timeline of what happened to a Unit across all Modules, written in business language. It reads correctly even when the Module that wrote an entry is switched off.
_Avoid_: Audit log, activity feed, change log

**Unit Event**:
One entry in Unit History, such as Ownership began, Mandate began, Leased, Listed, Sold, Joined Association, Derived from or Correction. It is never edited or deleted.
_Avoid_: Log entry, audit record

**Address**:
A postal or physical location, recorded once and shared by everything at it, such as a Building and its Units, or a Person.
_Avoid_: Location (ambiguous with a Property)

**Facility**:
A named physical asset or amenity of the Company that Units can be linked to. It is part of the shared core.
_Avoid_: Amenity (as a model name)

**Occupancy**:
Whether a Unit is currently let under an active Lease. It is a Property Management fact, not a core one.
_Avoid_: Unit status, availability

### People

**Person**:
A real human or organisation known to one Company, recorded once within that Company, whatever roles they hold over time. The same human at two Companies is two Persons. A Person's email is a contact address.
_Avoid_: Contact, party, customer, user (for the human)

**User**:
A login account. A User belongs to at most one Person, and it is never the identity of a human. Its email is for signing in only, and it may differ from the Person's contact email.
_Avoid_: Person, account holder

**Tenant**:
The role a Person holds while a party to a Lease.
_Avoid_: Renter, occupant (an occupant need not be a Tenant)

### Ownership and charges

**Ownership**:
The fact that a Person holds title to a share of a Unit over a date range. It belongs to the shared core, is never deleted, and is ended by setting an end date.
_Avoid_: Owner record, title (reserved for the evidence chain)

**Owner**:
A Person with a current Ownership of a Unit.
_Avoid_: Landlord, property owner (as a role name)

**Owner's Share**:
The fraction of a Unit one Owner holds. The Owner's Shares of a Unit's concurrent Owners sum to exactly 100%.
_Avoid_: Ownership share (the specification uses it for Participation Quota), percentage, stake

**Participation Quota**:
A Unit's slice of a whole building, in basis points (10000 = 100%). It decides what each Unit pays an Association and how much its vote weighs. **Set from one of three bases, never typed as a percentage** (ADR-050): **by area** (the Unit's recorded size), **equal shares**, or **by value** (typed and snapshotted). This entry said "by floor area, by title-deed area or by a fixed share value" until 18 November 2026, when the tool was built: there is no title-deed-area basis, and equal shares - one of the three - was in neither this entry nor ADR-042.
_Avoid_: Ownership share, Unit Entitlement (collides with Entitlement), Owner's Share (that is a slice of a Unit, not of a building)

**Management Mandate**:
The effective-dated agreement under which the Company manages a Unit for its Owner(s). It is Property Management's role on a Unit. A Unit can be let only while it has an active Management Mandate. Units the Company owns itself have a Mandate with the Company as Owner. A change of Owner ends one Mandate and begins another.
_Avoid_: Rental role, management contract, listing

**Representative Owner**:
The one Owner of a jointly owned Unit whom Property Management deals with. They receive all rent and payouts and are billed every charge for the Unit.
_Avoid_: Primary owner, main owner, lead owner

**Management Charge**:
A flat periodic charge the Company bills an Owner for managing their Unit. It is the Company's own revenue. The code and UI call it "Owner Service Charge" until they are renamed.
_Avoid_: Owner Service Charge, service charge, levy

**Service Fee**:
The Company's commission deducted from rent collected on an Owner's Unit.
_Avoid_: Management Charge, commission (ambiguous with sales commission)

**Levy**:
An Owner's apportioned share of an Association's budgeted common costs. It is the Association's money and never the Company's revenue.
_Avoid_: Service charge, Management Charge, dues

### Money

**Book**:
A self-balancing set of accounts for one legal holder of money: the Company, or one Association. Each Book's trial balance closes on its own.
_Avoid_: Ledger (a Book contains a ledger), company books (when an Association is meant)

**Fund**:
A ring-fenced pool of money within a Book, such as an Association's operating fund or reserve fund. It is recorded on every journal line and balances on its own.
_Avoid_: Account, wallet, pot

**Source Document**:
A module's own business document that causes a posting: a rent Invoice, a Levy, an Instalment, a Payment. The Book records which Source Document a posting came from but never depends on it.
_Avoid_: Transaction (overloaded)

### Platform

**Module**:
One independently sellable business line: Property Management, Association Management or Real Estate.
_Avoid_: Product, app, line (in code)

**Shared Capability**:
A working area that any Module may use but that is not sold as a Module: stock and suppliers, HR and payroll.
_Avoid_: Module, add-on (until it is sold as one)

**Utility Provider**:
A water, power or waste company that uses Sukaan's separate utility portal to bill its own customers. It is a different kind of customer from a property Company.
_Avoid_: Utility company (ambiguous with the in-house Utility Charges a Company bills its tenants)

**Role Assignment**:
A dated grant to a User of one role in one Module over one scope (Company, Property, Building, Association or Project). One User may hold many.
_Avoid_: Staff assignment, user role (reserved for the platform-level login type)

**Entitlement**:
A Company's dated right to use a Module. It has a source (plan, add-on, trial, manual override or grandfathered) and a status: five - trial, active, past due, suspended or archived. `read_only` is a sixth that can no longer be set. Every change to it is kept, with who made it and why.
_Avoid_: Licence, subscription (a subscription is what pays for Entitlements)

**Current Use**:
What a Company can do with a Module right now: **full or none**. It follows from the Entitlement's status and never from a date - no date reduces what a Company can do. A Module at none is absent everywhere and refuses every request, GET included. Read-only was withdrawn on 2026-11-16 (Brief 22 item 1, `697ba14`): a row that still holds it reads as full, under the reason word `READ_ONLY_WITHDRAWN`.
_Avoid_: Access level, plan, read-only

**Import Run**:
One upload of a spreadsheet: which sheet, the file's name, how many rows it held, how many records were created, the outcome, and who did it. Create-only, so there is never an update to record. A dry run is not one - it changes nothing.
_Avoid_: Import job, batch (nothing is queued; the upload is answered in the request)

**Settlement Precondition**:
What must be true before a Module can be switched off: that it holds no unsettled money - no undrawn deposit, no outstanding Owner balance, no open Fund position. A switch-off that would strand money is refused, and the refusal names what is unsettled (ADR-058).
_Avoid_: Wind-down Period (withdrawn - that was a state, this is a condition), grace period

## Flagged ambiguities

- "Head office" is a label on a Building. It says nothing about who owns the Units in it.
- "Service charge" has meant the Company's fee in the existing system. It must never be used for a Levy. Resolved: the fee is a **Management Charge** (see ADR-002).
- **Tenant** is a party to a Lease, never a client organisation. The archive reviewed on 24 November uses `Tenant` for a client organisation and "tenancy" for company isolation; in this glossary that is a **Company**, and the P5 guard is a **Company-scope guard**.
