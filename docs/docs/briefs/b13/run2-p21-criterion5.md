# Brief 13 run 2, P2-1 criterion 5: non-author negative edits, slices 5, 6 and 7a

Verifier: not the author. Worktree C:\dev\sukaan-wt\b13-p21-neg (detached, clean, at 26431f7). Trees tested: slice 6 26431f7 (includes slice 5) and slice 7a c89e6d1. Scripts, diffs and logs: C:\dev\sukaan-wt\.b13-p21-neg-scripts\ (summary.txt, ID.diff, ID.log). Gate for every edit: vitest run over src/architecture and the books, financial, hrm, utility, stock and shop services (7a adds src/routes/admin). Baselines on both trees were green (877 passed, 3 skipped on the 26431f7 set). The run slot was held for every run. For the 7a history dump I used a standalone mongod on port 27235 over a copy of the author seeded dbpath (.mongo-b13-p21-neg); the port is closed again.

Not run: the slice 5/6 golden master (31 steps) and the live mongo suites. Every NOT CAUGHT in the first table means not caught by vitest; the golden master might still catch E3a, E4a and E4b, which I did not test.

## Slices 5 and 6: 11 of 17 caught

| ID | Edit (file) | Result |
|---|---|---|
| E1 | PAYMENTS 11 to 16 (catch-up-port.ts), equal-date sequence | CAUGHT: ports.test.ts "records on one instant post in the order the books scanned them before the inversion" |
| E2 | drop the seq term from the sort key (books-catch-up.service.ts) | CAUGHT: ports.test.ts "keeps the CATCH_UP_SEQUENCE block order..." and the one-instant test |
| E3a | Payment split sum: prior = sumCharges(prior, split) becomes prior = split (charges.ts, allocatePaymentsChronologically) | NOT CAUGHT (877 passed) |
| E3b | paid = sumCharges(paid, p.charges) becomes paid = p.charges (opening-balances-rules.ts) | CAUGHT: opening-balances-rules.test.ts "an Invoice open charges follow the Payments splits" |
| E4a | moved read: drop isDeleted false from the Payments-of-open-Invoices query (pm-books-adapter.ts:134) | NOT CAUGHT |
| E4b | moved read: paidAt lt start becomes lte (pm-books-adapter.ts:144) | NOT CAUGHT |
| E5 | re-post hook: delete beforeCatchUp from the pm registration | NOT CAUGHT. Known gap S6-F1, confirmed. (The first attempt did not apply because of a CRLF mismatch in my script; the re-run E5-r3 applied and was green.) |
| E6a | void write leaves the transaction: tx.financialPayment.updateMany becomes the global prisma client (rent-postings.service.ts) | CAUGHT: rent-postings.service.test.ts "cancel: Reversal keeps it listed..." and the criterion-7 voided and failed-Reversal cases. Weak catch: the test mocks the prisma module as an empty object, so it dies on "Cannot read properties of undefined". With a working client the rollback test, which uses a fake tx, would likely not notice. |
| E6b | refund write leaves the transaction (same edit in refundPaymentInBooks) | CAUGHT: "partial refund: entry reversed..." and "criterion 7 ... refunded: REFUNDED with the notes" (same weakness) |
| E7a | books imports pm: ./charge-heads becomes @/services/financial/charges (books-subledgers.service.ts:2) | CAUGHT: architecture.test.ts "New cross-area code dependency: ...books-subledgers.service.ts:2 (books) imports ...charges.ts (pm)" |
| E7b | books reads a pm model: db.invoice.count in books-subledgers.service.ts | CAUGHT: architecture.test.ts "...:21 (books) uses the Invoice model (pm)" |
| E8a | charge-head vocabulary: RENT before SECURITY_DEPOSIT in CHARGE_TYPES | CAUGHT: charges.test.ts "defaults to security deposit, then rent, then utilities" and payment-split.service.test.ts |
| E8b | charge-head vocabulary: drop WASTE from CHARGE_TYPES | CAUGHT: charges.test.ts (3 failures) |
| E9a | rounding: round2 uses Math.trunc instead of Math.round (charge-heads.ts) | NOT CAUGHT. charges.ts keeps its own byte-identical round2, and nothing pins the two together. |
| E9b | rounding: sumCents in books-subledgers drops the per-value toCents | NOT CAUGHT |
| S1 | ADR-041 mode (a), new stored link: BooksSettings.leaseRef/leaseNeg to Lease (schema.prisma) | CAUGHT: architecture-negative.test.ts "schema checker on the current schema passes": "New cross-area stored link: BooksSettings.leaseNeg -> Lease (books -> pm)" |
| S2 | ADR-041 mode (b), new mirror list: JournalEntry.negPayments to FinancialPayment | CAUGHT: "Books model gained a mirror list not in the snapshot: JournalEntry.negPayments -> FinancialPayment. ADR-020, ADR-041(i)" |
| E10 | OWNER_MONEY 15 to 15.5 | Excluded, not counted: an equivalent mutant (still between 14 and 16, order unchanged), so no gate should fail. |

