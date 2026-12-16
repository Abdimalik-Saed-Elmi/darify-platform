# usage: python f2-plants.py <plant-id> apply|check   (cwd = /c/dev/wf2/apps/api)
import sys
P = {
 "P1-no-isolation-level": ("src/services/financial/cash-and-bank-posting.service.ts",
   "return await (usePostgres ? client.$transaction(work, POSTGRES_MONEY_TRANSACTION) : client.$transaction(work));",
   "return await client.$transaction(work); // F2 PLANT P1"),
 "P2-no-deadlock-recognition": ("src/services/financial/cash-and-bank-rules.ts",
   "  if (usePostgres && /\\b40P01\\b|deadlock detected|\\b40001\\b|could not serialize access/.test(message)) return true;\n",
   "  // F2 PLANT P2\n"),
 "P3-no-snake-case-open-slot": ("src/areas/core/building-roles.ts",
   "  return e.code === \"P2002\" && Array.isArray(raw) && raw.map(String).includes(\"open_slot\");\n}",
   "  return false; // F2 PLANT P3\n}"),
 "P4-cancel-route-unconditional": ("src/controller/utility/UtilityBillController.ts",
   "        id: existing.id,\n        status: { in: [UtilityBillStatus.DRAFT, UtilityBillStatus.SENT] },\n      },\n      data: { status: UtilityBillStatus.CANCELLED, isVoided: true },\n",
   "        id: existing.id, // F2 PLANT P4\n      },\n      data: { status: UtilityBillStatus.CANCELLED, isVoided: true },\n"),
 "P5-mark-sent-unconditional": ("src/services/utility/utility-bill-reminder.service.ts",
   "      id: billId,\n      status: { in: [...SENDABLE_STATUSES] },\n",
   "      id: billId, // F2 PLANT P5\n"),
}
pid, op = sys.argv[1], sys.argv[2]
f, old, new = P[pid]
s = open(f, encoding="utf8", newline="").read()
o = old.replace("\n", "\r\n") if "\r\n" in s else old
n = new.replace("\n", "\r\n") if "\r\n" in s else new
assert s.count(o) == 1, (pid, "anchor not found once")
open(f, "w", encoding="utf8", newline="").write(s.replace(o, n))
print(f)
