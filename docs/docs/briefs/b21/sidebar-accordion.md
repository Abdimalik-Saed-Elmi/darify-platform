# Sidebar accordion and the profile in both places (owner's note, 15 November 05:20)

Worktree `b13-land-web`, branch `spike/b21-ui`. `npx tsc --noEmit` is clean. Nothing was rendered.

## 1. The accordion

- One state, in `SidebarRoutes.tsx`, over every group header: the business lines' sub-groups (Register, Letting, Rent & charges, Owners; Levies, Statements) and the seven dropdown sections (Money & Books ... System). Each has a key. `SidebarDropdown` is controlled (`open`, `onOpenChange`); `defaultOpen` is no longer passed, and `BUSINESS_LINE_TITLES` is removed.
- Opening one closes the rest because there is a single `openKey`.
- The header is a `<button>` that only toggles; it never navigates.
- Chevron: `ChevronDown`, `rotate-180` when open, `transition-transform duration-200`. `aria-expanded` is on the header. The list itself has no animation.
- Collapsed rail: the click opens a flyout, `position: fixed` beside the rail (so the rail's overflow cannot clip it), clamped to the viewport, `z-50`, one at a time (same `openKey`). It closes on outside click, Escape, or navigating. The tooltip is suppressed while the flyout is open.

## How the open group comes from the route

`activeKey` = the first group for which `hasActiveSubItem(...)` is true on the current path and query. The only stored state is `choice = {route, key}`, the user's last click tagged with the route it was made on. `openKey = choice on this route ? choice.key : (collapsed ? null : activeKey)`. When the route changes, the click is stale and the active group opens by itself; navigating away closes the group. No effect, no localStorage, no preference. In the collapsed rail nothing opens by itself, so landing does not pop a flyout.

## 2. The one-screen measurement (closed sidebar, 768px high, expanded)

Assumptions: body line-height 1.5 (Tailwind preflight; `globals.css` sets none), so `text-[12.5px]` is 18.75px. Margins are counted without collapsing (conservative).

Row heights from the classes:
- Logo link: `py-4` 32 + `border-b` 1 + content 44 (company logo `h-11`) = **77** (40 with the Sukaan product mark, 73).
- Nav `py-2`: 16.
- Dashboard (`SidebarItem`): `py-[6.5px]` 13 + 15.625 (`leading-tight`) + `my-0.5` 4 = 32.6; section `pt-2` 8 = **40.6**. Divider `my-3` + 1 = **25**.
- Group header (`SidebarDropdown`): 13 + 18.75 + `my-0.5` 4 = **35.75**.
- Section title (`SectionDivider`): `pt-3` 12 + `pb-1` 4 + 13.5 text + `pb-1.5` 6 + 1 border = 36.5; plus `mb-2` 8 = **44.5** per business line.
- `space-y-0.5` adds 2 between rows in a line.
- Footer: `border-t` 1 + `p-3` 24 + 28.25 (name 14.4 + 2 + role 11.9) = **53.25**.

Company administrator, all three lines on:

| Part | px |
|---|---|
| Logo | 77 |
| Nav padding | 16 |
| Dashboard | 40.6 |
| Divider | 25 |
| Property Management: 44.5 + 4x35.75 + 3x2 | 193.5 |
| Association Management: 44.5 + 3x35.75 + 2x2 | 155.75 |
| Real Estate: 44.5 + 4 plain links x32.6 + 3x2 (these are links, not groups, so they stay visible) | 180.9 |
| Divider before the dropdowns | 25 |
| Seven dropdown headers 7x35.75 | 250.25 |
| Footer | 53.25 |
| **Total** | **1017.25** |

**1017px against 768px: it does not fit.** It overflows by about 249px and scrolls (the existing `overflow-y-auto` is the only thing preventing clipping). The grouping is the cause: Real Estate's four plain links never close, and each extra business line adds 155 to 181px.

Other cases (same arithmetic):
- Company administrator, no optional business lines: 680.6px. Fits, about 87px spare.
- With Association only: 836.4px. Does not fit.
- With Real Estate only: 861.5px. Does not fit.
- Manager (Dashboard, Property Management, five dropdowns): about 609px. Fits.
- Property owner, tenant, utility admin: smaller still, fit.

So the accordion fixes the "forty links" problem, but the full three-line administrator menu still cannot reach one screen without the structure changing (for example, Real Estate becoming one group header, which would give about 1017 - 180.9 + 44.5 + 35.75 = 916, still over). I did not change structure.

## 3. The profile

- Single source: the hook `useSignedInUser()` in `app/sidebar/_components/useSignedInUser.ts`, which returns `useSession().data.user`. `NavbarActions` (top right) and `ClientUserAvatar` (footer) both call it. The server-read session passed by `Navbar` is only the fallback while the client session loads. Both renderings also draw initials, display name and role through the same three helpers in that file (`initialsOf`, `displayNameOf`, `roleLabelOf`), which replaced the two diverging local copies.
- `SidebarUserAvatar.tsx` is rewritten as a plain block (avatar, name, role): no button, no menu, no sign-out dialog. The collapsed rail shows the avatar with a `title`. Sign out stays in the top-right menu only.
- "My account": the top-right menu has only "Sign Out" today; no My account entry or route exists in the tree, so I added none. Please confirm if it is expected.
- `MainSidebar` renders `ClientUserAvatar` in place of `SidebarHelp`. `SidebarHelp.tsx` is not deleted and is now unused.
- Top-bar dropdown panel: `bg-white border-slate-200` became `bg-[var(--card)] border-[var(--line)]`, and the name, email and avatar inside it took `--ink`, `--ink-3` and `--bg`, so it stays legible in dark mode. The other `bg-white` in that file (the sign-out dialog and the light variant) is untouched.

## Left alone and to note

- Route arrays, names, order and grouping: untouched (the diff to `SidebarRoutes.tsx` is the component function only plus removing one unused constant).
- `harness/allowlist.json` still says `ClientUserAvatar.tsx` and `SidebarUserAvatar.tsx` were DELETED; they exist and are modified. The guard may flag this, and the entry needs the orchestrator's update. I did not touch the harness.
- `app/globals.css`, `data-table-cells.tsx`, `app/dashboard/admin/**`: untouched.

## Could not check without rendering

The flyout's position and clamping, and the flyout above the navbar's stacking; the real line-height (the measurement assumes 1.5); the footer's collapsed look; the Radix tooltip switching between controlled and uncontrolled; the top-bar panel in dark mode.
