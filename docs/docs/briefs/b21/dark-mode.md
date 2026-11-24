# Dark mode

Worktree `C:\dev\sukaan-wt\b13-land-web`, branch `spike/b21-ui`. Files: `app/globals.css`, `app/layout.tsx`, new `lib/theme.ts`. `npx tsc --noEmit`: exit 0. Nothing rendered, built or served.

## What was built

- The old orange `.dark` block is gone. In its place: the owner's block under `body.dark, :root[data-theme="dark"]`, comments kept, plus the app's shadcn names re-pointed at the kit inside the same rule. The re-pointing has to be inside the dark rule: `--background: var(--bg)` in `:root` resolves at `:root`, so overriding `--bg` on `body` alone would move nothing.
- The owner's class-level rules (`.top`, `.seg`, `.chip.*`, `.donut` and the rest) are lifted verbatim. I grepped `className` in `app/` and `components/`: none of those names is used, so they match nothing today. They are harmless and are his.
- The old `.dark *` scrollbar rules now key off `body.dark`.
- No `prefers-color-scheme` rule was added. Nothing reaches the hero: no dark rule names it and it uses no shadcn variable I touched (not verified by render).

## Mapping, light against dark

Kit names change value; app names are `var()` references in both themes.

| App name | Light | Dark | Same call as light? |
|---|---|---|---|
| `--navy`, `--primary`, `--ring`, `--chart-1` | `#00467A` | `#4A9EDC` | yes |
| `--navy-deep`, `--sidebar`, `--brand-surface-elevated` | `#06304F` | `#0A1D2C` | yes |
| `--navy-ink`, `--brand-surface` | `#0B2740` | `#07151F` | yes |
| `--navy-lift`, `--sidebar-primary`, `--sidebar-ring` | `#0A5A96` | `#2E7CB8` | yes |
| `--gold`, `--brand-accent` | `#EA9E18` | `#F0B544` | yes |
| `--gold-soft`, `--brand-accent-muted` | `#F6C669` | `#F7D08A` | yes |
| `--ink`, `--foreground`, `--card-foreground`, `--popover-foreground`, `--secondary-foreground`, `--accent-foreground` | `#1B2733` | `#E9EFF5` | yes |
| `--ink-2` | `#44586B` | `#AFC2D1` | yes |
| `--ink-3`, `--muted-foreground`, `--brand-muted-on-dark` | `#7B8EA0` | `#8AA0B2` | yes |
| `--bg`, `--background` | `#F6F8FA` | `#0C1721` | yes |
| `--card`, `--popover` | `#FFFFFF` | `#142230` | yes |
| `--line`, `--border`, `--input`, `--brand-chart-grid` | `#E4EAF0` | `#243747` | yes |
| `--line-soft`, `--secondary`, `--muted`, `--accent` | `#EDF1F5` | `#1C2B38` | yes (still one tint for all three) |
| `--good`, `--good-bg` | `#2C8A4B`, `#E8F3EC` | `#5CC27E`, `#15301F` | yes |
| `--warn`, `--brand-accent-strong`, `--warn-bg` | `#B4740A`, `#FDF4E3` | `#E0A94A`, `#2E2314` | yes |
| `--bad`, `--destructive` | `#C0392B` | `#E4705F` | yes |
| `--sidebar-foreground`, `-primary-foreground`, `-accent-foreground`, `-border` | near-white / white 12% | unchanged | yes, kept |

### Rows where dark diverges from light (judgement, flagged)

1. **`--primary-foreground`**: light keeps near-white on navy. White on the lifted `#4A9EDC` is about 2.9:1 (my estimate, not measured), which fails for button text. Dark uses `var(--navy-ink)` `#07151F` (about 6:1, estimated). Kit value, but not the same call. Owner to confirm.
2. **`--sidebar-accent`**: light is `--navy` (a dark fill under near-white text). In dark `--navy` is a text colour; near-white on `#4A9EDC` fails. Dark uses `var(--line)` `#243747`. Kit value, different call.
3. **`--chart-2..5`**: the kit has no series colours in either theme. Light has its own greys; dark keeps the old dark block's greys (lighter steps). No value invented, but they are not kit values.

### What the dark kit does not cover that light did

- `--primary-foreground` and `--sidebar-accent` (above): no dark value, so I borrowed from other kit values.
- `--chart-2..5`: not covered in either theme.
- `--sidebar-foreground`, `--sidebar-primary-foreground`, `--sidebar-accent-foreground`, `--sidebar-border`: no kit value in either theme. Left as they were. On the dark sidebar `#0A1D2C` these are fine.
- `--bad-bg`: the dark kit has it, the light `:root` does not. The dark block defines it, light has no counterpart, so `var(--bad-bg)` in light is undefined. I did not add a light value (it would be invented). Anything that consumes it needs a light value from the owner.
- `--r-card` and the type and spacing tokens: not theme-dependent, inherited from `:root`.
- `useCompanyTheme.ts` still overrides `--brand-accent*` at runtime, as in light. A company with its own colours keeps them in dark.

