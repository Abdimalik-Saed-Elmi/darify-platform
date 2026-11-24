# Brief 16 U2 + U3 — independent ledger review

Worktree `C:\dev\sukaan-wt\b16-names`, branch `spike/b16-names` @ acd2611, reviewed as `git diff a7a1a5f..acd2611` (16 files, +76 / -48). I only read files and ran git. No vitest, tsc, npm or mongod.

**Verdict: ACCEPTED WITH FINDINGS.** None of the findings blocks landing. F1 is a small hardening I recommend.

## 1. Only display names change (U3)

- `src/services/books/chart-of-accounts.ts:81` and `:88`: only the `name` changed. Key `UTILITY_INCOME`/`UTILITY_PURCHASES`, code 4300/5400, kind REVENUE/EXPENSE and `connectedTo` are the same as before. `SYSTEM_ACCOUNT` keys at `:33` and `:41` are untouched.
- Posting plans resolve accounts by key, not name: `rent-posting-plans.ts:82` (`accountKey: "UTILITY_INCOME"`) and `utility-posting-plans.ts:30` (`accountKey: "UTILITY_PURCHASES"`), resolved through `books.service.ts` `resolveRef` → `ensureSystemLedgerAccount` (`findFirst { companyId, systemKey }`).
- Every account lookup in `src` is by `systemKey` or id: `financial-statements.ts:200,251`, `accounting-reports.service.ts:187`, `supplier-bill.service.ts:292,314`, `chart-of-accounts.ts:182`. I grepped `src` and `scripts` for `ledgerAccount.find*/count/updateMany` with a `name` filter and for `.name === "..."` comparisons. No ledger account is found, matched, filtered or grouped by name anywhere.
- The only name-based matching touching accounts is `matchBuiltInExpenseAccount` (`chart-of-accounts.ts` EXPENSE_ALIASES). It maps Expense Category names to REPAIRS/SALARIES/OFFICE/OTHER only and has no utility entry. `ensureExpenseCategoriesLinked` (`books.service.ts:317-344`) creates categories named after accounts only for `OFFERED_EXPENSE_CATEGORY_KEYS` (REPAIRS_MAINTENANCE, OFFICE, OTHER_EXPENSES), not for UTILITY_PURCHASES. So no stray category is created and no "same name" guard flips.
- Ordering: report sort keys are `code + name` (`financial-statements.ts:32-34`, `accounting.service.ts:205-206`). The codes 4300 and 5400 are unique, so the rename cannot reorder a report row. The golden-master journal-line sort key (`scenario.ts` ~line 919: date|source|key|ordinal|position) does not include the name.
- Association Books: `association-accounts.ts:53-56` defines its own three accounts and none uses these keys. The rename step is limited to `COMPANY_BOOK` (`books.service.ts:226`). Fund balancing and association closure are not touched.
- Opening balances: `opening-balances.service.ts:49` labels lines live through `builtInAccount(key).name`, but only for asset and liability keys. 4300 and 5400 never appear there.
- Subledger registration and P&L/TB grouping are by kind and key. Neither changed.

## 2. The version-5 rename step

`RENAMED_DEFAULTS` (`chart-of-accounts.ts:163-169`) gains `["UTILITY_INCOME","Utility Income",5]` and `["UTILITY_PURCHASES","Utility Purchases",5]`. These work exactly like the two version-3 rows. `planChartRenames` (`:175-187`) does the following:
- skips the row when `fromVersion >= 5`;
- finds the account by `systemKey`;
- renames it only when `account.name === oldName` (an exact match), so a Company's own rename is kept;
- reads the target name from `DEFAULT_CHART`.

`ensureChartOfAccounts` (`books.service.ts:223-243`) runs the renames only when `settings.chartVersion < 5`, then sets `chartVersion = 5`. So the step is idempotent.

- **New Companies and Companies missing the accounts:** they are seeded straight from `DEFAULT_CHART` with the new names (`planChartSeed`). `ensureSystemLedgerAccount` does the same. `planChartRenames` works on the account list read before seeding, so it cannot double-act.
- **Concurrent calls:** two calls that both read version 4 both write the same target name to the same id. The result is the same. The update is `ledgerAccount.update({ where: { id } , data: { name } })`, so it creates no rows and cannot hit the `uniqueKey` unique index. It cannot duplicate an account.
- **Balances and history:** the step touches no balances, journal lines or opening balances. The only writes are `LedgerAccount.name` and `BooksSettings.chartVersion`.
- **JournalLine does not copy the name.** The `prisma/schema.prisma` JournalLine model (~3782-3812) holds only `ledgerAccountId` plus a relation. Every report joins the name live (`accounting.service.ts:700,753`, `financial-statements.ts:56,371`). After the rename, every past report re-run, including the trial balances for February and March 2025 and the account history, shows "Service Income" / "Service Purchases" against the same code, with unchanged figures. PDFs or exports produced before the rename keep the old text. This is the declared behaviour, not a recompute: no amount moves.
- **Collision:** `LedgerAccount.name` has no uniqueness rule, and `planLedgerAccountInput` (`chart-of-accounts.ts:276-290`) does no duplicate check. The rename cannot fail, but see F2.

## 3. Golden-master prediction

`C:\dev\sukaan-wt\three-base\golden-master-out\base-steps` has 31 files. "Utility Income" or "Utility Purchases" appears in exactly three of them:

