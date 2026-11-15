# To the owner

Sunday 15 November 2026, 06:20. Your note of 05:20, carried out. Recorded word for word in `docs/questions/b16/RULINGS-2026-11-15-0520.md`.

## 1. Where we are

- **The demo is up at http://localhost:3215 on everything below**, rebuilt from nothing, **all 26 Dayax steps clicked and passing**, confirmed by signing in. Captures at 1366: `docs/demo/dayax/run7-one-dashboard/`.
- Sections 1 to 5 of your note are **done**. The standing backlog's items 1, 2, 4, 5, 6 and 8 are done with them. Nothing is landed; it is all on `spike/b21-ui`.
- `tsc` clean. The guard is at its one expected violation, the protected allowlist. **Page overflow at 1366: zero**, on every page swept.
- Four things need you: the sidebar's grouping, the Profitable badge, the manager dashboard, and Services Collected.

## 2. What is next, in order

1. **The sidebar's grouping** — the accordion is built and it still does not fit. See the measurement below; it is structure, so it is yours.
2. **Backlog 9 to 13**: list the columns I would cut from the five scrolling tables (not cut them), ruling B and then C, D, K, A, the 105 clipped texts, the manager dashboard's design, and then the fresh-eyes review you asked for in item 13.
3. **Land the interface** when you have looked at it. **Not measured**; roughly an hour with the web gates.
4. **Land G and J** on decision L, which is still open from Friday.

## 3. Landed and done

**Nothing landed.** All on `spike/b21-ui`, one commit per item so any can be dropped.

| Your section | What | Evidence |
|---|---|---|
| 1 | The sidebar accordion: every group closed, one open at a time, the current page's group opening itself from the route with nothing stored, headers that only toggle, an animated chevron over a list that does not animate, and a flyout in the collapsed rail | `sidebar-accordion.md` |
| 2.1 | The profile is back in **both** places, one source (`useSignedInUser`) feeding both, actions in the top right only, "Help & shortcuts" dropped | same |
| 2.2 | The dark switch stays hidden. I did not start the 7341 | — |
| 3 | Your values applied: `--ink-3` `#5E7386`, `--bad-bg`, the four chart colours in both themes | `values-and-backlog.md` |
| 4 | The two dashboards became one: the dark strip and Total Expenses gone, Outstanding and Net Income folded into the money row's second line, Pending maintenance and Recent expenses rebuilt as cards below the charts | `dashboard-one.md` |
| 5 | All five faults: the pink rectangle, "Managed units", occupancy at 100% of 4 managed with the donut showing counts, the sparkline replaced below three months, and both layout faults | same |
| 6 | Backlog 1, 2, 4, 5, 6, 8 | `values-and-backlog.md` |

**I re-measured your `--ink-3` rather than assume: 4.92:1 on white, 4.62:1 on the page.** Both reproduce exactly.

**The pink rectangle is cured at the cause, not the symptom.** The demo seeded each photograph as a 1×1 PNG; the click script generated those files itself. The generator is gone, the building is seeded with no photograph, and step 1's check now guards the empty state instead of asserting a photograph renders. The card shows the drawn illustration under "No photo yet".

**The sentence you would be angry to learn later: your `--ink-3` fixes white surfaces and fails on navy.** On the sidebar it measures **2.77:1**, down from 4.03:1. It is latent, not live — the live sidebar uses your mockup's own literals and nothing there reads `text-muted-foreground` — but one token cannot serve both a white card and a navy rail. Even your mockup's own sidebar label colour is 3.85:1, large-text only. The sidebar needs its own muted token, and I did not invent one.

## 4. Decisions waiting

**The sidebar does not fit, and the grouping is why — your measurement, as you asked for it.**
With every group closed, a **full company administrator** measures **1017px against 768px**: logo 77, nav padding 16, Dashboard 41, dividers 50, Property Management 194, Association Management 156, **Real Estate 181 (four plain links that never collapse)**, seven dropdown headers 250, footer 53. The other roles fit: an administrator with no optional business lines 681px, a manager 609px, owners and tenants less. **Each business line adds 155 to 181px**, and collapsing Real Estate to a header still leaves about 916px. The accordion is built and working; the grouping is what overflows, and that is structure.

