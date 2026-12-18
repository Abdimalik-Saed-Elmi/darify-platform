# Issue #211 - read-only production check: Transfers reversed more than once

**For the owner to run himself, against the live MongoDB.** No agent has run this against production. It lists every
Transfer (`BankDeposit`) whose Cash & Bank movements were reversed more than once - the damage the #211 race leaves
behind. Run it before applying `LIVE-PATCH.md` (to find existing damage) and after (it must not list new Transfers).

**It is read-only.** It is one `countDocuments` and one `aggregate` whose stages are `$match`, `$group`, `$lookup`, `$project` and `$sort`
only: no `$out`, no `$merge`, no update, insert or delete. It is safe on a secondary
(`readPreference=secondary`). It reads three collections: `AccountTransaction`, `BankDeposit`, `JournalEntry`.

## How to run it

```sh
mongosh "<the live connection string>" --quiet --file check-duplicate-reversals.js
```

where `check-duplicate-reversals.js` is the block below, copied unchanged (everything between the two
`// ---- f211 check` lines). Run it with `--file` as above, or paste it ONCE into a FRESH `mongosh` session on the live
database. Pasting it a second time into the same session fails with `SyntaxError: Identifier 'scanned' has already been
declared` (the block declares `const`s); open a new session to run it again.

```js
// ---- f211 check: begin (READ-ONLY - aggregate only)
// What this ran against: the database name, and how many Transfer movements it scanned (0 = wrong database, nothing checked).
const scanned = db.getCollection("AccountTransaction").countDocuments({ referenceType: "BANK_DEPOSIT" });
print(`Database: ${db.getName()}`);
print(`BANK_DEPOSIT movements scanned: ${scanned}`);
const rows = db.getCollection("AccountTransaction").aggregate([
  // Every Cash & Bank movement a Transfer made, and every reversal of one.
  { $match: { referenceType: { $in: ["BANK_DEPOSIT", "BANK_DEPOSIT_REVERSAL"] } } },
  // Per Transfer and account: how many movements, how many reversals, and the net they left on the balance
  // (CREDIT adds to the balance, DEBIT takes from it - cash-and-bank-rules.ts balanceDelta).
  { $group: {
      _id: { transferId: "$referenceId", accountId: "$accountId" },
      companyId: { $first: "$companyId" },
      postings: { $sum: { $cond: [{ $eq: ["$referenceType", "BANK_DEPOSIT"] }, 1, 0] } },
      reversals: { $sum: { $cond: [{ $eq: ["$referenceType", "BANK_DEPOSIT_REVERSAL"] }, 1, 0] } },
      net: { $sum: { $cond: [{ $eq: ["$type", "CREDIT"] }, "$amount", { $multiply: [-1, "$amount"] }] } },
      reversedAt: { $push: { $cond: [{ $eq: ["$referenceType", "BANK_DEPOSIT_REVERSAL"] }, "$createdAt", "$$REMOVE"] } },
  } },
  // Per Transfer.
  { $group: {
      _id: "$_id.transferId",
      companyId: { $first: "$companyId" },
      postings: { $sum: "$postings" },
      reversals: { $sum: "$reversals" },
      accounts: { $push: { accountId: "$_id.accountId", postings: "$postings", reversals: "$reversals", netLeftOnBalance: "$net", reversedAt: "$reversedAt" } },
  } },
  // A Transfer reversed more than once: more reversal movements than movements.
  { $match: { $expr: { $gt: ["$reversals", "$postings"] } } },
  { $lookup: { from: "BankDeposit", localField: "_id", foreignField: "_id", as: "transfer" } },
  { $lookup: {
      from: "JournalEntry",
      let: { cid: "$companyId", sid: { $toString: "$_id" } },
      pipeline: [
        { $match: { $expr: { $and: [{ $eq: ["$companyId", "$$cid"] }, { $eq: ["$sourceType", "TRANSFER"] }, { $eq: ["$sourceId", "$$sid"] }] } } },
        { $project: { _id: 1, reversalOfId: 1 } },
      ],
      as: "journal",
  } },
  { $project: {
      _id: 0,
      transferId: "$_id",
      companyId: 1,
      amount: { $arrayElemAt: ["$transfer.amount", 0] },
      referenceNumber: { $arrayElemAt: ["$transfer.referenceNumber", 0] },
      depositedAt: { $arrayElemAt: ["$transfer.depositedAt", 0] },
      isDeleted: { $arrayElemAt: ["$transfer.isDeleted", 0] },
      postings: 1,
      reversals: 1,
      journalEntries: { $size: "$journal" },
      journalReversals: { $size: { $filter: { input: "$journal", cond: { $ne: [{ $ifNull: ["$$this.reversalOfId", null] }, null] } } } },
      accounts: 1,
  } },
  { $sort: { companyId: 1, depositedAt: 1, transferId: 1 } },
]).toArray();
print(`Transfers reversed more than once: ${rows.length}`);
rows.forEach((r) => printjson(r));
// ---- f211 check: end
```

