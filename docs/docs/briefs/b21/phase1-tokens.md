# Phase 1 — tokens and sidebar width

Worktree `C:\dev\sukaan-wt\b13-land-web`, branch `spike/b21-ui`, from `980bfa1`.

- Tokens: `f407c21` (only `app/globals.css`)
- Sidebar width: `b8545fa` (`components/ui/sidebar.tsx`, `app/sidebar/_components/SidebarLayoutClient.tsx`, `app/sidebar/_components/Layout.tsx`)
- `npx tsc --noEmit`: exit 0, no output. Nothing else was run (no build, no server, no guard).

## Three findings the owner should read first

1. **The live dashboard does not use the shadcn sidebar.** Every role layout (`admin`, `global`, `tenant`, `utility`, `building_manager`, `property_owner`) imports `@/app/sidebar/_components/Layout`. That shell sets `--sidebar-width` itself in `SidebarLayoutClient.tsx` as **15.625rem = 250px** expanded and 4.5rem collapsed. That is the owner's remembered "248" (off by two). The shadcn constant you named, `components/ui/sidebar.tsx`, is **16rem = 256px**. It is used only by `app/dashboard/_components/Layout.tsx` and `app/dashboard/global/_components/Layout.tsx`. Nothing imports either of those from a `layout.tsx` (I grepped), so the shadcn sidebar looks dead for the main screens. Changing only `sidebar.tsx` would have moved no page's content width. So the sidebar commit also changes the live shell's width (one value, plus its three fallback values in `Layout.tsx`). That went past the file you named, and it is one revertable commit. I did not touch `RecordReadingsSheet.tsx` (an `app/dashboard/**` file). It has a stale `15.625rem` fallback inside `var(--sidebar-width, …)`. The variable is always set inside the shell, so the fallback never fires. It is cosmetic debt.
2. **Most of the chrome is hard-coded hex and will not turn navy from tokens.** The live shell uses `bg-[#1a2234]` (navbar) and `bg-[#f4f7f9]` (main). `app/` has many hard-coded `bg-/text-/border-[#…]`, `orange-*` and `amber-*` classes (about 20KB of grep hits, not counted line by line). The tokens fix everything that reads the shadcn variables (buttons, inputs, focus rings, borders, cards). They do not fix those. That is the phase 2 sweep's main raw material.
3. **Light goes navy, dark stays orange** (see `.dark` below).

## Mapping table

Source for every row is `tokens.css` unless marked. Clean = the kit value has an obvious home and went there. Judgement = I chose.

