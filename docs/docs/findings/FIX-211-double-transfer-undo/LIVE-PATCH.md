# Issue #211 - the live patch: two concurrent DELETEs of one Transfer reverse the accounts once, not twice

**For the owner to apply to the live Express app (sukaan-api).** This is a money fix. Two
`DELETE /financial/bank-deposits/:depositId` requests for the same Transfer at the same moment (a double click, a
retried request) both reversed the Cash & Bank movements of both accounts, while the journal entry was reversed only
once. For a 750 Transfer from an account of 1000 into an account of 2000, the accounts ended at **1750 / 1250** with
**four** reversal movements, instead of **1000 / 2000** with two - off by the Transfer's amount against the ledger.

Read against `C:\dev\sukaan property\Backend` at `main` `9eda8f0` (not edited). The new system carries the same change
(darify-platform, branch `fix/211-double-transfer-undo`): `apps/api/src/services/books/event-postings.service.ts`
(`undoTransfer`), and its NestJS caller and controller under `apps/api/src/areas/books/cash-and-bank/`.

## Why it happens

1. `deleteBankDeposit` (`src/controller/admin/financial/BankDepositController.ts:135-137`) reads the Transfer live
   (`isDeleted: false`) **outside** the transaction. Both requests pass it.
2. `undoTransfer` (`src/services/books/event-postings.service.ts:428-453`) never reads `isDeleted` again inside the
   transaction. It reverses both accounts, reverses the journal entry, and only then marks the Transfer deleted.
3. The two transactions write the same Account documents, so MongoDB answers one of them `WriteConflict`.
   `withCashAndBankTransaction` (`src/services/financial/cash-and-bank-posting.service.ts:212-226`) retries it, and
   the retry runs the same `undoTransfer` with the same stale Transfer: it reverses both accounts **again**.
4. `reverseJournalEntry` finds no active entry the second time and returns quietly, so the ledger is reversed once.
5. Nothing in the data stops it: there is no unique index on `AccountTransaction(referenceType, referenceId)`.

## The fix

Claim the Transfer **first, inside the transaction**, with a conditional update (`isDeleted: false` -> `true`), and
look at the count. Only the request whose claim changed the row goes on to reverse anything. The other one either
conflicts with the winner's write (MongoDB `WriteConflict`, then the existing retry) or, once the winner has
committed, matches nothing: it returns `false` with nothing written, and the controller answers it exactly as a
sequential second DELETE is answered today, **404 `Transfer not found`**. The final
`tx.bankDeposit.update(... isDeleted: true)` is no longer needed: the claim made that write.

A refusal later in the transaction (the Transfer dated before the Books Start Date or in a closed period:
`assertBooksOpenFor`) still rolls back the whole transaction, the claim included, so it still answers 400 with
nothing written - unchanged.

## The patch - two files changed

### 1. `src/services/books/event-postings.service.ts` - `undoTransfer` (line 428)

```diff
-/** Delete (undo) a Transfer: reverse what it moved on both accounts and its Journal Entry. */
+/**
+ * Delete (undo) a Transfer: reverse what it moved on both accounts and its Journal Entry.
+ * #211: claim it first, inside the transaction (isDeleted false -> true). A concurrent DELETE that claimed it
+ * first leaves nothing to undo: false, nothing written.
+ */
 export async function undoTransfer(
   tx: Db,
   input: { companyId: string; transfer: TransferBooksState; recordedById?: string | null; now?: Date },
-): Promise<void> {
+): Promise<boolean> {
   const { transfer, companyId } = input;
+  const claimed = await tx.bankDeposit.updateMany({
+    where: { id: transfer.id, companyId, isDeleted: false },
+    data: { isDeleted: true },
+  });
+  if (claimed.count === 0) return false;
   await assertBooksOpenFor(tx, companyId, transfer.depositedAt, "This Transfer");
   const posted = await tx.accountTransaction.findMany({
```

and at the end of the same function (line 452):

```diff
     now: input.now,
   });
-  await tx.bankDeposit.update({ where: { id: transfer.id }, data: { isDeleted: true } });
+  return true;
 }
```

### 2. `src/controller/admin/financial/BankDepositController.ts` - `deleteBankDeposit` (line 144, the `await withCashAndBankTransaction(` line)

```diff
     // Undo the Transfer on both Cash & Bank Accounts, then retire it.
     // Reverse both Cash & Bank Accounts and the Journal Entry, then retire it.
-    await withCashAndBankTransaction((tx) =>
+    const undone = await withCashAndBankTransaction((tx) =>
       undoTransfer(tx, {
         companyId,
         transfer: existing,
         recordedById: (req as AuthRequest).user?.id,
       }),
     );
+    // #211: a concurrent DELETE retired it first - answer as a sequential second DELETE does.
+    if (!undone) {
+      return res.status(404).json({ success: false, error: "Transfer not found" });
+    }

     return res.status(200).json({ success: true, message: "Transfer deleted" });
```

**Both mounts are covered by this one patch.** The manager mount reuses the admin financial router
(`src/routes/manager/Manager.Routes.ts:54` imports `@/routes/admin/financial/Financial.Routes`, mounted at `/financial` on
line 115), so `DELETE /api/v1/manager/financial/bank-deposits/:depositId` runs the same `deleteBankDeposit`.

`undoTransfer` has no other caller in the live app (`grep -rn undoTransfer src` finds only these two files and the
unit test). If `src/services/books/event-postings.service.test.ts` asserts the return value is `undefined`, change it
to `true`; it does not today.

## What a client sees

| request | before | after |
|---|---|---|
| one DELETE of a live Transfer | 200 `{"success":true,"message":"Transfer deleted"}` | **unchanged** |
| a second DELETE, after the first finished | 404 `{"success":false,"error":"Transfer not found"}` | **unchanged** |
| two DELETEs at once: the first to commit | 200 | **unchanged** |
| two DELETEs at once: the other one | 200, and both accounts reversed a second time | **404 `Transfer not found`, nothing written** |
| a DELETE of a Transfer dated before the Books Start Date | 400, nothing written | **unchanged** |

Under heavy contention the losing request may also exhaust the five retries and answer 500
`Failed to delete bank deposit`, with nothing written - as any money write can today. It can no longer reverse twice.

## How to check it is live

1. Signed in as a company administrator, record a Transfer of 10 between two test accounts and note both balances.
2. Send two `DELETE /api/v1/admin/financial/bank-deposits/:depositId` for it at the same moment, for example:

   ```sh
   curl -s -X DELETE -H "Authorization: Bearer $TOKEN" https://<host>/api/v1/admin/financial/bank-deposits/<id> &
   curl -s -X DELETE -H "Authorization: Bearer $TOKEN" https://<host>/api/v1/admin/financial/bank-deposits/<id> &
   wait
   ```

3. One answers 200. On MongoDB the other answers either 404 or 500 (it can run out of its write-conflict retries while
   the winner is still committing): **either is a pass**. The status codes are not the verdict; the verdict is the money:
   both accounts are back at the balances of step 1, and each account shows exactly one `Transfer deleted ...`
   movement for this Transfer (two in all), next to its one original movement.
4. Run `check-duplicate-reversals.md` (this folder): it must not list the test Transfer.

## Existing data

The patch changes no stored row. Transfers already reversed twice stay wrong until corrected. Run the read-only check
in `check-duplicate-reversals.md` **before** applying the patch to see whether any exist; each row it lists is an
account balance off by the amount it shows. Correcting them is a separate, owner-approved data fix (a compensating
movement per account), not part of this patch.
