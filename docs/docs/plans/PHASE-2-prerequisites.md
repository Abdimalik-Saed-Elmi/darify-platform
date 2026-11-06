# Phase 2 prerequisites

**Rule:** Phase 2 (associations, the `assoc` area) doesn't start any item below until that item's prerequisite is done and accepted. These are named work items with an owner and an estimate. They are not intentions written into an ADR.

---

## P2-1. Invert books' reach into module documents (ADR-041 (h))

**Owner:** abdimalik (accountable). Built by backend, reviewed by ledger and by the independent reviewer.
**Blocks:** the first `assoc` code merge. Association money (ADR-045) posts through books, and books must not depend on any Module when a second Module starts posting.
**Estimate:** **8 to 12 engineer-days plus review**, one sprint. This is a site-count estimate, made from the counts below and each file's purpose. It isn't a site-by-site reading. Re-estimate it at Phase 1 close.

**Size, counted on 2026-11-06** (`ARCHITECTURE-TEST-report.md` revision 2):

| Measure | Count |
|---|---|
| Code allowlist entries, books → a Module or Shared Capability | **107** (pm 59, stock 23, utility 10, shop 9, hr 6) |
| Call sites | **143** in 17 files: 111 reads, **10 writes**, 22 imports |
| Schema entries | 3 (`WaafiPayTransaction` → Invoice, Tenant, FinancialPayment) |

**What "inverted" means.** Books stops reading and writing module records. Each module posts what books needs through the posting service (ADR-009), and provides its own subledger balances through a port that books calls by contract, not by import.

| Group | Sites | Kind of work |
|---|---|---|
| Single-module posting adapters (`rent-postings`, `rent-posting-plans`, `owner-postings`, `opening-catch-up`, `opening-balances-rules`, two controllers) | ~17 | **Mechanical:** move each into the module that owns the document |
| Split per module (`event-postings`: pm and hr; `stock-postings`: stock, pm and shop; the supplier-utility trio: pm and utility) | ~25 | Split by owner. The supplier-utility part waits on the pm → utility decision (ADR-011 note) |
| Subledgers and the books health check (`books-subledgers.service`) | 26 | **Design:** a per-module subledger-balance port |
| Catch-up (`books-catch-up.service`) | 24 | **Design:** each module re-posts its own documents |
| Opening balances (`opening-balances.service`) | 13 | Design |
| `accounting.service` (owner, supplier and tenant analysis; the ExpenseCategory sync) | 32 | Design. Depends on where Expense lands (ADR-019 provisional) |
| `books.service` ExpenseCategory writes | 6 | As above |

**The 10 writes** (round 3, R3-1, must be decided first). Books writes to ExpenseCategory (5 sites), PayrollLine (1), SalaryAdvance (2) and FinancialPayment (2).

**Acceptance criteria:**
1. The books → Module/Shared Capability code allowlist holds **0** entries, and the 3 `WaafiPayTransaction` schema entries are made opaque or moved.
2. The rule-invariant test still denies books → anything beyond platform and core, unchanged.
3. The golden master is unchanged across the inversion: trial balance, owner statements, subledgers and health check.
4. The books health check, run through the new ports, gives the same result as before on the rehearsal snapshot.
5. The inversion re-proves both architecture-test failure modes with fresh edits (ADR-041, the non-weakening rule).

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
