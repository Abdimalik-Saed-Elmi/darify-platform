# The brand swap: the separate job

The owner, 18 November 2026, 15:25, item 2:

> **The PWA blue and the 23 images are a separate job** — list them, do them after, and do not let them hold the swap.

This is that list. Nothing on it was changed by the token swap (web worktree `b13-land-web`, branch `spike/b21-ui`). All paths are in the web repo.

## 1. The PWA blue — 15 occurrences of two literals in 7 files

`#0078f0` is the theme colour (sky blue). `#002888` is the background colour (navy). Counted by grep on 18 November 2026.

| File | Line | Literal | What it is |
|---|---|---|---|
| `app/layout.tsx` | 27 | `#0078f0` | theme colour in the root metadata |
| `app/layout.tsx` | 29 | `#002888` | second colour in the root metadata |
| `app/manifest.ts` | 3 | `#0078f0` | manifest theme colour |
| `app/manifest.ts` | 4 | `#002888` | manifest background colour |
| `app/loading.tsx` | 5, 20 | `#002888` | the loading screen |
| `app/loading.tsx` | 8, 9 | `#0078f0` | the loading screen |
| `public/manifest.json` | 9 | `#002888` | static manifest |
| `public/manifest.json` | 10 | `#0078f0` | static manifest |
| `public/icons/browserconfig.xml` | 6 | `#0078f0` | Windows tile colour |
| `scripts/generate-pwa-icons.mjs` | 13 | both | a comment only: it explains why the icon canvas is white |

A sixteenth and seventeenth mention are in `app/globals.css` (line 181), in the comment that points here. They are words, not values.

`app/manifest.ts` and `public/manifest.json` both exist and both carry the colours. Whoever does this job should find out which one the browser is served before changing either.

## 2. The 23 PNG and ICO brand images

Two are sources. Twenty-one are generated from one of them by `scripts/generate-pwa-icons.mjs`, which reads `public/sky-logo.png`. So the job is: replace the source, run the script, check the output. It is not 23 edits.

**Sources (2)**

- `public/sky-logo.png` — the SP monogram; the script's only input
- `public/logo.png` — the full logo; not read by the script

**Generated into `public/icons/` (13)**

- `icon-72x72.png`, `icon-96x96.png`, `icon-128x128.png`, `icon-144x144.png`, `icon-152x152.png`, `icon-192x192.png`, `icon-384x384.png`, `icon-512x512.png`
- `icon-192x192-maskable.png`, `icon-512x512-maskable.png`
- `apple-touch-icon.png`, `favicon-32x32.png`, `favicon-16x16.png`

**Generated into `public/` (5)**

- `apple-touch-icon.png`, `favicon-32x32.png`, `favicon-16x16.png`, `favicon.png`, `favicon.ico`

**Generated into `app/` (3)**

- `icon.png`, `apple-icon.png`, `favicon.ico`

Not counted, because they are not brand images: `public/building.jpg` and `public/nova.jpg` (photographs), and the five SVGs that came with the framework (`file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg`).

## 3. Found during the swap, not on the owner's list, and left alone

These are navy or gold literals in screens. They are not tokens, so the swap's rename did not reach them, and each needs a design decision the 15:25 ruling did not make.

- **The dashboard hero, `app/dashboard/admin/_components/DashboardHero.tsx`.** The hero is a navy illustration: a three-stop navy gradient (`#063862`, `#0A5088`, `#0E66AB`), a veil in three navy `rgba()` steps, and a skyline drawn in about a dozen blues, with one gold literal (`#EA9E18`). It is the largest thing on the dashboard and it is still navy on a green product. Only its 3px accent rule moved (to mint, flat). The skyline's comment states a rule — the silhouette must be darker than every point of the sky — so recolouring it is a piece of drawing, not a find-and-replace.
- **The building drawings, `app/dashboard/admin/_components/DashboardBuildings.tsx`.** The illustrated buildings on the building cards have blue roofs and doors (`#0E5B98` at lines 86, 112 and 165, with other blues beside it) and amber lit windows (`#EFAE3A`). `#0E5B98` is the same value the old pill ended on. These are drawings of buildings, not brand surfaces, and were left as drawn.
- **The "Start here" card, `AdminDashboardView.tsx` line 216.** Its border followed the accent to mint. Its background is still the cream `#FFFDF7` and its icon chip is still amber (`--warn-bg`, `#B4740A`). Mint on a light surface measures 1.74:1, so the border is now faint. The card wants one decision: is it an accent card or an attention card.
- **The sidebar waves, `app/sidebar/_components/SidebarWaves.tsx`.** Recoloured from two navy literals to the pill's green. The mockup the swap follows (`docs/ui/platform-console.html`) has a flat rail and no waves at all. Whether they stay is open.
- **The scrollbar thumb on the sidebar.** `--brand-accent-strong` is fed by `--warn`, a status token. With a mint accent the thumb now runs mint, amber, mint. The wiring was left as it was and is flagged in `app/globals.css`.
- **The chart series.** `--chart-1`, `--chart-2` and `--chart-4` are now three greens (1.31:1 and 1.47:1 apart). Nothing reads `--chart-2` or `--chart-3` today, so nothing is broken yet.
- **`tailwind.config.js`.** Its palette is dead (Tailwind 4, no `@config`) and still names a `gold`. Not deleted.

## 4. Not a leftover — do not swap

`components/pdf/**`, `components/pdf-html/**`, `app/api/notifications/**` and every e-mail and PDF template keep their own palette deliberately. Those are the documents the client sends to their own customers. The owner: "Our brand must not reach them." The same note is at the top of the token block in `app/globals.css` and at the top of `components/pdf-html/types.ts`.
