# Round 10, item B: the owner is a Person, shared across the Company

**Date:** 2026-11-11. **Read against:** sukaan-api `phase-0/boundaries` @ `eab3ecb` (worktree `C:\dev\sukaan-wt\b13-p21`), sukaan-web `phase-0/screens` @ `ab1e71a`, ADR-003, -004, -022, -024, -026, -038, the kernel split design (`docs/plans/KERNEL-SPLIT-design.md` §3), `docs/plans/STEP-5-remainder.md`, rounds 1 to 9.
**Settled, not re-asked:** a Person belongs to one Company and is never shared across Companies (ADR-022); `User.email` and `Person.email` are never synced (ADR-026); no merging by guesswork, and the ADR-024 four conditions (ADR-003, ADR-024); reverse `Person.userId` into `User.personId` (R6-J-1 (a)); key owner money on `personId` as the real fix for the buyer gate (R6-I-2 (c)); staff get a Person in Phase 1 (Q4-13).
**Cross-reference:** item A (the building-level owner, the Company owning versus managing, the whole-building move) is another interrogator's file. Only R10-B12 touches it, and it asks only which identity A's owner field points at.

## What is there today

**1. "Ownership requires a User" is true, and it goes further than the client says.**
- `Ownership.ownerId` is a required relation to `User` (`prisma/schema.prisma:913-914`). `personId` sits beside it and is optional (`:921-922`).
- The only PM writer, `openOwnership`, takes a login id and derives the Person from it (`src/areas/core/ownership.service.ts:42-63`, calling `ensureOwnerPerson` at `:50`). `ensureOwnerPerson` returns null for any User that is not `PROPERTY_OWNER` or has no Company (`src/areas/core/person.service.ts:128`). In that case the Ownership is written with no Person.
- So **every Owner in every line needs a login**, not only buyers. An Association's owners are read from Ownership rows (`src/areas/assoc/association.service.ts:231-237`), and those rows can only be created against an owner login. A sub-owner in an association therefore needs a login too.
- Owner creation demands an email and a password, and the email must be unique across the whole platform (`src/controller/admin/owner/OwnerController.ts:229-250`; `User.email @unique`, `schema.prisma:603`). This is why staff made addresses up (ADR-038).

**2. "The buyer handover creates an owner login" is not what the code does.** The handover **refuses**. It does not create a login.
- `transferOwnership` refuses with `BUYER_HAS_NO_OWNER_LOGIN` unless the buyer's Person already has a live `PROPERTY_OWNER` login in the same Company (`ownership.service.ts:198-221`, labelled a temporary gate under R6-I-2).
- **Nothing can cure that refusal for a buyer who is not already an owner.** Creating an owner login (`OwnerController.ts:242-270`) makes a **new** Person through `ensureOwnerPerson`, which looks Persons up by `userId` only (`person.service.ts:129-138`). It never attaches the new login to the buyer's existing Person. No code path links an existing Person to a new owner login: `setPersonLogin` is called only for tenant logins (`src/areas/pm/person-links.ts:107-118`).
- The offer form can only pick a buyer who is already an association owner, a deal party or a unit owner. No endpoint lists or creates Persons (`OfferForm.tsx:6`, R9-2, still unanswered). In practice, **a buyer must already be an Owner in the Company**.

**3. How `Person.userId` is used.**
- It is a single field holding the login, with a partial unique index so that a login has at most one Person (`schema.prisma:1655-1658`, `core_persons_userId_unique`). A Person can therefore hold only one login.
- It is written by:
  - `createPerson` (`person.service.ts:78`);
  - `ensureOwnerPerson`;
  - `setPersonLogin` and `clearLoginFromPersons` (`:97-109`), whose only caller is `relinkTenantLogin` (`person-links.ts:107`).
- It is read by:
  - the handover gate (`ownership.service.ts:198-209`);
  - `findPersonIdByLogin`, which attributes sales actions to a Person (`deal.service.ts:431,471`; `double-sale.ts:904`).
