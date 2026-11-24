# Values and backlog (b21) - commit 566401e on spike/b21-ui

Files: `app/globals.css`, `components/ui/data-table-cells.tsx`, `components/ui/input.tsx`, `components/ui/textarea.tsx`. `DashboardMoneyCard.tsx` not edited. `npx tsc --noEmit` clean. No build, no server.
Allowlist entries needed: the four files above.

## 1. Values applied (exactly as given)
- Light `--ink-3` `#5E7386`; light `--bad-bg` `#FBECEA` (new line after `--bad`; dark already had it).
- `--chart-2..5` light `#0a5a96 #ea9e18 #2c8a4b #5e7386`; dark `#2e7cb8 #f0b544 #5cc27e #8aa0b2`. `--chart-1` unchanged (`--navy`).
- `--primary-foreground` (dark = `--navy-ink`) and dark `--sidebar-accent` (= `--line`) were already in the file as he confirms; left.

### Re-measurement of --ink-3 (WCAG relative luminance, script run, not assumed)
| Colour on | new #5E7386 | old #7B8EA0 |
|---|---|---|
| #FFFFFF | 4.915 (4.92) | 3.377 |
| #F6F8FA | 4.617 (4.62) | 3.172 |
| #EDF1F5 (line-soft) | 4.330 | 2.975 |
| #E4EAF0 (line) | 4.055 | 2.786 |

I reproduce his 4.92:1 and 4.62:1. Side effects he should know:
- Darker ink-3 on the dark navy sidebar fell: on `--navy-deep` #06304F 2.77:1 (was 4.03), on `--navy-ink` 3.10 (was 4.51).
- `--brand-muted-on-dark` was `var(--ink-3)` in light, so it would have dropped with it. It has no consumers, but I pinned it to the literal old kit value `#7b8ea0` in light so it is unchanged.
- `app/sidebar/team-switcher.tsx` (lines 78, 82, 113, 119) and `nav-projects.tsx` use `text-muted-foreground` (= ink-3) - if they render on the navy sidebar they now sit at about 2.8:1. Not my files; the sidebar agent should check.
- Also text-muted-foreground on the new tints: on `--line` 4.06:1, on `--line-soft` 4.33:1 (below 4.5 for small text). Relevant to item 4.

## 2. Consumers
- Sparkline: `DashboardMoneyCard.tsx:29` already reads `bg-[var(--spark-empty)]` (last bar `--navy`). Changed nothing.
- Top bar: `--surface-top` exists in `:root` (`#ffffff`) and in `body.dark, :root[data-theme="dark"]` (`var(--card)`). Nothing in the app reads it yet (grep). The other agent needs the top bar's root element to carry `bg-[var(--surface-top)]` (or `style={{background:"var(--surface-top)"}}`) in place of whatever white/`bg-white`/`bg-card` it has now. I did not look at that file.

## 3. Item 2 - gold never carries text on white
Scope: gold tokens (`--gold`, `--gold-soft`, `--brand-accent*`, `#EA9E18`/`#F6C669`/`#F0B544`).
Changed: none. There was no light-surface text or thin-icon use of a gold token.
Left, judged chip/rule/fill:
- `DashboardCharts.tsx:100` donut slice `color: var(--gold)` - fill.
- `DashboardHero.tsx:102` skyline `fill="#EA9E18"` on the hero gradient - illustration; hero keeps its gradient.
- `DashboardHero.tsx:133` 3px left rule gradient `var(--gold)->#C9830B` - rule.
- `NavbarThemeSwitch.tsx:45` `dark:text-[var(--gold)]` - gold text, but dark theme only, on `#1C2E3E` (passes); never on white.
- `globals.css` `body.dark .seg2 span.on {color:var(--gold)}` - dark only.
- `--brand-accent*` drive the sidebar scrollbar glow and flight animations - decoration; no `text-` use anywhere. `useCompanyTheme.ts` overrides them at runtime per company; not text.
- New `--chart-3` is `--gold` as a chart series (fill), his instruction.
Not gold tokens, therefore NOT changed, but he may want a decision: Tailwind `text-amber-500/400` icons on white (amber-500 is about 2.1:1): `ReminderDialog.tsx:769`, `UtilityBillReminderDialog.tsx:372` (Bell), `suppliers/[id]/page.tsx:205,273`, `UnitFormWizard.tsx:980`, `UtilityCompanyForm.tsx:387` (Zap), `companies/new/page.tsx:669` (RefreshCw), `document-upload.tsx:69`, plus 48px empty-state icons `hrm/advances/_components/List.tsx:41`, `utilities/_components/List.tsx:77` (amber-400). The kit-token fix would be `text-[var(--warn)]`. Say the word.

