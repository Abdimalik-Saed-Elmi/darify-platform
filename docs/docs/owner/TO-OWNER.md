# To the owner

Saturday 14 November 2026, 20:10. Written before a deliberate restart of Claude Code with the reaper disabled, which is the one instruction in your mandate a running session cannot carry out itself. Your mandate is recorded word for word in `docs/questions/b16/RULINGS-2026-11-14-INTERFACE.md`. **Everything is committed and pushed; the restart loses no work.** How to pick up: `docs/briefs/b21/RESUME-HERE.md`.

## 1. Where we are

- **All five interface phases are written and committed** on `spike/b21-ui`: tokens, the 216px sidebar, the sweep tool, the sidebar styling, the dashboard in six pieces, and the table fixes. `tsc` clean; the guard is at its expected landing state.
- **None of it has been seen on a screen.** The build was killed twice by the low-memory reaper and took `.next` with it, so nothing can be served until a build completes.
- **The demo is down** and the run slot is held by this run. Phase 6 has not run.
- Rulings G and J are still unlanded, waiting on decision L.
- Four decisions are open: L, M, N, O.

## 2. What is next, in order

1. **Build, verify, re-measure the sidebar** — about 30 minutes once the reaper is off.
2. **Phase 6: rebuild the demo, click the Dayax story, leave it running** — about 40 minutes. This is the thing a client sees and it is the priority after the build.
3. **Land G and J** once you rule L — 40 minutes of gates already spent, the landing itself is minutes.
4. **The comparison baseline re-capture** — about 40 minutes, declared droppable before phase 6, not after.

## 3. Landed and done

**Nothing landed.** Built and committed tonight, all on `spike/b21-ui`:

- **Phase 1, tokens and the 216px sidebar.** 17 mapping rows needed judgement, each written down: `docs/briefs/b21/phase1-tokens.md`.
- **Phase 2, the sweep: 254 pages recorded, 240 measured, 0 crashed, 14 not reached.** The measured list is `docs/briefs/b21/phase2-sweep.md`, the full collapsed set `phase2-sweep-full-list.md`.
- **Phase 3**, 17 of the 23 clipped tables fixed, 6 print-preview tables left on purpose: `phase3-tables.md`.
- **Phase 4**, the dashboard composition, buildings above charts: `phase4-dashboard.md`.
- **Phase 5**, the sidebar styling, grouping untouched: `phase5-sidebar.md`.
- **G and J's last gates ran:** live MongoDB 194 of 194; golden master 27 of 31. `gates-g-and-j.md`.

**The sentence you would be angry to learn later: the sweep's biggest finding was the sidebar itself, on every page** — its nav buttons 8px past their container and its shell 34px past its own, 2861 of 3108 findings. Phase 5 has already removed the 34px cause; the 8px is unverified because the build never completed. **Nothing in phases 3 to 5 has been looked at on a screen.**

Two corrections I owe you, both caught by measuring rather than asserting: I first judged the sweep's 2900 overflow findings to be a Recharts artifact — Recharts is 32 of them, and the sidebar is the real cause. And the orphan cleanup I recommended before the sweep found **one** stray browser, not a fleet; it bought nothing.

## 4. Decisions waiting

**L. The golden master's fourth differing file: two record ids, no money. Recommended: accept it as declared and land G and J.** Details and the alternative in `docs/briefs/b21/gates-g-and-j.md`.

**M. Occupancy: 4 of 4, not 4 of 16 — and today's 25% is neither.** It divides a role-scoped numerator by a register denominator; the buildings overview already says 100%. Evidence in `docs/briefs/b21/occupancy-question.md`. **New tonight:** the donut's green arc is drawn from counts, so if you rule 4 of 4 the arc needs the same decision as the centre, or the chart contradicts its own middle. The figure is pinned to one value so your ruling changes one line.

**N. One token fails contrast, measured.** `--ink-3` `#7B8EA0` is the app's muted text at **3.38:1** on white, under the 4.5:1 body line; `--ink-2` is 7.36:1. Also measured: `--gold` on white is **2.23:1**, so gold may carry a chip or a rule but never text or a thin icon on white. **The sweep found no token too small** — 13px held everywhere it could measure.

**O. Light goes navy, dark stays orange.** The kit has no dark values and inventing them is what you forbade, so `.dark` is untouched.

**Two smaller ones, new tonight:**
- **The mockup's active-pill gradient `#1570B8` is not in `tokens.css`**, so it was not used; the pill takes the kit's lightest navy. The sidebar also carries eight mockup colours that have no token. Add them to the kit, or leave them as literals?
- **A drawn villa may sit on a real apartment block.** Photo-less buildings get an illustration under a "No photo yet" chip, now chosen by a stable hash of the building id so it never changes. Should every photo-less building instead get the neutral empty-state drawing? One line either way.

## 5. Found, not fixed

| Finding | Severity | In anyone's path today |
|---|---|---|
| **The build cannot complete while the reaper is on.** Two kills tonight; `.next` is empty | High | **Yes: nothing can be served until it is off** |
| Five money tables still scroll after the fix, utility charges worst at about 400px. Actions is pinned so it cannot be hidden; the rest would need content changes | Medium | Yes, as sideways scrolling |
| The pinned Actions cell is opaque white, so zebra striping and row hover do not show behind it | Low | Yes, visually |
| Much of the chrome is hard-coded hex: the navbar `#1a2234`, the page background `#f4f7f9`. Tokens cannot reach them | Medium | Yes, on every page |
| `useCompanyTheme.ts` can still override the brand per company at runtime | Medium | No, none set |
| `--secondary`, `--muted` and `--accent` are one tint now, so three roles look identical | Low | Yes, as flatness |
| shadcn inputs use `text-base`; at 14px iOS may zoom on focus again | Low | Only on a phone |
| The manager dashboard renders the admin view, so it took the new composition without being designed | Low | Yes |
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
| Features Guide v5 lacks four built features | Low | Yes if shown |

Three import gates are on their own list, `docs/plans/FIRST-REAL-DATA-GATES.md`.

## 6. What only the owner can supply

- **The restart with `CLAUDE_CODE_DISABLE_BG_SHELL_PRESSURE_REAP=1`.** It has now cost the run a 119-page sweep and two builds.
- The e-mail footer phone, e-mail and postal address.
- The real plan limits: units and buildings per plan.
- A corrected logo file (every document still reads "SUKAAN PRORPERTY L.L.C").
- Which of three things caused the five-unit failure on the live site.
- How the live server runs the API: one process or several, and whether the process manager restarts it and rotates its log.
