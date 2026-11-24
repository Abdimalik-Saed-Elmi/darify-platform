# Sukaan Platform — Specification

**Date:** 2026-11-07 (Brief 11, section 3)
**Status:** first edition, for the owner to test against and correct.
**What this is:** one document that says what the system is and what it does. The reasoning behind each decision stays in the Architecture Decision Records (ADRs) in `docs/decisions`; this document cross-references them as "(why: ADR-0xx)" and does not repeat them. `docs/decisions/ALL-QUESTIONS-CLOSED.md` is the index of every question asked and how it was closed.

---

## 0. How to read this document

0.1 Every numbered paragraph below is **one claim** about the system. Each can be marked right or wrong on its own. Section 9 holds a blank table for corrections. A claim numbered with a letter (3.4.1a) was inserted after the first draft was checked against the built code; it is a claim like any other.

0.2 Every claim carries one of four status marks:

| Mark | Meaning |
|---|---|
| **[built]** | On the integration line, `phase-0/boundaries`, whose tip is `fcf7f55` (Brief 12). The line carries core, the kernel, Property Management, Association Management, Real Estate, the per-Company switch and the private ACL. |
| **[built, off the main line]** | Retired mark. Until Brief 12 it meant built and reviewed but held on a module branch. Every such claim was landed on `phase-0/boundaries` at `fcf7f55` and is now marked **[built]**; no claim carries this mark. |
| **[decided]** | Agreed by the owner and recorded, not yet in code. |
| **[dormant]** | Built, correct, and taken off the path because it protects production data that does not exist (section 7.1). |

0.3 **There is no production.** The system starts in a new repository with no deployment, no live data and no customers using it. The **code** is not new: it is the predecessor system's tree, so every defect recorded against that code is still real here and every fix for one is still needed; only the data and the deployment are absent. Several things in this document exist only because the earlier plans assumed a live production; they are listed in section 7.1 and nowhere else. (why: ADR-049)

0.3a **Security fixes.** Four security fixes (a Company admin running jobs for another Company; an image proxy with no login; revoked tokens still accepted on optional-auth routes; a cancelled membership staying writable) exist as code with red-then-green tests. Whether they are already in the new repository's first commit is being checked by Brief 11 section 4; until that is confirmed, each is **(fixed on a branch, not yet confirmed on the main line)**. (why: ADR-034 Tier 1, ADR-049 U7)

0.4 **Vocabulary.** The words used here are the project's own (CONTEXT.md). The ones that matter most: a **Unit** is the smallest thing that can be owned, let or sold; a **Person** is a human or organisation known to one Company; **Ownership** is title to a share of a Unit over a date range; a **Mandate** is the agreement under which the Company manages a Unit for its Owner; a **Levy** is an Owner's share of an association's budget; a **Book** is a self-balancing set of accounts for one holder of money; an **Entitlement** is a Company's right to use a Module.

0.5 **Who the customers are.** A **Company** is a client of Sukaan: a management company, an association manager or an estate agency. Each Company's data is its own; two Companies never see each other's records, even when they deal with the same human. (why: ADR-022)

---

## 1. The three business lines

1.0.1 The platform sells three independent business lines (**Modules**): **Property Management**, **Association Management** and **Real Estate**. A Company may hold any one, two or all three. **[built]** for the switching; the modules themselves are described below.

1.0.2 The three lines share one core of property records (section 2) and one money machinery (section 3). A unit known to one line is the same unit in the others. (why: ADR-004, ADR-009)

1.0.3 Alongside the Modules are **Shared Capabilities** that any line may use but that are not sold as Modules: stock and suppliers, HR and payroll, and a point-of-sale area. A separate **utility portal** serves water, power and waste companies, which are a different kind of customer. (why: ADR-011)

### 1.1 Property Management — a month

1.1.1 The Company manages Units for their Owners under a **Management Mandate**, and lets them to **Tenants** under **Leases**. A Unit can be let only while it has an active Mandate. **[decided]** for the Mandate as a record (section 2.7); the letting itself is **[built]**.

1.1.2 At the start of each period the system issues a **rent Invoice** to each Tenant with an active Lease, numbered in sequence (`INV-<YY>-<6 digits>`; receipts `RCP-<year>-<5 digits>`), with a due date taken from the Company's invoice due day. **[built]** (why: ADR-034 Tier 2, M2 and M3)

1.1.3 Tenants pay by cash, bank, mobile money or the WaafiPay gateway. Each **Payment** is allocated to one or more Invoices. A manual payment above what the Invoices owe is refused; a gateway payment that arrives above it is booked, raises a durable alarm and is listed until it is dealt with (3.2.4). A gateway payment whose amount does not match what was asked is refused and marked terminal, not booked. **[built]** (why: ADR-034 Tier 2, M1)

1.1.4 The rent collected belongs to the Owner. The Company deducts its **Service Fee** (a percentage or a fixed amount per rent period) and bills the Owner a flat **Management Charge** per period for managing the Unit. Both are the Company's revenue; the rest of the rent is owed to the Owner and paid out to them. **[built]** (why: ADR-002, ADR-046)

1.1.5 In-house **utility charges** (water, electricity) that the Company bills its own Tenants ride on the rent Invoice. **[built]**

1.1.6 Each Owner receives an **Owner statement** for the period: rent collected on their Units, fees and charges deducted, payouts made, and the balance owed to them. **[built]**

1.1.7 Property Management's monthly outputs are the four the golden master pins: invoice generation, payment allocation, the owner statement and the trial balance. These must stay byte-identical through every structural change of Phase 0. **[built]** (why: ADR-013, ADR-016)

1.1.8 Maintenance requests and Company expenses sit in Property Management for now. Whether they become shared with associations is a later decision. **[built]** (why: ADR-019)

### 1.2 Association Management — a month

1.2.1 An **Association** is the body of Owners of a building whose common costs are shared. The Company manages it, but the money is the Association's, never the Company's. **[built]** (why: ADR-002, ADR-009)

1.2.2 Each Unit in the Association has a **Participation Quota**: its slice of the whole, in basis points (1 to 10,000). The quotas of a building sum to 10,000. A quota is set by floor area, by title-deed area or by a fixed share value; the system stores the result, not the method. **[built]** (why: ADR-042)

1.2.3 The Association has one **budget** per period, created once and never edited, and no two budgets may overlap. A **levy run** apportions the budget across Units by quota, then across each Unit's Owners by Owner's Share, and issues one **Levy** per Owner per Unit, numbered `LVY-<year>-<5 digits>` per Association. A second run for the same period issues nothing; an interrupted run resumes from its stored plan. **[built]**

1.2.4 Owners pay levies by cash, bank or mobile money, recorded by staff. A **levy payment** lands only in the Association's own money account; any other account is refused. It is applied to the Owner's levies **oldest due first** (staff may name which levies, still oldest first among them), and each step is numbered on the statement. A payment larger than what the Owner's levies still owe is **refused**. Each payment gets a receipt `LRC-<year>-<5 digits>`, numbered per Association. **[built]**

1.2.5 Arrears are aged in the Books' buckets (current, 1 to 30, 31 to 60, over 60 days). Reminders go out by SMS on a manual trigger only, and only when the Company's Entitlement allows a write. One **levy notice** is issued per Levy, naming its Association in the title and the issuer line; a receipt is issued per payment. **[built]**

1.2.6 Each Owner receives an **Association owner statement** for a period of whole days: levies, payments with their application order, arrears and credit. A cancelled payment appears as its own line, and a levy reopened by a cancellation is marked reopened with the date. **[built]**

1.2.7 As at any period end, on demand, the **three-way reconciliation** (section 3.8) compares the Association's bank, its fund and what its Owners owe. **[built]** (why: ADR-045)

1.2.8 Governance (meetings, votes, proxies, resolutions, quorum) and reserve-fund modelling are **not built**. The monthly cycle above is the first slice. **[decided]**

1.2.9 Money that is not a levy (bank interest, a refund, an expense paid from the fund, a transfer in) **cannot be recorded** yet. The reconciliation would flag it with no way to resolve it. This is a release gate (section 7.2). **[decided]**

### 1.3 Real Estate — a month

1.3.1 The Company lists a Unit for sale, records offers, takes a deposit, closes the sale, and hands the Unit over to Property Management or to an Association. **[built]**

