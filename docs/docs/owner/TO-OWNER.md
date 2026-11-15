# To the owner

Sunday 15 November 2026, 13:05. Your 11:10, 11:30 and 11:40 notes, and `PATH-TO-COMPLETE.md`.
All three recorded word for word in `docs/questions/b16/RULINGS-2026-11-15-1110-1130-1140.md`.

## 1. Where we are

**The sentence you would be angry to learn later: the sidebar still does not fit, and the gap is
160px, not the 33px your arithmetic predicted.** You told me to stop and tell you rather than
shave pixels, so I have stopped. The slimmed heading did everything you said it would — 38px down
to **19px** — and the list is still 160px taller than the screen. Section 3 has the measurement
and the reason the two numbers differ.

- **Rulings G, J, C and B are LANDED.** `origin/phase-0/boundaries` moved `5340557 → 0da67c7`,
  21 commits, through the gate you freed: **live Mongo 194/194 across 25 suites**, and the golden
  master **27 of 31 identical, with the four that differ byte-identical to the previous landing's
  compare file** — B and C changed nothing in it. **Decision L accepted and landed with them.**
- **The demo now stands on the landed branch**, reset and re-seeded on it, with the 26-step story
  being clicked on it as I write.
- **The 11:30 bell panel is built**, to all six behaviours and all three rules.
- **The money tables are cut** as you listed, and your four dashboard decisions are in.
- **The credentials are not one command.** What it needs is section 7; the half that was mine is
  done.

## 2. What is next, in order

1. **The sidebar: your decision.** 160px over, and I am not shaving. Three costed ways out below.
2. **Phase 1**, which I start when this report is written: **D**, then **K**, then **A**, stopping
   cleanly between them; then the flat-charge measurement; then internet.
3. **Usage & collections**: the capture comes with the next report. The section renders only when
   there is service usage and the demo was reset an hour ago; it is otherwise untouched, exactly
   as you ruled.
4. **Rotate the four credentials** — yours to run.

## 3. The sidebar: built as ruled, and it still does not fit

**Your seven headings are in, with both of your moves.** Reports sits beside Dashboard under
OVERVIEW and draws no heading of its own; Communication has moved up beside Money & Books under
FINANCE; COMPANY carries Staff and System. Nothing else moved — no label, href, icon or sub-item
changed — and the manager, owner, utility and tenant lists are byte-identical: short lists get no
headings, as you ruled.

**The slim heading works exactly as you said.** No top padding, no rule, the letter-spacing and
the muted colour kept: **38px → 19px**, measured on the running build. Nothing else was slimmed.

**The measurement, at 1366×768, every group closed, a full company administrator:**

| | Nav content | Whole sidebar | Against 768 |
|---|---|---|---|
| Ten headings at 38px (this morning) | 1051px | 1177px | 409 over |
| **Seven headings at 19px (now)** | **802px** | **928px** | **160 over** |

**Why your 33px and my 160px differ — and the difference is the decision.** Your arithmetic
counted eleven modules as eleven closed lines. **Three of them are not lines, they are sections.**
Property Management shows 4 always-visible group lines, Association Management 3, Real Estate 4:
**eleven lines and three headings, 412px**, where three closed lines would be 96px. That 316px is
the whole gap and more.

The box between the logo and the footer is **642px**. Inside it:

| Block | px |
|---|---|
| OVERVIEW heading + Dashboard | 48 |
| Reports | 32 |
| **Property Management (heading + 4 lines)** | **153** |
| **Association Management (heading + 3 lines)** | **119** |
| **Real Estate (heading + 4 lines)** | **140** |
| FINANCE heading + Money & Books | 51 |
| Communication | 32 |
| SERVICES & SUPPLY heading + Services | 51 |
| Shop & Stock | 32 |
| COMPANY heading + Staff | 51 |
| System | 32 |
| nav padding and margins | ~61 |
| **Total** | **802** |

**Three ways out, costed, all yours:**

