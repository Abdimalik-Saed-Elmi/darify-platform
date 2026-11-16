# Brief 16, Phase 3, builder P3-A: what the web needs (API contract)

Written by P3-A, Friday 13 November 2026, before building. API branch `spike/b16-p3a` (cut from `phase-0/boundaries` @ fac1d3e). If anything below changes while building, the change is listed here, at the top.

**Changes since first written (all additions; nothing above was withdrawn):**
1. Section 1: `companySelf: false` beside an ordinary owner is accepted and means nothing; `companySelf: true` together with `identity` or `personId` is refused (400).
2. Section 1: the company's own Person cannot be read through `GET /persons` or `GET /persons/:id` (404). Take its name and id from the chain read.
3. Section 3: one new refusal on the new path only, `TRANSFER_INSIDE_EARLIER_OWNERSHIP`.

**Second amendment, after the ledger review (branch tip 4f9bda9). One rule in section 2 CHANGED; the rest are additions. See section 7 at the end for every new code.**
4. Section 2 (changed): the company is the seller only when the unit has NO owner on record. A unit with a recorded owner keeps the old rule even if its chain ends in the company.
5. Section 3: new refusal `SELLER_NOT_RECORDED_OWNER` on the handover.
6. New refusals where the company's own Person is named as a buyer, a prospective tenant, a committee member or a levy payer.
7. Section 1: a deleted company record answers 409 `COMPANY_PERSON_DELETED`.

Built and pushed: `spike/b16-p3a` @ see the report (`p3a-report.md`). Not yet run through the gates (the builder had no node_modules).

**No new route. No route removed. No existing response loses or renames a field.** Four existing calls accept one more thing each, one result field can now be `null`, and one refusal is reworded.

All paths are under `/api/v1/admin`.

---

## 1. Title chain: an owner may be "the company itself"

Wherever a title-chain OWNER is given, there is now a third way to give it.

| Way | Body | Meaning |
|---|---|---|
| existing | `"owner": { "identity": { "name": "...", "nationalId": "..." } }` | a new ordinary Person is recorded (unchanged) |
| existing | `"owner": { "personId": "<24 hex>" }` | an existing Person (unchanged) |
| **new** | `"owner": { "companySelf": true }` | the company's own Person. Send nothing else inside `owner`: no name, no national ID. |

Applies to:

- `POST /sales/buildings/:buildingId/title-chain`, in each item of `links[]`:
  `{ "plotNumber": "HW-0412", "links": [ { "owner": { "identity": { "name": "Maxamed Cabdi Jaamac", "nationalId": "..." } }, "acquiredOn": "2015-05-04", "relinquishedOn": "2026-01-10" }, { "owner": { "companySelf": true }, "acquiredOn": "2026-01-10", "acquiredBy": "PURCHASE" } ] }`
- `POST /sales/title/chains/:chainId/links` (the per-unit "add owner"):
  `{ "owner": { "companySelf": true }, "acquiredOn": "2026-01-10" }`

`companySelf: true` must stand alone: sent together with `identity` or `personId` the body is refused (400, the usual field-error shape), so a form that keeps a stale name in state must drop it. `companySelf: false` (or leaving the key out) beside `identity` / `personId` is the ordinary owner.

It does NOT apply to the `person` of an evidence row (a witness, an elder): `companySelf` there is refused by validation (400), as any unknown shape is.

The company's own Person is made the first time it is needed (name = the company's name, an organisation). It is one per company, however many times or however fast it is asked for. It stays out of `GET /persons`.

Responses of the two calls are unchanged (`{ created, skipped }`; the link row).

### Reading it back

