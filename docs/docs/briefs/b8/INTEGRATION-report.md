# Brief 8: integration report

**Branch:** sukaan-api `spike/three-lines-integration`, built from `spike/three-lines-base` (`9043585`). No section branch moved, and nothing went to `main`.
**Done by:** the orchestrator, in one pass (09:15–10:05). **Tip: `9fad621`.**
**Merged, in order:**

| # | Section | Tip | Conflicts (what was decided) |
|---|---|---|---|
| 1 | F | `de35112` | none |
| 2 | I | `83201f1` | 7 files, all I's stubs of F. F's versions were kept, plus I's optional `context` parameter. `unit-history.service.ts` took I's version, a superset of F's. |
| 3 | B | `688b4b0` | I's stubs of B were replaced by B's own. The negative test file and the routes kept both sides. |
| 4 | C | `25f21d1` | C's stubs of B (schema, register) were dropped. **The merge commit was red (80/82)**, and the next commit fixed it. B's on-disk test pinned assoc to core+platform, the brief's wording, but C lawfully reads books (ADR-009, ADR-041(c)). `src/types/authTypes.ts` was unmapped and is now platform. |
| 5 | E | `b05c6b1` | C's stub `bookRef` fields were dropped for E's. E's association accounts and frozen-omit were kept. The stubs of B and C were dropped. |
| 6 | D | `c0daf7d` | E's stub of D was replaced by D's models. E's `association-accounts.ts` was kept. |
| 7 | G | `25f682d` | G's Deal replaces I's stub, and G's stubs of F were dropped. **G called a do-nothing stub of F's `transitionListing`** and now calls F's real function, so a Deal moves its Listing. |
| 8 | H | `b77a65c` | H's `double-sale.ts` replaces G's pass-through. G now uses H's real `DoubleSaleBlocked`. Three `Promise.all` empty-array fallbacks in H were typed explicitly, because inference degraded to `{}` on the merged schema. |
| 9 | A | `d5c776e` | none |
| 10 | I fixes | `1340af4` | I's `ownershipHandover` sits beside H's `appendUnitEvent`. D's lifted import and I's re-split guard are both kept. |
| — | D's tests | — | They now read the association's Book (E's A7), as the ledger review of D predicted (I-1). |

**Not merged:**
- `spike/b8-j-kernel-proof`: a design proof that changes the architecture rules for every area. It is reviewed separately (`ARCH-REVIEW-J-F.md`).
- `spike/b8-a-p6`: it sits on the port line.
- `spike/b8-a-branch-map-held`: held by A's own pre-registered stop.
- The sukaan-web branches (E's PDF and A's split report): web has no integration branch.

## Gates on the integrated tree

- **tsc --noEmit:** clean.
- **Architecture test:** 82/82.
- **Golden master** (hook `phase0-through-step7.ts`, `t2-seed`, compared with `base-steps`): **31/31 identical**, at the tip `9fad621` (10:04, slot-held, first run, leak check clean).
- **Full vitest:** **1,260 passed, 0 failed**, 67 skipped (the mongo-backed cases that need a live mongod), 115 files.

## Still stubbed or duplicated after integration

- **`src/areas/assoc/period-apportionment.ts`** is C's stub of B's period function, and it is still used by C's levy run. B's real function is `core/ownership-period.ts` `ownersForPeriod`.
  - Two implementations of ADR-046's rule now exist, which is the "two hard-coded answers" ADR-046 forbids.
  - **Next step:** repoint `levy-run.service.ts` at B's function and delete the stub. B's test proves agreement with pm's day rule on 1,680 cases, and C's stub has no such proof.
- **Two module-switch maps:** H mapped `src/middlewares/module-switch.ts` to platform, and so did F. The duplicate glob is harmless (first match), but it should be one line.

## Reuse: the number the brief asks for first

Lines are non-test production code.

| | New module code | Lifted out of pm into books or platform (pm now calls it) | Reused unchanged (section-reported, may double-count shared files) |
|---|---|---|---|
| **Association (B, C, D, E)** | **2,880** in `src/areas/assoc` and assoc controllers, plus about 370 in books and utils | about 540: numbering, calendar periods, due dates, payment application (M1/C5), statement lines | about 6,900 |
| **Real Estate (F, G, H)** | **3,304** in `src/areas/sales` and sales controllers | 105 (the deposit-as-liability plan) | about 8,250 |
| **Handover (I)** | 655 | 0 | about 1,740 |
| **For comparison: PM's own code** | **about 26,400** (financial, owner-invoice, reports, reminders, lease/rent services, PM controllers) | — | — |

- **Association is about 11% of PM's size, and Real Estate about 13%.** The two lines did not come out as large as PM.
- **Some machinery is not reused, and the reason is structural.** Assoc and sales may not read pm (ADR-041(c)). Where PM's code was module-neutral it was lifted (one implementation, golden master byte-identical). Where it was rent-shaped it was not reused:
  - `Invoice` and `FinancialPayment` require a Tenant;
  - `WaafiPayTransaction` requires a pm Invoice.

  So levies and levy payments are new assoc records over the same books, numbering and posting machinery. That is the honest residue.
- **Some things the brief listed as built did not exist, so they were built:**
  - the per-company module switch (F, `requireModule`, a global environment switch);
  - a core Document service (H, 56 lines);
  - an ADR-004 thirds implementation (C, `apportion.ts`).

**Correction (Brief 9, 2026-11-07, from review A2 finding E-7).**
- "vitest 1,260 passed" was true, but the 67 skipped tests include the mongo-backed ones, which need a live mongod. They were not run on the integrated tree.
- **E's real-mongod reconciliation test fails there** ("basisPoints is missing"), so control 4 had no passing database test after integration.
- From Brief 9 on, the integration pass runs the mongo-backed tests against a live mongod, and reports them separately.