- **Collapse the three business lines to one line each**, as the seven modules already are: saves
  **316px** and fits with 156px to spare. The cost is depth — their pages go heading, line, group,
  page.
- **Take entries out of the business lines**: 32px each; five of the eleven would do it.
- **Take a module out of the top level**, as you offered: 32px each, so five of them — which I do
  not think you mean.

I have touched none of them. You said you would rather take a module out than let me shave, so
this is where I stopped.

**Your token is in**: `--ink-on-navy: #a8bac9`, with your three ratios in the comment beside it
and the rule that it is never used on `--navy-lift`. The headings read it. The 4px overflow:
left alone, as ruled.

## 4. The bell opens a panel

Built to your six behaviours and measured on the running build: **360px wide, 303px tall** —
inside your 400px — anchored to the bell's own right edge, dropping below the top bar, **with no
overlay and nothing dimmed**. The newest eight, newest first, scrolling inside itself. A footer
row, "See all alarms", to the screen, which is unchanged.

**Three ways out**: Escape, a mousedown anywhere outside, and following a row. The first two are
registered on the document, which is why there is no invisible sheet over your page, and both
were verified on the built page by dispatching the real events: the panel closes on each.

**Your three rules:**

- **Opening marks nothing.** The badge moves only when a person marks a row.
- **No "mark all as seen".** One button, one row, the same one the page uses.
- **Not a second reader.** There is exactly **one query**: its `unseen` is the badge and its
  `rows` are the panel — same service, same redaction, same session scope as the page, which now
  shares its query key so one mark refreshes the panel and the page together.
- **Empty is empty**: one line, "Nothing is waiting." No illustration, no congratulation.

**One thing I could not prove the way I prove everything else, and will not pretend I did.** My
browser harness could not deliver a *trusted* click to the top bar on the dashboard — the same
tool signs in and clicks the demo story without trouble, so it is the harness and not the page,
but it means the panel's three ways out were proved by dispatched events rather than by a mouse.
While chasing it I found something I have not explained and am not chasing further: on the
dashboard, `document.elementFromPoint` at the centre of the page returns an `<aside>` that carries
Tailwind's `hidden` class and is nonetheless 710×844 and hit-testable. It is in section 9.

## 5. The money tables, cut as listed

- **Created and Updated: cut on the five money tables only**, never on the registers. One new
  optional prop on the shared table (`dateColumns`), default unchanged for its roughly seventy
  other consumers; **the date range filter stays**, because it is a different thing and you did
  not rule on it.
- **Service bills**: Tariff and Reading date cut as well. That table was 390px over; it loses four
  columns.
- **Rent collection report**: Method, Deposit and Actions cut.
- **Expenses**: Cash & Bank Account cut.
- **Owner invoices**: nothing, as you said. *Tenant & unit* and *Status* kept everywhere.

**One thing my own list did not tell you, and you ruled on my list.** The Actions cell on the rent
collection report held two buttons, not one: "View invoice" **and "Record payment"** on every
unpaid row. The invoice is still reachable — the row itself opens it — but the one-click "record a
payment against this arrears line" went with the column. Three lines to put back as a single
button if you want it.

## 6. The dashboard, your four decisions

- **The blank third slot: fixed.** The money row's second line is its own grid now and takes the
  width it has cards for — three across with Services Collected, two across without it.
- **"Tenants": I fixed the count, not the label.** With a building chosen it already meant
  *tenants in an active lease*; with no building it counted every tenant on file. The figure
  jumped when you picked a building: the two answers disagreed with each other, not only with the
  label. The active-lease condition is now unconditional, and a chosen building only narrows which
  lettings count. The pinned 448 routes answer identically.
- **The expenses report opens on All time.** One argument, on that report only; every other report
  keeps its twelve months.
- **The invoice list's four hidden documents: answered.** Something does need them, but only for
  the half-second after someone presses Download: the button rasterises a **painted** off-screen
  copy of the invoice, and html2canvas needs real painted DOM. Today it is mounted for **every
  row, always**. It can be built on press, as you say — mount when armed, wait a paint, capture,
  unmount. **The risk is the logo**: today the template has been painted since page load, so its
  image is decoded; mounted on demand it could be captured before the logo loads, and a client
  would get an invoice with a blank logo. That check belongs with Phase 7, so I did not make the
  change today.

