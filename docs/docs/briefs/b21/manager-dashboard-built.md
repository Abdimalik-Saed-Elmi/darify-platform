# Phase 7, item one: the manager's dashboard, built

Your plan: *"The manager's dashboard — the design is approved; build it."* Built on 15 November
2026 to `docs/briefs/b21/manager-dashboard-design.md`, exactly as that page proposed. Web commit
`09355c2` on `spike/b21-ui`.

## The rule I held myself to

**The admin's dashboard renders the same markup in the same order as before.** Every difference is
behind one new prop, `variant`, and nothing reads it but the manager's page. The one structural
change the admin shares is that the Pending maintenance card now lives in a `const` instead of
inline — because the manager shows it at the top and the admin shows it below the charts, and one
piece of markup should serve both rather than two copies drifting apart.

## What the manager now gets

| Order | What |
|---|---|
| 1 | **Outstanding** and **Pending maintenance**, side by side at the top — "the two things that need doing today" |
| 2 | The stat row: units, occupied, vacant, tenants |
| 3 | Collected, as one row: total, rent, deposit, **and service charges** (they were on a second line before) |
| 4 | Their buildings (the manager page supplies no building cards today, so nothing renders) |
| 5 | The twelve-month collected chart and the occupancy donut |

And the band at the top **names the buildings they manage** — one building by name, two by both
names, more than two as "the first and N more" — with no company logo on it, because the band is no
longer the company's.

## What went, and the reason in your words

- **Net income, with its Profitable / Review-needed badge.** *"A manager has no books, no profit and
  loss, and no balance sheet, so they cannot check it, cannot explain it, and will be asked about it
  anyway."*
- **Recent expenses.** The manager page fed this card an empty array (`recentExpenses={[]}`), so it
  could only ever render its empty state. The card is gone from the manager's page and the prop is
  now optional; the admin's is untouched.
- **Outstanding is not shown twice.** It moved to the top, so the money row's second line — which
  held Outstanding, Net income and Services — has nothing left for a manager and is not rendered.

## What was run

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | **clean** |
| `npx vitest run` (web) | **3 files, 15 tests, all passing** |
| `npm run guard` | **one violation: `harness/allowlist.json` itself**, which is the expected state when the allowlist gains entries (it is guard-protected by design). The three changed files are listed with their reasons |

## What this leaves open

1. **The DOM baseline is stale and this adds to it.** `harness/baseline` was captured on 13 November
   at commit `7e09bf1`, before the 11:10 interface work and before this. The re-capture needs the
   demo stack and the run slot; it is on the deployment list and this page is one more reason for it.
2. **Usage & collections — fifteen values — is still yours to rule on.** Your plan lists it as the
   largest thing on the dashboard you have never ruled on, and it is not touched here.
3. **The manager's building cards.** The design keeps them, and the manager page supplies no
   `buildingsOverview`, so the section renders nothing. Giving the manager cards for their own
   buildings is a small API read (the admin's dashboard already returns the shape) and I have not
   done it, because it would show figures on a manager's screen that nobody has ruled are theirs.