| file | Utility Income | Utility Purchases | lines |
|---|---|---|---|
| 04-trial-balance/journal-lines.json | 85 | 18 | 103 |
| 04-trial-balance/trial-balance-2025-02-28.json | 1 (l.247) | 1 (l.319) | 2 |
| 04-trial-balance/trial-balance-2025-03-31.json | 1 (l.247) | 1 (l.331) | 2 |

The other 28 files have none. The journal-lines text comes from the live account name (`scenario.ts:903-939`, `acc.get(l.ledgerAccountId)`), so all 103 lines change in the name text only. The builder's list of three files is complete.

- None of the 31 files contains `chartVersion` or BooksSettings, so the version bump does not appear in any output. The scenario starts from an empty database and seeds the new names directly.
- None of the outputs contains any of the four U2 sentences, so U2 moves no golden-master file.
- None of the outputs contains "Service Income" or "Service Purchases" already, so the rename creates no collision in the outputs.
- **Caveat:** these base outputs are the three-base capture (9043585). If the line's own accepted master at a7a1a5f has more utility postings, the line count in `journal-lines.json` will differ, but the file set will not.

## 4. U2

- The commit changes four sentences at 26 code sites. All of them are the `error`/message text only, with the same `res.status(...)` / `...Error(msg, 404)` / `throw new Error` and the same control flow:
  - "Utility company not found" → "Service provider not found"
  - "Bulk Utility Bill not found" → "Bulk Bill not found"
  - "Utility charge not found" → "Service bill not found"
  - "Choose the Utility Provider" → "Choose the Service Provider"
- All three "not found" replacements still contain "not found". Every controller that maps status by `msg.includes("not found")` or `/not found/i` therefore keeps the same status code. No code anywhere compares against the old literal; grep finds none left outside the historical `pm-routes-at-9fad621.json`, which the test does not compare (`pm-routes-characterisation.test.ts:83` uses only `pm-routes-at-b12-integration.json`).
- The fixture diff `pm-routes-at-b12-integration.json` is 15 lines out and 15 in, and every changed line is one of these:
  - 7 × "Service provider not found"
  - 2 × "Bulk Bill not found"
  - 1 × "Service bill not found"
  - 1 × "Choose the Service Provider"
  - 4 × account `name` (2 × Service Income, 2 × Service Purchases), from U3

  Nothing else changed.

## 5. Other things in the diff

- `supplier-bill.service.ts:558`: a hard-coded `category` display label in the supplier profile list. It is not used as a filter or key anywhere in `src`.
- Tests: `chart-of-accounts.test.ts` adds four cases (rename, own rename kept, already at version 5, key/code/kind unchanged). `financial-statements.test.ts` changes only the two names.
- Comments and test titles that still say "Utility Income"/"Utility Purchases" (`rent-posting-plans.ts:49`, `utility-posting-plans.ts:4`, `supplier-utility-rules.ts:9,13`, three test titles) are not executed. They are stale wording only.
- Nothing else appears in the diff beyond what the two commits describe.

## Findings

- **F1 (Low): the rename can overwrite a Company's own rename made at the same moment.** `books.service.ts:236` updates by id with no condition, after the list was read at `:226`. If a Company admin renames 4300 or 5400 between that read and the update, the admin's name is overwritten by "Service ...". The window is tiny and version 3 already has the same issue. Suggested fix: `updateMany({ where: { id, name: oldName }, data: { name } })`. This needs `planChartRenames` to also return `oldName`.
- **F2 (Low): two accounts can end up with the same name.** A Company that already has a Company-added account named "Service Income" or "Service Purchases" will, after the rename, show two rows with the same name, told apart only by code, in the TB, P&L and pickers. It does not mis-post, because posting is by key. The builder did not address this. Before landing, run a read-only count on production (any LedgerAccount, Company Book, whose name case-insensitively equals either new name and whose `systemKey` is not UTILITY_*), or accept the risk explicitly.
- **F3 (Info): most U2 sites are not pinned by the fixture.** 26 code sites change, but the route fixture pins only 11 responses. The other 15 (the Email/SMS/WhatsApp/PDF settings controllers, `pdf-settings.ts:338,410`, and two `bulk-utility-bill.service.ts` paths) are changed but not pinned. The wording is consistent with the owner's instruction. ADR-018 freezes responses, so the owner's acceptance should list all four sentences, not just the pinned routes.
- **F4 (Info): one changed response is pinned nowhere.** The supplier-profile `category: "Service Purchases"` label is a frozen-response change that neither the fixture nor the golden master pins. It should be named in the declared-change list.
- **F5 (Info): history now shows the new names.** Past reports re-run after the rename show the new names, because the name is read live. This is expected. It should be stated in the declared change so nobody reads it as a recompute.
- **F6 (Info): check the counts against the line's own master.** Confirm the 103/2/2 line counts against the line's own accepted golden master at a7a1a5f, not only against three-base.

- **F7 (Info, found after the hand-off): one screen still shows the old name.** I grepped the main checkout's `Frontend` folder (not a b16 worktree). The only account-name match is fixed text at `Frontend/app/dashboard/admin/utilities/bulk-bills/_components/NewBulkBillDialog.tsx:441`: "posts Utility Purchases and Owed to Suppliers". It is display text, not a lookup, so nothing breaks. But that screen will still say the old name, so it needs a matching web change.

## Golden-master files expected to move (name text only)

1. `04-trial-balance/journal-lines.json` (103 lines: 85 Income, 18 Purchases)
2. `04-trial-balance/trial-balance-2025-02-28.json` (2 lines)
3. `04-trial-balance/trial-balance-2025-03-31.json` (2 lines)

No other file moves, and no figure moves.
