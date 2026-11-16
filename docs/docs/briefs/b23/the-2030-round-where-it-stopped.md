# The 20:30 round — where it stopped, and the one decision already made

His rulings are recorded word for word in `docs/questions/b23/RULINGS-2026-11-16-2030.md`.
This file exists because the round was cut off part-built, and one load-bearing design
decision had already been settled. Losing it would mean making it again, differently.

---

## The decision: the PM write gate asks layer 1 ONLY, not all four layers

He bought the 22 hours (ruling 2) and ruled `/branches` ungated (ruling 1). Before
building, I read the mechanism he said already exists for assoc and sales. It does, and
**using it as it stands would have planted three landmines of exactly the kind we spent
tonight defusing.**

`requireModule` in `src/middlewares/module-switch.ts` asks **four** layers on every
request (`src/areas/platform/access/module-access.ts`):

| layer | question | what happens if pm goes through it today |
|---|---|---|
| 0 | is the module in `ENABLED_MODULES`? | **no deployment lists `pm`.** Every PM write on every deployment refuses on the first request after the deploy. |
| 1 | does this Company hold the entitlement? | the right question — and the one the backfill was bought to make answerable. |
| 2 | has the Company admin let this user into the module (`userMayEnter`)? | **no user has a pm grant.** Every PM write refuses for everyone. |
| 3 | does the role allow it? | the routes already check this. Asking twice risks changing the answer for roles outside ADMIN/MANAGER. |

Three of the four are unset for `pm` everywhere, so switching pm on at those layers
**takes Property Management away from every company** — the same shape as the missing
entitlement row, which is the landmine he bought the backfill to defuse.

**So the gate is layer 1 only.** Reads pass untouched (his ruling: "the read routes are
invisible to an association-only company anyway"). Writes ask one question: has this
company been sold Property Management? That is what "switchable" means, and it is the
only layer that answers it.

Consequences already traced, so the build does not re-derive them:

- `pm` stays **out** of `SWITCHED_CAPABILITIES`. A new, named concept carries the write
  gate instead. Adding pm to the switched set drags in layers 0, 2 and 3 and the trace
  hiding; the blast radius is 5 files (`catalogue.ts`, `module-access.ts`,
  `module-use.ts`, `entitlement.service.ts`, `user-module-access.service.ts`,
  `hidden-traces.ts`) and none of it is wanted.
- `companyCurrentUse` and `readEntitlement` take `SwitchedCapability` and must widen to
  `CapabilityKey` to be asked about pm. A read by capability; safe.
- **`setEntitlement` refuses `pm` outright** at `entitlement.service.ts:102`
  (`CAPABILITY_NOT_SWITCHED`, ADR-027). That refusal must now **go**, or PM can never be
  switched off and the gate can never fire in production. **ADR-027 is amended by ruling
  2, not worked around.** `PHASE_0_WRITABLE_STATUSES` already allows `suspended`, so off
  is settable the moment the refusal lifts.
- The gate must carry the `moduleGate` tag so a test can walk the real router and prove
  which routes are gated. The tag's type is `readonly SwitchedModule[] | "from-request"`
  and widens to carry `"pm"`.

## Two things the recon found that the estimate did not know

1. **The harness needs no database.** `module-switch-proof.test.ts` and
   `pm-routes-characterisation.test.ts` both drive the real router against
   `FakePrisma`, in memory. So **the 7-hour route-by-route review he refused to cut can
   be done tonight** — it does not wait for mongod, unlike the backfill dry run.
2. **An existing pin will go red on purpose, and it is the right one.**
   `module-switch-proof.test.ts` holds `it("no other admin route carries a module gate:
   PM's routes have the same chain as before")`. Gating PM's writes **must** break it.
   That assertion is the inverse pin: once updated it becomes the planted failure's
   other half — every PM write route gated, and **no core route gated, `/branches`
   included** (his ruling 1, as a test rather than as a sentence).

## Where the round stopped

| ruling | state |
|---|---|
| 1 `/branches` ungated | settled, and about to become an assertion |
| 2 the 22 hours | **designed, not built.** The decision above is the whole of what exists |
| 3 control 1 — extend the register | measuring |
| 3 §3.8.1 correction | in hand |
| 4 the gate audit, and the wrappers to delete | measuring |
| 5 the Net profit rename | **held, as he ruled. Nothing to do** |
| 6 month close deferred; the twelve posting paths | measuring |
| 7 "Sadar" in nine lines, and the glossary layout | in hand |

Four measurements were running when this stopped and will leave their briefs in
`docs/briefs/b23/`: `gate-audit-finished.md`, `control-1-register-extension-measured.md`,
`books-start-date-front-door-holes.md`. Nothing in them has been verified by me, and
**until it is, none of it is true** — three claims from agents needed correcting tonight
already, one of which turned out to be an error in the specification rather than in the
measurement.

The money queue is untouched and still governs: the charge path at `76865e1`, its sixth
verdict outstanding, then minor units, then deposits out of income, then the rename
with it.