## How to read the output

The first three lines are:

```
Database: <name>
BANK_DEPOSIT movements scanned: <n>
Transfers reversed more than once: <k>
```

1. **`Database:`** must be the live application database. The repo calls the production database `skyproperty`
   (`scripts/upgrade-xamar-demo.ts` refuses it under that name; `BASELINE-CUTOVER-plan.md` 1.4 keeps the question of
   which cluster holds it open). If it prints `test` or any other name, the connection string named no database or
   the wrong one: nothing was checked.
2. **`BANK_DEPOSIT movements scanned:`** is how many Transfer movements the check looked at. It must be **above 0**
   for a company that has ever recorded a Transfer.
3. **`Transfers reversed more than once: 0` is an all-clear ONLY when the scanned count is above 0.** With a scanned
   count of 0 it means the check looked at nothing (wrong database, or no Transfers ever recorded) - not that there is
   no damage.

Otherwise each Transfer reversed more than once is printed as one document:

| field | meaning |
|---|---|
| `transferId`, `companyId` | the `BankDeposit` and its Company |
| `amount`, `referenceNumber`, `depositedAt`, `isDeleted` | the Transfer as stored (`isDeleted` should be `true`) |
| `postings` | its Cash & Bank movements when it was recorded - normally **2** (one per account) |
| `reversals` | its reversal movements (`Transfer deleted ...`) - normally **2**; **4 is the #211 race once** |
| `journalEntries`, `journalReversals` | its journal entries and how many of them are reversals - normally **2** and **1** |
| `accounts[]` | one per account: `postings`, `reversals`, the `reversedAt` time of each reversal, and `netLeftOnBalance` |

`accounts[].netLeftOnBalance` is the money. For a Transfer recorded and then deleted once it is **0** on each
account. After the race it is **+amount on the account the Transfer came from** and **-amount on the account it went
to**: that is exactly how far each account's `Account.balance` is from its ledger account. Two `reversedAt` times a
few milliseconds apart on the same account confirm a double click / retried request rather than anything else.

If `journalReversals` is **1** while `reversals` is more than `postings`, the ledger is right and the Cash & Bank
balances are wrong - the #211 signature. The correction (a compensating movement of `-netLeftOnBalance` on each
listed account, or a reversal of the extra reversal movements) is a separate data fix for the owner to approve; this
check changes nothing.

## Proved on

The block above, copied byte for byte out of this file (between the two marker lines), was run with `mongosh --file`
against the local read-only test copy `sukaan_b23_test` (localhost:27017) on 17 Dec 2026. It parsed, ran, and
printed `Database: sukaan_b23_test`, `BANK_DEPOSIT movements scanned: 6` (above 0, so the all-clear means something) and
`Transfers reversed more than once: 0` (`check-run.txt` in this folder; the verdict is mongosh's exit code,
from an appended `if (rows.length !== 0) quit(1)`). The other way round, on a scratch database (`p202_f211_check`,
seeded by `f211-check-control-seed.js` with one Transfer of 750 reversed twice and one healthy deleted Transfer), it
scanned 4 movements and listed exactly the damaged one - reversals 4, journalReversals 1, netLeftOnBalance +750 / -750 - and not the healthy
one (`check-control-run.txt`). The extracted block's sha256 is in `check-block.sha256`. It was not run against any
production database.
