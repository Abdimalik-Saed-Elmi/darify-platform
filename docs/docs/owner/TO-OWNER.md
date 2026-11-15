# To the owner

Sunday 15 November 2026, 15:45. Your 11:10, 11:30 and 11:40 notes, and `PATH-TO-COMPLETE.md`.
All recorded word for word in `docs/questions/b16/RULINGS-2026-11-15-1110-1130-1140.md`.

## 1. Where we are

**The sentence you would be angry to learn later: a ledger review found that my own test for
ruling D passed with the guard deleted, and that my account of what the guard fixed was wrong.**
Both are corrected below. The same happened to ruling K — two MUST-FIX, both losing company income
silently — and both are fixed. **Every ruled money path of Phase 1 is now landed.**

- **Phase 1's money paths are LANDED.** `origin/phase-0/boundaries` `0da67c7 → 9ef8f3e`: **ruling
  D**, **ruling K** and **ruling A**, each with its ledger review, through a gate that is now
  deterministic: **198 live-Mongo tests in 26 suites, all passing**, and the golden master **27 of
  31 identical with the other four byte-identical to the last landing's compare**.
- **Phase 1 item 4 is measured**, as you asked, before a line of the internet work: section 4.
- The 11:10 and 11:30 work — the seven headings, the bell panel, the table cuts and the dashboard
  fixes — was landed earlier today and is in the previous report; the sidebar measurement that
  needs your decision is unchanged at **160px over**.
- The demo is being rebuilt on the landed branch now, with the 26-step story clicked on it.

## 2. What is next, in order

1. **Your decisions**: the sidebar's 160px, the flat-charge raise (section 4), and the rent
   collection report's Record-payment shortcut.
2. **Phase 1 item 5, internet** — on your word, after item 4 is decided.
3. **Phase 2, un-record** — and its first item is not code: the list of every record type a person
   can create, marked correctable, withdrawable or neither, for you to rule on.

## 3. Phase 1: D, K and A, and what their reviews changed

Full accounts: `docs/briefs/b21/ruling-d-repost-guard.md`, `ruling-k-and-a.md`.

### Ruling D — two processes re-posting one company's supplier bills

One guard document per company, claimed by every transaction of the re-post, so two processes
cannot interleave: the loser gets a write conflict, its runner runs it again, and there it sees
what the winner committed and posts nothing. The database's own guarantee, not a lock — nothing to
expire and no holder to die.

**Its ledger review was right three times, and all three were mine:**

- **My premise was wrong.** I wrote that two runs could post twice "with no alarm". They could
  not: a unique posting key and a reversal that writes the original's own document already made
  that impossible. What two runs really produced was **duplicate-key failures that each raised the
  books alarm and left the re-post due** — noise, not silence. The guard is still worth having and
  is still what your ruling asks for, but that is the claim to make for it. **This is the second
  time in two days I have stated a cause in the same voice as a measurement.**
- **My test proved almost nothing.** The reviewer re-ran it with the guard stubbed out and every
  ledger assertion still passed. The in-memory client cannot see the property the design rests on.
  The real proof is now four cases against a real mongod, **through this code** rather than the raw
  driver, including the one the first version missed: a transaction whose snapshot predates the
  winner's commit cannot claim after it.
- **I had introduced two new harms.** A lost claim raised an alarm **per invoice** — hundreds of
  meaningless rows on the screen ruling B had just built — and an unwrapped throw could **abort the
  whole books catch-up** for a company. Both fixed: a contention is counted and logged, never
  alarmed, and suppresses the stamp exactly as a failure does.

### Ruling K — the fee follows the role, the rent follows the lease

Arrears of a letting that began before the role are allowed on a unit you manage today; no
management fee is taken for rent whose periods begin before the role began; the owner is credited
in full and the reason is written on the row a statement shows.

**Its review found two MUST-FIX, both losing your income silently:**

- **I judged the invoice's SPAN, not its rent periods.** Your bulk run puts back rent and the
  current month on **one** invoice. Judging the span forfeited the **whole** fee — including the
  current month's, which you plainly earned. Now each rent period is judged on its own.
- **"Not covered by the role" also refused the fee for days AFTER a role ended** — which ruling J
  says is owed, in a sentence in the same file. I had quietly reversed J. The test is now the day
  the role **began**, which matches what your Management Charge run already does.

And in the rent half: asking only "is it managed today" also opened the **gap** between two
periods — ticked, untickled, ticked again, with a lease begun in the gap. Nobody ruled on that;
it is shut.

**My first attempt at K was wider than your ruling and the existing tests caught it in a minute** —
it would have allowed rent on a unit that never held a role at all.

### Ruling A — the refusal now names the way forward

