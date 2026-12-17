// Scratch seed (p202_f211_check only): one Transfer of 750, recorded (2 movements), deleted twice by the #211 race
// (4 reversal movements), its journal entry reversed once.
if (db.getName() !== "p202_f211_check") { print("refusing: not the scratch database"); quit(2); }
db.dropDatabase();
const cid = ObjectId("0000000000000000000c0211"), t = ObjectId("00000000000000000000f211");
const from = ObjectId("0000000000000000000a0001"), to = ObjectId("0000000000000000000a0002");
db.BankDeposit.insertOne({ _id: t, companyId: cid, amount: 750, depositedAt: ISODate("2026-11-21"), fromAccountId: from, toAccountId: to, referenceNumber: "F211-SEED", isDeleted: true });
const mv = (accountId, type, referenceType, at) => ({ companyId: cid, accountId, type, amount: 750, referenceType, referenceId: t, createdAt: ISODate(at) });
db.AccountTransaction.insertMany([
  mv(from, "DEBIT", "BANK_DEPOSIT", "2026-11-21T10:00:00Z"), mv(to, "CREDIT", "BANK_DEPOSIT", "2026-11-21T10:00:00Z"),
  mv(from, "CREDIT", "BANK_DEPOSIT_REVERSAL", "2026-11-22T10:00:00.010Z"), mv(to, "DEBIT", "BANK_DEPOSIT_REVERSAL", "2026-11-22T10:00:00.010Z"),
  mv(from, "CREDIT", "BANK_DEPOSIT_REVERSAL", "2026-11-22T10:00:00.050Z"), mv(to, "DEBIT", "BANK_DEPOSIT_REVERSAL", "2026-11-22T10:00:00.050Z"),
]);
const je = ObjectId("0000000000000000000e0001");
db.JournalEntry.insertMany([
  { _id: je, companyId: cid, sourceType: "TRANSFER", sourceId: t.toString(), reversedAt: ISODate("2026-11-22T10:00:00.010Z") },
  { companyId: cid, sourceType: "TRANSFER", sourceId: t.toString(), reversalOfId: je },
]);
// a healthy Transfer, deleted once: must NOT be listed
const t2 = ObjectId("00000000000000000000f212");
db.BankDeposit.insertOne({ _id: t2, companyId: cid, amount: 100, isDeleted: true });
db.AccountTransaction.insertMany([
  { companyId: cid, accountId: from, type: "DEBIT", amount: 100, referenceType: "BANK_DEPOSIT", referenceId: t2 },
  { companyId: cid, accountId: to, type: "CREDIT", amount: 100, referenceType: "BANK_DEPOSIT", referenceId: t2 },
  { companyId: cid, accountId: from, type: "CREDIT", amount: 100, referenceType: "BANK_DEPOSIT_REVERSAL", referenceId: t2 },
  { companyId: cid, accountId: to, type: "DEBIT", amount: 100, referenceType: "BANK_DEPOSIT_REVERSAL", referenceId: t2 },
]);
print("seeded");