## The four named surfaces

The mockup class names are not the app's. I defined four variables, in `:root` for light and in the dark rule for dark, and did not touch other agents' files.

| Owner's name | Variable | Light | Dark | Mapped to |
|---|---|---|---|---|
| `.top` | `--surface-top` | `#FFFFFF` | `var(--card)` | The top bar. **No consumer yet** (other agent building it). It needs `background: var(--surface-top)`. |
| `.seg` / `.seg2` (trough) | `--surface-trough` | `#F2F5F8` (mockup) | `#0E1B26` | The sun/moon segmented control's trough. **No consumer yet.** The lit segment in dark is the owner's `#1C2E3E` with gold text and no shadow; I did not make a variable for it, because it is a state, not a surface. The other agent should read it from the owner's `.seg2 span.on` rule. |
| `.btn` | `--surface-btn` | `#FFFFFF` | `var(--card)` | The button face of the mockup's secondary buttons. In the app that is shadcn `outline` (`bg-background` or similar), which already follows `--background`/`--card`, so it needs no change. The variable is for any bespoke "white button". |
| `.spark i` | `--spark-empty` | `#DFE9F2` | `#223445` | The empty bars of the sparkline. The app's is `Sparkline` in `app/dashboard/admin/_components/DashboardMoneyCard.tsx`, which hard-codes `bg-[#DFE9F2]`. **It will stay pale in dark until it reads `bg-[var(--spark-empty)]`.** One-token change, in a file I did not touch. |

Light values equal what is hard-coded today, so introducing the variables changes nothing in light.

## The switch's API

File `lib/theme.ts`:

```ts
import { setTheme, getTheme, type Theme } from "@/lib/theme";
setTheme("dark");   // Theme = "light" | "dark"; returns void
setTheme("light");
getTheme();         // "light" | "dark", read from document.body; "light" on the server
```

`setTheme` toggles class `dark` on `document.body`, sets or removes `data-theme="dark"` on `document.documentElement`, and stores the choice in `localStorage` under `sukaan-theme`. It is a plain function, not a hook, and does not re-render anything, so the two segments need their own state for which one is lit. Initialise it from `getTheme()` in an effect after mount (not during render, or hydration will differ for a dark user).

Pre-paint: `app/layout.tsx` renders `<script dangerouslySetInnerHTML={{__html: THEME_INIT_SCRIPT}} />` as the first child of `<body>`. It reads `sukaan-theme`, and if it is `"dark"` sets both attributes synchronously. Nothing stored means light. `<body>` got `suppressHydrationWarning` because the script adds a class React did not render.

## Things I believe are bugs in light that dark will expose (report only)

1. **`viewport.colorScheme: "dark light"` and the two `prefers-color-scheme` theme-color entries in `app/layout.tsx`.** These make the browser's native widgets (scrollbars, date pickers, autofill, form-control defaults) follow the OS, so a user on a dark OS gets dark native widgets on a light page, and a light-theme user on a light OS gets light ones on a dark page. That contradicts owner rule 1 ("light on every machine"). The fix is `colorScheme: "light"` and a single `themeColor`, with the switch setting `color-scheme` on `<html>`. I did not change it, since it is a decision about the PWA chrome, not a token.
2. **Hard-coded hex and `bg-white` / `text-slate-*` / `bg-[#…]` across `app/`** (phase 1 finding 2: the navbar `#1a2234`, main `#f4f7f9`, the auth shell, `orange-*` and `amber-*`). None of it reads a token, so it will stay light in dark. Where it is the page `<main>` (`bg-[#f4f7f9]`), dark will show a pale slab with light ink on it. These are light-mode token bypasses and belong in the same sweep.
3. **`DashboardMoneyCard` sparkline** `bg-[#DFE9F2]` (above).
4. **react-hot-toast** in `app/layout.tsx` uses hard-coded `#363636`, `#10B981`, `#EF4444`, `#3B82F6`. These read acceptably on both pages, so not a dark bug.

## Three places most likely to look wrong in dark, unchecked

1. **The live shell's `<main>` and navbar** (`bg-[#f4f7f9]`, `bg-[#1a2234]`): a pale content area under a dark sidebar, with `text-foreground` now near-white on it, may be unreadable until those are tokenised or the other agent's shell rewrite lands.
2. **Any `bg-white`, `text-gray-*`, `text-slate-*`, `border-gray-*`, `bg-gray-50` table, dialog or form** in `app/dashboard/**`: these are inside cards that now go `#142230`, so you would get white slabs and grey text of the wrong weight. Tables and status pills with `bg-green-100` style tints will glare.
3. **Primary buttons and the sidebar active/hover items**: the dark `--primary` is a lighter blue with dark text (judgement row 1), and the sidebar hover is `--line` (row 2). Both are measured only by my estimate, not by eye. Check these first.