| Kit name | Feeds | | Note |
|---|---|---|---|
| `--navy` #00467A | `--navy`, `--primary`, `--ring`, `--chart-1`, `--sidebar-accent` | judgement | primary and ring were specified. `--chart-1` was orange; navy is the obvious replacement. `--sidebar-accent` (sidebar hover) was near-black grey, which would vanish on navy-deep, so I used navy. |
| `--navy-deep` #06304F | `--navy-deep`, `--sidebar`, `--brand-surface-elevated` | judgement | `--sidebar` as specified. For surface-elevated I picked deep because elevated should sit lighter than ink. |
| `--navy-ink` #0B2740 | `--navy-ink`, `--brand-surface` | judgement | `--brand-surface` was near-black `#0a0a0a`; ink is the darkest kit navy. |
| `--navy-lift` #0A5A96 (**mockup/spec v2, not in tokens.css**) | `--navy-lift`, `--sidebar-primary`, `--sidebar-ring` | judgement | Active item on a navy-deep sidebar needs something lighter than navy. This is the lightest kit navy. The mockup uses a `#1570B8` gradient for this pill, which is not a kit value, so I did not use it. |
| `--gold` #EA9E18 | `--gold`, `--brand-accent` | clean | |
| `--gold-soft` #F6C669 (**mockup/spec v2**) | `--gold-soft`, `--brand-accent-muted` | clean | |
| `--ink` #1B2733 | `--ink`, `--foreground`, `--card-foreground`, `--popover-foreground`, `--secondary-foreground`, `--accent-foreground` | judgement | The first three are obvious. The last two were orange-tinted and I set them to ink so no orange survives. |
| `--ink-2` #44586B | new, nothing reads it | clean | |
| `--ink-3` #7B8EA0 | `--ink-3`, `--muted-foreground`, `--brand-muted-on-dark` | judgement | `muted-foreground` as specified. `brand-muted-on-dark` is my pick, as "muted" is the closest kit slot (the mockup's on-dark greys are not kit values). **Contrast:** my estimate, not measured, is about 3.3:1 on white, below 4.5:1 for body text. Every `text-muted-foreground` now renders in it. Flagged for the sweep. |
| `--bg` #F6F8FA | `--bg`, `--background` | judgement | `tokens.css` wins over the mockup's `#F5F8FB`, per instruction. The live shell's `<main>` is hard-coded `#f4f7f9`, so `--background` only shows where nothing else paints. |
| `--card` #FFFFFF | `--card`, `--popover` | clean | Same name and same value as the app's `--card` (it was `oklch(1 0 0)`). |
| `--line` #E4EAF0 | `--line`, `--border`, `--input`, `--brand-chart-grid` | clean | |
| `--line-soft` #EDF1F5 | `--line-soft`, `--secondary`, `--muted`, `--accent` | judgement | The kit has no tint-surface role. This is the only kit tint, and those three were orange or zinc tints. Hover on ghost buttons and menu items is now a very light blue-grey. |
| `--good` #2C8A4B, `--good-bg` #E8F3EC, `--warn-bg` #FDF4E3 | new, nothing reads them | clean | The mockup's `--good-bg` is `#E9F4EC`. `tokens.css` kept. |
| `--warn` #B4740A | `--warn`, `--brand-accent-strong` | clean | |
| `--bad` #C0392B | `--bad`, `--destructive` | judgement | You expected `--destructive` to be uncovered. The kit's `--bad` is its only red, so I mapped it. Say if you want it left. |
| `--fs-caption` 11px | `--text-xs` | judgement | See the type table. |
| `--fs-body` 13px | `--text-sm` | judgement | |
| `--fs-section` 14px | `--text-base` | judgement | |
| `--fs-title` 15.5px | `--text-lg` | judgement | |
| `--fs-money` 22px | `--text-xl` | judgement | |
| `--fs-stat` 25px | `--text-2xl` | judgement | |
| `--fs-label` 10px, `--fs-card` 13.5px, `--fs-clock` 21px | new, nothing reads them | clean | Tailwind has no step to put them on. |
| `--gap`, `--pad-card`, `--pad-page`, `--topbar-h` | new, nothing reads them | clean | Spacing utilities untouched, as instructed. |
| `--r-card` 8px | new, nothing reads it | judgement | Kit says 8px, spec v2 says 10px, and the app's `--radius` is already `0.625rem` = 10px. The card radius does not move. I lifted `--r-card: 8px` literally and it is **unused and contradicts the v2 radius**. The owner may want it changed to 10px so a phase 4 component using it does not regress. |
| `--r-ctrl` 6px, `--r-nav` 5px, `--bw` 1px | new, nothing reads them | clean | |
| `--sidebar-w` 216px | new variable; the width itself is applied as the literal `13.5rem` | judgement | The app's `--sidebar-width` is set in two TS files as a rem literal, not read from CSS. I kept the literals rather than add a CSS to JS coupling. |
| `.num, .stat-value, …` tabular-nums rule | lifted verbatim | clean | Selectors match nothing yet except possibly `td.amount`. |

Judgement rows: **17** (navy, navy-deep, navy-ink, navy-lift, ink, ink-3, bg, line-soft, bad, six type rows, r-card, sidebar-w).

Kept as they were, because the kit has no value: `--primary-foreground` (near-white, fine on navy), `--sidebar-foreground`, `--sidebar-primary-foreground`, `--sidebar-accent-foreground`, `--sidebar-border` (white at 12%).

`--brand-*` family: accent #f97316 to gold, strong #ea580c to warn, muted #fb923c to gold-soft, surface #0a0a0a to navy-ink, elevated #171717 to navy-deep, muted-on-dark #a1a1aa to ink-3, chart-grid #e4e4e7 to line. **All seven slots were covered with kit values. I invented no hex.** The `--brand-*`, `--navy-*` and similar names are declared as `var()` references. **`useCompanyTheme.ts` still overrides `--brand-accent`, `-strong` and `-muted` at runtime** from the company's own colours. A company with a saved theme will still see its own colours (possibly orange) in the sidebar scrollbar and any `brand-accent` consumer, whatever the token says.

## Tailwind type scale

Set in `@theme inline` as `--text-*: var(--fs-*)`. Line-height ratios are left at Tailwind v4's per-step defaults. Steps 3xl upward were not touched, since the kit has nothing above 25px.