**I walked the door before writing it into the sentence.** Ticked 1 October, flat 8 taken out on
20 October, the start cannot move to 1 November — but **ending the period on 20 October and
ticking again from 1 November works**: two periods on record, flat 8 keeping its closed October
role and gaining a new November one. Nothing deleted, nothing shortened, an honest gap.

One condition, now in the sentence rather than discovered later: **the lettings must be settled
first**, because ending the period is itself refused while one is open.

### One more thing the gate taught me

**The gate was passing by luck of scheduling.** The live-Mongo suites share databases with each
other; adding a 26th suite put two of them side by side and three of their tests failed on each
other's cleanup — each passes alone. The gate now runs one file at a time. **A gate that depends
on the order its files happen to run in is not a gate**, and this one had been one for weeks.

## 4. Phase 1 item 4: the flat-charge automatic raise, measured

Full measurement: `docs/briefs/b21/flat-charge-automatic-raise.md`. **Sites and shape, and the word
"not measured" where hours would go.**

The monthly run **attaches** charges that already exist; it never creates one. It already holds the
company, the unit, the building, the active lease and its tenant. **It lacks exactly three things**:
which services are flat, the provider and fixed amount serving that building, and the utilities
period — and the first is the literal `type === "WASTE"` in one line.

| Count | What |
|---|---|
| Files to change | **3 required**, 3 conditional (one of those three is the whole internet enum) |
| Files to add | 0 to 3 |
| New queries | **1 new call, 0 new query shapes** — the provider reader the bulk preview already uses |
| New rows | **1 kind**, one per unit per flat service per period |
| Duplicate guard | **Already exists** — a partial unique index, with the overlap refusal behind it |
| Fixtures | 2 pinned route files, the golden-master scenario and its 5 recorded files, 5 test files |
| Hours | **not measured** |

**Five things to know before you rule:**

1. **A lease that ended mid-period would get no flat charge at all** for the month it occupied —
   the run only sees active leases. Today a person types that row.
2. **A lease that started mid-period would be charged the whole fee.** Nothing here apportions by
   days, and the house precedent is to refuse pro-rata rather than charge whole silently.
3. **A tenant change mid-period charges the old occupant's month to the new tenant.** True of the
   hand path today; an automatic run makes it systematic.
4. **The flat amount is per PROVIDER, not per unit** — every unit of a building pays the same waste
   fee, and would pay the same internet fee.
5. A type-agnostic step would throw *"Current reading is required"* on **every metered unit**. The
   flat-service rule is what keeps your "nobody types 1" rule true.

**And a finding that changes the internet question itself.** Every service charge lands in one of
three columns, and the code that places them sends **anything that is not water or electricity to
waste**. A fourth type added without new columns would not merely vanish from sums — **it would be
reported as waste**, on invoices, in the service reports and in your books. That is worse than the
silent zero I reported this morning, and it is the strongest case yet for your own "no half chain".

## 5. Decisions waiting

- **The sidebar's 160px** — three costed ways out, in this morning's report; unchanged.
- **The flat-charge raise** — build it first, or ship internet while people type rows.
- **The rent collection report's Record-payment shortcut**: back as a button, or gone.
- The logo file, the e-mail footer, the real plan limits, the cause of the five-unit failure, and
  how the live server runs the API.

## 6. Found, not fixed

| Finding | Severity | In anyone's path |
|---|---|---|
| **The sidebar is 160px taller than a 768px screen** with your seven slim headings | Medium | Yes, every page |
| **A fourth service type would be reported as waste**, not merely lost from sums | High, if internet ships without columns | No, until it does |
| **A flat service charge is never raised by itself** — waste needs a row typed per unit per period | Medium | Yes, today, for waste |
| A hidden `<aside>` is 710×844 and hit-testable on the dashboard; Tailwind's `hidden` is not taking effect. Not explained | Medium | Unknown |
| My browser harness cannot deliver a trusted click to the dashboard's top bar | Low | No, it is the harness |
| The invoice list builds a complete invoice document per row and hides it | Low | Paid for on every render |
| The sidebar's nav buttons pass their container by 4px, 644 times — left, as you ruled | Low | No |
| `bg-muted` is the page colour, so any `bg-muted` on the page will vanish | Low | Unknown |
| Nine `text-amber-*` icons on white are not gold tokens | Low | Yes, faintly |
| The unit and tenant figures ignore the Period tabs | Low | Yes |
| **DEF-1 family: the system can record but cannot un-record** — Phase 2 | Medium | Yes |
| A refusal can still reach the client as a server error in two pre-existing places | Medium | Rarely |
| The pinned build check (Phase 3) not built: a twelfth money path can still be added silently | Medium | Yes, silently |
| 7341 hard-coded light colours: the switch stays hidden, and you have scheduled it out | Medium | No |

## 7. What only you can supply

- The three decisions in section 5.
- The logo file, the e-mail footer details, the real plan limits, the cause of the five-unit
  failure, and how the live server runs the API.
