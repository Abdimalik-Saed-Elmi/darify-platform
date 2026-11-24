# Does anything read the Management Mandate for money?

Read-only. Code: `C:\dev\sukaan-wt\b15-int` at 5340557. Nothing was changed or run.

## Conclusion: NOT CONFIRMED (confirmable with conditions)

The sentence "nothing reads the Mandate for money" is not true as written. One live money path reads it: the **Service Fee taken out of rent**. `postOwnerRentCollection` (`src/services/owner-ledger.service.ts:185`) gets the fee terms through `feeSettingsForUnit` (`src/areas/pm/mandate/mandate.service.ts:188-198`). That function looks up the Unit's open Mandate and only accepts a fee row that hangs under it. So:

- With an open Mandate, the fee on that Mandate's row is charged. It is posted as SERVICE_FEE and OTHER_FEE on the Owner Ledger, and as Company fee income in the Payment's journal (`rent-postings.service.ts:327-351`, `rent-posting-plans.ts:144`).
- With no open Mandate, the fee is 0, or the payment is refused if a live fee row exists (`FeeTermsStrandedError`).

The Mandate's fields are not read here: no rate, no owner, nothing on the record decides an amount. The rate itself lives on `UnitFeeSettings`. But whether the Mandate exists decides whether the fee is taken. Code treats "has an open Mandate" as "fee terms apply".

The six flats are not charged, paid or reported wrongly today, provided both of these hold:

1. **No rent reaches them.** Creating a lease or a reservation on them is refused by the role rule. But a hand-entered rent Payment with `unitId` set to one of the six and no invoice (`PaymentController.ts:453-572`) does not check whether the unit is in Property Management. An admin, or the building's manager, can record one. It would credit the rent to Hodan or Cali, who are owed it. It would also take the Service Fee through the open Mandate, for a service never agreed.
2. **No fee row exists on them.** `UnitFeeSettingsController` PUT (`:82-122`) does not check whether the unit is in Property Management either. I could not see whether the demo's six flats have fee rows: the Dayax data is not in a seed in `src`.

## Evidence table

| Read | Use | Class |
|---|---|---|
| `owner-ledger.service.ts:185` via `feeSettingsForUnit` (`mandate.service.ts:188`) | Service Fee and other fees on rent; Owner Ledger rows and journal fee income | **M** |
| `owner-invoice.service.ts:276-277` `unitsWithProRataMandate` (`mandate.service.ts:260`) | Refuses a whole Management Charge run if any Mandate is `PRO_RATA`. It never fires: no code path sets `PRO_RATA` | M (latent gate) |
| `ACTIVE_MANDATE_FEE_ROW_WHERE`: `OwnerFinanceController.ts:241`, `OwnerProfileController.ts:289`, `UnitAssignmentController.ts:259, 422, 557` | Show the unit's fee terms in responses | D |
| `UnitFeeSettingsController.ts:43` GET | Shows the fee terms | D |
| `UnitFeeSettingsController.ts:103`, `createFeeSettingsUnderMandate` (`:233`), `ensureOpenMandate` (`:170`) | Attach or open a Mandate when fee terms are written | W |
| `syncMandatesForUnit` (`mandate.service.ts:70, 116-155`); Ownership observer | Keeps Mandates matching Ownerships; moves fee rows | W |
| `closedFeeTerms`, `feesAreAssumed`, `representativeOwnerUserId`, `representativePersonId`, `origin` | Written; never read outside the step 8 check | W |
| `scripts/phase0-step8-mandate-up.ts:118-151`, `-down.ts:21-38`, `purge-company-data.ts:122`, `mandate-index.ts` | Migration checks, teardown, index | D/W |
| `pm-unit-scope.ts:42`, `owner-charge.service.ts:42`, owner invoice role gate | Explicitly do not read the Mandate | none |

Not read anywhere: the Owner Service Charge rate (it comes from the unit or unit-type catalogue), payouts, owner statements (built from Owner Ledger rows), the rent split owner/company side (decided by Ownership), wind-down, books, exports, PDFs, jobs, messages. No raw query reads the collection.

## What would start reading it (name these in the Phase 1 item)

- `rentPeriodOwners` (`mandate.service.ts:245-253`): reads `periodApportionment` to decide who is owed a rent period. It has no callers.
- `ManagementMandatePort.periodApportionmentFor` and `ownerChanged`: the only implementation is `NO_MANDATE_YET` (`management-mandate.port.ts:67-75`), wired into `UnitHandover.Routes.ts:21`. Switched off.
- Any path that sets `periodApportionment = PRO_RATA`. This arms the invoice refusal above.
- Already live, as above: the Service Fee path, which takes the fee wherever there is an open Mandate.

Suggested Phase 1 item wording: "Six flats carry an open mandate and no role. The Service Fee on rent is taken through the open Mandate (`feeSettingsForUnit`). Until Phase 1, keep rent and fee rows off units outside Property Management. The hand-entered rent Payment and the fee-settings PUT do not check this yet."