Both ADR-041 failure modes (new stored link, new mirror list) and both crossing kinds (import, model read) fail the architecture test with precise messages. The architecture gate is solid. The gaps are in behaviour pins.

S5-F1 (a candidate-level sequence is not covered by the registry one-provider-per-sequence guard) was not exercised: my edit E10 was an equivalent mutant. It stands as the Opus review recorded it. S6-F1 is confirmed by E5.

## Slice 7a at c89e6d1: 7 of 10 caught by some gate, 2 of 10 by a suite

Gates: the vitest set above, then c6-history-dump.ts (copied with the port changed to 27235) compared to a clean-tree dump of 36 accounts, 1744 history lines and 382 entry details.

| ID | Edit | vitest | c6-history-dump |
|---|---|---|---|
| A1 | pm describer: drop PAYMENT_REFUND_KEPT from the Payment ids | pass | IDENTICAL, NOT CAUGHT (no such entry in the demo data) |
| A2 | pm describer: first Tenant of a Lease becomes the last (the has-guard removed) | pass | IDENTICAL, NOT CAUGHT (no multi-Tenant Lease source in the demo data) |
| A3 | Owner money describer returns tenantId instead of parentId | pass | differs, caught |
| A4 | stock describer: usage itemKind SUPPLY becomes SHOP_PRODUCT | pass | differs, caught |
| A5 | supplierContacts drops the phone | pass | differs, caught |
| A6 | tenantContacts.contactPhone takes user.phone instead of contactPhone | pass | IDENTICAL, NOT CAUGHT (no demo Tenant where the two differ and the name is blank) |
| A7 | stock describer registration loses STOCK_OPENING | FAIL: ports.test.ts "F1: refuses to describe anything while one of the 16 types has no describer" and the one-describer test | differs, caught |
| A8 | hr describer parentId is the line id, not the Payroll id | pass | differs, caught |
| A9 | shop describer returns tenantId instead of parentId | pass | differs, caught |
| A10 | unregister the hr describer (added by the orchestrator) | FAIL: ports.test.ts F1 (names the missing type) and module-switch-proof.test.ts ("Books: no source describer reg...") | differs, caught |

Finding: no suite pins the content of any moved describer, supplierContacts or tenantContacts.contactPhone. Only the coverage check (A7, A10) is suite-guarded. A3, A4, A5, A8 and A9 are guarded only by the history dump, which is a manual criterion-6 script and not part of npm test. A1, A2 and A6 are guarded by nothing on the demo data.

## Verdict on criterion 5

- Architecture-test failure modes, the criterion as ADR-041 words it: PASS for slices 5, 6 and 7a. Four fresh edits (E7a, E7b, S1, S2) each fail the architecture suite.
- Behaviour pins on the moved code: PARTIAL. Not caught: E3a, E4a, E4b, E5, E9a, E9b (slices 5 and 6) and A1, A2, A6 (7a). Recommended before P2-1 closes:
  1. A test that calls startBackgroundCatchUp through the registered ports and asserts the re-post ran (S6-F1).
  2. An allocation test where Payment order matters, and a filter test with a deleted Payment and a Payment dated exactly at the start.
  3. A test that charges.ts and charge-heads.ts round the same way.
  4. Describer-content tests against a fake db for A1, A2, A6 and the contact reads.
  5. Either make the history dump a gate, or add demo data with a refund-kept Payment and a multi-Tenant Lease.