`GET /sales/title/units/:unitId/chain` and `GET /sales/title/chains/:chainId` already return, on every link, `owner: { id, name, idType, nationalId, passportNumber, phone, isCompanySelf, isDeleted }`. **`links[i].owner.isCompanySelf === true` is the company itself.** This field was already in the response (it was always `false` because the company's Person could not be made); nothing is added. `owner.name` is the company's name; show it with a "the company itself" mark, and do not show a national ID for it.

**The company's own Person is not in the Persons endpoints.** `GET /persons` leaves it out and `GET /persons/:id` answers 404 `PERSON_NOT_FOUND` for its id, as before. Anywhere the web resolves a deal's `sellerPersonId` to a name through those endpoints (the deal page, the deals list), it will find nothing for a company-sold flat: read the name from the unit's chain (`links[].owner` where `isCompanySelf`), or show "The company itself".

## 2. Offer: the seller may be left out when the company holds the title

`POST /sales/deals` `{ listingId, buyerPersonId, offerPriceMinor, sellerPersonId?, occurredAt?, note? }`: body keys unchanged.

New rule when `sellerPersonId` is left out (or empty):

1. if the unit has NO owner on record and its title chain ends in the company's own Person, who has not given the title up, **the seller is the company's own Person** (no Ownership row is needed, no owner login);
2. otherwise as before: the one recorded owner of the unit; and if there is not exactly one, the refusal below.

(Changed after the ledger review: a unit that HAS a recorded owner never resolves to the company, whatever its chain says. If the chain and the owner record disagree, the offer names the recorded owner and the close is held as `SELLER_NOT_TITLE_HOLDER`, as it always was.)

So for a company-owned flat the offer form sends no seller. The web can tell from the chain read (section 1): the last link has `owner.isCompanySelf === true` and `relinquishedOn === null`, AND the unit has no owner on record (the Seller picker's existing owner list is empty). Show the seller as the company, read-only.

The created Deal's `sellerPersonId` is the company's own Person id (also `links[last].owner.id`). Naming that id explicitly as `sellerPersonId` is accepted too, but only on a unit with no owner on record (otherwise refused, see section 7).

Refusal text, unchanged code path (400, `{ success: false, error }`, no `code`): `"Name the seller: the unit does not have exactly one owner on record"`.

Closing such a deal: no `SELLER_NOT_TITLE_HOLDER` match, and sibling flats of the same building are not held as possible double sales on account of the company being on both chains. No request or response change.

## 3. Handover: a third target, "none"

`POST /units/:unitId/handover`

Body, with the one new value:

```
{ "saleRef": "<deal id>", "to": "pm" | "assoc" | "none", "transferDate": "YYYY-MM-DD",
  "associationId"?, "quotas"?, "buyers"?, "residualShareHolder"? }
```

- **`"to": "none"`** = the buyer becomes the owner and the unit enters no other business. The sales role ends on the transfer date, the buyer's Ownership starts on it, nothing is attached. `associationId` and `quotas` are ignored. Suggested label on the dialog: "No business yet (the buyer simply becomes the owner)".
- Needs only the Real Estate module (as `"pm"` does).
- A later Association tick or Property Management tick on the building takes the unit as any other unit.

Response `data` (200), same shape as today, with two differences for `"none"` only:

- `data.to` is `"none"`;
- **`data.attached` is `null`** (for `pm` / `assoc` it is the role change object as today).

Everything else (`detached`, `ownership: { ended, began, residualShareHolder }`, `listeners`, `disclosure`) is as today.

### When the company itself is the seller (any target)

If the closed deal's seller is the company's own Person and the unit has no recorded owner, the handover is now ALLOWED: `ownership.ended` is `[]`, `ownership.began` has the buyer from the transfer date. Before, this was refused with `NO_RECORDED_SELLER`.

`NO_RECORDED_SELLER` (409) is still returned when the unit has no recorded owner and the deal's seller is anyone else. Message unchanged: `"The Unit has no active Ownership to transfer. Record its current Owner first."`

One new refusal, only on this new path (company seller, no recorded owner): `TRANSFER_INSIDE_EARLIER_OWNERSHIP` (409), `"An earlier owner's time on this unit reaches past the transfer date. Choose a transfer date on or after the day that ownership ended."`, `details: { ownershipId, earlierStart, earlierEnd }`. It can only happen on a unit that once had a recorded owner whose ownership was ended; a freshly registered building never meets it.

Every other refusal is kept as it is (`FUTURE_TRANSFER`, `SALE_NOT_FOUND`, `SALE_FOR_ANOTHER_UNIT`, `SALE_NOT_CLOSED`, `NOT_IN_SALES`, `BUYER_NOT_ON_SALE`, `TRANSFER_BEFORE_SELLER`, `BUYER_IS_SELLER`, `BUYER_NOT_FOUND`, `BUYER_HAS_NO_OWNER_LOGIN`, the rent refusals, the joint-owner refusals).

`UNKNOWN_TARGET` message becomes: `A Unit can be handed over to pm, to assoc or to none, not "<value>".` (In practice validation answers 400 first for an unknown `to`.)

## 4. The reworded refusal (code kept)

`BUYER_HAS_NO_OWNER_LOGIN` (409), same `code`, same `details` (`{ personId, login, temporaryGate: "R6-I-2" }`).

- Old `error`: "Temporary gate (R6-I-2): the buyer has no owner login. An Ownership still links to a User (Ownership.ownerId), so create the buyer's owner login before completing the handover."
- **New `error`: "The buyer has no owner login yet. A unit can only belong to someone who has one."**

The web's dialog adds its own sentence and button after it ("Give the buyer an owner login, then the unit is handed over to them."), so the API sentence stops before the instruction. Key the button on `code`, never on the text.

## 5. What the web has to change (summary)

1. `TitleChainDialog.tsx` and `AddOwnerDialog.tsx`: a choice "The company itself" per owner row; when chosen send `owner: { companySelf: true }` and hide Name / National ID.
2. Title screens: mark a link whose `owner.isCompanySelf` is true.
3. `OfferForm.tsx`: when the listing's unit has the company as current title holder, send no `sellerPersonId` and show the company as the seller.
4. `HandoverDialog.tsx`: a third choice `to: "none"`; treat `data.attached === null` as "entered no business".
5. Nothing to do for the reworded refusal unless a test pins the old text.

## 7. Every new or changed refusal the web can receive (after the ledger review)

| Call | Status | `code` | `error` |
|---|---|---|---|
| `POST /units/:unitId/handover` | 409 | `SELLER_NOT_RECORDED_OWNER` | "This unit has an owner on record, and the sale names the company itself as the seller. The company cannot sell a unit that someone else owns. Correct the owner on record or the title chain first." `details: { sellerPersonId, recordedOwners }` |
| `POST /units/:unitId/handover` | 409 | `TRANSFER_INSIDE_EARLIER_OWNERSHIP` | (section 3) |
| `POST /units/:unitId/handover` | 409 | `BUYER_HAS_NO_OWNER_LOGIN` | reworded (section 4) |
| `POST /sales/deals` | 400 | none (as every offer refusal) | "The company itself cannot be the buyer" |
| `POST /sales/deals` | 400 | none (as every offer refusal) | "The company itself cannot be the seller: this unit has an owner on record. Name that owner as the seller, or correct the owner on record first." (added at tip 89428a1, ledger review F11: when `sellerPersonId` is the company's own Person and the unit has an owner on record) |
| the two title-chain owner calls | 409 | `COMPANY_PERSON_DELETED` | "The company's own record has been deleted, so the company cannot be named here. Contact support to restore it." |
| the two title-chain owner calls | 403 | `NOT_COMPANY_ADMIN` | "Only the company's administrator can record the company itself as an owner." Cannot happen today: these routes are administrator-only already. It is the same rule held in the service. |
| PM reservation create | 400 | none (as every reservation rule) | "The company itself cannot be the prospective tenant" |
| Association tick and `…/attachment/committee` | 400 | `COMMITTEE_PERSON_IS_COMPANY` | "The company itself cannot be a committee member." `details: { personIds }` |
| levy payment record | 400 | `PAYER_IS_COMPANY` | "The company itself cannot pay a levy" |

None of the last five can be reached from a picker that reads `GET /persons` (the company's Person is not in it); they answer a crafted body or a picker that reads title chains.

## 6. Not in this change

No building-level owner, no "company-owned versus managed" flag, no whole-building sale, no posting of sale proceeds or trading profit. The company is NOT given an Ownership row on its flats: it is the title holder and the seller only. Nothing that posts money is touched.
