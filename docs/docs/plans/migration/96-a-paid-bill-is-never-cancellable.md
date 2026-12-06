# 96 — A paid utility bill is never cancellable

**Owner ruling, 6 Dec 2026** (docs repo, `docs/owner/RUN.md` section 4): *a PAID utility bill is never
cancellable.* Cancel succeeds only from `DRAFT` or `SENT`, checked in the **same** conditional write, which
also closes the cancel-vs-mark-paid race ticket 90 found. Undoing a paid bill is a refund or reversal, not a
cancel.

**Found by ticket 90's writer table.** The cancel route (`DELETE /api/v1/utility/bills/:billId`,
`UtilityBillController.deleteUtilityBill`) read the bill, refused only `CANCELLED`, then wrote
`{ status: CANCELLED, isVoided: true }` with an unconditional `update` by id. Mark-paid was already
conditional (`updateMany` where `status IN (DRAFT, SENT)`).

## What it did before this ticket (measured, not read)

- **Cancelling a bill that is already PAID was ALLOWED.** `DELETE` on a PAID bill answered
  `200 {"success":true,"message":"Bill cancelled"}` and left `{ status: CANCELLED, isVoided: true,
  paidAmount: 120 }`: a payment recorded on a bill that now says it was voided. So the ruling **changes
  behaviour**, not only the race.
- **The race:** a mark-paid landing between cancel's read and its write was overwritten - the real mongod
  read back `{ status: 'CANCELLED', paidReference: 'THE-OTHER-RECEIPT' }`.
- A second cancel racing a first was also answered 200; it now gets the already-cancelled answer (400).
- **A bill with no `status` field, or `status: null`, was cancelled (200).** Under the ruling (cancel only
  from DRAFT or SENT) it is now refused, **409 `BILL_NOT_CANCELLABLE`**, and left unchanged. Found by the
  independent money review of PR #84: the first version of this ticket answered such a bill 404 "Bill not
  found" although it exists; 404 is now only for a bill the re-read does not find.

**Behaviour changes, in one list:** (1) PAID -> 409 `BILL_ALREADY_PAID` (was 200, cancelled); (2) a cancel
losing to a concurrent cancel -> 400 "Bill is already cancelled" (was 200); (3) a bill with a missing or null
status -> 409 `BILL_NOT_CANCELLABLE` (was 200, cancelled).

## What was built

- `deleteUtilityBill`: a PAID bill is refused up front, **409 `BILL_ALREADY_PAID`** (`success:false`, `code`,
  `error`, the `ALREADY_RECORDED` shape). The write is now `updateMany({ where: { id, status: { in: [DRAFT,
  SENT] } }, data: { status: CANCELLED, isVoided: true } })`; count 0 re-reads the bill: PAID -> 409
  `BILL_ALREADY_PAID` ("recorded as paid a moment ago"), CANCELLED -> the existing 400 "Bill is already
  cancelled" (unchanged answer for that case), no row -> 404, any other status of an existing bill
  (missing, null, anything outside DRAFT/SENT) -> 409 `BILL_NOT_CANCELLABLE`.
- The where names the **status only, never `isVoided`**: ticket 90 measured that `isVoided: false`,
  `{ not: true }` and `NOT: { isVoided: true }` all skip a legacy document without the field on
  Prisma-Mongo. Re-proved here: a bill with no `isVoided` and one with `isVoided: null` are still cancelled.
