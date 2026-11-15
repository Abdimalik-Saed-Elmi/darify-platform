# To the owner

Saturday 14 November 2026, 21:25. The interface run, end to end. Your mandate is recorded word for word in `docs/questions/b16/RULINGS-2026-11-14-INTERFACE.md`.

## 1. Where we are

- **The whole interface is built and the demo is running on it** at http://localhost:3215, confirmed by signing in, not by reading a log. All 26 Dayax steps clicked and passing. Screenshots: `docs/demo/dayax/run6-new-ui/`.
- All of it is on `spike/b21-ui`; **nothing is landed**. `tsc` clean, guard at its expected landing state (one protected path).
- API `phase-0/boundaries` `5340557`, web `phase-0/screens` `980bfa1` — unchanged, because nothing landed.
- Rulings G and J remain built, reviewed twice and unlanded, waiting on decision L.
- **Not run: the comparison baseline re-capture.** It cannot run while the demo is up, and I chose the demo. Reason in `docs/briefs/b21/phase6-closeout.md`.

## 2. What is next, in order

1. **Your four decisions below** — L and P are the two that block work; M, N and O change code by a line each.
2. **Land the interface** once you have looked at it: it is a presentation-only branch with every file's reason recorded. **Not measured**, likely an hour with the web gates.
3. **Land G and J** once you rule L — minutes, the gates are already spent.
4. **The baseline re-capture** — about 50 minutes with a rebuild, and it needs the demo down.

## 3. Landed and done

**Nothing landed.** Built tonight, all committed and pushed:

| Phase | What | Where |
|---|---|---|
| 1 | Tokens lifted wholesale, Tailwind's type scale remapped so the new scale bites, sidebar 216px | `phase1-tokens.md` |
| 2 | **The sweep: 254 pages recorded, 240 measured, 0 crashed, 0 page overflow at 1366** | `phase2-sweep.md` |
| 3 | 17 of 23 clipped tables fixed, Actions pinned so it cannot be hidden; 6 paper previews left | `phase3-tables.md` |
| 4 | The dashboard composition, buildings above charts | `phase4-dashboard.md` |
| 5 | The sidebar styling, grouping untouched | `phase5-sidebar.md` |
| 6 | The demo rebuilt, 26 steps clicked, left running | `phase6-closeout.md` |
| extra | The chrome now follows the tokens: the navbar was slate while the sidebar was navy | commit `f8a6e34` |

Cost: about six agent-hours on Sonnet, the orchestration on Opus, no Fable (no money code tonight).

**The sentence you would be angry to learn later: the first card on the dashboard is a flat pink rectangle, and it is your demo data, not the design.** The seed stores each building photograph as a **1×1 pixel PNG**; stretched across the panel it is a block of colour, under a truthful "PHOTO" chip. A photo-less building shows the drawn illustration instead, which is what every building on the other seed shows. That is decision P.

Two corrections I owe you. I judged the sweep's 2900 overflow findings to be a charting artifact — charts were 32 of them, and the real cause was the sidebar on every page. And the orphaned-browser cleanup I recommended found one process, not a fleet; it bought nothing.

## 4. Decisions waiting

**L. The golden master's fourth differing file: two record ids, no money. Recommended: accept and land G and J.** `gates-g-and-j.md`.

**M. Occupancy: 4 of 4, not 4 of 16 — today's 25% is neither.** `occupancy-question.md`. The stat card, the ring and the donut centre now read one value, so your ruling changes one line; the donut's green **arc** is drawn from counts and needs the same ruling, or the chart contradicts its own middle.

**N. One token fails contrast, measured.** `--ink-3` `#7B8EA0` is the app's muted text at **3.38:1** on white against the 4.5:1 body line; `--ink-2` is 7.36:1. `--gold` on white is **2.23:1**, so gold may carry a chip or a rule, never text on white. **No token is too small** — 13px held everywhere the sweep could measure.

**P. The demo's photographs.** Seed no photograph so the illustration shows, as the spec says is the common case (45 minutes, reset and re-click) — or supply a real photograph, which the spec says only you can. Leaving it means a pink rectangle greets the client.

**O. Light goes navy, dark stays orange.** The kit has no dark values and inventing them is what you forbade, so `.dark` is untouched.

**Two small ones:** the mockup's active-pill `#1570B8` is not in `tokens.css`, so the pill uses the kit's lightest navy, and the sidebar carries eight mockup colours with no token — name them or leave them? And should every photo-less building get the neutral drawing rather than one of three?

## 5. Found, not fixed

