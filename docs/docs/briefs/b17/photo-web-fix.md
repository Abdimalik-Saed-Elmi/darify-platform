# Building photographs as broken images: web side

Result of the diagnosis (builder SMALL, branch spike/b17-small): there is NO required web change. The fault was on the API side and is fixed there (commit b454c6b).

Why the web is not at fault:
- Every place that shows a building photograph uses a plain `<img src={...}>` (not `next/image`), so `remotePatterns` in `next.config.ts` do not apply: BuildingDetailView.tsx (cover, about line 71), buildings Column.tsx (about line 76), AssociationBuildingBlock.tsx (lines 164 and 326; the association page reads the same building `imageUrl` and gallery documents), building_manager Column.tsx.
- No base-URL variable is in play: the web uses `building.imageUrl` and each document's `url` exactly as the API returns them.
- The web sets no Content-Security-Policy that would block a `data:` image (searched next.config.ts and proxy.ts).

What the API was returning: with no DigitalOcean Spaces keys (the demo), `uploadFile` stored nothing and returned `fallback://<id>-<file name>`, saved as `Building.imageUrl` and as the Document `url`. A browser cannot load a `fallback://` address. The API now keeps a small web image (png, jpeg, webp, gif, up to 2 MB) as a `data:` URL in that case.

The web builder only needs to know:
1. Photographs uploaded BEFORE this fix are stored as `fallback://...` and stay broken: upload them again.
2. In the demo, `imageUrl` may now be a long `data:image/...;base64,...` string. `<img>` handles it. Do not pass it to `next/image` or to `/api/proxy-image` (the proxy only allows digitaloceanspaces hosts).
3. Optional hardening (not needed for this fix): an `onError` on those `<img>` tags that falls back to the initials badge, so a bad URL never shows a broken-image icon.
