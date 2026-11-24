# Queue item 10: Phase 7 split — what can start tonight without touching a money path

Written 17 November 2026, by reading. **No code was changed, no suite was run, nothing was rendered.**
Mongod is down on 27255 (checked: nothing listening), so nothing below was seen on a screen. Every
claim about what a screen *shows* is therefore an inference from the source, and is marked.

Read against: API `spike/b19-int` at `774f526` (`C:\dev\sukaan-wt\b15-int`), web `spike/b21-ui` at
`659ae02` (`C:\dev\sukaan-wt\b13-land-web`), the capture tool `spike/b13-demo-click` at `4da7619`
(`C:\dev\sukaan-wt\b13-click-web`), the demo seed `spike/b15-demo-seed` at `dd0aaad`
(`C:\dev\sukaan-wt\b14-hweb-api`).

---

## The sentence to read first

**Phase 7 as written is four bullets, and only one piece of one of them is still both unbuilt and
unblocked as written.** The manager's dashboard, the money-table cuts, the clipped-text sort and the
dialog capture are built; the headings measurement was withdrawn by its own author; the Features Guide
was replaced. What is actually left is (a) one money item waiting on a ruling he believes he has not
been sent, (b) a handful of small leftovers recorded in old reports and never queued, and (c) the demo
story, which needs a database.

**And one thing reported as done on 15 November looks not done** (inference, from source): the Invoices
table still declares its `Updated` column. It is first in the order below.

---

## 1. The table

Phase 7's text is `docs/plans/PATH-TO-COMPLETE.md` lines 120–130. It has no numbers of its own; `7.x`
below are mine, in its order. Sub-rows are leftovers each bullet has accumulated in reports since.
**All hours are my estimates, not measurements.**