- It is kernel residue **K-S3** on the schema allowlist (`src/architecture/known-violations.ts:27`), and a test pins it: `brief11-s5-kernel.test.ts:100` expects exactly K-S1 and K-S3.
- **Identity flows from the login into the Person.** `ensureOwnerPerson` copies the login's name, phone and **deleted flag** into the Person on every owner edit (`person.service.ts:140-146`; it is called from `OwnerController.ts:270,365,444`).

**4. Identities per line.**

| Line | Who | Key today | Login needed? |
|---|---|---|---|
| PM Owner | `User` (role `PROPERTY_OWNER`), with a Person beside it | `Ownership.ownerId`. Owner money is keyed on the login: `OwnerLedgerTransaction.ownerId` (`schema.prisma:1054-1055`), `OwnerInvoice.ownerId` with a unique index on `(ownerId, periodKey)` (`:2207-2214`), `OwnerInvoicePayment.ownerId` (`:2280`), `JournalLine.ownerId` (`:3801`, R3-2), `SupplyUsage.ownerId` (`:3143`), `ManagementMandate.representativeOwnerUserId` (`:1005`), and the owner portal (`req.user.id`) | yes |
| PM Tenant | `Tenant` profile, with an optional login and `personId` (`:1516-1519`) | `Tenant.id` | no |
| Association owner | the Person of a current Ownership | `Levy.personId`, `LevyPayment.personId`, owner statement by `personId` (`owner-statement.service.ts:84-94`). A run refuses an Owner with no `personId` (RUN-DECISIONS C-5) | yes, indirectly through Ownership |
| Sales party | Person | `Deal.buyerPersonId`, `sellerPersonId`; title-chain parties (`title-chain.service.ts:45`, the only other `createPerson` caller) | no for the offer; **yes at the handover** |

`PersonKind.ORGANISATION` exists (`schema.prisma:1611-1614`), but the only organisation Person anyone writes is the Company itself (`isCompanySelf`, the step 5 backfill). No caller creates an organisation owner.

**5. The company boundary.**
- `Person.companyId` is required. It is set from the caller, or from `User.companyId` in `ensureOwnerPerson`.
- It is enforced **query by query**, by an explicit `companyId` in the `where`:
  - `deal.service.ts:139`;
  - `ownership.service.ts:208`, which also checks the login's Company at `:213`;
  - `owner-statement.service.ts:91`.
- There is **no automatic tenancy scoping**: no Prisma extension, and `company-context.ts` only reads `req.user.companyId`.
- Three reads fetch Persons by id with no `companyId`. Each is safe only because its ids came from rows already scoped to the Company: `association.service.ts:237`, `unit-history.service.ts:284` and `title-chain.service.ts:456`.
- `User.email` is globally unique, so one login is one Company (settled, round 1 §4.1).

**6. Two things a builder has already decided without asking.**
- **Owner messages go to the login's email and phone, not the Person's contact details.** See `src/services/owner-invoice/owner-invoice-messaging.service.ts:160,183-184,214,241-242`, and the bulk "SMS to owners" scope at `src/services/sms/sms-recipient-resolve.service.ts:89-101`. ADR-026 says the Person's email is the contact address.
- **Owner logins take a staff seat.** `PROPERTY_OWNER` is in `STAFF_LOGIN_ROLES` (`src/utils/plan-limit-rules.ts:28-32`; the default without a plan is 2 seats). The seat is checked when an owner is created on the company-users screen (`CompanyUsers.Controller.ts:434-438`) but **not** on the owners screen (`OwnerController.ts:229-250`).

## The first slice proposed: "a Person can stand on its own"

**What it does.** All of it is additive.
1. **`User.personId`**, nullable:
   - backfilled from `Person.userId` inside the harness hook (`GM_BEFORE_EXERCISE`, ADR-040 H4);
   - written beside `Person.userId` by the four core login-link functions (`createPerson`, `ensureOwnerPerson`, `setPersonLogin`, `clearLoginFromPersons`);
   - hidden from every response by a new `user: { personId: true }` entry in `FROZEN_RESPONSE_OMIT` (`src/lib/prisma-client-options.ts:16`, ADR-018);
   - read by nothing yet.

   This is ADR-005's "copy" step of R6-J-1. `Person.userId` stays.
