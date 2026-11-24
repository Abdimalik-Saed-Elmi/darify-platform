# The owner's mandate of Saturday 14 November 2026, 18:00 — the interface, in one run

Read from `docs/owner/FROM-OWNER.md` at the start of this run, at 18:09. Word for word, the
whole file below the heading.

---

# From the owner — the interface, in one run

Saturday 14 November 2026, 18:00. **Five hours unattended. Take the whole interface as far
as it will go: tokens, the sweep, the dashboard, the sidebar, and every other screen at the
new scale.** Do not stop at a day boundary — the six-day mandate sets the week's shape, not
a daily quota. If the whole interface lands tonight, tomorrow moves to day 3's backlog.

The week: `docs/plans/Sukaan-Six-Day-Mandate-OnePage.pdf`.

---

## Before anything else

**Start the orchestrator on Opus, not Fable.** It has run on Fable for a week, hit the
five-hour limit three times, and the policy has said Opus since Brief 12. Fable only for
money code and property-management files, three at most. Sonnet carries this run — it is
almost all screen work. Haiku the log.

**Restart Claude Code with `CLAUDE_CODE_DISABLE_BG_SHELL_PRESSURE_REAP=1` set in the
environment**, not typed into the prompt. Low memory has killed a background run on four
nights.

**Reserve 5% of the weekly limit.** Stop at that line even mid-phase, commit, push, say
what remains.

---

## The design kit — everything you need is in `docs/ui/`

| File | What it is |
|---|---|
| `DESIGN-SPEC.md` | **Read first.** Every component, the rules, the build order, the risks. |
| `tokens.css` | The tokens, ready to lift. |
| `dashboard-mockup.html` | Open it in a browser beside the app. Self-contained, no network. |
| `dashboard-mockup.png` | The same, rendered at 1440. |
| `mark.png` | The logo the mockup loads. |
| `PATTERN-CATALOGUE.md` | Unchanged, and still the law for the screens. |
| `sukaan-ui-kit-v2.zip` | The same files packaged, if you prefer it. |

Both brand colours are sampled from the Sukaan logo. They are not a preference and they
are not re-picked by eye.

---

## Phase 1 — Tokens, alone, holding the slot

Lift `tokens.css` wholesale: colour, type scale, spacing, radius, border, **and the
sidebar width (248 → 216)**. Nothing else changes in this phase.

**Map it honestly.** If the app's existing variable names do not match, that mapping is
part of phase 1 and it is reported, not improvised later.

**The sidebar width is in this phase on purpose** — it changes every page's content width,
so it must be settled before anything is judged against the new scale.

Then re-capture the comparison baseline. Every page will differ; that is the declared
change.

## Phase 2 — The sweep, which is the real work of tonight

**Walk every page at the new scale** — admin, manager, owner, tenant, platform staff — and
look for what density breaks:

- tables whose columns were tuned at the old scale
- text that truncates where it did not
- buttons that no longer fit their row
- anything overflowing at 1366 wide

**Report the whole list before fixing any of it.** Twenty breakages listed is a morning;
the same twenty found one at a time over three days is not.

Tell me three things even if they are awkward:

1. Pages walked, and pages not walked with the reason.
2. Anything the tokens made **worse** rather than denser. If 13px is too small somewhere,
   say so — **I will change the token, not patch the screen.**
3. Whether the mapping in phase 1 was clean or needed judgement, and where.

## Phase 3 — Fix the breakages

In parallel by area once the list exists. A fix that changes a shared component is proven
against every consumer before it lands.

## Phase 4 — The dashboard

The whole composition from the mockup: the hero with its drawn skyline and the clock, the
control bar, the four stat cards with icon chips and the occupancy ring, the three money
cards with their sparklines, **the building cards above the charts**, and the two charts
below them.

**The order on the page is deliberate** — buildings before charts. The buildings are what
the business is, so they are what the eye should land on; the charts are what you scroll
to.

## Phase 5 — The sidebar

Its styling, last: the gradient, the wave shapes, the active pill, the section labels, the
denser rows. The width already moved in phase 1. **The grouping does not change** — that
work is landed.

## Phase 6 — Close out

One combined check run. Rebuild the demo, click the Dayax story end to end, leave the demo
running. Confirm by signing in, not by reading a log.

---

