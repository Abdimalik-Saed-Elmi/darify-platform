# X1 — the RENEWED count in production, and why the answer is not a number

**24 November 2026.** The owner's freeze made one measurement the end condition: *"Measure the
RENEWED lease count in the live client's production database. Zero → Tier 2. Non-zero → Tier 1,
and only the double-let."* And: *"production is the only place that answers this, and it is one
query."*

**The query cannot be run, because the database does not exist. Measured, not assumed — and it
reaches the same tier that zero would have.**

---

## What was measured

| | `sukaan-api` | `sukaan-web` |
|---|---|---|
| GitHub deployments (`gh api repos/…/deployments`) | **0** | **0** |
| GitHub environments | **0** | **0** |
| Workflow runs, ever | **1** | **1** |
| …and its outcome | 2026-11-05 "Deploy server to DigitalOcean" — **failure**, 9s | 2026-11-05 — **failure**, 8s |
| `.env` / `DATABASE_URL` on this machine | none (only `Backend/.env.example`) | none |

**Neither repository has ever deployed.** The single workflow run in each is the 5 November baseline
commit's deploy attempt, and both failed — consistent with
`docs/plans/THREE-LINE-COMPLETION-PATH.md`'s "0% deployed, deploy path failing since 6 October".

## Where the live client actually is

The record is explicit, and ADR-049 drew the line:

> *"The `server-skyproperty` droplet, its hostnames (`property.skynova.dev`,
> `property.elitews.so`, `188.166.79.112`), its pm2 processes, its Atlas clusters, its Spaces
> buckets and its GitHub Actions deploy history all belong to the **predecessor system**,
> `aksitsinc/server-skyproperty`."*

Those two hostnames are the only ones in the whole of `docs/owner/` and `docs/plans/`. **The paying
client Brief 22 refers to is on the predecessor, not on this code.** And the predecessor's schema is
a different schema: the local copy of `property_management_database` holds `Ownership`, `Company`,
`User`, `Building`, `Customer`, `CreditTransaction`, `PropertyUnit`, `Floor`, `CustomerCredit`,
`MaintenanceRequest` — **and no `Lease` collection at all** (L5, measured at `324c21cc` after
establishing that `Lease` carries no `@@map`, so the collection name would be `Lease`).

So there is no Sukaan production database to query, and the predecessor's database has no `Lease`
collection to count RENEWED rows in.

## The tier this decides, and why it is the same answer

The Tier 1 test is *"only what can corrupt or mis-state money **for the live client, today**"*.

**No live client is on this code.** Zero deployments, zero environments, no connection string, and
the client is on a different system with a different schema. **The double-let cannot fire for a live
client today** — which is exactly what a RENEWED count of zero would have established.

> **`b25` / L1–L4: Tier 2.** Built once in P4, in NestJS against PostgreSQL, from the 13:30
> three-predicate ruling and the reviewer's measured list of what the first attempt missed.

**The distinction worth keeping.** "Zero RENEWED leases in production" and "there is no production"
are not the same sentence, and only the second is true. The first would have left open the
possibility that a deployment exists and happens to hold no RENEWED rows — which would make the
count a thing to re-measure before each release. The second closes it: **the count becomes a
question again at the first deploy, not before**, and that is the same trigger ADR-055 calls
**T-IMPORT**. Whoever deploys runs this query then.

## What this does not say

It does not say the defects are not real. The double-let is real, the reviewer confirmed it is still
reachable through an unguarded transition into RENEWED, and `src/utils/occupancy.ts` still asserts in
a green test that a RENEWED lease leaves a unit VACANT. **A defect written down and scheduled is not
a defect ignored** — they go into the Tier 2 tickets with their findings attached, which is Lane C's
work, and they are fixed once.