2. **A core Persons endpoint, scoped to the Company.**
   - Search by name, phone or ID number. Create an individual or an organisation Person with no login.
   - New routes only. This answers R9-2 as (a), so the offer form can name a buyer who is new to the Company.
3. **"Give this Person an owner login."**
   - A new action creates a `PROPERTY_OWNER` login **linked to an existing Person**, instead of creating a second Person.
   - This makes the `BUYER_HAS_NO_OWNER_LOGIN` refusal curable for any buyer who has an email.
   - It refuses a Person that already holds a login, until R10-B2 is answered.

**Why the golden master stays unchanged.**
- The gate compares the JSON behind the PM scenario's outputs (ADR-016).
- No existing reader or writer changes what it returns or stores, apart from the new field, and that field is omitted from every response.
- The backfill writes only the new field.
- The new routes are not in the scenario.
- `ensureOwnerPerson` behaves as before. Its one addition is setting `User.personId`, which is hidden.

**What it does not do.**
- `Ownership.ownerId` stays required, and owner money stays keyed on the login.
- So a PM or association owner **still needs a login**, and the handover gate stays. It becomes curable but is not removed.
- It changes no messaging, merges nothing, does not drop `Person.userId` (K-S3 stays on the allowlist), and does not touch the deleted-flag or name-sync behaviour (R10-B4, R10-B7).

---

## The questions

**R10-B1. After the first slice, what comes next: lifting the login requirement, or the identity clean-up?**
- **Evidence:**
  - Lifting it means making `Ownership.ownerId` optional and keying all owner money on `personId` (R6-I-2 (c)). That is K-S1, 30 sites in 10 files at 2 to 4 days (KERNEL-SPLIT-design §3.1). The step 5 remainder is 58 files at 78 to 102 hours (R5-C-6).
  - `OwnerInvoice`'s unique index on `(ownerId, periodKey)` (`schema.prisma:2214`) and `JournalLine.ownerId` (R3-2) are money keys.
  - The cost of re-keying owner money onto Person has **not been measured** beyond K-S1.