## The rules, unchanged

- **The existing structure is the law.** This run changes presentation. Not behaviour, not
  data, not endpoints, not what any control does.
- **Every new screen file carries its header comment**: `// Follows: <path> (catalogue row N)`.
- **A screen needing data no endpoint returns raises a question.** It does not get an
  endpoint invented for it.
- Guard allowlist entries carry their reason, as they have all month.
- Commit early and push. A stop at any moment must lose nothing.
- Report components created versus reused.

## Three things on the mockup are not real

The spec says this twice and I will say it a third time:

1. **"Jazeera Block 4" and "Lido House" are invented**, with invented figures. Only Dayax
   Apartments is real. The cards come from the existing buildings read.
2. **The sparklines need a real twelve-month series.** If the rent collection report does
   not return billed and collected per month, **draw collected only and drop the word
   "billed"** from the title and the legend.
3. **The photo counts are illustrative.**

## The illustrations, and the crop line that will bite you

The building panels are **original SVG, not photographs** — not because a photo would be
better, but because photographs do not load where no file store is configured and a
building can simply have none. The illustration is the product's answer to "there is no
photograph", not a placeholder waiting for one.

The panel is wider than the artwork, so `preserveAspectRatio="xMidYMax slice"` **crops
about 24px off the top**. Nothing meaningful may sit above y≈36 in the viewBox. If you
edit an illustration, re-render and look before believing it.

**And never show a photo-count chip over an empty state, or an empty-state chip over a
photograph.** An earlier draft did the second and it is the one thing this design exists
to avoid.

---

## One question I need answered, not guessed

**Does occupancy mean 4 of 16 units, or 4 of the 4 the company actually manages?**

The stat card says 25% and the donut shows 25%, so nothing changes silently tonight. But
the two readings measure different things — the portfolio, or the business — and whichever
it is, **the stat card and the donut must say the same thing**. Put it in `TO-OWNER.md`
and I will rule.

---

## What I owe you

A corrected logo file. Every document still reads "SUKAAN PRORPERTY L.L.C". It is not
needed for tonight's work.

---

## How each is being carried out

| Instruction | What is being done |
|---|---|
| Orchestrator on Opus | Already so: this run is Opus 5. Fable is not used tonight; there is no money code in it. Sonnet carries the screens, Haiku the log. |
| **Restart with `CLAUDE_CODE_DISABLE_BG_SHELL_PRESSURE_REAP=1`** | **Only the owner can do this** — it must be in the environment before Claude Code starts, and a running session cannot restart itself. It is in `TO-OWNER.md` under what only he can supply. Until then: heavy steps run in the foreground, each under ten minutes, as the handover says, so a reaped background job cannot lose work. |
| Reserve 5% of the weekly limit | Honoured as far as it can be measured: this session cannot read the weekly figure. It stops on the first limit warning, commits, pushes and says what remains. |
| Phase 1, tokens alone | `tokens.css` lifted wholesale, the sidebar width with it, and the mapping to the app's existing variable names reported, not improvised. |
| Phase 2, the sweep | Every page walked at the new scale, **the whole list reported before anything is fixed**, with the three answers he asked for. |
| Phase 3, the fixes | In parallel by area, a shared-component fix proven against every consumer. |
| Phase 4, the dashboard | The whole composition, buildings above charts. |
| Phase 5, the sidebar | Styling only; the grouping untouched. |
| Phase 6, close out | One combined check run, the demo rebuilt, the Dayax story clicked, the demo left running, confirmed by signing in. |
| The occupancy question | Answered in `TO-OWNER.md` with what the code computes today, for him to rule. Nothing changes silently. |

### Found while reading the kit, before any work started

**The spec and the tokens file disagree, and the owner's own sentence settles part of it.**
`DESIGN-SPEC.md` says the sidebar is 218px and that v2 adds `--navy-lift`, `--gold-soft`
and a 10px card radius to `tokens.css`. The shipped `tokens.css` says `--sidebar-w: 216px`
and `--r-card: 8px`, and holds neither new colour. The owner's instruction says "248 → 216",
which matches the file, so 216 stands. The three v2 additions the spec names are taken as
additions to the file, since the spec lists them as exactly that; the mockup's own `:root`
is the evidence and is read before the lift. Recorded here rather than decided quietly.
