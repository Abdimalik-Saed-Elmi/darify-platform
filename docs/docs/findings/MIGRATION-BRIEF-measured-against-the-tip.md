# The migration brief's §1 measures the baseline commit, not the system

**Measured 24 November 2026**, while grilling `docs/plans/MIGRATION-BRIEF.md` and
`docs/plans/STACK-MIGRATION.md`. Every number below is `git`-derived; the commands are named so
each one can be re-run.

## The cause

`Backend/` and `Frontend/` both have their **working tree checked out on `main`**, and in both
repositories `main` is the 6 November baseline commit with **no commits since**:

- `Backend` → `bb33179 Fri Nov 6 00:28:34 2026 Initial commit: Sukaan API baseline`
- `Frontend` → `09a6374 Fri Nov 6 00:29:16 2026 Initial commit: Sukaan web baseline`

All of the work lives on branches. `git rev-list --left-right --count main...origin/phase-0/boundaries`
→ `0 441`. For the web, `main...origin/spike/b21-ui` → `0 202`.

A `wc -l` or a `find` in either working directory therefore measures the **characterisation
baseline**, which is what §1 did.

## The two trees, side by side

| | §1 of the brief (`main`, 6 Nov) | `origin/phase-0/boundaries` (23 Nov) |
|---|---|---|
| Backend `.ts` under `src/` | **521** | **1,015** |
| Prisma schema lines | **3,563** | **5,680** |
| Models | **96** | **146** |
| Enums | **58** | **81** |
| `@db.ObjectId` | **392** | **645** |
| `Float` fields | **149** | **169** |
| `Decimal` fields | 0 | 0 (the 4 `Decimal` hits are a comment and two `Int` field names) |
| `Json` fields | **15** | **26** |
| `isDeleted` | **47** | **54 mentions, 48 models** |
| `@@index` / `@@unique` | **286 / 26** | **386 / 49** |
| `@relation` attributes | **283** | **278** |
| Models with no `companyId` | **18** (17 + `Company`) | **20** (+ `BooksRepostGuard`, `SubscriptionPlanVersion`) |

Web: `823` `.tsx` on `main`; **`960`** on `origin/spike/b21-ui` (24 Nov, the newest web branch);
`926` on `origin/phase-0/screens` (14 Nov).

Commands: `git show <ref>:prisma/schema.prisma | grep -c ...`, and
`git ls-tree -r --name-only <ref> -- src | grep -c '\.ts$'`.

## P0's own numbers

| | Brief | Measured |
|---|---|---|
| Worktrees | "all 109" | **145** — 109 in `Backend`, **36 in `Frontend`** |
| Dirty worktrees | — | **13** — 11 in `Backend`, 2 in `Frontend` |
| Branches named | **7** | **175** local — 131 `Backend`, 44 `Frontend` |
| Branches with no upstream | — | **79** — 77 `Backend` (including `main`), 2 `Frontend`; plus **4** web branches ahead of theirs |

Commands: `git -C <repo> worktree list`, `git -C <repo> for-each-ref --format='%(upstream:track)' refs/heads`.

## Repository topology, which neither document states

Three independent repositories, nested but **not submodules** — the docs repo
(`sukaan-docs`) tracks nothing under `Backend/` or `Frontend/` (`git ls-files Backend` → 0):

- `.` → `sukaan-docs` (this repo: ADRs, plans, owner protocol)
- `Backend/` → `sukaan-api`
- `Frontend/` → `sukaan-web`

P1 ("move `Backend/` → `apps/api`") is therefore a **three-repository merge**, and the oracle
(`scripts/golden-master/`, `src/architecture/`) exists on `origin/phase-0/boundaries` and **not on
`main`** — `git cat-file -e main:scripts/golden-master/run.ts` fails.

## The 149 Floats do not fall into two buckets

Measured on `main` (the tree §2.1's count of 149 describes). Classified by name, then read:

- `UnitFeeSettings.serviceFeeValue` is **polymorphic**: its sibling is
  `serviceFeeType FeeAmountType @default(PERCENTAGE)`. One column holds either a percentage or a
  fixed amount. So does `PromoCode.discountValue` (sibling `discountType PromoDiscountType`) and
  `FinancialPayment.discountValue`. **A per-field verdict cannot decide these; the verdict depends
  on a sibling row value.**
- `UnitFeeSettings.additionalFees` is `Json`, documented as
  `[{ name, type: PERCENTAGE|FIXED, value }]` — **money inside one of the Json fields.**
- Seven rate fields are money *per unit of measure*, not money: `UtilityCompany.ratePerUnit`,
  `UtilityCompany.buyingRate`, `UtilityBill.ratePerUnit`, `UtilityCharge.ratePerUnit`,
  `BulkUtilityBill.buyingRate`, `OwnerInvoiceLine.rate`, `UnitType.serviceChargeRate`. A rate per
  kWh at `Decimal(18,2)` rounds `0.0085` to `0.01` — an 18% error on every metered bill.
  Rukna needed **six** precisions for this: `(18,2)`×90, `(18,4)`×25, `(5,4)`×9, `(6,3)`×8,
  `(18,3)`×8, `(6,2)`×2.
- `UnitType.serviceChargeRate` is called a rate and its own comment says it is money
  ("Monthly Owner Service Charge for Units of this type"). **Name heuristics decide nothing.**

## The three classes hidden inside "the ten models with no companyId"

P5 says the guard "refuses any query on a `companyId`-bearing model when the scope is absent" and
then names, as its first target, ten models **that do not bear `companyId`**. Measured, they are
three different problems:

- **Scope present under another name (3):** `UtilityCompany`, `UtilityCustomer`, `UtilityBill` all
  carry **`parentCompanyId`**. They are scoped; a guard keyed on the literal `companyId` waves
  them through.
- **Scope only through a parent (8):** the four `UtilityCompany*Settings` (via `utilityCompanyId`,
  two hops), `LeaseTenant` (`leaseId`), `PayrollLine` (`payrollId`), `SalaryStructureAllowance`
  and `SalaryStructureDeduction` (`salaryStructureId`). A `$extends` hook sees the model and the
  args; `where: { salaryStructureId }` tells it nothing about a company.
- **Genuinely global (6), unnamed by the brief:** `PlatformEmailTemplate`,
  `PlatformIntegrationSettings`, `PromoCode`, `SubscriptionFeatureDefinition`, `SubscriptionPlan`,
  `SubscriptionPlanFeature` — plus `SubscriptionPlanVersion` on the tip.

Also: three relations are **arrays of ObjectId**, which no foreign key can express and the count
of 283 `@relation` attributes does not include — `UtilityCompany.assignedBuildingIds`,
`User.utilityCompanyIds`, `PromoCode.companyIds`.

## Rukna, measured

`apps/api/src` **1,100** `.ts`; `apps/web` **842** `.tsx`; tenant schema **6,239** lines with
**170 models**, **141 enums**, **0 `Float`**, **142 `Decimal`**, **0 soft-delete columns**,
`cuid()` throughout, and **no `companyId` anywhere** — tenancy is physical. The platform schema is
44 lines: `Tenant { id, slug, name, dbUrl, status, plan }` and `OutboundMessageRoute`.
Four layers are present **where needed**, not everywhere: `general-ledger` has only
`application/` and `presentation/`; `accounting-setup` has no `domain/`; `manual-journals` has no
`infrastructure/`.
