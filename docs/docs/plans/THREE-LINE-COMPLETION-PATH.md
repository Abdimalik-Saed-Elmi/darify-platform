> **Superseded in part 2026-11-07 (ADR-049):** the gate chain "Tier 1 deployed → boundaries branch cut → kernel split → steps 3–7" and the "0% deployed, deploy failing since 6 October" framing rest on a production that does not exist (the deploy history is the predecessor system's). The branch is cut without a deploy (ADR-049 V2). The engineering estimates per line are unaffected.

# Finishing all three lines — the honest path

**Date:** 2026-11-07
**For:** Abdimalik
**Why this exists:** you asked to finish Property Management, Association Management and Real
Estate today. This says what is actually possible, in what order, and where the time really goes.

---

## Where the three lines stand

| Line | State | Remaining |
|---|---|---|
| **Property Management** | Built, **not deployed**. Phase 0 steps 3–7 on a rehearsal branch; Tier 2 built and releasable | Phase 0 remainder ≈ 45–55 engineer-days; Phase 1 = 63–95 |
| **Association Management** | **Empty.** The `assoc` area has no code | A thin first slice ≈ 25–40 engineer-days; the full module 60–100 |
| **Real Estate** | **Empty.** The `sales` area has no code | A thin first slice ≈ 20–35 engineer-days; the full module 50–90 |

Full completion of all three, at today's cadence: **roughly 200–310 engineer-days.** That is ten to
fifteen engineer-months of work, compressed by agents but not eliminated by them — last night, five
hours of multi-agent work closed one assignment set and raised sixty new questions.

So the answer to "all three today" is no, and anyone who tells you otherwise is going to spend your
money proving it.

But "all three, usable by the client, in weeks rather than quarters" is reachable. Three things get
you there.

---

## 1. Ship what exists. It is worth nothing until you do

This is the biggest single change available to you, and it costs days rather than months.

Property Management is roughly 80% built and **0% deployed**. Six weeks of work sits on branches.
Tier 1 (the security fixes), Tier 2 (the money fixes, ledger-reviewed and releasable) and the web
fix are all ready and all waiting on one thing: a deploy path that has been failing since 6 October.

Eighty percent built is worth nothing. Eighty percent deployed and collecting rent is worth
everything — to the client, and to you when you sell this to the next company.

That is why `docs/ops/DROPLET-RUNBOOK.md` is currently the most important document in the
repository, and why its two nights are not administration. They are the critical path. Nothing else
in this plan can start until the deploy works, because the Phase 0 boundaries branch cannot even be
cut until Tier 1 is live.

**This week: the runbook, then the release.** Not more building.

---

## 2. The client does not need three complete modules

They described three businesses. They did not ask for three complete software products, and
building those is not how you serve them fastest.

Ask what each business actually does every month:

**An association** issues levies, collects them, chases arrears, and produces owner statements.
Once a year it holds a meeting. The monthly cycle is perhaps 70% of the value and 25% of the
module. Governance — votes, proxies, resolutions, quorum rules — and reserve-fund modelling can
follow later.

**Real estate** lists a property, records an offer, closes a sale, records the title evidence, and
hands the unit over to Property Management or to an association. The three different P&L shapes
(brokerage, trading, off-plan development) and Murabaha instalment modelling can follow later.

So the target is not three finished modules. It is **three thin slices that each complete one real
monthly cycle**, with the depth added where the client actually pushes. That is 45–75 engineer-days
for both new lines instead of 110–190.

And it is better product management regardless: you will learn more from one association using a
thin levy run for two months than from six months of building governance features nobody has asked
for yet.

---

## 3. The new modules start earlier than you think

The instinct is that `assoc` and `sales` wait for Phase 0 to finish. They do not. They need four
things from core, and steps 3 to 7 already deliver all four:

- `core.unit` with the role-table pattern
- `Person`
- `Ownership` with `ownerShare`
- `UnitEvent`

Steps 8 to 13 move caches, repoint books readers and tidy boundaries. Those matter for Property
Management; they do not block a new module attaching a role table to a unit.

**So the real gate for starting Association and Real Estate is:**

```
Tier 1 deployed  →  boundaries branch cut  →  kernel split  →  steps 3–7 landed
```

After that, both new lines can be built **in parallel with Phase 0's remaining steps**, which is
what the shared-core architecture was for in the first place.

The kernel split is in that chain deliberately. `assoc` and `sales` will both depend on core and on
the shared machinery, and that machinery currently sits inside `platform` where it does not belong
(round 5, R5-B-6). Fixing the layering before two new modules are written costs a few days. Fixing
it after costs three times as much and touches both new modules. It is the cheapest it will ever be
in the next few weeks, and then it never is again.

---

## The sequence, with the gate at each step

| # | What | Who | Rough time |
|---|---|---|---|
| 1 | Vercel check, then runbook night 1 and night 2 | **You** | 2 evenings |
| 2 | Release Tier 1, Tier 2 and the web fix; bake across one month-end | You + a run | 1–2 weeks |
| 3 | Cut the boundaries branch; kernel split; land steps 3–7 | Runs | 1–2 weeks |
| 4 | Step 5 remainder (58 files) and step 9 (the caches) | Runs | 3–5 weeks |
| 5 | **Association thin slice** — owners, quotas, levy run, statements, arrears | Runs | 4–6 weeks |
| 6 | **Real Estate thin slice** — listing, offer, sale, title evidence, handover | Runs | 3–5 weeks |
| 7 | Phase 0 steps 8, 10–13; then Phase 1's 15 tasks | Runs | ongoing |

Items 5 and 6 run in parallel with item 7 once item 3 is done.

**All three lines usable by the client: roughly ten to fourteen weeks from a working deploy.** Not
today, and not a quarter either — provided step 1 happens this week. Every week the deploy stays
broken, the whole chain slides a week, because nothing downstream can start.

---

## The thing that actually controls the calendar

It is not engineering capacity. Agents on Opus can run all night, and they do.

It is **the decision loop**. Last night's run produced sixty questions. You cannot answer sixty
questions a day, and neither can I at the depth some of them need. That is the real reason the work
feels piecemeal — not the approach, but that every run forks into decisions and waits.

Three changes fix most of it:

**Pre-decide classes of question, not instances.** Of last night's sixty, perhaps thirty were the
same shape: two safe options, one smaller than the other. A standing rule — *take the smaller
change, record it in one line, carry on* — removes them from the queue entirely. They never reach
you or me.

**Reserve your attention for three kinds of thing only:** money, the client's real data, and
anything irreversible. Those are the ones where being wrong is expensive and where you know things
neither I nor the agents do. Everything else comes to me.

**Let me answer the rest without asking you.** That is what this arrangement is for, and it has
worked: round 4 and round 5 both reached you as a summary rather than as sixty decisions.

Do those three and the loop stops being the bottleneck. Leave them and the calendar above stretches
by half again, whatever the models do.

---

## What is true about the work itself

Worth saying, because you have been looking at defect lists for a month and that distorts the
picture: the engineering under this is sound. The money fixes have been through independent ledger
review and every delta balances. The golden master catches a one-cent change. The architecture test
has found real crossings nobody knew about. Two of my own design calls were corrected with evidence
rather than agreed with.

What is not sound is the operational side — deploys, credentials, who owns the server. That has had
no owner, and it is why none of the good work has reached production. It is also the cheapest thing
on this page to fix: two evenings with the runbook.

Start there.