**Three smaller ones, all from your own boundary:**
- **The Profitable / Review needed badge** travelled with Net Income into the money row. A badge is not a second line — does it stay?
- **The manager dashboard renders the same view**, so it lost the strip and Total Expenses too. Backlog 12 says design it; this is its first decision.
- **Services Collected** sat in the old finance row, which no longer exists. It would have been left alone on the page, so it moved to the money row's second line, shown only above zero. It is outside your four rows — say the word and it goes back out.

**Still open from Friday: decision L**, the golden master's fourth differing file (two record ids, no money), which is all that stands between rulings G and J and landing.

## 5. Found, not fixed

| Finding | Severity | In anyone's path |
|---|---|---|
| **The sidebar still overflows for a full administrator** (1017px against 768px) | Medium | Yes, every page |
| **The sidebar's nav buttons pass their container by 4px**, 644 times across 46 pages — unchanged by the accordion | Low | No, invisible at 4px |
| Your `--ink-3` measures 2.77:1 on the navy sidebar (latent, nothing renders it there yet) | Medium | No |
| A single building card is capped at 640px and left-aligned: no longer "two cards failed to load", but the row is not filled | Low | Yes |
| The money row's second line leaves a blank third slot when Services Collected is hidden | Low | Yes |
| `bg-muted` is now the page colour, so any `bg-muted` placed on the page rather than on a card will vanish | Low | Unknown until looked at |
| Nine `text-amber-*` icons on white are not gold tokens, so item 2 left them. `text-[var(--warn)]` would fix them | Low | Yes, faintly |
| "Tenants" says *active tenants* but counts every tenant when no building is chosen | Low | Yes |
| The unit and tenant figures ignore the Period tabs | Low | Yes |
| `/dashboard/admin/reports/outstanding` is reachable only by typing its URL | Low | No |
| The expenses report opens on the last 12 months, not All time, so the dropped Total Expenses needs its range reset to match | Low | Yes, when someone looks for it |
| **DEF-1 family: the system can record but cannot un-record** | Medium | Yes |
| A refusal can still reach the client as a server error in two pre-existing places (Brief 19's) | Medium | Rarely |
| The letting-guard document is written in every rent-money transaction; **not measured against a real database** | Medium | No |
| Rulings B, C, D, K, A not built | Medium | B silently |
| 7341 hard-coded light colours across 514 files: dark mode's switch stays hidden until they follow the tokens | Medium | No, while hidden |

## 6. What only the owner can supply

- The sidebar grouping decision above — it is the one thing blocking a sidebar that fits.
- A muted token for the navy sidebar, since `--ink-3` cannot serve both surfaces.
- The corrected logo file, the e-mail footer details, the real plan limits, the cause of the five-unit failure, and how the live server runs the API.

---

## The removed-figures record — your condition, met before anything was removed

Audited from the code before a line changed: `docs/briefs/b21/dashboard-figures-audit.md`. The page carried **37 figures**; 5 left, 2 relocated, 2 were restyled, and **28 were in none of your four rows**.

| Figure removed | Its source | Where a user can still see it |
|---|---|---|
| Dark strip, Total Collected | `rentCollectedMTD` | **The same screen**: the money row's Total Collected, the identical prop |
| Dark strip, Rent | `rentPortionCollected` | **The same screen**: Rent Collected, the identical prop |
| Dark strip, Deposit | `depositPortionCollected` | **The same screen**: Security Deposit, the identical prop |
| Dark strip, Expenses | `expensesInPeriod` | `/dashboard/admin/reports/expenses`, "Grand Total" — same table, same filter, **but it opens on the last 12 months, not All time** |
| Total Expenses card | `expensesInPeriod` — the same prop as the strip's | The same report |
| The "Full Report" button | lived inside the strip | `/dashboard/admin/reports`, through the Reports quick action |

**None is reachable nowhere.** The five are four distinct values: the strip's Expenses and the Total Expenses card were one number shown twice. Your reading was right — Total Collected, Rent and Deposit each appeared twice, and **each pair read the identical field**, which is the better of the two faults. **Total Expenses left the screen but not the code**: Net Income is still computed as income minus `expensesInPeriod`.

Two warnings on that expense figure: `/dashboard/admin/accounting/profit-and-loss` shows a **different** number (books-based, including shop cost of sales), and `/dashboard/admin/expense` totals **only the first 100 rows**. The honest destination is the expenses report, with its range reset.

**Outside your four rows — stopped at, kept, listed:** Services Collected (moved, see decision above), the whole **Usage & collections** section (three tiles, **fifteen values**, the largest thing you did not rule on), the stat row, the building cards, both charts, the hero and the control bar's controls.
