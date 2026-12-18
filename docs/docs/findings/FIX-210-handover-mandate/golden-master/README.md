# Golden master: main against this PR

`golden-master-outputs` of two CI runs, each with both engines: `main` at `468cdef6` (run 50230526503) and this PR at
`4915aab6` (run 50239842047). Compared with `diff -r`.

| comparison | result |
|---|---|
| main to PR, every file outside step 07, each engine | identical |
| main to PR, step 07 `books-after.json`, each engine | identical |
| main to PR, step 07 `manifest.json`, `rows-after.json`, `transcript.json` | differ as below; the changed lines are the same on both engines |
| PR, MongoDB against PostgreSQL | identical |

Step 07 recorded defect #210, so its output had to change (owner's ruling of 17 December 2026 on #210). Every change is on the
Unit the step hands over, Waberi Heights 101, on 2025-03-15:

| file | change | why |
|---|---|---|
| `rows-after` | the fee row's `mandate`: the Mandate from 2023-12-01 to the one from 2025-03-15; its terms (10 %) unchanged | the live fee row moves to the buyer's Mandate |
| `rows-after` | the seller's Mandate: `isActive` true to false, `endDate` null to 2025-03-15, `closedFeeTerms` null to the 10 % terms | it closes on the transfer day with its terms frozen |
| `rows-after` | one new Mandate, from 2025-03-15, on the buyer's Ownership, `WHOLE_PERIOD` | the buyer's Mandate opens |
| `transcript` | `mandateImplemented` false to true; `endedMandateIds` and `openedMandateId` name those two Mandates | the handover's answer says what happened |
| `manifest` | `idLabels` 31 to 33 | the answer now holds those two ids |

No step-07 output is committed as a reference; CI makes both engines' output from one commit and compares them.
The full differences are `main-to-pr-mongo.diff` and `main-to-pr-pg.diff`.

After `main` was merged in (#229), the outputs at `873d9faa` (run 50243416897) are the same as at `4915aab6`, on both engines.