- **Options:**
  - (a) Next, re-key owner money on Person, then remove the gate.
  - (b) Next, R10-B4 and R10-B7 (who owns the Person's details and deletion), then (a).
  - (c) Stop after slice 1 until Phase 1.
- **Default proposed:** (b) then (a). Sharing a Person across lines is unsafe while deleting a login deletes the Person (R10-B4). Re-keying money is a ledger-review item and needs its own measurement first.
- **If wrong:** if (a) is wanted first, (b)'s defects ride along with every new shared Person, and cleaning them up later touches more rows.
- **Tag:** does not block slice 1.

**R10-B2. May one Person have more than one login?**
- **Evidence:**
  - A login has exactly one role (`schema.prisma:606`), so a human who both rents and owns has two logins today, with two different emails.
  - `Person.userId` holds one login (`:1658`).
  - The design says to "move the unique index" in the reversal (KERNEL-SPLIT-design §3.3). On `User.personId`, a unique index would mean **one login per Person** forever, and it would block merging that human's two Persons.
- **Options:**
  - (a) Several logins per Person: `User.personId` is not unique, and each login keeps its one role.
  - (b) One login per Person: unique, and a merge must retire a login.
- **Default proposed:** (a). A login already belongs to at most one Person because the field holds a single value, so no index is needed on that side.
- **If wrong:** choosing (a) and later wanting (b) means choosing which login survives for every multi-login Person. Choosing (b) now blocks every tenant-and-owner merge.
- **Tag:** blocks slice 1's step 3 for Persons that already hold a login; does not block the rest.

**R10-B3. How do existing owners with logins map?**
- **Evidence:**
  - Every owner login already has a Person: `BACKFILL_OWNER_USER`, then `ensureOwnerPerson`.
  - The exceptions are owner logins with no Company, and logins whose role was changed away from owner. `ensureOwnerPerson` returns null for those (`person.service.ts:128`), so their Ownerships have no `personId`.
  - ADR-024 already settles tenant logins.
- **Options:**
  - (a) Map `User.personId` one to one from `Person.userId`. List the exceptions and leave them unlinked.
  - (b) As (a), and also create Persons for the exceptions.
- **Default proposed:** (a). An owner signs in and sees exactly what they see today. The exceptions go to the Phase 1 candidate screen (ADR-024).
- **If wrong:** with (b), the Persons created by guesswork must be found and undone later.
- **Tag:** does not block.

**R10-B4. When an owner's login is deleted, should their Person still be deleted with it?**
- **Evidence:**
  - Today, deleting an owner (`OwnerController.ts:439-444`, allowed once no Ownership remains) soft-deletes the Person (`person.service.ts:140-146`).
  - Ownerships can themselves be deleted first, so the Person disappears even though it may still be:
    - a deal party (`deal.service.ts:139` then refuses it);
    - a payer in levy history;
    - a title-chain party;
    - the Person shared with a live owner-occupier tenant profile (ADR-024).
- **Options:**
  - (a) Deleting a login only removes the login. A Person is deleted on its own, and the deletion is refused while the Person holds any role, history or money.
  - (b) Keep today's behaviour.
- **Default proposed:** (a).
- **If wrong:** with (b) and shared Persons, a PM clean-up removes an association member's or a buyer's identity, and nobody sees it.
- **Tag:** blocks sharing Persons across lines; does not block slice 1.

**R10-B5. Which email and phone should owner messages use?**
- **Evidence:** owner invoices, receipts and reminders use the login's email and phone (`owner-invoice-messaging.service.ts:160,183-184,241-242`). ADR-026 says the Person's email is the contact address. Owner Persons' emails were copied from the login and flagged `emailNeedsReview` (ADR-038 fallback).
- **Options:**
  - (a) The Person's contact details. A flagged email is still used, because it is the same address, until a reviewer clears or blanks it.
  - (b) The login's details while one exists, otherwise the Person's.
  - (c) Keep the login's details.
- **Default proposed:** (a), as its own announced change. At the moment of the switch the recipients are identical, because the values were copied.
- **If wrong:** with (b), two sources of truth persist and a login-less owner behaves differently from an owner with a login.
- **Tag:** does not block slice 1.

**R10-B6. What can an owner with no login receive?**
- **Evidence:** the bulk "SMS to owners" selects owner **logins**, including former owners with no current Ownership (`sms-recipient-resolve.service.ts:89-101`). The owner portal needs a login.
- **Options:**
  - (a) Everything an owner with a login receives, sent to the Person's contacts: statements and invoices by SMS and email, with PDFs produced by staff. Only the portal is missing. Bulk owner SMS goes to **current Owners** (Persons with a current Ownership).
  - (b) Only what staff send by hand.
- **Default proposed:** (a).
- **If wrong:** under (a), former owners stop receiving bulk owner SMS, which is a visible change. If the client wants them included, it is a filter.
- **Tag:** does not block slice 1; blocks lifting the gate.

**R10-B7. Where are a Person's name and phone edited, and which record wins?**
- **Evidence:**
  - Editing an owner login overwrites the Person's name and phone (`person.service.ts:140-146`).
  - An owner-occupier's Person is also overwritten from the tenant profile (`person-links.ts:93-96`).
  - So two places write one Person, and the last write wins.
- **Options:**
  - (a) The Person is the only place identity is edited. The login keeps its email and name for sign-in only (ADR-026), and nothing copies between them.
  - (b) Keep the copying until owner money moves.
- **Default proposed:** (a) from the slice that lifts the gate, (b) until then.
- **If wrong:** with (b) on shared Persons, a PM edit silently renames an association member.
- **Tag:** does not block slice 1.

**R10-B8. A company as an owner (an organisation landlord that is not the managing Company).**
- **Evidence:** `PersonKind.ORGANISATION` exists, but nothing creates one except the Company itself. Person has no registration number field and no contact-person field (`schema.prisma:1630-1660`). Whether the Company itself owns a building is A's question.
- **Options:**
  - (a) An organisation Person with its own phone and email, an optional registration number, and an optional link to an individual Person as its contact.
  - (b) An organisation Person with no contact link.
  - (c) Individuals only.
- **Default proposed:** (a). A login, if it has one, belongs to the organisation Person, and its holder signs in as the owner.
- **If wrong:** adding the contact link later is additive and cheap. Choosing (c) means re-recording every corporate landlord.
- **Tag:** does not block slice 1, which creates organisation Persons with no contact link.

**R10-B9. Merging two Persons who are the same human, within one Company.**
- **Evidence:**
  - Merging must be "a later, explicit, audited admin action" (ADR-003). Nothing says what it does.
  - Persons are referenced from: `Tenant.personId`, `Ownership.personId`, `residualShareHolder`, `ManagementMandate.representativePersonId`, `Levy.personId`, `LevyPayment.personId`, `Deal.buyerPersonId`/`sellerPersonId`, title-chain parties, and Unit Event `personIds`.
  - Unit Events are never edited (ADR-012).
- **Options:**
  - (a) A Company admin picks the surviving Person and, field by field, which details it keeps. Live role rows are repointed to the survivor. The absorbed Person is kept, marked "merged into" the survivor, and never deleted. History and money rows are left as written and read through that pointer. The merge is recorded with who did it and why.
  - (b) Repoint every reference, history included.
  - (c) No merge, only a "same as" link.
- **Default proposed:** (a). It can be undone while no new rows point at the survivor.
- **If wrong:** (b) rewrites history that ADR-012 says is never edited. (c) leaves the combined statement unable to add the two up.
- **Tag:** does not block.

**R10-B10. When someone records a new Person, should the system warn about a likely duplicate?**
- **Evidence:** no uniqueness rule exists on Person (ADR-022). The new Persons endpoint in slice 1 will be the first place staff create Persons directly.
- **Options:**
  - (a) Warn, without blocking, on the same phone or ID number within the Company.
  - (b) Never warn.
  - (c) Block.
- **Default proposed:** (a).
- **If wrong:** with (b), duplicates pile up and must be merged later (R10-B9).
- **Tag:** does not block.

**R10-B11. What is the least a Person needs to be recorded?**
- **Evidence:** today an owner needs an email and a password (`OwnerController.ts:229`). Person fields are all optional (`schema.prisma:1636-1648`).
- **Options:**
  - (a) A name, plus at least one of phone or email.
  - (b) A name only.
- **Default proposed:** (a). An owner who cannot be reached cannot be sent a statement (R10-B6).
- **If wrong:** tightening later refuses edits to existing records.
- **Tag:** blocks slice 1's endpoint.

**R10-B12. Item A's building-level owner: does it point at a Person, or at a login?**
- **Evidence:** every new link outside PM is already a Person: `Deal`, `Levy`, `residualShareHolder`. Only PM's legacy keys point at a User.
- **Options:**
  - (a) A Person id.
  - (b) A login id, like `Ownership.ownerId`.
- **Default proposed:** (a). Each Unit's Ownership is derived from it, with `ownerId` filled from the Person's owner login while that field is still required.
- **If wrong:** with (b), A's field must be migrated a second time when R10-B1 (a) lands.
- **Tag:** blocks A.

**R10-B13. Should an owner's login use up one of the Company's staff seats?**
- **Evidence:**
  - `PROPERTY_OWNER` counts as a staff seat (`plan-limit-rules.ts:28-32`). The default without a plan is 2 seats.
  - The seat is checked when an owner is created on the company-users screen but not on the owners screen (`CompanyUsers.Controller.ts:438` against `OwnerController.ts:229-250`). Today's behaviour therefore depends on which screen was used.
  - The plan limits themselves are item E.
- **Options:**
  - (a) Owners, with or without a login, never take a staff seat.
  - (b) Owner logins take a seat on both screens.
- **Default proposed:** (a). Seats are for staff, and charging per owner login would push companies towards owners with no login.
- **If wrong:** with (a), a plan that relied on counting owners loses that count. It can come back as a separate limit.
- **Tag:** does not block B; coordinate with E.