1.3.2 A **Listing** moves DRAFT → LISTED → UNDER_OFFER → SOLD, or is WITHDRAWN. Staff move it between DRAFT, LISTED and WITHDRAWN; only a Deal moves it to UNDER_OFFER or SOLD. Staff cannot withdraw a listing that is under offer. The asking price (integer cents) is frozen while under offer or sold. An item has at most one open listing. The listing shows whether the Unit is let (**vacant possession** or **subject to tenancy**, and until when) with no tenant identity; an owner-occupier's own lease is not a tenancy for this purpose. **[built]**

1.3.3 A **Deal** moves LISTED → OFFER → RESERVATION → CLOSING → CLOSED, with exits WITHDRAWN, FALLEN_THROUGH and FORFEITED. Every move is requested by name, dated, attributed, and written as a Deal Event in the same transaction as the state change and its money. A Deal can never take two moves from one state. **[built]**

1.3.4 A **deposit** is received when the Deal is reserved. It is refunded if the Deal is withdrawn or falls through, forfeited to the seller if the buyer defaults, and applied to the price at closing. In no case is any of it the Company's income (section 3.2). **[built]**

1.3.5 Before a sale closes the system runs the **double-sale check** (section 4). A hit **blocks** the close; it never warns and carries on. **[built]**

1.3.6 At closing the **title chain** gains a link: the seller's link is end-dated (once, never changed) and the buyer is appended as current owner. The Unit's core **Ownership** does not move at closing; it moves at the **handover** (section 2.8), which follows the close. Until the handover is recorded, a new offer on that Unit still defaults to the old owner as seller, and a resale must name its seller. **[built]**

1.3.7 Brokerage commission, trading and off-plan development accounting, and instalment (Murabaha) plans are **not built**. **[decided]**

### 1.4 What all three lines have in common

1.4.1 Every line writes to the same **Unit History** (section 2.5), so a Unit's full story reads correctly whichever Modules are on. **[built]** (why: ADR-012)

1.4.2 Every line posts money through the same **posting service** into Books (section 3). **[built]** for PM; **[built]** for the other two. (why: ADR-009)

1.4.3 Every line is switched on per Company by an **Entitlement** (section 5), and reads only its own records plus the shared core (section 6).

---

## 2. The shared core

### 2.1 Property, Building, Unit, Plot

2.1.1 A **Property** is a site or parcel of land. It holds zero or more **Buildings** and one or more **Units**. **[built]** (why: ADR-006)

2.1.2 A **Unit** belongs to a Property and optionally to a Building. Its identity never changes. A Unit may be an apartment, shop, office, villa or **Plot** (land with no Building). The Building became optional in Phase 0; the unit-kind list arrives with Real Estate. **[built]** (why: ADR-006, ADR-028)

2.1.3 When a Plot is subdivided or built on, the new Units carry a **lineage** link to the Plot, and the Plot is end-dated, never deleted. **[decided]**

2.1.4 Physical facts stay on the Unit: meter serials, size, room counts, usage purpose, facility links. Rental facts (rents, the Management Charge rate, occupancy) belong to Property Management and move off the Unit (section 7.4, step 9). **[decided]** (why: ADR-005)

2.1.5 Cached counts on a Building (such as its number of Units) may disagree with the real count. The system preserves such disagreements through every structural move and reports them; it does not silently correct them. **[built]** (why: ADR-040 H10)

### 2.2 Address

2.2.1 An **Address** is its own core record, created one per Building. Units carry no address of their own; a Unit's address is its Building's. Two Buildings at the same address get two Address records, never merged. **[built]** (why: ADR-029)

### 2.3 Person and User

2.3.1 A **Person** holds identity: name, title, gender, contact email, phone, ID type and number, passport, nationality, birth date, photo. Tenant, Owner, Buyer, Seller and Association Member are **roles** that reference a Person. **[built]** (why: ADR-003, ADR-026)

2.3.2 A Person belongs to **one Company**. The same human at two Companies is two Persons. No email or phone uniqueness is enforced on Person. **[built]** (why: ADR-022)

2.3.3 A **User** is a login, linked to at most one Person. Its email is for signing in; the Person's email is for contact. The two may differ and are never synced. **[built]** (why: ADR-026)

2.3.4 The Company itself is a Person (an organisation), so it can be the Owner of Units it owns. **[built]**

2.3.5 Duplicates are never merged by guessing. One recorded fact is read: a Tenant profile that the system itself created for an owner-occupier is linked to the Owner's Person when all four of these hold: created by the owner-occupier flow, same Company, same email on a domain not marked fabricated, and the owner-occupied label present. Otherwise the two stay separate and are logged for a later, explicit admin merge. **[built]** (why: ADR-024, ADR-038)

2.3.6 Staff logins (admins, managers, platform staff) have no Person yet. Where a record names who acted, it stores the login id as an opaque value. **[built]**

### 2.4 Ownership and Owner's Share

2.4.1 **Ownership** is core: a Person holds a share of a Unit from a date to a date. It is never deleted; it ends by setting an end date. One core service is the only writer, and every Module may read it. **[built]** (why: ADR-004)

2.4.2 Ownership periods are **half-open**: the end date belongs to the next Owner. A transfer on a day makes the buyer the Owner for that day. **[built]**

2.4.3 **Owner's Share** is one Owner's fraction of a Unit, held in **basis points** (10,000 = 100%). The shares of a Unit's concurrent Owners sum to exactly 10,000. **[built]** (why: ADR-004, ADR-042)

2.4.4 **Joint ownership is modelled but switched off for Property Management**: one active Owner per Unit, backfilled at 10,000. A sale to joint buyers into Property Management is refused; joint buyers into an Association are allowed. **[built]** (why: ADR-004)

2.4.5 Where joint shares do not divide (three siblings), the shares are computed by **largest remainder** from the recorded parts, and the undivided basis point goes to one Owner recorded on the Ownership as the **residual share holder**, where it stays. A share set that was not computed this way, or that names no holder, is refused. Ties beyond the holder go by Person id, so the result is reproducible from the record. **[built]** (why: ADR-004 as amended)

2.4.6 For a jointly owned Unit, Property Management deals with one **Representative Owner**, who receives all rent and payouts and is billed every charge. The other Owners exist for Association voting and Real Estate title. **[decided]** (why: ADR-004 follow-up)

2.4.7 Overlapping Ownerships whose shares do not sum to 10,000 are **reported**, not resolved by "latest wins". **[built]**

### 2.5 Unit History

2.5.1 **Unit History** is a permanent, append-only timeline of **Unit Events** in business language: the date, the type, which Module wrote it, the Persons involved, and a self-contained summary. An event never references a Module's tables, so it still reads when that Module is off. **[built]** (why: ADR-012)

2.5.2 Events are never edited or deleted. An error is fixed by a later **Correction** event. A lease renewal is its own event type, not a correction. **[built]** (why: ADR-012 as amended)

2.5.3 The Phase 0 event set is the minimum that rebuilds today's per-Unit ownership and lease lists: Ownership began, Ownership ended, Leased, Lease terminated, Lease renewed, Correction. **[built]** The new lines add: Role attached and Role detached (which line holds the Unit, and for an Association which one), Title evidence recorded, Chain location changed, Double-sale hold raised and resolved. There is no single "Sold" event: a sale reads as Role detached (Real Estate), Ownership ended, Ownership began, Role attached (the next line), all under one handover reference. The set grows when something reads a new type, never before. **[built]** (why: ADR-032)

2.5.4 Each event may record **who authorised it** (a Person). Backfilled events leave it empty, because history does not say. **[built]** (why: ADR-044)

2.5.5 Who may read which events is decided by role. A Real Estate agent sees ownership events only, never tenancy or arrears. **[decided]**; today the history route is admin-only. (why: ADR-012)

### 2.6 Documents

2.6.1 A core **Document** is the file and its metadata. Each Module keeps its own attachment links (a Lease's papers, a Deal's signed papers, title evidence), and one Document may be linked from several places. **[built]** The decided shape links a Document to core things only (Property, Building, Unit, Person); today the record still links Building, Unit, tenant and lease, and moving the tenant and lease links into Property Management is Phase 0 step 10. **[decided]** (why: ADR-014)

2.6.2 Documents may be **private**. A private Document is stored under a key that reveals neither its filename nor its type, and is read only through a **signed link that expires after 300 seconds**. If signing fails the reader gets nothing, never the raw location. Title evidence and Deal papers are private by design; a public Document offered as title evidence is refused. **[built]** (why: ADR-047 (b))