| Finding | Severity | In anyone's path today |
|---|---|---|
| Five money tables still scroll after the fix, utility charges worst at about 400px; Actions is pinned so it cannot be hidden. The rest needs content changes | Medium | Yes, as sideways scrolling |
| The pinned Actions cell is opaque white, so striping and row hover do not show behind it | Low | Yes, visually |
| The sidebar's nav buttons still pass their container by 4px (was 8px, and the 34px shell spill is gone) | Low | No |
| The navbar's user dropdown is still slate-styled white under a navy bar, and the PWA offline overlay uses grey utilities. No token matched them | Low | Yes, on the dropdown |
| `useCompanyTheme.ts` can still override the brand per company at runtime | Medium | No, none set |
| `--secondary`, `--muted` and `--accent` are one tint now, so three roles look identical | Low | Yes, as flatness |
| shadcn inputs use `text-base`; at 14px iOS may zoom on focus again | Low | Only on a phone |
| The manager dashboard renders the admin view, so it took the new composition without being designed | Low | Yes |
| 105 clipped texts and 80 wrapping controls, most of them by design, need an eye on the screenshots | Low | Yes, mildly |
| **DEF-1 family: the system can record but cannot un-record** | Medium | Yes, at the first mistake in live data |
| A refusal can still reach the client as a server error in two pre-existing places (Brief 19's) | Medium | Rarely |
| Another money path with no role check is expected until the pinned build check (I) is built | Medium | No |
| The letting-guard document is written in every rent-money transaction; **not measured against a real database** | Medium | No, until the live system is busy |
| Five places leave a request hanging when an error escapes; the scheduled jobs raise no alarm | Medium | Rarely / no |
| Rulings B, C, D not built | Medium | B silently |
| An open-ended lease lifts the role refusal for a period years ahead | Low | No |
| A lease that began inside the role keeps taking the Service Fee after the flat leaves. **Deliberate, and ruled** | — | Yes, correctly |
| The corrected start date is not marked on the period row; other period types cannot be corrected | Low | No |
| An expense edit moving its date outside the role is not re-judged | Low | No |
| Company logo and document links do not load where no file store is set up | Low | No |
| Guided onboarding of a new company: decided, not built | n/a | Yes, at the first sign-up |
| Features Guide v5 lacks four built features, and is now also a version behind the interface | Low | Yes if shown |

Three import gates: `docs/plans/FIRST-REAL-DATA-GATES.md`.

## 6. What only the owner can supply

- **The reaper.** Your `CLAUDE_CODE_DISABLE_BG_SHELL_PRESSURE_REAP=1` instruction could not be carried out by a running session, and it cost tonight a 119-page sweep and two builds. The way through was moving the TypeScript pass out of the build (it was 9.7 of 18 minutes) so the build fits a ten-minute foreground window the reaper cannot reach: **the build now takes 4 minutes**, and `SKIP_TS_BUILD_CHECK=1` is an opt-in flag with its reason recorded. The type check still runs, separately, before every build.
- A photograph for the demo's buildings, or the word to seed none (decision P).
- The e-mail footer phone, e-mail and postal address.
- The real plan limits: units and buildings per plan.
- A corrected logo file (every document still reads "SUKAAN PRORPERTY L.L.C").
- Which of three things caused the five-unit failure on the live site.
- How the live server runs the API: one process or several, and whether the process manager restarts it and rotates its log.

---

## The removed-figures record — your condition, met before anything is removed

Audited from the code on 15 November 2026 before a line was changed. Full inventory:
`docs/briefs/b21/dashboard-figures-audit.md`. The page carries **37 figures**; 5 leave, 2 relocate,
2 are restyled, and **28 are in none of your four rows**.

**Every figure leaving the dashboard. None is reachable nowhere.**

| Figure leaving | Where its value comes from | Where a user can still see it |
|---|---|---|
| Dark strip, Total Collected | `rentCollectedMTD` (dashboard financials) | **The same screen**: the money row's Total Collected, the identical prop |
| Dark strip, Rent | `rentPortionCollected` | **The same screen**: the money row's Rent Collected, the identical prop |
| Dark strip, Deposit | `depositPortionCollected` | **The same screen**: the money row's Security Deposit, the identical prop |
| Dark strip, Expenses | `expensesInPeriod` | `/dashboard/admin/reports/expenses`, "Grand Total" — same table, same filter, **but it opens on the last 12 months, not All time**, so the user must set the range |
| Total Expenses card | `expensesInPeriod` — the same prop as the strip's Expenses | The same report as above |

So the five are four distinct values: the strip's Expenses and the Total Expenses card are one
number shown twice. **Your reading was right** — Total Collected, Rent and Deposit each appear
twice, and each pair reads the identical field. It is one figure repeated, not two sources that
merely look alike, which is the better of the two faults.

**Two notes on the expense figure, because "where can a user still see it" has a sharp edge here.**
`/dashboard/admin/accounting/profit-and-loss` shows an "Expenses" that is a **different number**
(books-based, including the cost of shop sales), and `/dashboard/admin/expense` totals **only the
first 100 rows** with no period. The honest answer is the expenses report, with its range reset.

**Total Expenses cannot leave the code**, only the screen: Net Income is computed as income minus
`expensesInPeriod`. After the drop, the only trace of expenses on the dashboard is Net Income's own
sub-line, "income minus expenses".

**Outside your four rows — stopped at, kept, listed, as you asked:**

- **Services Collected**, a card in the finance row, hidden when utility money is zero.
- **Usage & collections**: up to three tiles carrying **15 values**, shown only when no building
  filter is set. It is the largest thing on the page you did not rule on.
- **The "Full Report" button**, which lives inside the strip you are removing. The Reports quick
  action remains as the way to `/dashboard/admin/reports`.
- **The Profitable / Review needed badge** on Net Income. Net Income is relocating into the money
  row as a second line, and a badge is not a line — **does it travel with the figure or stop here?**
- **The building manager dashboard renders this same view**, so removing the strip and Total
  Expenses removes them there too, unless the change is made conditional. Backlog item 12 says to
  design that; this is the first decision it needs.

**Three faults the audit found while counting, recorded and not acted on:** "Tenants" says *active
tenants* but counts every tenant when no building is chosen; Total units (the register) and a
building card's Units (managed only) use different scopes, so the cards can sum to less than the
stat card — which is your fault 2 in a second place; and the unit and tenant figures ignore the
Period tabs entirely. Also: `/dashboard/admin/reports/outstanding` is reachable only by typing its
URL — it is in neither the reports hub nor the sidebar.
