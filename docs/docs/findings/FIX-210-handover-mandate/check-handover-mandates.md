# Check: Units whose open Management Mandate does not follow their Owner (#210)

Read-only. Run it on the NEW system's PostgreSQL database, after the import. It is not for the live MongoDB database
(`NO-LIVE-PATCH.md`). It runs inside a `READ ONLY` transaction, so PostgreSQL itself refuses any write.

    psql "<the new database's URL>" -f check-handover-mandates.sql

## How to read it

The first table names the database and says how many Mandates it scanned. **An empty second table is an all-clear only
when `mandates_scanned` is above 0.** At 0 the check looked at nothing: it is the wrong database, or the import has not run.

The second table has one row for each Unit whose open Mandate is not on an Ownership that is active now. `list` says which kind:

| list | meaning | what to do |
|---|---|---|
| `TO CORRECT` | The Unit has one Owner and the Mandate is still with someone else. | Below. |
| `JOINT OWNERS (issue 228: leave)` | The Unit was handed to several buyers. The buyers' named representative will hold the Mandate (owner's ruling of 18 December 2026, #228); that is built after go-live. | Leave it. Keep the list for #228. |
| `NO OWNER NOW` | The Mandate's Ownership ended and the Unit has no active Owner. | Send the row to support. Do not correct it by hand. |

## A Unit marked `TO CORRECT`

1. Compare `unit_is_owned_by` with the sale contract. If that Owner is wrong, stop and correct the Ownership first.
2. If it is right, open that Owner's Ownership of the Unit and save its start date again, unchanged. The system then closes
   the old Mandate on the day its Ownership ended, opens the Owner's, and moves the fee terms to it
   (`unit-handover.postgres.test.ts`, "a Unit an earlier handover left on the seller is put right").
3. Run the check again. The Unit is no longer listed.

Do not edit the tables by hand. There is no repair script.
