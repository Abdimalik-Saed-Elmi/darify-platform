# Phase 0 golden master: mask register

**Status:** DRAFT. For human review before the first baseline (ADR-016).
**Cap:** 10 entries. If the register needs more than ten, work stops and the human is asked. A gate with many holes is not a gate.
**Entries used:** 4 of 10.
**Harness:** `sukaan-api` branch `spike/golden-master-harness`, `scripts/golden-master/`. How it runs and what it covers: `docs/plans/PHASE-0-harness-proof.md`.

## What counts as an entry

An entry is any field or array whose value or order the harness changes between the endpoint's response and the compared file. That covers masks, normalisations and sorts. ID canonicalisation counts. Each run's `manifest.json` lists the entries it applied to each file, with counts.

Keys are written in sorted order with fixed indentation. That changes no value and no array order, so it is not an entry.

## Register

| # | Output | Field / path | Treatment | Reason (one line) | Linked known bug | Removed by a Tier 2 fix (M2/M3)? |
|---|---|---|---|---|---|---|
| R1 | All 12 files | Every 24-hex ObjectId value, including one embedded in a string | **normalise**: replaced by `<Model>#<n>`, numbered by first appearance in the file (walk order: sorted keys, arrays as delivered) | Phase 0 adds writes (Person, Mandate, Unit Event) that shift every later id. The labels keep identity and cross-references within a file without depending on how many documents exist. | none (structural) | No |
| R2 | All files that carry them (invoice list and details, payment transcript and details, invoices after payment, both owner statements) | `createdAt`, `updatedAt` on every object | **normalise**: replaced by `t#<rank>`, the rank of the stamp among the audit stamps in that file | The harness supplies these from a synthetic audit clock, 1 ms per write (control C4). Extra Phase 0 writes would shift the absolute values. Their order and equality survive the rank. The owner statement's only date column is `createdAt` (backend-money obs. 9), so the rank is the part that can be compared. | Known bug 3/4 family (no business date on the owner ledger) | No |
| R3 | `01-invoice-generation/invoice-list-2025-03.json` | `body.data[]` (row order) | **sort**: `invoiceDate` desc, then Building name, Unit number, `periodStartDate` | `GET /financial/invoices` sorts by `invoiceDate` alone (`InvoiceController.ts:255`). Every invoice generated in one run shares that instant, so MongoDB may return ties in any order. | Known bug 5 | No |
| R4 | `03-owner-statement/*-ledger.json` | `[*].body.data.ownerships[]` (row order) | **sort**: `startDate` desc, then Building name, Unit number | `GET /owners/:ownerId/ledger` sorts Ownerships by `startDate` alone (`OwnerFinanceController.ts:225`). All the demo Ownerships start on the same day, so ties come back in any order. | Known bug 5 | No |

## Not masked, and why

These were expected to need masks (ADR-016, `backend-money.md` §11). The harness handles them as **controls**, which fix the input rather than hide the output. Each control is described in the proof document.

| Item | Why no mask is needed | Control |
|---|---|---|
| Random invoice numbers (M3) | `crypto.randomInt` is seeded in the harness process, with its own stream, so `INV-25-xxxx` comes out the same every run and is **compared**. | C3 |
| Count+1 receipt numbers (M2) | The harness is sequential, so no two payments race. `RCP-2025-000nn` is the same every run and is **compared**. | (none needed) |
| Status computed from the current clock | The JS clock is frozen at 2025-03-18T09:00:00Z, so `OVERDUE`/`PENDING` come out the same every run and are compared. | C2 |
| `invoiceDate @default(now())` on bulk and auto invoices, and the journal date it drives | The engine would stamp the real time. The harness supplies the frozen instant instead, so the date is compared, and so is the trial balance it feeds. | C4 |
| `randomUUID()` posting keys and Ledger Account keys | They are seeded. They also appear in none of the four outputs. | C3 |
| Server-process timezone | The process runs with `TZ=UTC`, as production does. | C1 |

**A caution on M2 and M3.** Today they need no mask only because the harness controls the randomness and runs one request at a time. If a Phase 0 step adds `crypto.randomInt` calls, it shifts the invoice-number stream, and the gate fails where nothing is wrong. The fix then is to give that caller its own stream, not to add a mask. Tier 2 (ADR-034) would make both numbers sequential and remove this dependency.

## Open questions for the reviewer

1. **R2 on the owner statement.** Ranking keeps the order of rows, but the dates themselves can't be compared on the demo seed: every row was written at the same frozen instant. On the anonymised production snapshot, the stored `createdAt` values are real. Should R2 apply at the rehearsal too, or only to rows the harness creates?
2. **R3 and R4 are sorts of the code's own output.** They hide a real reshuffle that a user can see today (known bug 5). They are registered so that the Phase 1 fix (adding a tiebreaker) deletes them.