## 7. The four leaked credentials — not one command

Full answer: `docs/plans/CREDENTIAL-ROTATION-what-it-needs.md`.

**It is not one command and it is not mine to run.** The procedure exists —
`docs/ops/DROPLET-RUNBOOK.md`, live steps 5, 6, 10 and 11 — and its own first page says nobody but
you runs it. It needs a **root shell on the droplet** for step 3.4, the only step that decides
whether a leaked user is the live app's own user (without it, every cluster aborts); the Atlas web
UI for four clusters, **one of which is not yours** and whose owner must be told; and **two
sittings**, because step 11 reads the access logs thirty minutes after step 10. On the SHARED path
the app gets a new user and is proved working **before** the old password dies.

**The half that was mine is done.** I swept the docs repository and all three code worktrees for
any `user:password@host` in a MongoDB URI: **none**. Every hit is a placeholder — `app:secret` and
`u:p` in the test that proves the demo refuses a non-local database, and `user:password` in two
documents showing the shape of a URI. The demo pins its database to 127.0.0.1 and pins every
provider variable empty. **So rotating the four will not be undone by anything we are building.**

I cannot tell you which of the four is the app's own user and I will not guess: that is step 3.4,
and guessing it wrong is the one failure the runbook exists to prevent.

## 8. Decisions waiting

- **The sidebar's 160px** — the one thing blocking a sidebar that fits.
- **The rent collection report's "Record payment" shortcut**: back as a button, or gone.
- **Usage & collections** — capture promised next report; nothing touched meanwhile.
- The logo file, the e-mail footer, the real plan limits, the cause of the five-unit failure, and
  how the live server runs the API.

## 9. Found, not fixed

| Finding | Severity | In anyone's path |
|---|---|---|
| **The sidebar is 160px taller than a 768px screen** with your seven slim headings | Medium | Yes, every page |
| **A hidden `<aside>` is 710×844 and hit-testable** on the dashboard — Tailwind's `hidden` is not taking effect on it. Not explained | Medium | Unknown; the demo story clicks these pages, so not obviously |
| My browser harness cannot deliver a trusted click to the dashboard's top bar; the same tool clicks the rest of the app | Low | No, it is the harness |
| **A flat service charge is never raised by itself** — waste needs a row per unit per period, internet would too. Measured next, before the enum work | Medium | Yes, today, for waste |
| **Adding a service type fails silently**: four sites break the build, about thirty sums do not | Medium | No, until a fourth type exists |
| The invoice list builds a complete invoice document per row and hides it | Low | No, but it is paid for on every render |
| The sidebar's nav buttons pass their container by 4px, 644 times — left, as you ruled | Low | No |
| `bg-muted` is the page colour, so any `bg-muted` on the page rather than on a card will vanish | Low | Unknown until looked at |
| Nine `text-amber-*` icons on white are not gold tokens | Low | Yes, faintly |
| The unit and tenant figures ignore the Period tabs | Low | Yes |
| `/dashboard/admin/reports/outstanding` is reachable only by typing its URL | Low | No |
| **DEF-1 family: the system can record but cannot un-record** — Phase 2, the one that cannot wait | Medium | Yes |
| A refusal can still reach the client as a server error in two pre-existing places | Medium | Rarely |
| The letting-guard document is written in every rent-money transaction; not measured against a real database | Medium | No |
| Rulings D, K, A not built; the pinned build check not built | Medium | Yes, silently |
| 7341 hard-coded light colours: the dark switch stays hidden, and you have scheduled it out | Medium | No |

## 10. What only you can supply

- The sidebar decision in section 3.
- The Record-payment shortcut in section 5.
- The logo file, the e-mail footer details, the real plan limits, the cause of the five-unit
  failure, and how the live server runs the API.
