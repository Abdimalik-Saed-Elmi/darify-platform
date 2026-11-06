# Phase 2 prerequisites

**Rule:** Phase 2 (associations, the `assoc` area) doesn't start any item below until that item's prerequisite is done and accepted. These are named work items with an owner and an estimate. They are not intentions written into an ADR.

---

## P2-1. Invert books' reach into module documents (ADR-041 (h))

**Owner:** abdimalik (accountable). Built by backend, reviewed by ledger and by the independent reviewer.
**Blocks:** the first `assoc` code merge. Association money (ADR-045) posts through books, and books must not depend on any Module when a second Module starts posting.
**Estimate:** **10.5 to 18 engineer-days, tests and review fixes included** (was 8 to 12 plus review, one sprint: a site-count estimate that left tests out). The new figure is itemised per file group after reading each file: 10.4 low, 17.75 high, of which tests and review fixes are 1.25 to 2.25. About two sprints for one engineer, or one for two. Waiting on R3-1, the Expense home and the pm → utility decision is not included. Arithmetic in `docs/findings/BOOKS-INVERSION-count.md`. Re-estimate it at Phase 1 close.

**Size, counted on 2026-11-06** (`ARCHITECTURE-TEST-report.md` revision 2; re-counted independently the same day at `dfd3459`, every number confirmed, file:line list in `docs/findings/BOOKS-INVERSION-count.md`):

| Measure | Count |
|---|---|
| Code allowlist entries, books → a Module or Shared Capability | **107** (pm 59, stock 23, utility 10, shop 9, hr 6) |
| Call sites | **143** in 17 files: 111 reads, **10 writes**, 22 imports |
| The 111 reads, by purpose (new) | **91** reconciliation and subledger reads (subledgers, health check, catch-up, opening balances, analysis, bulk re-post); **20** posting-adapter reads (one document event) |
| Call sites by target area (new) | pm 89, stock 26, utility 10, shop 10, hr 8 |
| Schema entries | 3 (`WaafiPayTransaction` → Invoice, Tenant, FinancialPayment) |

**What "inverted" means.** Books stops reading and writing module records. Each module posts what books needs through the posting service (ADR-009), and provides its own subledger balances through a port that books calls by contract, not by import.

| Group | Sites | Kind of work |
|---|---|---|
| Single-module posting adapters (`rent-postings`, `rent-posting-plans`, `owner-postings`, `opening-catch-up`, `opening-balances-rules`, two controllers) | 17 (was ~17; now exact) | **Mechanical:** move each into the module that owns the document |
| Split per module (`event-postings`: pm and hr; `stock-postings`: stock, pm and shop; the supplier-utility trio: pm and utility) | 25 (was ~25; now exact: 6 + 6 + 13) | Split by owner. The supplier-utility part waits on the pm → utility decision (ADR-011 note) |
| Subledgers and the books health check (`books-subledgers.service`) | 26 | **Design:** a per-module subledger-balance port |
| Catch-up (`books-catch-up.service`) | 24 | **Design:** each module re-posts its own documents |
| Opening balances (`opening-balances.service`) | 13 | Design |
| `accounting.service` (owner, supplier and tenant analysis; the ExpenseCategory sync) | 32 | Design. Depends on where Expense lands (ADR-019 provisional) |
| `books.service` ExpenseCategory sync | 6 (2 writes, 4 reads; the row said "writes") | As above |

**The 10 writes** (round 3, R3-1, must be decided first). Books writes to ExpenseCategory (5 sites), PayrollLine (1), SalaryAdvance (2) and FinancialPayment (2).

**Acceptance criteria:**
1. The books → Module/Shared Capability code allowlist holds **0** entries, and the 3 `WaafiPayTransaction` schema entries are made opaque or moved.
2. The rule-invariant test still denies books → anything beyond platform and core, unchanged.
3. The golden master is unchanged across the inversion: trial balance, owner statements, subledgers and health check.
4. The books health check, run through the new ports, gives the same result as before on the rehearsal snapshot.
5. The inversion re-proves both architecture-test failure modes with fresh edits (ADR-041, the non-weakening rule).
6. Catch-up, opening balances, the accounting analysis views and the supplier-utility re-post give the same output through the new ports as before on the rehearsal snapshot: the same pending-document list, opening lines, source links and party names. *Why:* criteria 3 and 4 cover balances, i.e. 23 of the 91 reconciliation reads; the other 68 are asserted by nothing, and a catch-up that misses a document type moves no balance on a caught-up snapshot.
7. Each of the 10 former books writes is made by the owning module, and a test per event (Expense Category link, salary line paid, advance recovered or cancelled, payment voided or refunded) shows the module record ends in the same state as before. *Why:* criterion 1 only removes the writes from books, and the golden master compares balances, not module record state.

**Count and site list:** `docs/findings/BOOKS-INVERSION-count.md` (2026-11-06): method, per-file table, the (a)/(b)/(c)/(d) classification rules and every site by file:line.

---

## P2-2. The four money controls (ADR-045)

**Owner:** abdimalik (accountable). Built by backend and ledger.
**Blocks:** any association money going live.
**Estimate:** sized in the Phase 2 plan, once P2-1 has settled the posting-service shape.
**Acceptance:** all four controls exist, and each has a test that injects a violation the controls before it would miss:
- a second writer is refused by the build (control 1);
- an unmatched posting rolls back (control 2);
- a violation planted past control 2 raises the alarm (control 3);
- a bank/fund/owner difference blocks the period close (control 4).

---

## P2-3. Participation Quota (ADR-042)

**Owner:** abdimalik. Built by schema.
**Blocks:** association levies and voting.
**Acceptance:** a Unit's Participation Quota is stored and is distinct from Owner's Share. The quotas in a building sum to the whole, and the levy apportionment test uses them.
