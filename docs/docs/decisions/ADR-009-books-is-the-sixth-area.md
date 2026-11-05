# ADR-009 — `books` is a sixth area that owns the shared money machinery; `billing` is platform subscriptions only

**Date:** 2026-11-06
**Status:** accepted

**Question.** The mandate names five areas (`core`, `pm`, `assoc`, `sales`, `billing`), but none of them obviously owns the ledger, money accounts and payment rails that all three lines need. The cross-module ban would stop `assoc` and `sales` from posting if these lived in `pm`. "`billing`" could mean platform subscription billing or the shared money area.

**Answer.** A sixth area, `books`, owns the shared money machinery:
- the ledger (accounts, journal entries and lines)
- Books (the Company's own, plus one per Association)
- Funds
- money Accounts (cash, bank, wallet)
- payment rails (WaafiPay)

Each module keeps its own Source Documents (`pm` rent Invoices, `assoc` Levies, `sales` Instalments) and posts through one `books` posting service. Journal lines carry `sourceModule` and `sourceId` as an opaque reference, never a foreign key, so `books` depends on no module and every module may depend on `books`. `billing` means only the platform charging Companies for subscriptions.

**Considered options.**
- Making `billing` the shared money area was rejected, because it stretches the name to cover the ledger.
- A separate ledger per module was rejected, because the Company's trial balance would no longer close as one Book.

**What changed because of it.** The dependency direction is: modules → `books` → `core`. The architecture test enforces it. The existing `Invoice` is rental-shaped (it requires a Tenant and carries rent, deposit and utility amounts), so it stays in `pm` as the rent Invoice rather than becoming a shared document. This decision follows the mandate's intent as read here; check it against the plan PDF once that is in the repo.
