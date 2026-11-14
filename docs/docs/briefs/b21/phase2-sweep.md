# Phase 2: the sweep. What the tokens broke, measured

Walked on the tokens-only build (web `beb092b`, API `ef04a06`, the same API the last comparison
baseline used, so the tokens are the only variable). Viewport 1366 x 900, device scale 1.
**254 pages recorded: 240 measured, 0 crashed, 14 not reached.** Every number below is a
measurement read from the page, not an opinion about the markup. The full machine-readable set
is `harness/.sweep/findings.json` in the web worktree, the collapsed list is
`harness/.sweep/report.md`, and there is a screenshot of every page with a finding under
`harness/.sweep/shots/`.

## The three answers you asked for

**1. Pages walked, and pages not walked.**

| Portal | Measured | Not reached |
|---|---|---|
| Admin | 147 | 11 |
| Manager | 58 | 1 |
| Platform | 18 | 0 |
| Tenant | 10 | 1 |
| Owner (two owners: a flat owner and the Plot 14 buyer) | 14 | 1 |

The 14 not reached are not failures of the screen: a route that redirects (an archive page that
sends you to its live list), or a detail page with no seeded record to open (a utility bill the
tenant does not have). Each one carries its reason in the JSON. **No page crashed.** One page is
deliberately absent: the admin dashboard index, because phase 4 replaces it and sweeping the old
composition would measure something that no longer exists.

**2. What the tokens made worse rather than denser.**

**Nothing overflows the page.** Page overflow at 1366 is zero on all 240 pages — the type scale
did not break the layout anywhere. What it did break is narrower and worth your eye:

- **One thing accounts for 2861 of the 3108 findings, and it is the sidebar, on every page.**
  The nav buttons (`button.group.w-full`) sit 8px past their container, and the sidebar shell
  sits 34px past its own, on every page of every portal. The 34px is a `min-w-[250px]` left from
  the old width that the new 216px cannot satisfy — **phase 5 has already removed it**, in code
  the swept build could not contain. The 8px is still open and is re-measured after the next build.
- **23 tables are wider than their container**, and on seven of them the clipped column is
  **Actions** — the one people click. `/financial/utility-charges` is 539px over with Amount,
  Invoice, Reading date, Created, Updated and Actions all clipped; `/reports/rent-collection`
  393px; `/financial/payments` 374px; `/financial/expenses` and `/financial/invoices` 308px;
  `/financial/owner-invoices` 155px; `/tenants` 117px. These are money tables, and a column you
  must scroll sideways to find is a column most people never find. **Being fixed now.**
- **105 clipped texts.** The ones that matter are real sentences cut short, such as
  "Water $631.50 · Electricity $4,598.80 · Waste $245.00" losing 173px on `/financial/payments`.
  Many of the rest are cells that are *meant* to truncate.
- **80 controls whose text now wraps onto three or four lines.** Most are stat tiles and POS
  product cards that are tall by design — a tile with a label, a figure and a caption has three
  lines on purpose. The honest number of *broken* controls is small, and separating them needs an
  eye on the screenshots rather than a rule.
- **Recharts is only 32 of the findings**, not the flood it first looked like: its inner wrapper
  measures wider than its parent while the responsive container clips it. Checked against a
  screenshot of `/reports/building-performance`, where the chart sits correctly inside its card.

**No token needs changing for size.** 13px did not prove too small anywhere the sweep could
measure. **One token needs changing for contrast**, which the sweep cannot see and arithmetic can:
`--ink-3` `#7B8EA0` is now the app's muted text at 3.38:1 on white, below the 4.5:1 body-text line.
That is decision N in `TO-OWNER.md`.

**3. Was the phase 1 mapping clean, or did it need judgement.**

It needed judgement in **17 of its rows**, every one written down in
`docs/briefs/b21/phase1-tokens.md` rather than improvised. The ones you would want to know about:

- The kit has **no tint-surface role**, so `--secondary`, `--muted` and `--accent` all had to become
  the single kit tint `--line-soft`. Three roles that used to differ now look the same, and hovers
  that were warm are cool.
- The kit has **no chart series**, so `--chart-1` took navy and `--chart-2` to `--chart-5` stayed
  zinc. A multi-series chart is navy plus greys until the kit says otherwise.
- The kit has **no dark values**, so the `.dark` block is untouched: light is navy, dark is still
  orange (decision O).
- `--sidebar-w` could not be lifted as a variable at all: the app sets the width in two TypeScript
  files as a rem literal, so 216px is applied there and the token is recorded beside it.
- **The mockup's active-pill gradient `#1570B8` is not in `tokens.css`**, so it was not used; the
  pill takes the kit's lightest navy instead. The sidebar also now carries eight colours lifted
  from your mockup that have no token at all (`#073A60`, `#052742`, `#6B8CA8`, `#A9C8E2`,
  `#DCE8F2` and others). They came from your own file, not from an eye, but they are literals in
  components rather than tokens, and naming them would take about half an hour.

## What the sweep cannot tell you

It measures a page as it stands when the DOM goes quiet. A late chart or a slow skeleton can be
measured mid-render; the screenshots are there to check any finding that looks odd. It does not
judge whether a truncation is intended — `truncate` is a deliberate class in many cells — so the
105 and the 80 need an eye, while the 23 tables and the sidebar are unambiguous.