- **Ticket 90's wording follow-up.** When the send's conditional write loses because the bill became PAID
  (not CANCELLED), the route said "This bill was cancelled..." and every unsent channel said "cancelled".
  Now the status is re-read after a 0-count write: **409 `BILL_PAID_DURING_SEND`** on both send paths
  (channels and portal), and the per-channel reason says "recorded as paid" (reminders: "paid while the
  reminder was being sent"). `BILL_CANCELLED_DURING_SEND` keeps its meaning for a real cancel.
- Untouched: amounts, the partial index, `bill-index.ts`, `apps/web`, every read route.

## Red and green (vitest JSON reporter, same three test files)

| file | on `main`'s controller + service | after |
|---|---|---|
| `controller/utility/cancel-and-send-refusals.test.ts` (FakePrisma, route level, 12) | 7 passed, **5 failed** | 12 passed |
| `controller/utility/cancel-bill.race.mongo.test.ts` (real scratch mongod, 5) | 3 passed, **2 failed** | 5 passed |
| `services/utility/utility-bill-reminder.race.mongo.test.ts` (ticket 90's, +4, 14) | 12 passed, **2 failed** | 14 passed |
| total | 22 passed, **9 failed** | **31 passed, 0 failed, 0 skipped** |

Red on `main`, verbatim: cancel of a PAID bill `expected 200 to be 409` (body `{"success":true,"message":
"Bill cancelled"}`); the mongod race `expected { status: 'CANCELLED', ... } to deeply equal { status: 'PAID',
... }`; the send paths answered `BILL_CANCELLED_DURING_SEND` for a paid bill and the channel reason read
`This bill was cancelled while it was ...`.

The route-level file also covers ticket 90's two `BILL_CANCELLED_DURING_SEND` 409s (portal send and channel
send), which its reviewer noted had no route test. The reminder route has no 409 of its own: it answers 200
or 400 with per-channel results, and those results now name PAID correctly.

**Review fix (missing/null status).** `cancel-bill.race.mongo.test.ts` gained three tests (no `status`
field, `status: null`, a non-existent bill still 404) on the scratch replica set. On the first head
(7cc4765b): 32 passed, **2 failed** (`{"success":false,"error":"Bill not found"}: expected 404 to be 409`).
After: **34 passed, 0 failed, 0 skipped** across the three files; `tsc --noEmit` exit 0. Reports:
`96-evidence/red-on-7cc4765b-status-missing-null.vitest.json`, `96-evidence/green-after-review.vitest.json`.

Wider: `tsc --noEmit` exit 0 (both Prisma clients generated); `vitest run src/controller/utility
src/services/utility src/areas/utility src/architecture`: 26 files, 281 passed, 0 failed, 33 skipped (the
mongod files skip without their URL; they were run above against a scratch replica set on 127.0.0.1:27596,
deleted afterwards).

## Comparator lane

Not needed. The utility-billing lane (`scripts/ab-comparator/lane-m2-utility-billing.ts`) compares only GETs:
the dashboard, `property/buildings`, `bills`, `bills/:billId`, `send-context`, `reminder-context`, the
admin utility-companies and bulk-bill reads, and the tenant utility-bill reads. This ticket changes
`DELETE /bills/:billId` and `POST /bills/:billId/send` (and the reminder's per-channel wording), none of
which is in the lane; `send-context`/`reminder-context` build through `buildUtilityBillDeliveryContext`,
which is not touched.

## Web follow-up (not in this ticket; ADR-018 keeps the frontend unchanged)

The brief for this ticket said the cancel dialog swallows a 409. Read on `main`, it is narrower than that:
`apps/web/app/dashboard/utility/_components/BillDetailView.tsx` still **offers** Cancel on a PAID bill
(`canDelete` includes `PAID`, ~line 156, with the strong confirm), and on a refusal the mutation shows a
destructive toast titled "Delete failed" with the server's `error` text - the `code` is ignored. So a
provider can confirm a cancel the server will now always refuse. Web follow-up: drop `PAID` from
`canDelete`, and map `BILL_ALREADY_PAID` / `BILL_PAID_DURING_SEND` to their own wording (the send dialogs
likewise show only `error`).

## Acceptance criteria

- [x] Cancel succeeds only from DRAFT or SENT, in one conditional write
- [x] A PAID bill is refused, 409 `BILL_ALREADY_PAID`; the payment is untouched
- [x] The cancel-vs-mark-paid race reproduced on a real mongod, red before, green after
- [x] Legacy bills (no `isVoided`, `isVoided: null`) still cancellable
- [x] Ticket 90's 409s have route-level tests; the PAID case has its own code and wording

Reports: `96-evidence/red-on-main.vitest.json` and `96-evidence/green.vitest.json` (vitest JSON reporter, committed).
