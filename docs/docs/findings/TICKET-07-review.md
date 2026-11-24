# Ticket 07 — the money verdict list, and the review that failed it

**Built** 24 November 2026 by Claude Opus 5 (this session). **Reviewed** the same day by a reviewer
agent (Claude Opus 5) that had not seen the work being produced, against the ticket's acceptance
criteria, the schema at `origin/phase-0/boundaries` `324c21cc`, and the code that writes the
disputed fields. **Verdict: NOT FIT as delivered.** Two criteria of five failed.

The artifacts: `docs/plans/MONEY-VERDICTS.md` (the list), `scripts/money-verdicts/` (extractor,
verdict data, gate, prover, renderer), ADR-056 as amended.

**The structural finding, in the reviewer's words:** *"The list was genuinely read field by field —
most individual money/quantity calls are right. What is not sound is everything that claims to
prove it."* Both gates were green at delivery, and green while the list was wrong in two places.

---

## What the review found, and what was done

| # | Finding | Verdict | Done |
|---|---|---|---|
| 1 | **The QUANTITY scale was thousandths; the live code rounds quantities to `1e-6`** (`roundQuantity`, `src/services/stock/stock-rules.ts:28`), with `QUANTITY_EPSILON = 1e-6`. 18 of 30 QUANTITY fields pass through it. At thousandths a legal FIFO remainder of `0.00025` stores as zero while the emptiness test still reads it as stock — a batch that both does and does not hold stock, with money posted against it. `buyingUnitSize` is a conversion factor, so truncating it skews every base-unit conversion. | **Upheld.** Verified: `roundQuantity = Math.round(n * 1e6) / 1e6`. The scale was chosen without opening that code. | Scale corrected to integer millionths, cited to the code. ADR-056 amended, which had no quantity scale at all. Units named on all 30. |
| 2 | **`LevyRun.exclusions` was verdicted NOT_MONEY with the reason "no amounts", and it holds `amountMinor`** — its own schema comment ends `amountMinor }`, `levy-run.service.ts` builds each entry ending `amountMinor`, and the schema states the invariant `Σ Levies + excludedMinor = totalMinor`. The gate could not catch it: the Json branch checked only that a reason was *present*, never against the field's own comment, which is the rule it already applied to `Float` fields. | **Upheld. A money field that would have survived the migration** — ticket criterion 4 failed. | Verdict corrected to `ALREADY_MINOR_UNITS`. New gate rule: a Json field whose own comment names an amount **cannot** be filed as holding no money, and a reason cannot excuse it. Prover case added using this exact field. |
| 3 | **The gate's headline claim was false.** `MODEL_RE` required exactly one space before the brace, so `model  Foo {` — valid Prisma — was invisible, and every field in it went unverdicted *and unreported*. Demonstrated: two spaces → exit 0 "PASS 169 verdicts cover 169 Float fields"; one space → exit 1. And **all seven prover cases mutated `verdicts.json`**, so the prover proved the converse of the claim actually made. | **Upheld. The one sentence the artifact rests on was the one sentence never exercised.** | Pattern now tolerates any whitespace. Three **schema-side** plants added — a model with a money column committed into a throwaway repo, in three header spellings — plus cases for the two Json vocabulary rules and three `could_not_run` paths. 18 cases, from 8. |
| 4 | **The only correctness rule reached 29 of 169 fields.** It fired only when a field had a doc comment, and 133 of 169 have none. `MONEY_WORDS` omitted *amount*, *total*, *debit*, *credit*, *value*, *subtotal*, and the field **name** was never consulted. Demonstrated: six money columns including `JournalLine.debit` and `JournalLine.credit` filed as `QUANTITY` → `PASS`, `"problems": []`, exit 0. | **Upheld.** | The rule now reads the field's name as well as its comment, on camelCase word boundaries (substring matching had found "rent" inside "currentReading"), with the missing words added. The ledger-debit case is now a prover case. Six rate fields gained the reason the stronger rule demands. |
| 5 | **GEO as microdegrees truncates below what the system validates.** `MAX_COORDINATE_DECIMALS = 8`; `coordinateDecimals` exists to record the precision a pin was typed to; `latitude`/`longitude` are identifier keys in the double-sale detector, which compares them against an untruncated blob. | **Upheld.** Verified `MAX_COORDINATE_DECIMALS = 8`. | Scale corrected to integer hundred-millionths of a degree, cited. ADR-056 amended — it had no GEO category. |
| 6 | **"15 hold no money" was contradicted by the verdict file's own reasons.** Four of the 15 were described there as holding amounts (`AuditLog.oldData`/`newData`, both gateway `rawResponse`). The taxonomy had no verdict for "holds money and must not be converted", so it forced them into NOT_MONEY and the prose repeated the taxonomy as a fact. | **Upheld.** | Fifth Json verdict added, `MONEY_KEPT_VERBATIM`, and those four moved to it. The count is now derived from the tally: 7 money, 4 verbatim, 5 already-minor-units, 10 no money. |
| 7 | **"the prover plants five faults" — it planted seven**, in the paragraph about how the work is proven, in a document whose own header says every number is copied from an artifact. Three other prose numbers were hand-typed. | **Upheld. Demonstrably false.** | The count is no longer stated: the prover prints its own. The remaining prose numbers are computed from the tally. |
| 8 | **`extract.py` decoded `git show` with the machine's locale**, not UTF-8, so `×` and `Σ` in comments became mojibake, and four lines of the committed deliverable carried it. The output was machine-dependent, which ADR-053 forbids of anything a gate reads — and this gate moves into `apps/api` at ticket 34 to be certified in CI on Linux. | **Upheld.** Reproduced: cp1252 vs `-X utf8=1` give different comment text from the same ref. | `encoding="utf-8"` on every subprocess call in the extractor, the gate and the renderer, and the extractor writes UTF-8 with `ensure_ascii=False`. The deliverable's four corrupted lines are now correct. |
| 9 | **The comment pattern matched `//` and missed `/** */`.** A section banner `// ----- brief 17 -----` was carried across as `Address.latitude`'s documentation; and `UnitFeeSettings.additionalFees` — the one field whose comment names its own money polymorphism — reported no comment at all. A blank line did not end a comment block. | **Upheld.** Verified: `additionalFees` uses a `/** */` block. | Only `///` and `/** */` are documentation now; a banner, a blank line or any other declaration ends a block. Comments found rose from 36 to 42 on `Float` and to 13 on `Json`. `Float[]` is also no longer reported as a scalar. |
| 10 | **ADR-056 names `OwnerInvoiceLine.rate` as a rate; the list files it as MONEY and the list is right** (`owner-invoice.service.ts` does `const rate = roundMoney(...)` then `amount: rate` — no multiplication). But nothing recorded that the ADR was wrong, and this project's convention is to record such a correction in place. | **Upheld.** | ADR-056 amended with four corrections, including that its rate list named seven fields of which six are rates and that it missed nine stock and till rates entirely — fourteen, not seven. |
| 11 | **"116 are money, 53 are not" reads as a plan and under-scopes it by 18 fields.** The 14 rates are money per unit of measure and the 4 splits each get a minor-unit money column: **134 of 169 carry currency.** | **Upheld.** | Both figures now printed, with the second named as the one to size the conversion from. |
| 12 | **The model held up as "the pattern" has the defect the document calls "the worst".** `CompanyOverride.kind` is an unconstrained `String`, exactly what makes `Lease.discountAmount` the worst of the four splits. | **Upheld.** | The document now says `CompanyOverride` gives the shape and not the discriminator, and that both need a real enum. |
| 13 | **Conventions:** Python is new to this repo's gates (the precedent is PowerShell and `.mjs`, and ADR-053's CI provisions no Python toolchain); no README; the published command omitted `-I`; the `could_not_run` report had different keys from the pass/fail report, so a CI step reading `schema_fields` would raise on the one report it most needs; and the published invocation's stdout mixed JSON with human lines. | **Upheld.** | Report keys are now identical across every outcome, asserted on emit. Human lines go to stderr so stdout stays parseable. Published command fixed. README added. **The Python question is open and recorded below — not fixed.** |
| 14 | **A broken sentence in the shipped deliverable:** "NONE is a third state that means the column should be read at all" — a missing "not" inverting the instruction, in the row telling the migration how to write a CHECK constraint. | **Upheld.** | Corrected. |
| 15 | `StockAdjustment.quantity`'s reason described the wrong ambiguity: its sibling `kind` changes *what the number counts*, not just the cost effect. And `ManagementMandate.closedFeeTerms` holds a `serviceFeeValue` that is a percentage when its type says so — the same polymorphism the `additionalFees` reason spells out. | **Upheld.** | Both reasons rewritten. |