2.6.3 Building and Unit cover images are public, because they appear on listings. **[built]**

### 2.7 The role tables: how each line holds a Unit

2.7.1 Each line holds a Unit through its own **role table**, effective-dated: Property Management through the **Management Mandate** (and a minimal rental-unit row today), Association Management through **membership** of an Association, Real Estate through an **inventory item** with its Listings. (why: ADR-007)

2.7.2 One core service implements the role rules for all three lines; each Module passes in its own table writes. Role periods are half-open; a detach and the next attach may share a day; rows are never deleted and a re-attach is a new row. A Unit has **at most one active role per Module** at a time, and is in **at most one Association** at a time; an attach inside a past period, a second attach, or a detach before the attach is refused. **[built]**

2.7.3 A Mandate and an Association membership may be active on the same Unit at the same time: a flat can be let by the Company and sit in the building's Association. A Unit under an open Listing cannot be detached from Real Estate. **[built]**

2.7.4 **The Management Mandate** records the Representative Owner, the Service Fee, recurring fees, the Management Charge rate, and the period-apportionment setting (section 3.5). A change of Owner closes the Mandate and opens a new one, copying the fees. Every live Unit gets a Mandate; those whose Owner was never recorded are marked `backfill_assumed`; backfilled historical Mandates carry `fees_are_assumed`. **[decided]**; built in Brief 11 section 8. (why: ADR-007, ADR-023, ADR-025)

### 2.8 How a Unit moves between lines: the handover

2.8.1 A **handover** is recorded after a sale has closed, in one transaction: Real Estate's role is detached, the seller's Ownership ends on the transfer date, the buyer's begins on it, and the Unit's next role is attached: into Property Management (continuing an already-open rental row if the Unit was let while for sale) or into an Association (continuing an existing membership, or joining with the full quota schedule the caller supplies). Any refusal rolls the whole handover back. **[built]**

2.8.2 A handover is **refused** when: the sale is not closed, or has already been handed over; the transfer date is in the future; there is no recorded seller (no active Ownership); it is back-dated behind Invoices already issued under the seller (until the correction path in section 3.5.4 exists); any Invoice for a period before the transfer is still open (utility-only included), or any day of a rent-bearing Lease before the transfer is unbilled; an owner-occupier Lease is still open; the buyers are joint and the target is Property Management; or the buyer has no owner login. The last is labelled a temporary gate, because Owner money is still keyed on the login rather than the Person. **[built]**

2.8.3 After a handover, money for a day **before** the transfer belongs to the seller, at the seller's terms, even when it is posted afterwards. Unposted pre-handover Invoices heal to the right Owner; a late pre-handover rent Payment or Owner Charge is **refused**, and staff record a correction by hand. The tenant portal must hide such Invoices rather than show them and refuse at "Pay". **[built]** for the refusals; **[decided]** for hiding them. (why: ADR-046 M6-Q1)

2.8.4 The handover records a **disclosure** to both parties (whether the Unit is subject to a tenancy, whether a tenant's deposit is held, when the lease ends), with no tenant identity or amounts, even when there is nothing to disclose, so the record proves the check ran. A tenant's move-out damage deduction goes to whoever is Owner at move-out. **[built]** (why: round 6 R6-LR-I-1)

2.8.5 The handover writes Unit Events naming the Association involved by an opaque reference, so the history still names it when the Module is off. **[built]**

---

## 3. Money

### 3.1 Books, Funds, cents and currency

3.1.1 A **Book** is a self-balancing set of accounts for one legal holder of money: the Company's own Book, and one Book per Association. Each trial balance closes on its own. The Book is a reference carried on accounts and journal entries (Company rows carry none; Association rows name their Association), hidden from the frozen responses. **[built]** for the Company; **[built]** for Associations. (why: ADR-009)

3.1.2 An Association's Book holds four accounts: its bank, **Levies Receivable** (an asset), the **Fund** (a liability, held for the Owners) and **Owner Credit** (a liability). A **Fund** is also a dimension: every line in an Association's Book must carry its Fund reference, and debits equal credits per Fund. A Company-Book line may never carry one. There is one Fund per Association today; a reserve fund would be a second. **[built]**

3.1.3 All new money is stored as **integer minor units** (cents). Property Management's older Float fields stay until Phase 1 and are rounded to cents exactly once, at posting. **[built]** (why: ADR-010)

3.1.4 Each Company has **one currency**. A Listing stores the currency at creation beside its price, so a later change cannot re-denominate it. **[built]**

3.1.5 Every Module keeps its own **Source Documents** (rent Invoice, Levy, Payment, Deal Event) and posts through **one posting service**. Journal lines record the source as an opaque reference, never a database link, so Books depends on no Module. **[built]**; the remaining reads Books makes into Module records are what section 7.4 (P2-1) removes.

3.1.6 A journal entry that mixes two Books is refused. Property Management's cash and bank pickers do not show an Association's accounts. **[built]**

### 3.2 Liabilities that are never income

3.2.1 **Rent collected on an Owner's Unit** is owed to the Owner. Only the Service Fee and the Management Charge are the Company's. **[built]** (why: ADR-002)

3.2.2 **Levies and the Association's fund** are the Association's money, in its own Book. They never appear as the Company's income. **[built]** (why: ADR-002, ADR-009)

3.2.3 **A sale deposit** is held as **Buyer Deposits Held**, a liability in the Company's Book (client money held, like a tenant's security deposit). Refund reverses it; forfeiture and closing move it to **Owed to Sellers**, another liability. No posting plan in Real Estate can credit an income account. The payout to the seller, the rest of the price and any commission are not posted yet. **[built]**

3.2.4 **Owner Credit** is a liability to that Owner. For levies: a manual payment above what is owed is refused outright; a gateway payment's excess would go to Owner Credit with an alarm, but no gateway path for levies exists yet (3.7.12). Credit is **held, not applied**: there is no posting yet that applies Owner Credit to a later levy. **[built]** For rent: a manual overpayment is refused; a gateway overpayment raises a durable alarm and is listed on the split-problem report, and no partial refund clears it until Phase 1 fixes the refund path. **[built]** (why: ADR-034 M1, round 5 R5-A2-1)

3.2.5 **A tenant's security deposit** is a liability while held. **[built]**

3.2.6 The kept part of a partial gateway refund is today booked as Company "Other Income". That is a known misposting, pinned and scheduled for Phase 1; the correct treatment keeps it against the Invoice and the Owner. **[built]**, as a known bug. (why: ADR-040 H7)

### 3.3 The Company's revenue

3.3.1 The **Service Fee** is a percentage or a fixed amount per rent period, deducted from rent collected. A fixed fee accrues in proportion to the rent collected and lands exact to the cent once the period is fully paid. **[decided]** for the fixed-fee rule (Phase 1); today's behaviour is pinned as a known bug. (why: ADR-046 M10)

3.3.2 The **Management Charge** is a flat charge per Unit per period, billed to the Owner. The code and screens still call it "Owner Service Charge"; the rename is Phase 1. **[built]** (why: ADR-002)

3.3.3 Nothing in Association Management or Real Estate is Company revenue yet: there is no management fee on an Association and no commission on a sale. Moving money from an Association to the Company needs the controlled posting of section 3.8, which does not exist, and must not be worked around with two unrelated entries. **[decided]** (why: ADR-045 as amended)

### 3.4 Apportionment: two rules, not one

3.4.1 **A periodic apportionment rotates.** A levy run splits the budget by **largest remainder**: each Unit gets the floor of its exact share, and the leftover cents go one at a time to the largest remainders. The larger fractional part always wins; only **ties** rotate, period by period, using the run's recorded residual history, so three equal Owners carry the odd cent in turn and the history makes it auditable. Every share is within one cent of exact. **[built]** (why: ADR-004 as amended)

3.4.1a A levy is **posted when issued**: debit Levies Receivable, credit the Fund, dated the first day of the period, in the same transaction as its number and its record. Nothing is posted to any revenue account, and the Company's Book receives nothing. **[built]** (why: round 6 R6-C-2)

3.4.2 **A standing share does not rotate.** Owner's Shares are a fact of record, so the undivided basis point goes to the recorded **residual share holder** and stays there (section 2.4.5). **[built]**

