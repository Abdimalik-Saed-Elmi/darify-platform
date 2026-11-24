# The top bar and dark mode, built — and why the switch is hidden

Built 14 November 2026, 23:10 to 23:40, from the owner's note of 23:10 and
`docs/ui/TOPBAR-AND-DARK.md`. The demo is running on it. Screenshot:
`docs/demo/dayax/run6-new-ui/01-dashboard-new-interface.png`.

## The top bar: four elements, as ruled

| # | Element | State |
|---|---|---|
| 1 | Company chip — mark, company name, chevron | **Live.** The name comes from `useCompanyBranding()`, the hook the sidebar logo already uses. No endpoint was added. A platform administrator with no company sees "Global Platform". |
| 2 | Light / dark, two segments | **Built, hidden.** See below. |
| 3 | Bell with a count badge | **Built, hidden** behind `NOTIFICATIONS_BELL_ENABLED` in `NavbarBell.tsx`, as ruled, until ruling B's alarm screens land on day 3. One line flips it. |
| 4 | Profile — avatar, name, role, chevron | **Live, and only here.** It now shows at every width, because the sidebar footer no longer carries sign out; Sign Out keeps its confirm dialog. |

The presence stack was not built, and the reasoning is recorded so nobody revisits it: it needs a
websocket, a session register and a heartbeat; two accountants are not "in" a rent ledger the way
two designers are in a canvas; and it would promise a capability the system does not have.

**The sidebar footer is now "Help & shortcuts"**, a static label rather than a button, because no
help route exists and a button that opens nothing is the fault the bell ruling exists to prevent.
`SidebarUserAvatar.tsx` and `ClientUserAvatar.tsx` are no longer rendered — but they are **not
deleted**: the diff guard refuses deletion of a screen file even for an allowlisted path ("on the
allowlist for modification, not deletion"), and the owner ruled where the profile lives, not that
files may be removed. They sit unused, identical to the landed branch, and removing them is his
call.

## The skyline fix

The four values applied exactly as supplied — back row `#0B5894` → `#05294A`, front row `#1270B4`
→ `#063A63`, sky-gradient end `#0E66AB` → `#1A79BE`, windows `#8FC6EE` at .62 → `#9ED0F2` at .8 —
with the rule in a comment beside them: **the silhouette must be darker than every point of the
sky behind it; the windows are the detail, never the subject.** On screen the buildings now read
as buildings. Fault 1 is closed.

## Dark mode: the tokens are right, and the switch is hidden

`tokens-dark.css` is lifted whole, with the owner's comments and their measured ratios, under his
own selectors, and mapped onto the app's shadcn names exactly as phase 1 mapped light. The old
orange `.dark` block is gone. The theme is applied by class `dark` on the body and
`data-theme="dark"` on the document, stored under `sukaan-theme`, **light when nothing is stored**,
and set before first paint by a tiny inline script so a dark user never sees a white flash. The
native colour scheme moves with the switch too: the `prefers-color-scheme` pair and the
`dark light` declaration that handed scrollbars and date pickers to the OS are gone, because rule
1 says the two segments are the only switch.

**Two contrast rows the builder estimated, now measured here:** white on the dark `--navy` is
**2.91:1** and fails, which is why `--primary-foreground` became `--navy-ink` at **6.35:1**. The
three dark inks measure **13.93:1, 8.81:1 and 5.96:1** on the dark card. The dark `--ink-3` passes
where the light one fails.

**But the switch is hidden, on the owner's own bell principle.** Turned on, it darkens the page
and the token-driven cards and leaves the rest white: the control bar, three money cards and both
bottom panels stay light, and their dark text sits on them. The cause is measured, not guessed:

> **7341 hard-coded light colours — `bg-white`, `bg-gray-*`, `bg-slate-*`, `text-slate-*`,
> `text-gray-*` — across 514 files under `app/dashboard`.**

By the owner's rule 2 — "if a screen needs changing to survive dark mode, that screen has a bug in
light mode too; report it, do not patch it in dark" — every one of those is a light-mode bug, and
there are 7341 of them. So nothing was patched in dark. The switch is behind
`THEME_SWITCH_ENABLED` in `NavbarThemeSwitch.tsx`, exactly as the bell is, and one line turns it on
when the screens follow the tokens.

**Cost of that migration: not measured.** It is mechanical but not blind — each `text-slate-600`
has to become the right token, not the nearest one — and it touches more files than tonight's
whole run.

## What is not done

- The profile dropdown panel is still hard `bg-white`, so it would glare in dark. It is one of the
  7341.
- `--chart-2` to `--chart-5` keep their greys in both themes: the kit has no series colours.
- The light `--ink-3` is unchanged at 3.38:1. The owner wrote that it "is being darkened to match"
  but the new value was not supplied, and inventing a darker navy-grey is the one thing the kit's
  rules forbid.
