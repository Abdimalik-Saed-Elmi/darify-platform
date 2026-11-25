# 16 — Every gate reddens in CI on a planted failure

**What to build:** The gate on the whole migration. Each gate carried across is proven to still catch what it catches - in CI, on Linux, from a clean clone, with the runner the gate actually uses. Nothing in PostgreSQL or later starts until this is green.

**Blocked by:** 13 - The golden master boots its mongod in CI; 14 - The PowerShell gates answer in CI; 15 - No gate verdict comes from a cache. **All three survived the 25 November dependency pass, and 15 is the one worth saying why about:** without it a planted failure can replay a cached pass, so this ticket's claim is not merely unproved but **literally unmeasurable** (`DEPENDENCIES.md`).

- [ ] Each api gate reddens on its own planted failure: golden master, suite shards, architecture suite, the money-writer register, the ESLint ratchet
- [ ] Each web gate reddens on its own planted failure: the plant harness, the diff guard, the colour layers, the DOM snapshot compare, the typecheck gate
- [ ] The queue gate reddens on its own planted failure
- [ ] Every plant is asserted to have landed before its result is believed - a plant that failed to apply is indistinguishable from a guard that held
- [ ] Each gate's verdict in CI matches the verdict it gives today, and any difference is declared by name