3.4.3 A levy run goes in one stage: Units by quota, then each Unit's Owners by Owner's Share. A Unit's levy does not depend on who owns it. **[built]**

3.4.4 A **zero** budget records a run with no Levies and posts nothing; a zero-amount Levy is never created. **[built]**

3.4.5 An Owner with no Person refuses the run, naming the Units. **[built]**

3.4.6 A Unit with **no Owner for part of the period** may be **excluded** for that period by a recorded, attributed exclusion with a reason of at least 10 characters. The excluded amount is levied on nobody and posted nowhere; the Association bears the shortfall, which is shown on the run's record and must appear on the Association's own statement. **[built]** for the exclusion; **[decided]** for the statement line. (why: round 7 R7-AS-1)

### 3.5 Period apportionment

3.5.1 Who pays for a period in which the Owner changed is decided by one setting, **`periodApportionment`**, with two values: **whole period** (the Owner on the period's first day pays all of it; the default) or **pro rata** (by days owned). One core function applies the rule; each Module supplies its own setting. **[built]** (why: ADR-046)

3.5.2 For rent, the setting lives on the **Management Mandate**. For levies, it lives on the **Association**. **Associations never read a Mandate's setting**: a Mandate is between an Owner and the manager and governs rent; a levy is between the Association and its Owners. One rule, two charges, each configured where it belongs; there is no fallback and no crossing. **[built]** for the Association; **[decided]** for the Mandate (Brief 11 section 8). (why: ADR-046, round 7 R7-0a)

3.5.3 Membership and quota are taken **on the period's first day**; a change mid-period applies from the next period. Periods are whole UTC days. **[built]**

3.5.4 A **back-dated change of Owner** is allowed only as a correction that reverses and re-posts the Owner side of the open Invoices it covers; if covered rent has already been paid out, it is refused until an Owner-to-Owner transfer is recorded. **[decided]** (Phase 1) (why: ADR-046 M6-Q2)

### 3.6 Numbering

3.6.1 Documents are numbered from one **counter** service in Books, per Company, per kind and per period, with a format each caller supplies. Property Management's rent Invoices and receipts, Association Levies (`LVY-<year of the period>-<5 digits>`) and levy receipts (`LRC-<year>-<5 digits>`) each have their own kind; Association kinds count per Association per year, so two Associations of one Company may both hold `LVY-2026-00001`. A kind is reserved for sale-deposit receipts but none is issued yet. No Module reads another's counter. **[built]**

3.6.2 A number is taken only inside the document's own transaction and never decremented: a refused payment uses no number, and a number consumed by a lost attempt is a gap, never reused. Levy numbers use the **period's** year, so a re-run is deterministic. Double-sale holds are not numbered; the hold id is the reference. **[built]**

3.6.3 Issued numbers are **never renumbered**. Duplicate receipt numbers and random invoice numbers were defects of the predecessor; the fixes are built and ledger-reviewed, and the machinery that would have protected already-issued numbers in a live database is dormant (section 7.1). **[built]** (why: ADR-034, ADR-037)

### 3.7 What refuses, and why

3.7.1 The standing rule is **err toward refusing**: where the system cannot tell that a money movement is right, it refuses and says why, rather than posting and warning. Each refusal below is one claim.

3.7.2 A **gateway payment** whose amount differs from the request is refused and marked terminal; the legacy callback refuses terminal states. **[built]**

3.7.3 A **levy payment** into any account but the Association's own is refused. Levy money is compared exactly, with zero tolerance, because integer cents have no rounding noise. **[built]**

3.7.4 A payment that **names a fully paid Levy** is refused. **Cancelling a gateway levy payment** is refused (refund instead). A cancelled payment's allocations are kept and stop counting; later payments are not re-applied. **[built]**

3.7.5 A **second budget** for a period, a budget that **overlaps** another, a **second levy run** for a period, a run over a **Unit with no Owner** (unless a recorded exclusion covers it), a run over **shares that do not sum to 100%**, and a run against an **Owner with no Person** are all refused before anything is written. A run is marked issued only when every planned Levy exists and their sum plus the excluded amount equals the budget; otherwise it stays "issuing" and raises an alarm. **[built]**

3.7.5a **Books Start Date.** A levy run is refused when the Company has no Books Start Date or the period lies before it; a sale deposit before it is refused whole. A levy payment dated before it moves cash and skips the journal, which is Property Management's older rule. The Association's Book uses the **Company's** start date; a per-Association date is the owner's call. The three behaviours differ and are stated here as built. **[built]** (why: round 6 R6-C-3)

3.7.6 A budget keyed to the wrong period **can be cancelled** by an attributed, append-only cancellation that releases its months, refused once a levy run exists against it. **[decided]** (why: round 7 R7-AS-6)

3.7.7 A **journal entry mixing two Books** is refused. **[built]**

3.7.8 A **sale deposit correction** moves the cash record and the liability together, because one input wrote both. It is allowed only while the deposit is held (reservation or closing), with a reason of at least 10 characters, an amount that differs, does not exceed the agreed price and is whole cents, and a date neither in the future nor before the Deal's last move; it is refused once the Deal is closed or while any hold is unresolved. The original receipt entry is never edited. A **downward** correction the account cannot cover is refused by default; it may be allowed with an explicit, attributed **acknowledgement of shortfall** on the Deal Event and a durable alarm row, because the money being removed never existed and a refusal would keep books that are already wrong. **[built]** for the refusal; **[decided]** for the acknowledged path. (why: round 7 R7-SA-4)

3.7.9 A **Deal move the state machine does not list** is refused. A sale **cannot close** while a double-sale hold is open or upheld, while the seller is not the chain's current title holder, or while the Unit has no usable title chain (section 4). **[built]**

3.7.10 A **forfeiture** today runs the full double-sale check, so a deal with no title chain cannot be forfeited. The decided rule is narrower: forfeiture needs only **no open hold**, because no title moves at a forfeiture, only money. **[built]** as the wide check; **[decided]** as the narrow one. (why: round 7 R7-SA-7)

3.7.11 On a **handed-over Unit**, late money for a pre-handover day is refused (section 2.8.3). A WaafiPay initiation on an Invoice that carries pre-handover rent is refused even if only a utility share is unpaid. **[built]**

3.7.12 A **gateway payment** of levy money is not possible yet: the gateway transaction record requires a rent Invoice and a Tenant, so a module-neutral link must exist first. **[decided]**

3.7.13 A **Books Start Date** change that would orphan posted entries is refused, naming the count and the date. **[built]**

3.7.14 A swallowed posting failure **raises an alarm** rather than passing silently. **[built]** (why: ADR-034 Tier 2, M4 in part)

### 3.8 The reconciliation and the four controls

3.8.1 Ring-fenced Association money is protected by **four controls**, not by the database: (1) one writer for the Association's money, enforced by the architecture test; (2) the invariant checked inside each posting's transaction, that a movement out of the Association is matched to an approved fee line, reimbursement or resolution; (3) an out-of-band re-check that alarms and shares no code with (2); (4) the three-way reconciliation. All four must exist before any Association money is live. Today **(1) and (4)** are built; **(2) and (3)** are not, and until (2) exists no money can move between an Association and the Company at all. **[built]** / **[decided]** (why: ADR-045)

3.8.1.1 **What control (1) covers, and what it did not until 16 November 2026.** It is `ASSOC_MONEY_WRITERS` in `src/architecture/money-writers.ts`: a create of `Levy`, `LevyAllocation`, `LevyPayment` or `LevyRun` anywhere outside the Association's two money-writing services fails the build, by name, and every such site is on `KNOWN_MONEY_WRITERS` with a written basis. Before that date this paragraph claimed control (1) was built when it was not. What existed was one writer for `AssocUnit` and `ParticipationQuota` — the Association's **roles and quotas, not its money** — and a money-writer register whose eight models were every one of them Property Management's. **A new writer of Association money was caught by nothing.** The claim is recorded here rather than quietly replaced, because the fault was not the missing control: it was a specification that said a control existed, so nobody went looking for eleven days. **[built]** (why: ADR-045; the owner's ruling 3 of 16 November 2026, 20:30)