| Step | Before | After | Kit name |
|---|---|---|---|
| `text-xs` | 12px | **11px** | `--fs-caption` |
| `text-sm` | 14px | **13px** | `--fs-body` |
| `text-base` | 16px | **14px** | `--fs-section` |
| `text-lg` | 18px | **15.5px** | `--fs-title` |
| `text-xl` | 20px | **22px** | `--fs-money` |
| `text-2xl` | 24px | **25px** | `--fs-stat` |
| `text-3xl` and up | 30px and up | unchanged | none |

Why these pairings: monotonic order, and each step goes to the nearest kit size. Two choices are weak. `base` to 14px (13.5px `--fs-card` was equally close). `xl` to 22px (21px `--fs-clock` was equally close). I took money over clock because money cards are the more common use.

## What the kit does not cover

- **`.dark` block: untouched.** It still has orange `--primary`, `--ring`, `--chart-1`, `--sidebar-primary` and so on. Light mode is navy and dark mode is orange, so the dark theme is now inconsistent with the brand. It needs the owner's word. One consequence of leaving it: `.dark` sets `--card`, `--border` and the other roles directly, so nothing in dark mode is affected by the new `var()` indirections.
- **`--chart-2..5`:** left as zinc greys. The kit has no series colours. Charts now read navy first and then grey. `--good`, `--gold` and `--ink-2` are the obvious candidates if the owner wants them.
- **Sidebar active and foreground colours:** the kit holds no on-dark text or active-pill colours. The mockup uses `#DCE8F2`, `#9DB6CB`, `#1570B8` and others. None are in `tokens.css`, so none were lifted.
- **`--secondary` / `--muted` / `--accent` as three distinct tints:** the kit gives one, so they are now identical.
- **Heading font:** `h1..h6` are `font-serif` (Playfair) in `@layer base`. The mockup is Inter throughout. Not a token and not touched. Raise it for phase 2.
- **Font size px against rem:** the kit sizes are px, as written. Users who raise their browser font size will no longer scale on those steps. Previously they did.

## Expected breakage, for phase 2

- **Everything hard-coded** (finding 2): navbar `#1a2234`, main `#f4f7f9`, the auth shell, `orange-*` and `amber-*` classes, avatars and SidebarItem. These stay as they are.
- **`text-base` 16px to 14px:** shadcn inputs conventionally use `text-base md:text-sm` to stop iOS Safari zooming on focus. At 14px on mobile that zoom may return. I did not check `components/ui/input.tsx`. Verify it.
- **`text-lg` 18px to 15.5px:** headings that used `text-lg` shrink noticeably and may now be smaller than neighbouring `text-base`. They are barely distinguishable from `text-sm` (13px).
- **`text-xs` 11px:** now below the 12px most people treat as the floor, on badges, table sub-lines and helper text. This is the owner's "13px too small" case in miniature. `text-sm` at 13px as the table and body size is the biggest change on every dense table.
- **Line-height:** ratios were kept, so `text-sm` rows become about 18.6px tall instead of 20px. Dense tables get slightly shorter, and fixed-height rows (`h-8` and so on) will look looser.
- **`text-2xl` (25px) vs `text-3xl` (30px):** the gap between the steps is now 5px. Pages using `text-2xl` and `text-3xl` as two heading levels will look nearly the same. 70 `text-3xl`+ uses across 42 files.
- **Sidebar at 216px:** 250px was the live width, so item labels and the company or role block have 34px less. Whether long Somali or English labels now wrap or truncate was **not checked**, because I ran no browser. The collapsed width (4.5rem) is independent of the expanded width, and the arithmetic holds.
- **Content width:** every page gains 34px (live shell) of content width. A shadcn-sidebar page (if any is live) gains 40px.
- **`bg-accent` / `hover:bg-accent` consumers:** previously orange-tinted hover, now blue-grey. Select, dropdown and ghost-button hover states all change, and `secondary` buttons now look identical to `muted` backgrounds.

## Sidebar width

| | Before | After |
|---|---|---|
| `components/ui/sidebar.tsx` `SIDEBAR_WIDTH` | 16rem = 256px | **13.5rem = 216px** |
| Live shell `SidebarLayoutClient.tsx` (expanded) | 15.625rem = 250px | **13.5rem = 216px** |
| Mobile, 18rem | unchanged | unchanged |
| Icon, 3rem (shadcn) and 4.5rem (live shell) | unchanged | unchanged |

Icon arithmetic: the shadcn collapse width is `--sidebar-width-icon` (3rem) plus fixed padding, and the live shell collapses to a fixed 4.5rem. Neither depends on the expanded width, so 216px does not break them. Verified by reading the code only; not rendered. The live shell's `<main>` left padding is `calc(var(--sidebar-width) + 1.5rem)`, which follows the new width.
