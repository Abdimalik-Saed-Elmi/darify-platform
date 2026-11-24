# Brief 16, item 3 (API half): U2 and U3, the last "utility" names

**Branch:** sukaan-api `spike/b16-names`, cut from `phase-0/boundaries` @ a7a1a5f. **Tip: acd2611**, pushed. Worktree `C:\dev\sukaan-wt\b16-names`.

**Nothing was run.** No node_modules, no tsc, no vitest, no mongod, no golden master. Every statement below about a gate is a prediction from reading the code and the base outputs. The orchestrator runs the gates.

**An Opus ledger review is needed before this lands.** U3 changes books data (two account names, and a lazy rename of stored account names in existing databases).

**Shape copied:** the chart's own version-3 rename in `src/services/books/chart-of-accounts.ts` (`CHART_OF_ACCOUNTS_VERSION`, `RENAMED_DEFAULTS`, `planChartRenames`, applied by `ensureChartOfAccounts` in `books.service.ts:234-242`); and for U2 the Brief 14 Service rename (09b157f, ee28fae).

## Commits

| Commit | What |
|---|---|
| 3b49c31 | U2: the four refusals, 12 files, 36 lines changed for 36 |
| acd2611 | U3: the two account names, 5 files |

## U2: the four sentences

| Old | New | Source occurrences |
|---|---|---|
| Utility company not found | **Service provider not found** | 19 |
| Bulk Utility Bill not found | **Bulk Bill not found** | 3 |
| Utility charge not found | **Service bill not found** | 2 |
| Choose the Utility Provider | **Choose the Service Provider** | 1 |

The vocabulary is the earlier rename's: "service provider" for the utility company (09b157f: "Service provider registered successfully", "Service provider is inactive"), "Bulk Bill" (09b157f: "Bulk Bill saved"), "service bill" for a utility charge (ee28fae: "Service bill removed"), "Service Provider" in title case where the old text had "Utility Provider" (09b157f: "Service Provider not found" at `bulk-utility-bill.service.ts:69`).

Every occurrence in the source changed, not only the fixture-pinned ones, so one sentence has one wording:
- `src/controller/admin/financial/UtilityChargeController.ts:374`
- `src/controller/admin/utility/BulkUtilityBillController.ts:103`
- `src/controller/admin/utility/UtilityCompanyController.ts:187, 456, 578`
- `src/controller/admin/utility/utility-company.helpers.ts:27`
- `src/controller/utility/setting/UtilityEmailSettingsController.ts:88, 136, 263`
- `src/controller/utility/setting/UtilityPdfSettingsController.ts:94`
- `src/controller/utility/setting/UtilitySmsSettingsController.ts:87, 127, 315, 369`
- `src/controller/utility/setting/UtilityWhatsAppSettingsController.ts:59, 110, 193, 255, 290`
- `src/services/utility/bulk-utility-bill.service.ts:181, 299, 483`
- `src/services/utility/utility-charge.service.ts:492`
- `src/utils/pdf-settings.ts:338, 410`

**The fixture, changed deliberately in the same commit:** `src/routes/admin/__fixtures__/pm-routes-at-b12-integration.json`, 11 lines, each the `"error"` text of one route, nothing else:
- line 5121: Utility charge not found → Service bill not found (`DELETE /financial/utility-charges/:chargeId`)
- lines 7054, 7061, 7068, 7075, 7082, 7089, 7096: Utility company not found → Service provider not found (the seven `/utility-companies/:utilityCompanyId…` routes)
- line 7131: Choose the Utility Provider → Choose the Service Provider (`POST /bulk-utility-bills`)
- lines 7145, 7152: Bulk Utility Bill not found → Bulk Bill not found (`GET /bulk-utility-bills/:billId`, `POST …/payments`)

No test file asserts any of the four sentences, and no code compares a message against them (searched). Status codes, routes, identifiers and field names are unchanged.

`pm-routes-at-9fad621.json` still holds the old wording. No test reads it (`pm-routes-characterisation.test.ts:83` reads only the b12 fixture; line 76 mentions the older one as history). It was left as recorded. If the orchestrator wants it to follow, that is 11 + 4 more lines.

## U3: the two accounts

| Key (unchanged) | Code, kind (unchanged) | Old name | New name | Where |
|---|---|---|---|---|
| UTILITY_INCOME | 4300, REVENUE | Utility Income | **Service Income** | `src/services/books/chart-of-accounts.ts:81` |
| UTILITY_PURCHASES | **5400**, EXPENSE | Utility Purchases | **Service Purchases** | `src/services/books/chart-of-accounts.ts:88` |