3.8.2 The **three-way reconciliation**, per Association as at a period end: **bank = fund − arrears + owner credit**, which is ADR-045's "bank equals the funds equals what the Owners owe or are owed" written in the four accounts of the Book. Every run prints all four terms and the difference, matched or not. It runs on demand, over whole UTC days, and ties the Books to the Association's own documents: receivable to arrears; owner credit to unapplied payments; the cash record to the Books' bank; the fund to levies issued; the bank to payments received; every run complete and every levy belonging to a counted run; no levy over-applied; levy numbers exactly 1 to the counter with none missing or duplicated. The cash side sums the account's transactions, not a stored balance. A difference of one cent is a mismatch. **[built]** (why: round 6 R6-C-2)

3.8.3 A mismatch raises a durable alarm row. A mismatch is resolved only by a later **matched** run; it cannot be cleared by assertion. **[built]**

3.8.4 Any cash movement on an Association's account that no levy payment wrote is flagged as **foreign cash**; and every other reference type into such an account is refused. This is why non-levy money is a release gate (section 7.2). **[built]**

3.8.5 There is **no period close** yet. When one is built, it reads the latest reconciliation and refuses unless it is matched. **[decided]**

3.8.6 The bank side is read from the Books, not from a bank statement; no bank-statement import exists. **[built]**, as a known limit.

### 3.9 Statements and corrections

3.9.1 A levy is posted on its **period start**; a payment on the day it was **paid**. The statement and the reconciliation count the same dates. **[built]** Credit applied to a later levy would be posted on that levy's period start, but no such posting exists yet (3.2.4). **[decided]**

3.9.1a The reconciliation states what it **cannot** catch: a payment recorded twice, or an amount mis-keyed on entry, because one input writes the document, the cash and the journal together. Only a bank-statement import would catch those, and none exists. **[built]**, as a stated limit.

3.9.2 A **cancelled levy payment** is reversed, and its replacement is posted no earlier than the reversal, so closed balances between the two dates do not move. The receipt keeps the Owner's paid date, and the statement labels the line. **[built]**

3.9.3 **Historical over-charges** found by the fixed-fee bug are refunded in Phase 1 as dated correction documents; old rows are never recomputed. **[decided]** (why: ADR-046 M10-Q2)

3.9.4 The **owner ledger** today rewrites history on correction. The period lock and immutable statements that fix this are Phase 1. **[built]**, as a known bug. (why: ADR-034)

---

## 4. Title evidence and double-sale detection

### 4.1 The title chain

4.1.1 Each Unit has **at most one title chain**: an ordered sequence of **links**, each naming an owner (a Person), when they acquired title and when they gave it up, with a date precision (day, month or year). A second chain for a Unit is refused. **[built]**

4.1.2 Links and evidence are **append-only**: no edit or delete. A change to the plot's identification (plot number, parcel number, description, coordinates, address) is allowed and recorded before and after in Unit History, and every value the chain has **ever** held is compared, not only the current one. **[built]**

