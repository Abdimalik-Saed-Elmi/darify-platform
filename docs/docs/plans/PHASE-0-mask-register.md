> **Note 2026-11-07 (ADR-049):** the register is unchanged (ADR-049 U2); it governs the comparison on the demo seed. Only R2's "at the rehearsal" clause is dormant, since there is no production snapshot to rehearse on (V11).

# Phase 0 golden master: mask register

**Status:** DRAFT, revision 2 (after the ledger review, `PHASE-0-harness-ledger-review.md`). For human review before the first baseline (ADR-016).
**Cap:** 10 entries. If the register needs more than ten, work stops and the human is asked. A gate with many holes is not a gate.
**Entries used:** 4 of 10. Revision 2 tightened R1 to R4. It added none. Revision 3 (proof "Revision 3") added none either. Its new outputs need no mask: the WaafiPay provider is simulated (control C5), the settings save's random secret and IVs are seeded (C3b), and the harness's own request inputs are recorded raw.
**Harness:** `sukaan-api` branch `spike/golden-master-harness`, `scripts/golden-master/` (`canonical.ts`). How it runs and what it covers: `docs/plans/PHASE-0-harness-proof.md`.

## What counts as an entry

An entry is any field or array whose value or order the harness changes between the endpoint's response and the compared file. That covers masks, normalisations and sorts. ID canonicalisation counts. Each run's `manifest.json` lists the entries it applied to each file, with counts. The canonicaliser's behaviour is pinned by `src/test-support/golden-master-canonical.test.ts`.

Keys are written in sorted order with fixed indentation. That changes no value and no array order, so it is not an entry.

## Register

| # | Output | Field / path | Treatment | Reason (one line) | Linked known bug | Removed by a Tier 2 fix (M2/M3)? |
|---|---|---|---|---|---|---|
| R1 | All files | Every 24-hex ObjectId value, including one embedded in a string | **normalise**: replaced by `<collection>#<n>`, where *n* is the document's **creation ordinal within its collection** (its rank by `_id` in the database at the end of the run) | Raw ids carry no business meaning and differ between a fresh seed and a snapshot. A creation-ordinal label means the same entity has the same label in every file, and a reference redirected to another record **changes** its label. Phase 0's new collections don't shift existing collections' ordinals. A migration hook that inserts into an existing collection fails the run unless that collection is allowed by name (`GM_ALLOW_EXISTING_INSERTS`). | none (structural) | No |
| R2 | All files that carry them | `createdAt`, `updatedAt`, **only values ≥ the frozen instant** (stamps the harness wrote) | **normalise**: replaced by `t#<rank>` among those stamps in the file. Earlier values are compared **raw**. | The harness writes these from a synthetic 1 ms-per-write audit clock (control C4), so extra Phase 0 writes would shift them. Order and equality survive the rank. At the rehearsal, the snapshot's real `createdAt` values (the owner statement's only date) stay raw. | Known bug row 8 (no business date on the owner ledger) | No |
| R3 | `01-invoice-generation/invoice-list-2025-03.json` | `body.data[]` (row order) | **tie-sort**. The run **asserts** that rows arrive in the handler's own order (`invoiceDate` desc) and fails if not. Only rows that tie are ordered, by Building name, Unit number, `periodStartDate`. | `GET /financial/invoices` sorts by `invoiceDate` alone (`InvoiceController.ts:255`). Invoices generated in one run share it, and MongoDB returns ties in any order. A changed primary order is no longer sorted back. | Known bug 5 | No |
| R4 | `03-owner-statement/*-ledger.json` | `[*].body.data.ownerships[]` (row order) | **tie-sort**. The run **asserts** `startDate` desc, and only ties are ordered, by Building name, Unit number. | `GET /owners/:ownerId/ledger` sorts Ownerships by `startDate` alone (`OwnerFinanceController.ts:225`). The demo Ownerships share start dates. | Known bug 5 | No |

**Revision 2 changes, in answer to ledger review §2:**
- R1 was "numbered by first appearance". That hid a consistently swapped reference, such as a fee row pointing at another payment.
- R2 ranked every stamp. It now ranks only the stamps the harness wrote. This answers open question 1 of revision 1.
- R3 and R4 used to replace the whole order. They now assert the code's own order and break ties only.

## Not masked, and why

These were expected to need masks (ADR-016, `backend-money.md` §11). The harness handles them as **controls**, which fix the input rather than hide the output (proof document §2).

| Item | Why no mask is needed | Control |
|---|---|---|
| Random invoice numbers (M3) | `crypto.randomInt` is seeded, with its own stream, so the numbers are **compared**. They also fingerprint invoice creation order. | C3 |
| Count+1 receipt numbers (M2) | The harness is sequential, so no race happens. The numbers are **compared**. | — |
| Status computed from the current clock | The clock is frozen at 2025-03-18T09:00:00Z. | C2 |
| `invoiceDate @default(now())` and the journal date it drives | It gets the frozen instant, and is compared. | C4 |
| `randomUUID()` keys | They are seeded. They are absent from the outputs. | C3 |
| Server timezone | The process runs with `TZ=UTC`. | C1 |

**A caution on M2 and M3.** Today they need no mask only because the harness controls the randomness and runs sequentially. A Phase 0 step that adds a `crypto.randomInt` caller shifts the invoice-number stream, and the gate fails where nothing is wrong. The remedy is a separate stream for that caller in a reviewed harness commit, **never a mask**. Tier 2 removes the dependency.

## Open question for the reviewer

1. **R3 and R4** hide a reshuffle a user can see today (known bug 5). They stay registered so that the Phase 1 fix (adding a tiebreaker) deletes them.
   **R3's half landed on 3 December 2026 (ticket 72):** `listInvoices` now sends a total order (`invoiceDate` desc, `createdAt` desc, `invoiceNumber` desc), so R3 is no longer hiding a reshuffle - it is tie-sorting an order that is already deterministic, and its `primary` assertion (`invoiceDate` desc) still holds. **R3 is NOT deleted here**: deleting it changes the recorded output order and so re-records the Phase-0 golden master, which is its own change with its own proof.
   **And LEAVING it is safe, which is a run rather than an opinion:** the golden master requests this output as `?month=3&year=2025&limit=100` over a ~64-row list (`apps/api/scripts/golden-master/scenario.ts:351-354`), so **the page is UNCUT** - membership cannot move, only order can, and R3 tie-sorts by Building name / Unit number / `periodStartDate` regardless of the order the handler delivered. That is why all four golden-master suites pass unchanged on ticket 72's branch (PR #58; `docs/docs/findings/M2-invoice-tiebreak-1203/tests/full-suite-exit-code.txt`, suite exit 0).
   **The consequence to watch:** if that March 2025 set ever exceeds the request's `limit=100`, the page becomes CUT, membership becomes order-dependent again, and the recorded baseline would diverge SILENTLY - R3 would tie-sort a different SET of rows and still satisfy its own `primary` assertion. Whoever grows that scenario past 100 March invoices owns deleting R3 and re-recording.
   R4 (`getOwnerLedger`) is untouched and is still a live known bug.
