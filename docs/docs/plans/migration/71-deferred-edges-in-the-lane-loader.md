# 71 — Deferred edges in the lane loader: a declared second pass breaks F3's cycle

**What to build:** A lane's model set may declare a **deferred edge** by name
(`deferredEdges` in `model-set-<lane>.json`: `"Model.column": { target, why }`). The lane's
loader writes that column NULL in pass 1, then writes the resolved id in a **second pass**
after every model has loaded, and **verifies** afterwards that every deferred source value
resolved — a dangling one is a loud exit 1, never a silent null. The load-order gate
(`prove-load-order.mjs`) **admits a forward edge only when it is declared deferred by that
exact name**; an undeclared cycle still exits 1, and a declaration that names no real
forward edge is a stale declaration and exits 2.

**Why (BROKEN-81-CAUSES F3):** `Company.currentMembershipId -> CompanyMembership` (relation
`CompanyCurrentMembership`, optional) while `CompanyMembership.companyId` points back at
Company and is REQUIRED — a genuine cycle of relations in m2-financial-admin's declared
set, so **no linear load order exists**. The loader resolves an optional key through the id
map in load order, so whichever model loads first has its edge silently nulled; 1 of 1
Company holds a `currentMembershipId` on `sukaan_b23_test`. The port66 driver's load-order
gate therefore (correctly) exits 1 on the set and the lane is a wall
(`findings/M2-port66-followup-1202/financial-admin/boot/08-load-order.txt`,
BOOT-EXIT-CODE 1). The recorded need: "a declared deferred edge, written in a second pass
and admitted by name in the gate."

**Shaped like the gate it amends:** the gate's claim stays exit-code-shaped (0 ordered,
1 not, 2 cannot answer) and every widening of it is planted red before it is believed.
Only an OPTIONAL single-column edge can defer (a required column cannot be written NULL in
pass 1 — declaring one is exit 2, caught before any row moves). The loader counts deferred
rows in its own report (`deferredEdges`: rows holding a value, written, verified), and the
second pass's read-back compares the landed PostgreSQL value against the Mongo source's
membership, count and spot checksum committed. Backward compatibility is a measurement,
not a promise: a set with no `deferredEdges` key takes exactly the old path, proved by an
unaffected lane's boot.

**Blocked by:** nothing — PR #48 landed the lane's port; this unparks it.

## Acceptance criteria

- [ ] `deferredEdges` declared in `model-set-financial-admin.json` for
      `Company.currentMembershipId`, with the why
- [ ] The gate proved both ways with plants, outputs committed:
      (a) the declared edge lets the financial-admin set pass (exit 0);
      (b) an UNDECLARED cycle still exits 1 (`--plant-undeclare`);
      (c) a declared deferred edge whose pass-2 value cannot resolve exits 1
      (loader plant, `--plant-dangling-deferred`)
- [ ] The lane boots on both sides (BOOT-EXIT-CODE 0, route table logged), then two
      from-nothing retakes: RETAKE-EXIT-CODE 0 twice, comparator PASS, reporter and exit
      code agreeing; money lane steps (assert-money-verdicts + money-tables) with the exact
      command recorded next to its output
- [ ] Read-back check committed: after pass 2, `Company.currentMembershipId` equals the
      Mongo source's value translated — count + spot checksum
- [ ] An unaffected lane (no `deferredEdges`) boots unchanged through the amended gate:
      BOOT-EXIT-CODE 0, committed
- [ ] Coverage gate re-run; the COVERED line quoted with ref (expected ≈ +8: the admin
      financial accounts, bulk-generate/preview, owner-invoice-payments, owner-invoices,
      owner-invoices/draft, owner-invoices/kpis, utility-charges/report,
      utility-charges/units routes)
