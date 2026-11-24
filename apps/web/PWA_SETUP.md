# SkyProperty PWA

Progressive Web App setup for the Next.js App Router frontend.

## What’s included

| Piece | Location |
| --- | --- |
| Web app manifest (App Router) | `app/manifest.ts` → `/manifest.webmanifest` |
| Fallback static manifest | `public/manifest.json` |
| Icons (any + maskable) | `public/icons/` |
| Favicon / Apple touch | `public/favicon*.png`, `public/apple-touch-icon.png`, `app/icon.png`, `app/apple-icon.png` |
| Service worker | `public/sw.js` (production only) |
| SW registration | `components/pwa-registration.tsx` |
| Brand metadata | `app/layout.tsx` |

## Brand

- **Name:** SkyProperty  
- **Tagline:** Smart Property & Payment Platform  
- **Theme:** `#0078f0` (sky blue) · accent `#00a86b` (teal) · splash/bg `#002888` (navy)  
- **Wordmark:** `public/logo.png` (headers, auth, expanded sidebar)  
- **Icon source:** `public/sky-logo.png` (SP monogram → favicons / PWA / app icons)

## Icons

Generated from `public/sky-logo.png` onto a white canvas (so navy + sky blue stay readable) with padding for light/dark OS shells:

- Standard: `icon-72` … `icon-512`
- Maskable (20% safe zone): `icon-192x192-maskable.png`, `icon-512x512-maskable.png`
- Apple: `apple-touch-icon.png` (180×180)
- Favicons: 16 / 32 / `favicon.ico`

Regenerate after replacing the logo:

```bash
npm run generate:pwa-icons
```

## Install / offline

- **Installable** via Chrome/Edge address-bar install, or mobile “Add to Home Screen”.
- **Service worker** registers only in `production` so `npm run dev` (Turbopack) is unaffected.
- SW uses network-first for navigations and cache-first for icons; `/api` and `/_next` are not intercepted.

## Verify

1. `npm run build && npm start`
2. Chrome DevTools → Application → Manifest / Service Workers
3. Lighthouse → Progressive Web App