`DEFAULT_CHART` is the only place the names are created. `planChartSeed` (the default chart) and `ensureSystemLedgerAccount` (`books.service.ts:247`) both read the name from it. There is no second copy in the demo seed, `prisma/`, `scripts/` or the golden-master scenario: all create accounts through `ensureChartOfAccounts`.

Also in acd2611:
- `chart-of-accounts.ts:59`: `CHART_OF_ACCOUNTS_VERSION` 4 → 5. `chart-of-accounts.ts:166-168`: two `RENAMED_DEFAULTS` rows (see "Existing databases").
- `src/services/supplier/supplier-bill.service.ts:558`: the Supplier bills list labels a Bulk Bill row `category: "Utility Purchases"`, a hard-coded copy of the 5400 account's name. Now "Service Purchases". **This is one step past "account names only";** it is a display label in a list response, not books data, not in the fixture and not in the golden master. Revert that one line if it is not wanted.
- Tests: `chart-of-accounts.test.ts` (the two names in the list; four new cases for the version-5 rename: renames the two and nothing else, keeps a Company's own rename, no-op at version 5, key/code/kind unchanged), `financial-statements.test.ts:161, 170` (the P&L rows take their names from `DEFAULT_CHART`).
- The fixture `pm-routes-at-b12-integration.json`: 4 `"name"` lines (6166, 6294 in the chart of accounts route; 6603, 6659 in the trial balance route). **The brief did not mention that the fixture pins the account names too.**

Not changed: every key, code, kind, `connectedTo` label, posting plan, journal memo, amount, enum value and identifier. Reports order accounts by code (`financial-statements.ts:34`), not by name, so no row moves.

### Existing databases (run-book note)

Account names are stored on `LedgerAccount.name`. Changing `DEFAULT_CHART` alone would rename nothing already stored: a new Company would get "Service Income" and an existing one would keep "Utility Income" for ever.

The chart already has an upgrade step for this, used once for version 3 ("Rent Receivable" → "Tenant Receivable"). I used it and added no new mechanism:
- `BooksSettings.chartVersion` records the chart version a Company was last seeded at.
- When it is below `CHART_OF_ACCOUNTS_VERSION`, `ensureChartOfAccounts` applies `planChartRenames` and stamps the new version.
- A rename applies only where the stored name still equals the old default. **A Company that renamed the account itself keeps its own name.**

**Run-book:**
- No manual step is required. The rename happens per Company the first time after deploy that anything calls `ensureChartOfAccounts`: opening an accounting page, the Expense Category list, setting the Books Start Date, the catch-up, or opening balances.
- Until then a Company's stored names are the old ones. A posting alone does not trigger it (`ensureSystemLedgerAccount` finds the existing row). To rename every Company at once at deploy, run the existing `scripts/migrate-books-chart-of-accounts.ts`, which calls `ensureChartOfAccounts` for each Company. I did not run or change it; read its header for its flags first.
- It is a label change on the account row. Journal lines point at the account by id, so every past entry and report shows the new name afterwards, including for closed periods. No journal entry is written, edited or removed. **For the ledger reviewer:** is a retroactive label on historical reports acceptable? Version 3 set the precedent.
- There is no down step. Reverting the code leaves renamed rows as "Service …" with `chartVersion` 5; undoing it means renaming the two rows back by hand.
- Under ADR-049 no database with real records exists, so this matters first at T-UPGRADE. The demo databases are re-seeded and get the new names directly.

## Golden master: predicted moved files

Read from `scripts/golden-master/scenario.ts` and `/c/dev/sukaan-wt/three-base/golden-master-out/base-steps`. Exactly **three** of the 31 files contain either name:

| File | Lines that move | Why |
|---|---|---|
| `04-trial-balance/journal-lines.json` | **103** (85 "4300 Utility Income", 18 "5400 Utility Purchases") | each line prints `<code> <account name>` (`scenario.ts:914, 939`) |
| `04-trial-balance/trial-balance-2025-02-28.json` | 2 (one `"name"` per account) | the trial balance rows |
| `04-trial-balance/trial-balance-2025-03-31.json` | 2 (one `"name"` per account) | the trial balance rows |

In each, the only difference should be the text `Utility Income` → `Service Income` and `Utility Purchases` → `Service Purchases`. No line should be added, removed or re-ordered: journal lines sort on date, source type, source key, entry ordinal and position (`scenario.ts:938, 943`), never on the account name; the trial balance sorts by code.

**Against the line's current expected result (28/31, the three declared booksStartDate files):** the two trial balance files are already in that declared set, so they will carry both differences (booksStartDate and the names). `journal-lines.json` is the one newly differing file. **Expected: 27/31 identical;** differing: `books-health-check.json` (booksStartDate only, no name in it), the two trial balances, and `journal-lines.json`.

No other file should move. The other 28 contain neither name. `manifest.json` holds no content hash and its counts (id labels, stamps) do not depend on the name. `chartVersion` appears in no output. Anything else differing is a defect in this change, not a declared difference.

## The remaining "utility" strings (not renamed)

U3 names the two accounts only, so nothing else was touched. A rough search of string literals in non-test source (a regular expression, so treat the counts as approximate) finds about 110 lines; the 37 in `src/architecture/*` are identifiers in allowlists, not text. What is left that a person can read:

| Kind | File | Count |
|---|---|---|
| Account name "Uncollected Supplier Utility" (2210) and five `connectedTo` labels ("Utility Charges on Invoices", "Bulk Utility Bills", …) | `src/services/books/chart-of-accounts.ts` | 6 lines (63, 72, 73, 81, 88; plus the old names kept in `RENAMED_DEFAULTS`, which must stay) |
| Journal memos and Cash & Bank descriptions "Bulk Utility Bill: …", "Bulk Utility Bill payment: …" (recorded by the golden master) | `src/services/utility/bulk-utility-bill.service.ts` (143, 219, 240, 277), `src/services/utility/utility-books-adapter.ts` (73, 84) | 6 |
| Opening-balance details and notes | `src/services/books/opening-balances.service.ts` (449, 458, 465, 468) | 4 |
| Catch-up labels "Supplier utility bills", "Supplier utility bill payments" | `src/services/books/ports/catch-up-port.ts` (56, 57) | 2 |
| Health-check and report labels | `src/services/report/accounting-reports.service.ts`, `src/services/books/accounting.service.ts:92` | 3 |
| Audit descriptions ("Registered … utility company", "Created utility admin …") | `UtilityCompanyController.ts`, `UtilityCompanyUsersController.ts` | about 8 |
| Fallback label "Utility Provider" in the Supplier bills list | `src/services/supplier/supplier-bill.service.ts:557` | 1 |
| Utility portal controllers (messages naming request fields, logs) | `UtilityBillController.ts`, `UtilityPortalController.ts`, `UtilityCustomerController.ts`, `UtilityBillReminderController.ts` | about 20 |

Two to put to the owner:
- **2210 "Uncollected Supplier Utility"** is a third account name that says utility. U3 does not name it. It is in the golden master (2 trial balance lines and many journal lines).
- **The `connectedTo` labels** show on the chart of accounts screen beside the renamed accounts: "Service Income, connected to Utility Charges on Invoices". They are pinned by the route fixture, not the golden master.

Comments and test titles in `src/services/books/*-posting-plans.ts`, `supplier-utility-rules.ts` and three tests still say "Utility Income" and "Utility Purchases". Left alone, so that no posting-plan file appears in a diff that claims to change no posting.

**Web half:** `sukaan-web app/dashboard/admin/utilities/bulk-bills/_components/NewBulkBillDialog.tsx:441` says "posts Utility Purchases and Owed to Suppliers". It should read "Service Purchases" once this lands. No web code keys on either account name (searched `app`, `components`, `lib` in `C:\dev\sukaan-wt\b13-land-web`).

## Gates the orchestrator should run

1. `npx prisma generate`, tsc.
2. Architecture tests; full vitest. Expected to matter: `chart-of-accounts.test.ts`, `financial-statements.test.ts`, `books.service.test.ts` (asserts `chartVersion` equals the constant), `pm-routes-characterisation.test.ts` (15 fixture lines changed across the two commits, 434 entries, none added).
3. Live mongo suites.
4. Golden master with the hook `scripts/b15-tz-hook.ts`: expect 27/31 as above.
5. Opus ledger review of acd2611.

## What the brief got wrong

- **3cedd91 is not the Service rename.** It is Brief 15 E, the e-mail footers. The Service vocabulary is in Brief 14's 09b157f and ee28fae.
- **"Utility Purchases" is account 5400;** the brief gave a code only for 4300.
- **The PM route fixture pins the two account names** (4 lines), so U3 changes the fixture as well as the golden master.
- **"Four refusal messages" are 25 source occurrences,** 11 fixture lines. "Utility company not found" alone is in 19 places, most in the service-provider portal controllers that the fixture does not cover.
- **Handover §8 says account names "must not be renamed (owner, U3)".** The U3 entry in EXISTING-DEFECTS.md and this brief say the opposite for these two. I followed the defect entry and the brief; the handover line is stale.
- **An upgrade step already exists** (chart version 3), so the answer to "is one needed" is yes, and it is two rows and a version bump, not a new script.
- **`docs/briefs/b15/names-report.md` holds no Service vocabulary;** it is about the e-mail template and the owner menu.

## Not done

- No gate was run.
- I read CONTEXT.md, ADR-001, ADR-016, ADR-018 and ADR-049 in full; the other decision records I did not read. None of the titles concerns account names or message wording, but that is from titles only.