## 4. Item 4 - three tints (light and dark, same order)
- `--muted` = `--bg` (quietest). Used for troughs, skeletons, avatar fallbacks, usually on white cards and often with /30../50 alphas, so it has to be the faintest or tables/skeletons shout.
- `--secondary` = `--line-soft` (middle; unchanged value). Resting fill, e.g. secondary button; keeps today's look for the six secondary uses.
- `--accent` = `--line` (strongest). It is the hover/focus/selected fill for menus, command items, ghost/outline buttons, calendar range; state feedback must be the most visible.
- Dark: muted `#0c1721` (darker than card, a trough), secondary `#1c2b38`, accent `#243747` (lifted). Same order.
- Look at by eye: `--muted` equals the page colour in light, so `bg-muted` on the page itself (not on a card) now vanishes; 22 plain `bg-muted` uses. And `text-muted-foreground` on `--accent` hover is 4.06:1.

## 5. Item 5 - pinned Actions cell
Mechanism: `td:last-child` is `bg-inherit` (the row's computed colour); `::before` is an opaque `bg-card` underlay and `::after` is `bg-inherit` on top, both `absolute inset-0 -z-10` inside the cell's own stacking context (sticky creates one). Result is the row's colour over solid card, so scrolled cells still cannot show through, yet zebra (`even:slate-50/45`), hover, selected and any `getRowClassName` colour show. Underlay uses `--card`, so it also follows dark. Header cell untouched (still opaque slate-50). Box-shadow kept.
Proof for the consumers:
- There are EIGHT consumers, not nine (grep of the whole tree incl. .ts/.js): rent-collection page, tenants, utility-charges, invoices, payments, expenses, owner-invoices, owners. Each has exactly one `<DataTable`, no raw `<table>`, and passes the class only via `tableClassName={COMPACT+STICKY}`. So the only table they render is DataTable's `TableCell`; the class touches only `td:last-child`/`th:last-child` and nothing else.
- Only rent-collection sets `getRowClassName` (`bg-red-50/30`, `bg-amber-50/20`, hover variants); those are exactly the colours `inherit` picks up, now visible behind Actions where white used to hide them. The others rely on DataTable's zebra/hover/selected, same mechanism.
- I compiled the class string with Tailwind 4.3.0's own `compile` API (no build): all 8 new utilities emit the expected `td:last-child` / `::before` / `::after` rules (`content:''`, `z-index:-10`, `bg-card`->`var(--card)`, `inherit`); `bg-white` is gone. `inset-0` emitted nothing in my bare harness only because it had no `--spacing` theme; the app has one.
- NOT verified: actual rendering in a browser (no server allowed). Please look at one list with a horizontal scroll, hover a row, and rent-collection with an OVERDUE row.

## 6. Item 6 - inputs
`input.tsx` and `textarea.tsx` (both carried `text-base ... md:text-sm`; note `text-base` is 14px in this app's re-pointed scale, so iOS zoomed). Now `text-[16px] pointer-fine:text-base pointer-fine:md:text-sm` and the old trailing `md:text-sm` removed. Meaning: touch (coarse pointer) is 16px at every width including iPad portrait; mouse pointers keep exactly the old sizes (14px below md, 13px at md and up). Compiled with Tailwind 4.3.0 and confirmed cascade order is right (text-[16px], then pointer-fine, then pointer-fine+md). Select trigger (`select.tsx`, text-sm button) not touched - a button, not a text field, iOS does not zoom on it. Other raw `<input>` elements with hard-coded classes in pages were not touched.

## Could not do / eye check
- No browser: items 4, 5 and 6 are unseen.
- Dark `--muted-foreground`/`--accent` contrasts not measured.
- Commit used no attribution line, per his instruction.