## What the review attacked and could not break

Recorded because it is evidence, not decoration. Verified in code by the reviewer:
`Allowance.amount`/`Deduction.amount` are money (`HrmAmountType` has one member and HRM has no
percentage branch); `SubscriptionPlan.pricePerExtraBuilding` is money, not a rate (`maxBuildings`
is an `Int`); the three stock `balanceAfter` fields are quantities, and the claim that every other
`balanceAfter` in the schema is money is true; `UnitType.serviceChargeRate` and
`OwnerInvoiceLine.rate` are money despite their names; the four SPLIT fields are the complete set,
with exactly three sibling enums and one bare `String?`; five of the seven `MONEY_IN_JSON` were
verified in the writing code; `AssocReconciliation.checks`, `DoubleSaleHold.record`/`matches` and
`UnitEvent.summary` genuinely hold no money; and the RATE micro scale is finer than or equal to
every rounding the code applies.

## Open, and not fixed here

**Python on the migration's critical path, in no decision record.** These four scripts are the only
`.py` files in the repository. The precedent for a gate-and-prover pair is PowerShell
(`scripts/owner-loop/`) and Node (`scripts/status/`), and ADR-053's enumerated gate list is
TypeScript, `.mjs` and one `.ps1`. `MONEY-VERDICTS.md` plans to move this gate into `apps/api` at
ticket 34 — a pnpm/Turborepo TypeScript workspace whose CI, as ADR-053 designs it, provisions
`mongod`, pnpm and turbo and no Python. Either the move at ticket 34 is a rewrite in TypeScript, or
ADR-053's CI gains a Python toolchain and an ADR says so. **This is the owner's call and nothing
here has decided it.**

## Criteria, after the fixes

| # | Criterion | State |
|---|---|---|
| 1 | All 169 listed from the schema, ref and date stamped | Met — and was met at review |
| 2 | Each carries its verdict, with a reason where the name misleads | **Was not met** (findings 1, 2, 5). Scales corrected and cited; 23 reasons, 6 added under the stronger rule |
| 3 | The sibling-enum fields marked for splitting, not given one verdict | Met, and a fourth found. Confirmed complete by the review |
| 4 | Money inside `Json` listed as money | **Was not met** (finding 2). Corrected; the gate now refuses the class of error that caused it |
| 5 | Reviewed by somebody who did not write it, recorded with a path | Met by this document |

**Nothing in the list was taken on the reviewer's word.** Findings 1, 2, 3, 5 and 9 were each
re-verified against the schema and the source before anything was changed.