4.1.3 **Evidence** on a link (sale deed, witness, elders' approval, municipal approval, tax receipt, coordinate survey, identity document) counts toward the score only when it is backed by a stored, undeleted, private Document. Only a **sale deed** satisfies "transfer documents". One transfer's deed and its witnesses may share one paper; any other reuse of a paper makes it back none of its items. A **witness** counts once, only with an identity number on their Person and a stored identity document, and never if they are that transfer's buyer or seller. Evidence dated more than a day in the future is refused. **[built]**

4.1.4 At closing, the seller's link gets its relinquished date **once**; a recorded date is never changed. **[built]**

### 4.2 The completeness score

4.2.1 A chain has a **completeness score** out of 100, deterministic and explainable: current owner 10, prior owner 10, every owner dated 10, no gap or overlap of more than 31 days 5, every owner identified by ID or passport 10, a document behind every transfer 10, at least two identified witnesses per transfer 10, elders' approval 10, municipal approval 10, tax receipt since the current owner 5, coordinates that count as location evidence 5, plot or parcel or address identified 5. Each unmet check says in words what is missing. The weights were set by the builders and are the owner's to confirm with a conveyancer. **[built]** (why: round 6 R6-H-2)

4.2.2 Grades: 80 and above **well evidenced**; 50 to 79 **partly evidenced**; 1 to 49 **poorly evidenced**; 0 **no evidence**. **[built]**

4.2.3 The score reads no clock: a tax receipt is current when dated on or after the current owner's acquisition, not "this year". **[built]**

### 4.3 The double-sale check

4.3.1 The check runs **before a sale closes**, against every other title chain of the Company, read in one pass. It refuses to close while any of these is unresolved:
- **same Unit**: the Unit is in another live sale, or was sold to someone the chain never shows receiving title;
- **same coordinates**: another chain's location is within the radius (section 4.4);
- **same plot**: another chain has the same parcel or plot number, or a description with the same numbers and at least half its words in common;
- **same address**: another chain names the same Address or one that normalises to the same text;
- **shared owner** (section 4.5);
- **no title chain**: the Unit has no chain, or one with no owner or nothing that places the plot, so the checks above could not run;
- **seller not title holder**: the deal's seller is not the chain's current owner;
- **same unit number**: another Unit in the same Building has the same normalised number.
**[built]**

4.3.2 A sale cannot close while **the seller is not the chain's current owner**. The old owner selling again is refused; the buyer's resale closes. This was the most important defect found in review and is fixed. **[built]**

4.3.3 **People, not logins, are compared.** Two Persons are "possibly the same human" when they are the same Person, share an identity number (national ID or passport, compared as one set, ignoring values under 4 characters and placeholders), or, with no identity numbers to tell them apart, have the same normalised name (at least two words after Somali normalisation) or phone. Different identity numbers overrule a name match. A name alone or a phone alone is "cannot be ruled out", never "clear". **[built]**

4.3.4 Within one Building, plot numbers are not compared (flats share one), and the developer who is first owner on both chains is not a shared owner. **[built]**

4.3.5 Two genuinely different districts veto a plot-number match. **[built]**

4.3.6 The Company's own Person is excluded from the shared-owner check. **[built]**

### 4.4 Location

4.4.1 Two coordinate readings closer than **15 metres** are the same place. The radius is exactly 15 m, never widened, with no cap. **[built]**

4.4.2 Coordinates count as location evidence **only** when recorded to **4 or more decimal places** and, where an accuracy is stated, that accuracy is **15 m or better**. A reading with no stated precision counts as **no** location evidence. Coarse coordinates are not weak evidence; they are no evidence. **[built]** (why: round 7, N-1)

4.4.3 When a chain's coordinates do not qualify, the location check is **dropped for that chain in both directions**, and the other checks decide. A chain placed **only** by coarse coordinates is held as "no title chain" rather than closing uncompared. **[built]**

4.4.4 The API takes the precision as an explicit **`coordinateDecimals`** and otherwise falls back to the decimals of the value as typed. The **web form does not yet send it**; a JSON number drops trailing zeros, so an accurate reading entered as 2.0470 would be read as 3 decimals and discarded. That is a missed match, the expensive direction. The web field is a release gate (section 7.2). **[built]** for the API; **[decided]** for the form.

4.4.5 A country bounding box is enforced for a Company whose country is Somalia; other countries are unchecked. **[built]**

### 4.5 The shared-owner rule

4.5.1 An owner who appears on both chains, **prior or current**, and who **gave up title on at least one of them**, matches **whatever the dates**. Selling, waiting years and selling again is the textbook double sale. **[built]** (why: round 7 R7-H-1, R7-SA-1 (b))

4.5.2 An owner still **current on both** chains has sold neither; that is a person who owns two Units, and it matches **only when the two acquisition dates are close** (within 30 days, widened by the dates' precision: 31 days for a month-precision date, 366 for a year). On a realistic clean book this narrowing took held sales from 30 of 120 to 0 of 120 while still catching both known double-sale patterns. **[built]**

4.5.3 **The subdivider rule.** A developer who split one parcel and sold 80 plots shares an owner with every one of them, and the rule as built holds 80 of 120 sales on such a book. The decided fix: the shared-owner rule is a **proxy** for "these two chains might be the same land", so it fires **only when location or plot identity does not already distinguish the chains**. Two chains with usable coordinates 500 m apart are different land; a shared owner proves nothing about them. Hold rates must be measured before and after, with the known cases still caught. **[decided]**, **not built**. (why: round 7 R7-SA-8)

4.5.4 Also decided and not built: no hold when the shared owner's other link was itself recorded by a **closed system sale**, because that resale was already checked once. **[decided]**

### 4.6 Holds and resolution

4.6.1 A hit writes a **hold** that records everything matched, both parties, both chains and the dates, in a self-contained printable record. The hold is written even when the caller's transaction rolls back. A retried close finds the same hold and is refused again; the same hits never make a second hold. **[built]**

4.6.2 A hold is lifted only by an explicit, attributed, dated **resolution**, made once, with a note of at least 20 characters, dated not in the future and not more than a day before the hold. **Upheld** blocks that deal permanently; **cleared** clears exactly the keys that matched, for that deal, and does not outlive a change in the other side's sales. A hold blocks unless it is resolved and cleared; any missing field fails closed. **[built]**

4.6.3 **Nobody clears their own hold.** Clearing is refused to the user who opened the deal, any user who moved it, the user who raised the hold, and the buyer's and seller's Persons; people are compared, not logins, so two logins for one human are one human, and a login with no Person cannot clear at all. In a two-admin Company where both touched the deal, only a third admin or platform staff can clear it. That escalation is the design: a double-sale hold is the most consequential irreversible decision in the system. Upholding is open to anyone. **[built]** (why: round 7 R7-SA-3)

4.6.4 A hold is a hold, not a warning: there is no "proceed anyway". **[built]**

### 4.7 Who may see title evidence

4.7.1 Today any Company user who can open the Unit sees its title evidence through a signed link. The decided rule is that a **witness's identity scan is visible to sales roles only**, because module gating and role scoping are different things and a witness never agreed to be seen by every clerk. This is a release gate (section 7.2). **[built]** / **[decided]** (why: round 7 R7-AC-1)

---

## 5. Entitlements and permissions

### 5.1 The Entitlement record

5.1.1 An **Entitlement** is one Company's dated right to one Module. It has a **source**: plan, add-on, trial, manual override or grandfathered. **[built]** (why: ADR-043)

5.1.2 It has one of **six statuses**: trial (full use until a date), active (full), past due (full, with a warning), read-only (data visible, nothing written), suspended (shown locked, no use) and archived (ended, data kept). Phase 0 writes only **active** and **read-only**; the rest arrive with billing. **[built]**

5.1.3 Every change writes an **append-only Entitlement Change** row in the same transaction: before and after, the actor, a required reason, and an optional payment reference. Rows are never updated or deleted; the architecture test forbids it. The audit log is not this record, because it can be soft-deleted. **[built]**

5.1.4 **Only platform staff write Entitlements.** A Company administrator can never grant their own Company a Module; an Entitlement is the record of what was sold, and nobody sells themselves a module. **[built]** (why: ADR-027, round 7 R7-SW-1)

5.1.5 Property Management is in the catalogue but **not switched**: it is on for every Company, and its Entitlement backfill is not built. **[built]** (why: ADR-027)

### 5.2 Current Use

5.2.1 **Current Use** is what a Company can do with a Module **right now**: full, read-only or none. It is **derived** from status, dates and any override by one function, never stored, and every check calls that one function. **[built]** (why: ADR-043)

### 5.3 The permission layers

5.3.1 Every request into a Module passes these layers in order, read fresh with no cache:
- **layer 0** — has this deployment released the Module at all (an operator setting; every new Module is off until the operator turns it on);
- **layer 1** — the Company's Entitlement, as Current Use (none refuses as `MODULE_DISABLED`; read-only plus a write refuses as `MODULE_READ_ONLY`);
- **layer 2** — the user's module access, granted by the Company's administrator (`MODULE_ACCESS_NOT_GRANTED`);
- **layer 3** — the user's role within the Module (`INSUFFICIENT_PERMISSIONS`);
- **layer 4** — record scope: each Module's own check that the record belongs to the caller's Company and scope; a record out of scope answers **404**, so nothing is revealed.
**[built]**

5.3.2 A request is a **read** when its method is GET, HEAD or OPTIONS; everything else is a write. **[built]**

5.3.3 With no module-access row, a Company's **administrators** may enter a Module and every other user may not; a row decides either way. Access is granted to admin and manager logins only; a grant is refused while the Company's Current Use is none, and a revoke is always allowed. The administrator's module-access screen is itself ungated, so it works while a Module is off. **[built]**

5.3.3a At layer 4 in Real Estate, Company and platform administrators act Company-wide; any other user is limited to their assigned Buildings, and a Unit in no Building is out of scope. In Association Management a payment must belong to the Association named and the payer must be a Person of the Company. **[built]**

5.3.4 Services and jobs, which have no user, ask layers 0 and 1 only. The levy reminder job checks the Company's Entitlement, so a suspended Company's Owners get no reminders. **[built]**

5.3.5 Today every Association and Real Estate route is **admin-only** at layer 3. Finer roles (treasurer, sales agent, certifier, second signatory) arrive with Role Assignments (section 5.5). **[built]**

### 5.4 A Company without a Module

5.4.1 The Module is **hidden, not shown locked**. It is out of the sidebar, off the dashboard, out of search, out of reports and out of the quick actions; a building page does not list the business line at all. **[built]** (why: **ADR-008 superseded by the owner's ruling of 16 November 2026**, `PLATFORM.md` §4: *"A company that does not have Association Management should not see Association Management. Not greyed out, not read-only, not explained - gone... A product that shows you three doors and locks two of them is a product that reminds you twice a day of what you did not buy."* The previous rule - shown locked, so the company could see it existed and could be bought - stood from ADR-008 until that note.)

5.4.1a **Two states, as far as a Company is concerned: On and Off.** "Read only" is withdrawn as a company-facing state: it was a wind-down idea that became a permanent half-state. A row that still holds it reads as **on**, so that withdrawing it took nothing away from anybody, and those companies are listed for a person to decide. **[built]**

5.4.1b **Off never deletes anything, and nothing switches itself off.** Every record stays where it is, and switching the Module back on brings it all back untouched: off is a curtain, not a fire. No date reduces what a Company can do - a finished trial and a passed end date both leave the Module on, and a person decides, with a reason and a name against it. **[built]** (why: the owner, 16 November 2026: *"A company would arrive on Monday to a product that had taken itself away over the weekend... Nothing in this system ever reduces what a paying company can do without a person deciding it and a record of who decided."*)

5.4.2 The Module's **data is not reachable** by any route. With Current Use none, an Association's bank account looked up by id, its statement, its ledger-account history, its journal entries, and its audit, message and SMS rows all answer 404 from Property Management's screens. The module is a feature; the data is another line's money, and a Company that has not bought the line does not see it. The one deliberate exception is **Unit History**, which is not gated and still shows the events an Association wrote, because history must survive any Module being off. **[built]** (why: ADR-008 as amended by round 7 R7-SW-2 and superseded in 5.4.1; ADR-012)

5.4.3 The catalogue names the traces each Module leaves in platform records (audit entity types, SMS entity types) and in Books (its Book-reference prefix), so platform and Books can hide them without reading the Module. A test fails if a Module writes a trace the catalogue does not list. **[built]**

### 5.5 Roles and who holds the switches

5.5.1 Permissions are **Role Assignments**: a dated grant to a User of one role in one Module over one scope (Company, Property, Building, Association or Project). One User may hold many. The roles per Module are a fixed set in code. Second-signature approval is a role plus a threshold. **[decided]**; Phase 0 step 11. (why: ADR-015)

5.5.2 Company administrators keep their access through their **login type** in Phase 0; explicit Role Assignments for them are Phase 1. Existing building-manager assignments are backfilled as Property Management Role Assignments. **[decided]** (why: ADR-031)

5.5.3 **Manager scope is not yet enforced** on about 14 controllers: a building manager can reach other buildings' records. This is a known defect, fixed in Phase 1 together with the service-layer role checks, with the client told that manager scope is tightening. **[built]**, as a known defect. (why: ADR-034 Tier 3, S3)

5.5.4 A **cancelled membership** keeps access until its end date; immediate revocation is deactivating the Company. **[built]** (why: ADR-047 (e))

### 5.6 Switching a Module off

5.6.1 ~~Switching a Module off starts a **wind-down period** (60 days, set in the catalogue). During it, collections against existing documents, Owner payouts, deposit refunds and reversals are allowed; new documents, Leases, Mandates and every scheduled job stop at once. After it, the Module is read-only.~~ **Withdrawn 16 November 2026** with the half-state it rested on: off is immediate and complete, and a Company that needs its data out of a switched-off Module is **exported by platform staff** - one named task on our side rather than a permanent state in their product. The other Modules keep working, cross-module views freeze the switched-off portion at the switch-off date, and Unit History stays complete. Switching back on resumes where it stopped. **[decided]**; Phase 1. Today a switched-off Property Management reuses the whole-Company read-only lock. (why: ADR-008, ADR-027)

---

## 6. The areas: what may read what

### 6.1 The areas

6.1.1 The code and the database are divided into **areas**, each owning a set of collections and code. On MongoDB there are no schemas or grants; the boundaries are enforced by an **architecture test** that parses the schema and the import graph on every commit, and by native indexes where one exists. **[built]** (why: ADR-001, ADR-020)

6.1.2 The areas are:
- **kernel** — machinery with no business meaning: the database client, loggers, error types, company context, the audit writer and its log, storage client, money helpers;
- **core** — the things being managed: Property, Building, Unit, Address, Person, Ownership, Unit History, Document, Facility, the unit-type catalogue;
- **platform** — who manages them: Company, User, settings, branding, messaging, Role Assignments, the Entitlement store;
- **books** — the shared money machinery: ledger, Books, Funds, money accounts, payment rails, document numbering;
- **billing** — Sukaan charging Companies for subscriptions: the plan catalogue;
- **pm**, **assoc**, **sales** — the three Modules;
- **stock**, **hr**, **shop**, **utility** — the Shared Capabilities and the utility portal.
**[built]** for all but kernel; **[decided]** for kernel (Brief 11 section 5). (why: ADR-009, ADR-011, ADR-019)

### 6.2 The reading rules

6.2.1 The target layering is: **kernel reads nothing; core reads kernel; platform reads kernel and core; Modules read kernel, core, platform, books, stock and hr.** Under it, platform may read core, which is what the user screens need when they change a Person's details. **[decided]**; Brief 11 section 5. (why: ADR-019 as amended, round 5 R5-B-6)

6.2.2 Until the kernel split lands, the rule in force is **platform reads nothing**, with one named exception: a three-function port through which the user screens update Person identity. Eight older platform-to-core crossings are frozen and may only shrink. The kernel split retires the port and makes them ordinary downward reads. **[built]** (why: ADR-019, ADR-041)

6.2.3 **Books reads no Module.** Journal lines reference their source opaquely. Books' remaining reconciliation reads of Module documents (107 allowlist entries, 143 call sites in 17 files, 10 writes and 6 indirect write paths) are tolerated on a shrink-only allowlist and are removed by the **books inversion** (section 7.4, P2-1). No Association code merges to the main line until that is done. **[built]** as the allowlist; **[decided]** as the inversion. (why: ADR-009, ADR-041 (h))

6.2.4 **Modules never read each other.** Property Management does not read Association Management or Real Estate, and they do not read it or each other. Where two Modules must agree on a Unit (a handover), core does the work and each Module passes in its own writes. **[built]** (why: ADR-041 (c))

6.2.5 **Stock and hr** may be read by any Module, the utility portal and the shop; they read no Module. Stock and hr do not read each other. **[built]** (why: ADR-041 (d))

6.2.6 **Core reads nothing with module meaning.** Core never asks whether a Unit is occupied; occupancy is a Property Management fact. **[built]** (why: ADR-005)

6.2.7 The audit log stores the type and id of what it describes as **opaque values**, so platform depends on no Module. Journal-line dimensions that point at core stay typed; those that point at a Module are opaque. **[built]** (why: ADR-019, ADR-041 (g))

### 6.3 Why the lines fall there

6.3.1 Core is about **what** is managed; platform is about **who** manages it and the machinery for doing so. They change for different reasons. (why: ADR-019)

6.3.2 Books is its own area because all three lines post money, and the Company's trial balance must close as **one Book**; a ledger per Module would break that. (why: ADR-009)

6.3.3 Role Assignments and the Entitlement store live in platform, not in a Module or billing, because every Module must read its own grants and run the layer-1 check without reading billing. (why: ADR-041 (a), (b))

6.3.4 Existing collections keep their names; only new collections carry an area prefix. The prefix enforces nothing; the test does. (why: ADR-021)

### 6.4 The architecture test

6.4.1 The test checks **stored link fields** in the schema and **imports** in the code. It ignores the mirror lists the database driver requires, but snapshots the current set so that a **new** mirror fails the build. **[built]** (why: ADR-020)

6.4.2 Known violations live on **allowlists that may only shrink**. An entry may be removed only because an accepted rule now permits the crossing; one may be added only as a snapshot of crossings newly brought under the check, with a **threshold written down before counting**. Every revision re-proves both failure modes with fresh edits by someone other than its author. **[built]** (why: ADR-041)

6.4.3 Reads made through the driver's nested includes are **not yet followed**. 21 such hidden crossings are known (9 of them core reading pm); they are findings with a named Phase 1 task, not a tolerated snapshot. **[built]**, as a known gap. (why: ADR-041 (k), round 7 R7-GU-1)

6.4.4 Routes, reports, exports and jobs are not yet checked; 60 unmapped files are listed shrink-only and a new unmapped file fails. Mapping them is Phase 1. **[built]**

6.4.5 The **non-weakening rule** and the **independent review** of every change to the test's rules are unchanged by the re-baseline. **[built]** (why: ADR-049)

---

## 7. What is deliberately not built yet

### 7.1 Dormant production machinery

7.1.1 The following exists, is correct, and is **off the path** because it protects a live database that does not exist. Nothing is deleted. Each item's exact reactivation condition is in `docs/decisions/ADR-049-no-production-re-baseline.md` (sixteen dormant items), and Brief 11 section 10 writes the full inventory with the time to reactivate each. Three triggers cover them: **the first import of real data** (the client's spreadsheets or the predecessor's database); **the first upgrade of a live installation** (a deploy to a machine that already holds this system's records); and **the first time old public uploads are brought into a bucket this system serves**. **[dormant]** (why: ADR-049)

7.1.2 Dormant on the first import or upgrade: the **uniqueness cutoff** and **release window** that `indexes-up` requires; the **partial unique indexes** (they let an index coexist with historical duplicates); the **duplicate survey**, the **counter-floor survey** and the **gateway-overpayment survey**; the **data remediation operation** (issued numbers never renumbered); the **anonymisation procedure** and its one-snapshot rule; the **bake log** and "one cutover, rehearsed first"; the month-end deploy blackout; the restore-from-backup rehearsal that gates a collection rename. Dormant until old public objects exist: the **ACL-change script** that makes them private. **[dormant]**

7.1.3 **Void**, because they gated on a production that does not exist: the deploy gate on cutting the integration branch; the production-baseline gate on steps 8 and 9 (which start now); the anonymisation and data-protection gates on taking a snapshot (the data-protection question returns, as a question about the import itself, at the first import); the hot-fix-on-live-code and two-step cutover plans; the "production bucket confirmed" and "production dry run" preconditions on the private-ACL gate. The golden master's baseline is, and always was in practice, the demo seed run. **[dormant]** (why: ADR-049)

7.1.4 **Unchanged** by the re-baseline: the golden master, the architecture test, the ledger review of every money change, the independent review of the contract, the pre-registered thresholds, the shrink-only allowlists. None depended on production. **[built]**

7.1.5 **Not a default to accept:** four database credentials sit in the history of the predecessor repository. A new repository does not un-leak them; rotating them is the owner's item and is unrelated to deployment. (why: ADR-047 (a))

### 7.2 Release gates for the first real data

7.2.1 Each of the following must be true before the named Module meets real data. They are gate items, not intentions.

7.2.2 **Private title evidence (Real Estate).** Title evidence and Deal papers are private with signed links (section 2.6.2). The code is built; the gate is that this code is on the line the module ships from. The script that would make already-public objects private is dormant until such objects exist. Making every other upload private (tenant photos, cover images aside) is estimated at about nine engineer-days and is not built. **[built]** (why: round 6 R6-H-6, ADR-049 U9, U10)

7.2.3 **Witness identity scans scoped to sales roles (Real Estate).** Section 4.7.1. **[decided]** (why: round 7 R7-AC-1)

7.2.4 **Non-levy Association money (Association Management).** An Association receipt and expense document, with its own posting and reconciliation term, so bank interest, refunds, transfers in and expenses paid from the fund can be recorded. An Association cannot go live holding levy money only. **[decided]** (why: round 7 R7-AS-4)

7.2.5 **The web precision field (Real Estate).** The title form sends `coordinateDecimals` (or the coordinates as strings), so an accurate reading is never silently discarded. **[decided]** (why: round 7 R7-SA-11)

7.2.6 **The four money controls (Association Management).** Controls 2 and 3 of section 3.8.1 exist with tests that inject a violation each earlier control would miss. **[decided]** (why: ADR-045, P2-2)

### 7.3 Decided, not built: the round 7 consequences

7.3.1 The subdivider rule (4.5.3) and the closed-system-sale filter (4.5.4). **[decided]**

7.3.2 The acknowledged downward deposit correction (3.7.8). **[decided]**

7.3.3 Forfeiture needing only "no open hold" (3.7.10). **[decided]**

7.3.4 Budget cancellation (3.7.6). **[decided]**

7.3.5 Pre-handover Invoices hidden from the tenant portal (2.8.3). **[decided]**

7.3.6 The excluded Unit's shortfall on the Association's statement (3.4.6). **[decided]**

7.3.7 ~~ADR-008 amended to say the module is shown locked and its data is not reachable (5.4.2).~~ **Superseded 16 November 2026**: the module is **hidden**, two states only, and nothing switches itself off (5.4.1, 5.4.1a, 5.4.1b). **[built]**

7.3.8 A named Phase 1 task, with an owner and the count, for the 21 hidden cross-area reads (6.4.3). **[decided]**

7.3.9 None of 7.3.1 to 7.3.8 is current behaviour. They were Brief 10's build list, and Brief 10 never ran; Brief 11 carries only the ADR-046 gap close (3.5.2). If a Brief 11 section lands one of them, its mark changes in the next edition.

### 7.4 The remaining Phase 0 steps and the two prerequisites

7.4.1 **The integration line** is cut from the fresh repository and carries the harness, the architecture test, the compatibility shim, steps 3 to 7 (Property, Address, Person, Ownership, Unit History) and the Property Management money fixes. **[built]** (Brief 11 section 4)

7.4.2 **The kernel split** (6.2.1) maps the machinery files in place, retires the port and its pinning, and resolves the compatibility shim into two correctly placed files. Eight to fourteen engineer-days. **[decided]** (Brief 11 section 5)

7.4.3 **P2-1, the books inversion** (6.2.3): each Module posts what Books needs and provides its subledger balances through a port; Books' allowlist reaches zero; catch-up, opening balances, analysis views and re-post give the same outputs; each former Books write is made by the owning Module in the same transaction as its posting. Twelve to twenty-one engineer-days (an earlier count said ten and a half to eighteen), in slices, each ledger-reviewed, and the acceptance run uses the demo seed plus fixtures for every document type, since there is no snapshot. **Association Management and Real Estate merge to the main line only after this.** **[decided]** (Brief 11 section 6)

7.4.4 **Step 8, the Management Mandate** (2.7.4), with `periodApportionment` on it governing rent. **[decided]** (Brief 11 section 8)

7.4.5 **Step 9, the rental fields** move off the Unit into Property Management's rental row behind frozen responses, with every cached count checked before and after. **[decided]** (Brief 11 section 7)

7.4.6 Steps 10 to 13: document attachment split, Role Assignments, the Entitlement backfill for Property Management, and the clean-up drops of superseded fields. **[decided]**

7.4.7 **Every existing API response is frozen** through Phase 0: the same shape, values and accepted input, rebuilt by one named compatibility shim. At the end of Phase 1 the owner decides whether to keep the shim or move the web app to the new shapes. **[built]** (why: ADR-018)

### 7.5 Phase 1 and later

7.5.1 Phase 1 items, each already written down: the collection rename (conditional); following nested reads and mapping routes, reports, exports and jobs, including the 21 hidden crossings; Owner money keyed on the Person rather than the login, which retires the owner-login gate on handovers; manager scope; the unlinked-login admin screen; a shared token blacklist; one sanitisation path; the period lock and immutable owner statements; posting made whole; corrections using the Invoice's period; rounding once and a fixed fee charged once; utility charges released on cancellation; partial gateway refunds; one currency per Company enforced; Property Management money to integer cents; "Owner Service Charge" renamed; the wind-down period; staff Persons; the kept part of a partial refund rebooked. **[decided]** (`docs/plans/PHASE-1-tasks.md`)

7.5.2 Phase 2 and 3: joint ownership switched on for Property Management; Association governance; work orders and expenses shared or separate; a levy gateway flow (which first needs a gateway transaction record that does not require a rent Invoice and a Tenant); applying Owner Credit to a later levy; a supplementary levy; an Association period close; a bank-statement import; the seller payout and the rest of the price on a sale; Real Estate P&L shapes, commission and instalment plans; the unit-kind list and Plot subdivision. **[decided]**

7.5.3 Known live defects in this code that no Brief 11 section fixes, each recorded in `docs/findings/EXISTING-DEFECTS.md`: the company screen cannot create a tenant login (O7); a Company may be silently disabled if a path omits its active flag (C4); the PDF templates ask for a font by a name that matches nothing, so every PDF renders in a fallback. **[built]**, as known defects.

7.5.5 **What Phase 0 explicitly does not do:** fix the defects in `EXISTING-DEFECTS.md` beyond Tier 1 and Tier 2; convert Property Management's money to cents; rename the Owner Service Charge on screen; switch on joint-owner behaviour; deduplicate Persons beyond the four-condition link; give Company admins Role Assignments; change any existing API response. (why: `docs/plans/PHASE-0-plan.md`)

---

## 8. Appendix: identifiers

8.1 **Repositories.** `sukaan-api` (the server) and `sukaan-web` (the web app), both fresh. `sukaan-api` `main` is `bb33179`.

8.2 **The main line.** `phase-0/boundaries`, cut by Brief 11 section 4 from `main` plus the rehearsal's 25 commits (`spike/p0-boundaries-rehearsal`, `628cf7d`) plus Tier 2 (`spike/three-lines-base`, `9043585`). Its tip is `fcf7f55` (Brief 12 integration): it also carries the kernel split, step 8 (Mandates), step 9 (Rental Profiles), P2-1 slices 1 to 4, the per-Company switch, the private ACL, the Association and Real Estate modules (the former module line `spike/b9-integration` at `4c4008d`) and the round 7 branch. On `fcf7f55`: golden master 31/31 identical, database suites 16/16 live (139/139 passed, 0 skipped), unit tests 1,639 passed and 0 failed, tsc clean, architecture test 135/135. Everything once marked "built, off the main line" lives here and is marked **[built]**. Not on the tip: P2-1 slices 5 to 7 (65 allowlist entries remain) and step 13.

8.3 **The former module line.** `spike/b9-integration` at `4c4008d` (three-lines-base plus Association Management, Real Estate, the per-Company switch, the guards and the private ACL, with every Brief 9 review fix) is an ancestor of the tip. The web app's matching work (levy notice and receipt templates, the Association statement page) is on separate `sukaan-web` branches (`spike/b9-as-assoc-web` `9349fe3`, `spike/b8-e-assoc-statement-pdf` `d7ff2dd`) with no web integration branch yet.

8.4 **Held branches.** The kernel proof (`spike/b8-j-kernel-proof`, `spike/b9-gu-kernel`), the branch-folder mapping (`spike/b8-a-branch-map-held`), the layering-flip rewrite (`spike/p0-layering-flip-rewrite-held`), the Person identity port (`spike/p0-q4-14-port`).

8.5 **Round 7 identifiers used above.** R7-0a (associations never read a Mandate), R7-SA-1 (b) (the narrowed shared-owner rule), R7-SA-3 (nobody clears their own hold), R7-SA-4 (acknowledged shortfall), R7-SA-7 (forfeiture), R7-SA-8 (the subdivider), R7-SA-11 (web precision field), R7-AC-1 (witness scans), R7-AS-1 (excluded shortfall), R7-AS-4 (non-levy money), R7-AS-6 (budget cancellation), R7-B1-1 (pre-handover Invoices), R7-SW-1 (who writes Entitlements), R7-SW-2 (locked, not reachable), R7-GU-1 (hidden hops), N-1 (coarse coordinates), R7-H-1 (prior or current owner).

---

## 9. Owner's corrections

9.1 Mark any claim above right or wrong here. A wrong claim becomes a question or a change; this table is the record of which.

| Claim | Right / wrong | What is true instead | Action |
|---|---|---|---|
| | | | |
| | | | |
| | | | |
