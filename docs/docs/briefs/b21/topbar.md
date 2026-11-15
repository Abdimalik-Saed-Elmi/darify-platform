# Top bar, profile in one place, skyline fix (b21)

Worktree b13-land-web, branch spike/b21-ui. Commits: top bar (see hand-back), footer 72268d7, skyline c0f9827. `npx tsc --noEmit`: clean.

## Top bar (app/sidebar/_components)
Order on the right: company chip, light/dark, bell (hidden), profile. Nothing else; empty space after the breadcrumb. No presence stack.
- NavbarCompanyChip.tsx (new): name from `useCompanyBranding()`, the same hook SidebarLogo already uses (session company, then the existing /api/v1/auth/profile read the shell already makes). Global admin with no company shows "Global Platform", as the sidebar logo does. No endpoint added. Name is hidden under the sm breakpoint (mark and chevron only); full name in the title attribute.
- NavbarThemeSwitch.tsx (new): sun/moon segments, aria-pressed, dark surfaces via `dark:` variants (globals' `@custom-variant dark`).
- theme-mode.ts (new): PLACEHOLDER. The theme module was not in the tree. The segments import only `useThemeMode(): [ThemeMode, (m) => void]` from it; it keeps the lit segment in local state and changes nothing on the page. To join: replace the hook body with the real module's current mode and setter.
- NavbarBell.tsx (new): bell and count badge, built; flag `NOTIFICATIONS_BELL_ENABLED = false` at its top. One line flips it. `count` prop defaults to 0 (no source until ruling B).
- NavbarUserAvatar.tsx (dark variant, the one the bar uses): now the mockup pill (avatar, name, role, chevron). The separate sign-out icon button is gone; Sign Out remains in the dropdown with the same confirmation dialog. Shown at all widths now (was md+ only), since the sidebar footer no longer carries sign out; name and role hide under sm.
- Navbar.tsx, NavbarLeft.tsx, and the bar wrapper in Layout.tsx: bar surface moved from --navy-deep to --card with a --line bottom border, per the mockup (white bar, card in dark). Menu button and "Home" label restyled to ink on that surface. Layout.tsx is outside the named list but is the same bar; it was a one-token change.

## Sidebar footer
Moved out: the avatar, name, role and sign-out button (SidebarUserAvatar.tsx, ClientUserAvatar.tsx, both deleted; nothing else imported them). Now: SidebarHelp.tsx (new), a "?" mark and "Help & shortcuts", collapsed shows the mark only. It is a static label, not a button, because no help or shortcuts route exists; it opens nothing.

## Skyline (DashboardHero.tsx)
silhouettes back row #0B5894 -> #05294A; front row #1270B4 -> #063A63; sky gradient end (the offset-1 stop) #0E66AB -> #1A79BE; windows #8FC6EE @ .62 -> #9ED0F2 @ .8. Rule comment added above Skyline(). Nothing else touched; the hero section's own gradient (which also ends #0E66AB) is untouched.

## Allowlist (files changed)
New: theme-mode.ts, NavbarCompanyChip.tsx, NavbarThemeSwitch.tsx, NavbarBell.tsx, SidebarHelp.tsx. Changed: Navbar.tsx, NavbarActions.tsx, NavbarLeft.tsx, NavbarUserAvatar.tsx, Layout.tsx, MainSidebar.tsx, DashboardHero.tsx. Deleted: ClientUserAvatar.tsx, SidebarUserAvatar.tsx. All under app/sidebar/_components or app/dashboard/admin/_components.

## Likely to look wrong
1. The bar changed from navy to white/card; anything assuming a dark bar (PWAReloadButton, the mobile hamburger) was checked only by reading. The profile dropdown panel is still hard white (bg-white) and will glare in dark.
2. The two segments do nothing visible until the real theme module replaces theme-mode.ts; the lit segment flips but the page does not.
3. The hero skyline: the veil gradient over it was not changed, so the left of the illustration is still veiled; the darker silhouettes should now read, but check the crop on wide screens.