| item | what it is | touches money? (files) | can start tonight? | size (estimated) | needs first |
|---|---|---|---|---|---|
| **7.1 The manager's dashboard** | Build the approved design | Display only — but it lives in `app/dashboard/admin/_components/AdminDashboardView.tsx` (the `variant` prop), which **is lane 3's web file** | **Already built** — web `09355c2`. See §3 | 0 | — |
| 7.1a Manager's building cards | Manager page passes no `buildingsOverview`, so the section renders nothing (`manager-dashboard-built.md`, open item 3) | Cannot tell. The cards show unit counts, not money (`DashboardBuildings.tsx`), but I did not read the manager dashboard's API read | **Blocked on the owner**: nobody has ruled those figures are a manager's | 2–4h | His ruling; then read the manager dashboard controller |
| **7.2 Usage & collections** | Fifteen values on the admin dashboard: rule, then build | **YES.** `src/services/utility/utility-usage.ts` (`collected += …`, `Math.max(0, billed − collected)`, `combineUsageByType` adds providers), `src/services/utility/utility-usage.service.ts`, called from **`src/services/report/dashboard-financials.service.ts:149`** (lane 3's file — note the real path has `/report/` in it) and rendered from `AdminDashboardView.tsx:790` (lane 3's web file) | **Blocked twice**: on his ruling, and behind the money lane | 1–1.5 days if he rules as proposed (the brief's own estimate, repeated not re-measured) | **His ruling — and he does not know the capture was sent. See §4.1** |
| 7.2a Waste tile says "collections", counts bills | A label, proposal 3 of the ruling request | The rename alone is a string in `components/utility/UtilityUsageSection.tsx` — no arithmetic. Sourcing a real count would be money-adjacent | **Blocked on the owner** (it is one of the four things he was asked to rule) | 1h for the rename | His ruling |
| **7.3 Remaining sweep items** | | | | | |
| 7.3a The 105 clipped texts / 80 wrapping controls | Sort into by-design and defect, fix the defects | No | **Already done** — `74d04eb`, reported in `de39fbe`. **But over 46 pages, not 240. See §4.4** | 0 | — |
| 7.3b Re-walk the sweep on today's interface | The last sweep ran at web `08bd533` (15 Nov, 10:26) — before the table cuts, the seven headings, the bell panel, off-means-gone and the sign-in page. Its report says Manager, Owner, Tenant, Platform: *"No page of this area measured"* | No | **Blocked: needs the demo stack, mongod is down** | 1.5–3h of wall clock, mostly waiting | A database |
| 7.3c Invoice list builds a full invoice document per row | `components/pdf-html/DownloadInvoicePdfButton.tsx` mounts `InvoicePdfTemplate` off-screen for every row, always. Deferred to Phase 7 by name in the 15 Nov 13:08 report | No (inference): the change is *when* the template mounts; the template and its figures are untouched. It is an invoice document, so say so to the reviewer | **Buildable tonight, not provable tonight.** The known risk is a PDF captured before the logo decodes — a client's invoice with a blank logo — and that check needs a browser | 1.5–3h, plus the logo check | A running web to prove the logo. I would not land it unproved |
| 7.3d Name the unnamed sidebar colours (standing backlog 3) | `#1570B8`, `#0E5B98`, `#073A60`, `#052742`, `#6B8CA8` are still literals in `app/sidebar/_components/MainSidebar.tsx:23`, `SidebarDropdown.tsx:159,202,261`, `SidebarItem.tsx:38` | No | **Yes** | 0.5–1h (the original estimate was "about half an hour") | Nothing. Guard allowlist entries for the files |
| 7.3e Nine `text-amber-*` icons on white | Not gold tokens; fix proposed was `text-[var(--warn)]` (`values-and-backlog.md` §3) | No | **Blocked on the owner** — the note ends "Say the word" and I found no word | 0.5–1h | One line from him |
| 7.3f `bg-muted` is the page colour | 22 plain `bg-muted` uses could vanish on the page | No | **Blocked: needs an eye on a running page** | not measured | A database |
| 7.3g Unit and tenant figures ignore the Period tabs | He ruled it on 15 Nov 11:10 ("fix the label or fix the count"). The Tenants *count* was fixed; this half is still in "Found, not fixed" | Not money (counts). **But the label fix is in `AdminDashboardView.tsx`, lane 3's file; the count fix is in `src/controller/admin/dashboard/DashboardController.ts`, which changes pinned answers and needs the live-Mongo gate** | **Blocked** either way: file collision with lane 3, or no database | 1–2h | Lane 3 to land, or mongod |
| 7.3h A hidden `<aside>` 710×844, hit-testable on the dashboard | Reported unexplained on 15 Nov | Cannot tell — it was never identified. I found no `<aside className="hidden…">` that renders on the dashboard by `git grep`; the two layout asides are 260px wide | **Blocked: needs a browser** | not measured | A database |
| 7.3i `/dashboard/admin/reports/outstanding` reachable only by URL | No menu entry (`SidebarRoutes.tsx` has no `outstanding`) | No — a menu line. The report itself reads money | **Blocked on the owner**: link it or remove it is his | 0.25h | One line from him |
| **7.4 The five money tables' cuts** | Cut the columns he listed | No — columns removed from display tables; no figure is computed differently | **Already built** — web `3d9de9e`. **One table looks incomplete: 7.4a** | 0 | — |
| **7.4a Invoices still declares `Updated`** | `invoices/_components/Column.tsx:234` calls `dataTableUpdatedAtColumn<InvoiceRow>()` explicitly. `dateColumns={false}` (`List.tsx:435`) only stops the shared table *adding* date columns (`components/ui/data-table.tsx:211`); it does not remove one the page declares itself | No | **Yes** | 0.25–0.75h | Nothing to build it. A screen to prove it. **Inference — see §2** |
| 7.4b "Record payment" shortcut on the rent collection report | It went with the Actions column; put to him on 15 Nov 13:08 as "back as a button, or gone" | A button that opens the record-payment form — navigation, not arithmetic (inference; I did not read the old button) | **Blocked on the owner.** I found no answer in `FROM-OWNER.md` or the rulings | 0.5h ("three lines") | One line from him |
| **7.5 Whatever the headings measurement leaves behind** | Sidebar against one screen | No | **Nothing left to do — withdrawn. See §4.2** | 0 | — |
| **7.6 Features Guide v6** | A new Features Guide | No | **Superseded — see §4.3.** Its successor is queue items 7 and 8 | — | — |
| **7.7 Capture tool photographs a dialog** | `waitDialog`, `shot` with `dialog: true` / `"only"` | No | **Already built** — `82cc84c`, `demo/click.mjs`. See §3 | 0 | — |
| **7.8 The demo story clicked end to end on a landed build** | The Dayax steps (`scripts/demo/dayax-steps.cjs`, steps 1–28 on the demo branch) | The story *exercises* money (rent run, levy run, payments) but changes no money code | **Blocked: mongod is down.** And see 7.8a | 1.5–3h once a database is up (reset, seed, click; the 14 Nov run reused a build and still took an evening) | A database; a decision on which build counts as "landed" while the charge path is unlanded |
| **7.8a The demo seed sells the company no Property Management** | `scripts/demo/dayax-seed.ts:153` and `seed-three-lines.ts:194` set Entitlements for Association Management and Real Estate only. The PM write gate (`src/areas/platform/access/pm-write-gate.ts`) refuses a write with `NO_PM` when the company has not been sold PM. The demo branch is 9 commits behind the landed API and 16 behind the work tip | No — an Entitlement row in a seed script | **Readable tonight, editable tonight, not provable tonight** | 0.5–1.5h | **Inference — see §2.** Read `companyCurrentUse` for what a missing `pm` row returns, then the seed |

---

## 2. The order for the non-money ones

Things that are (or look) wrong today first, then things that are merely missing. Only items that can
be started without a database, a ruling or a lane-3 file are in the order; the rest are listed after it
with what releases them.

| # | item | why here |
|---|---|---|
| **1** | **7.4a — the Invoices `Updated` column** | The only item that is a ruled change **reported to him as done** and (by the source) not done. The 13:08 note of 15 November says "Created and Updated: cut on the five money tables"; the Invoices list was 197px over with both, `Created` measured 105px, so if `Updated` still renders it is still about 92px over and its Actions column is still clipped. **Inference: I read the column list and the shared table's logic; I did not see the table.** If I am wrong the cost is fifteen minutes of reading. If I am right, a report he has read is wrong |
| **2** | **7.8a — read the demo seed against the PM write gate** | A fault that would only show itself at step 12 of a forty-minute click, on the night the database comes back. Reading it now costs half an hour and nothing else. **Inference, two links long:** (i) the seed grants no `pm` Entitlement — read, certain for `dd0aaad`; (ii) a company with no `pm` row is refused — taken from the gate's own header comment and from the 20:30 note ("three of the 49 were succeeding for a company with no entitlement rows at all"), **not** from reading `companyCurrentUse`. If onboarding or company creation now grants PM by default, this is a non-finding. Fix, if needed, is one `setEntitlement` call on the demo branch |
| **3** | **7.3d — name the sidebar colours** | Missing, not wrong — but it is the one leftover that needs nobody and nothing, and it has been on his standing backlog since 15 November 05:20 without a line saying it was skipped. One caution to put to him rather than decide: `#6B8CA8` is 9px label text on navy. By my hand arithmetic it is roughly 3.9:1 on `--navy-deep` — **not run through the contrast script, do not quote it** — and his 11:10 ruling gave headings `--ink-on-navy`. Naming the colour is in scope; changing it is his |
| **4** | **7.3c — the invoice document per row, built but held** | Paid for on every render of the busiest money list, and it is the source of 20 of the 21 remaining "clipped text" findings. Last because it cannot be finished tonight: build it, and hold it unlanded until the logo check has been made in a browser |

**Not in the order, and what releases each:**

- **One line from the owner each** (none is more than an hour once answered): 7.3e amber icons, 7.3i the
  orphan Outstanding report, 7.4b the Record-payment shortcut, 7.1a the manager's building cards.
- **A database:** 7.3b the re-sweep, 7.3f `bg-muted`, 7.3h the hidden aside, 7.8 the story.
- **Lane 3 landing:** 7.3g the Period-tabs label (same file).
- **His ruling, then the money lane:** 7.2 Usage & collections.

---

## 3. Already done, still listed

| Phase 7 line | Evidence | What I did not verify |
|---|---|---|
| "The manager's dashboard — the design is approved; build it" | Web `09355c2` (15 Nov 17:10). `app/dashboard/building_manager/page.tsx:358` passes `variant="manager"`; `AdminDashboardView.tsx:371` `isManager`, with the money row's second line and Recent expenses not rendered for a manager (`:717`, `:795`). Brief: `docs/briefs/b21/manager-dashboard-built.md` (tsc clean, 15 web tests) | Never seen by me on a screen. The brief lists no browser capture of it either |
| "the five money tables' cuts" | Web `3d9de9e` (15 Nov 13:08). `dateColumns={false}` on Invoices, Payments, Expenses, Service bills; Tariff and Reading date removed in `UtilityChargesList.tsx:389,408`; Method, Deposit, Actions removed in `RentCollectionColumns.tsx`; Cash & Bank Account removed in `expenses/_components/Column.tsx:297` | **Invoices `Updated` (7.4a).** And no re-measure of the five tables' widths exists after the cut — the last sweep predates it |
| "The remaining sweep items" — the 105 and the 80 | `de39fbe` / web `74d04eb`: 28 clipped and 51 controls sorted, seven defects fixed, re-measured 28 → 21 | Sorted over **46 Admin pages**; see §4.4 |
| "the capture tool taught to photograph a dialog" | `82cc84c` on `spike/b13-demo-click`: `demo/click.mjs` +41 lines, `waitDialog` and `shot` with `dialog`. Used for screen 5 of the Manager guide (`user-guide-first-five.md`) | The branch shows `ahead 2` of its remote — **the dialog fix appears to exist only on this machine** (inference from `git branch -vv`; I did not fetch) |
| "Send me the capture" (half of the Usage & collections line) | `docs/demo/dayax/run11-hamar-usage/05-usage-and-collections.png` exists; `docs/plans/USAGE-AND-COLLECTIONS-for-your-ruling.md` (`1e65da6`, `a7265ab`, `2edabbe`, 15 Nov 18:20–18:23) | Whether it ever reached him — see §4.1 |

---

## 4. What has become wrong

Written rather than skipped, per the 01:10 rule.

### 4.1 "Send me the capture; I rule; you build" — he is still waiting for a capture that was made on 15 November

The capture and the reading were committed on 15 November at 18:23. On 16 November at 05:10 he wrote
that he would rule "in my next note", and at **15:40** he wrote: *"What is still mine: the Usage &
collections capture, which I will rule on **the moment you send it**."* Twenty-one hours after it was
committed, he believed it had not been sent.

What the record shows: every `TO-OWNER.md` from 15 Nov 19:38 to 16 Nov 07:41 carries one line — "The
rest waits on your Usage & collections ruling" — and **none names the file or the picture**. The three
most recent notes (19:25, 23:04, 23:07) do not mention it at all. **Inference:** it was committed and
never put in front of him. I cannot see what he was shown outside these files.

Two more things on the same line:

- **"The rest [of Phase 7] waits on your Usage & collections ruling" was not true.** Nothing in 7.3–7.8
  depends on that ruling.
- **The ruling request itself has aged.** Its proposal 1 (split "we owe" from "owed to us") lands in
  `dashboard-financials.service.ts` and `AdminDashboardView.tsx` — the two files of lane 3 — so even
  ruled today it queues behind deposits-out-of-income. And it was written before modules were sold one
  at a time: the section is a Property Management / utility figure, and under "off means gone" a company
  without those modules should not see it. **Cannot tell** whether it is already hidden for such a
  company; I would have to read how `utilityUsage` is scoped by entitlement.

### 4.2 "whatever the headings measurement leaves behind" — it left nothing, because the rule it measured against was withdrawn

15 November, 23:40: *"The one-screen rule is withdrawn… Stop measuring the sidebar against 768. If it
scrolls, it scrolls."* The seven headings are built (`3d9de9e`), the collapse was built and undone
(`5a795e3`, `0cb4680`), no heading wraps. The line can be struck. `sidebar-headings.md`'s "Administrator's
list only" caveat was overtaken by the seven-heading ruling of 11:10; **cannot tell** whether a manager's
sidebar now carries headings without rendering it.

### 4.3 "Features Guide v6" — replaced on 15 November at 18:40, and the replacement has already drifted from the screen

`docs/plans/USER-GUIDE.md`, line 3: *"This replaces the 'Features Guide'."* One guide per role, in Somali,
built from `docs/spec/user-guide/`. It is queue items 7 and 8, not item 10. The line should be struck
from Phase 7 and point there.

**But the successor is wrong today in two places** (read, not inferred — both are in the source):

- `docs/spec/user-guide/admin/content.md:52` tells an administrator the dashboard shows **Net profit**
  followed by the **Profitable / Review needed** badge. The screen says `label="Net income"`
  (`AdminDashboardView.tsx:746`) and the badge was removed at `659ae02` on his 18:45 ruling. The guide
  names a term the screen does not use *and* a badge that is gone. The glossary is right that the term is
  Net profit — but his 20:30 ruling holds the rename until the arithmetic moves, so until lane 3 lands
  the guide and the screen disagree, and the guide's rule is that every word on the screen is quoted
  exactly.
- `content.md:212` says the invoice page carries **Delete** and **Delete permanently** buttons that the
  system always refuses. Both came off at `659ae02`. The guide teaches two buttons that do not exist —
  the fault v5 was retired for.

Also: `docs/spec/user-guide/shots/admin/` **does not exist on disk** (only `shots/manager/`), while the
queue says the Admin guide builds at 24 pages. **Cannot tell** where its captures are; the builder takes a
`--shots` flag, so they may be elsewhere. If they were taken before 19:08 on 16 November, the dashboard
capture still shows the badge.

### 4.4 "The remaining sweep items" — the remainder was measured on a fifth of the product

The first sweep walked 240 pages across five portals. The re-sweep that produced "28 clipped, 51
controls, page overflow zero" walked **46 pages, all Admin** (`harness/.sweep/report.md`: "46 pages
measured"; Manager, Owner, Tenant, Platform each "No page of this area measured in the merged data").
So "every one that remains is by design" is true of 46 pages. About 100 Admin pages and all 94 pages of
the other four portals have not been walked since the sidebar, the headings and the tokens changed.
Nothing says they are wrong. Nothing says they are right.

### 4.5 "on a landed build" — two meanings, and a demo branch that is behind both

- For the web, "landed" means *on the work branch* — `origin/phase-0/screens` is the guard's baseline
  and is never pushed to. A reader who was not here would take the line to mean the opposite.
- For the API the landed tip is `8cc4784` (16 Nov 15:47); the charge path, the `/financial` cut and
  Control 1 are not on it. A story clicked "on a landed build" tonight would not show them; a story
  clicked on the work tip would not be on a landed build.
- The demo seed branch contains neither, and (7.8a) probably cannot write Property Management on
  either.
- The story itself has moved: the plan and the 05:20 note say **26** steps; the file has steps numbered
  to **28** (27 is the 13 November rulings, 28 is Change start date). Since it was last clicked,
  onboarding became four steps, the invoice Delete doors were removed, the sign-in page changed, and PM
  writes gained a gate. **Cannot tell** which steps survive without running it.

### 4.6 The rulings I was asked to check Phase 7 against

| Ruling | Effect on Phase 7 |
|---|---|
| Property Management switchable on its write routes | 7.8a (the demo seed). Also 7.2 (who sees the section). No effect on 7.3–7.4 that I can find |
| Promo-code arithmetic withdrawn | **None found in Phase 7.** `admin/content.md` and `glossary.md` do not mention promo codes (grep). I did not read the Manager guide's content for it, nor any platform-role guide, because none exists yet — the platform guide is where it would bite |
| "Off means gone" | 7.2 as above; 7.3b (the re-sweep must be walked per entitlement shape, or a page that is now gone is reported as "not reached"); 7.3i (an orphan report is a small cousin of the same rule) |
| Deposits leaving income | 7.1 is built on lane 3's file and its manager row shows a **deposit** figure inside "Collected" (`manager-dashboard-built.md`, order 3). His ruling allows collected cash to count a deposit, so this is probably right as it stands — but lane 3 will edit the same component, and the manager variant should be in its reviewer's sight. Also §4.3, the guide's Net profit line |
| Association controls 2 and 3 deferred | **None found in Phase 7** |
| Deployment struck (01:10) | `manager-dashboard-built.md` open item 1 — the stale DOM baseline re-capture — is on the struck list by name. It is not a Phase 7 leftover any more and must not be raised as one |

---

## 5. What I did not do, so nobody assumes I did

- Rendered nothing, ran nothing, measured no pixel. Every width quoted is from a report dated 15 November.
- Did not read `companyCurrentUse`, the manager dashboard's API controller, the old rent-collection
  Actions cell, or `docs/spec/user-guide/manager/content.md`.
- Did not fetch either remote; "ahead" and "behind" counts are against the remote refs as they sit on
  this machine.
- The hours are estimates from reading. The one figure with a measurement behind it (Usage &
  collections, 1–1.5 days) is the earlier brief's, repeated.
