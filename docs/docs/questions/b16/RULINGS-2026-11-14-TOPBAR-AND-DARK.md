# The owner's note of Saturday 14 November 2026, 23:10 — the top bar and dark mode

Read from `docs/owner/FROM-OWNER.md` at 23:09. Word for word, the whole file below the heading.

**A gap to record at the top, because it is this session's fault line and not the owner's:**
this note refers throughout to a note of **22:45** that never reached this session.
`FROM-OWNER.md` was read at 21:35 and still held the 18:00 interface mandate, byte for byte;
the next read, at 23:09, returned the 23:10 note below. Whatever stood in the file at 22:45
was overwritten before it was read. What is known of it is only what this note repeats: a
two-dashboards sorting list to be produced before anything is deleted, six faults listed in the
order they hurt (of which fault 1 is the hero skyline reading as confetti, diagnosed in section 3
below), and an "unchanged list" — `--ink-3` to 4.5:1, gold never on text, the unnamed colours
named, the stable illustration variant, the pinned Actions cell, the three identical tints, and
16px inputs on touch. The owner is waiting on the sorting list, and this session cannot produce
it faithfully from a one-line summary. It has been asked for.

---

# From the owner

Saturday 14 November 2026, 23:10. Two things in this note: the dashboard sorting
I asked for at 22:45 still stands unchanged, and **a new region of the screen is
now specified** — the top bar. Both are in this one note so nothing is relayed
twice.

Everything from the 22:45 note stands: the two-dashboards sorting list before
anything is deleted, the six faults in the order they hurt, and the unchanged
list (`--ink-3` to 4.5:1, gold never on text, the unnamed colours named, the
stable illustration variant, the pinned Actions cell, the three identical tints,
the 16px inputs on touch).

---

## 1. The top bar — four elements, ruled

The full ruling is in `docs/ui/TOPBAR-AND-DARK.md`, supplied with this note.
The short form:

| # | Element | Ships |
|---|---|---|
| 1 | **Company chip** — mark, company name, chevron | Now |
| 2 | **Light / dark** — two segments, sun and moon | Now. Dark values supplied |
| 3 | **Bell** with a count badge | **Built now, shown when ruling B's alarm screens land** |
| 4 | **Profile** — avatar, name, role, chevron | Now, and **only here** |

Three things to read carefully:

**The presence stack is not being copied.** The reference I sent shows
overlapping avatars with a `+4`. I am not taking it. It needs websockets, a
session register and a heartbeat — new machinery in a run whose rule is
presentation only. The metaphor is also wrong: two accountants are not "in" a
rent ledger the way two designers are in a canvas. And it would promise a
capability the system does not have.

**The company chip takes its place, and it is safety, not decoration.** Once a
user has scrolled past the hero, nothing on any screen says whose data they are
looking at. A platform administrator moves between companies. The chip answers
the question the avatars only looked like they were answering.

**The profile is in two places today** — top right and the sidebar footer. That
is the same two-places fault I flagged in the dashboard an hour ago. Keep the top
right. The sidebar footer becomes **Help & shortcuts**.

**The bell waits for its screens.** A bell that opens nothing is a dead button,
and a dead button in the top right of every page is worse than no bell. Build it,
hide it until B lands on day 3.

---

## 2. Dark mode — decision O is answered

`docs/ui/tokens-dark.css`, supplied with this note. **The rule was never "no dark
mode", it was "invent no dark values".** The values now exist, so dark may ship.

None of them was chosen by eye. Each is paired with the light value it replaces
and measured on its own surface: the three inks read at 15.1:1, 8.4:1 and 5.2:1
on the dark card, which is why the dark `--ink-3` passes where the light one fails
at 3.38:1 — and the light one is being darkened to match.

Three rules on it:

1. **The switch is the two segments in the top bar and nowhere else.** No setting
   page, no system-preference detection in this phase. Light is the default and
   the stored default; a user who never touches it never sees dark.
2. **Only tokens change.** No component gets a dark-only layout, size or wording.
   If a screen needs changing to survive dark mode, that screen has a bug in
   light mode too — report it, do not patch it in dark.
3. **The hero keeps its own gradient in both themes.** It is a picture of a city,
   not a surface.

Four surfaces had to be named that the light kit never needed, because in light
they are simply "white": the top bar, the segmented trough, the button face and
the sparkline's empty bars. They are in the file.

---

## 3. One fix that came out of building this

Fault 1 in my last note — the hero skyline reading as confetti — is now diagnosed
precisely, not just described. **The silhouettes were lighter than the sky at the
gradient's right end**, so the buildings vanished and only the lit windows showed.
The cure is in the mockup and it is four values:

```
silhouettes, back row   #0B5894  ->  #05294A
silhouettes, front row  #1270B4  ->  #063A63
sky gradient, right end #0E66AB  ->  #1A79BE   (lightened, so the sky lifts too)
windows                 #8FC6EE @ .62  ->  #9ED0F2 @ .8
```

The rule behind it, for any future illustration: **the silhouette must be darker
than every point of the sky behind it.** The windows are the detail, never the
subject.

---

## 4. What is supplied with this note

| File | Goes to | What it is |
|---|---|---|
| `TOPBAR-AND-DARK.md` | `docs/ui/` | The ruling above, in spec form |
| `tokens-dark.css` | `docs/ui/` | The dark values. Decision O answered |
| `dashboard-mockup.html` | `docs/ui/` | Updated: the four-element top bar, the dark theme, the skyline fix |
| `dashboard-light.png`, `dashboard-dark.png` | `docs/ui/` | Both themes, rendered from that file |

Report into `TO-OWNER.md` as usual. The sorting list from the 22:45 note is still
the thing I am waiting on before anything is removed.

---

## How each is being carried out

| Ruling | Work |
|---|---|
| The top bar's four elements | Company chip, the light/dark segments, the bell **built and hidden until ruling B lands**, and the profile kept in the top right only. The sidebar footer becomes Help & shortcuts. Built from the updated `dashboard-mockup.html`, not approximated. |
| The presence stack | Not built, and the reasoning recorded so nobody revisits it: it needs a websocket, a session register and a heartbeat; the metaphor is wrong; and it would promise a capability the system does not have. |
| Dark mode | `tokens-dark.css` lifted whole, then mapped onto the app's own `.dark` block the way phase 1 mapped the light kit — otherwise half of dark mode stays the old orange. The switch is the top bar's two segments only, light is the default and the stored default, and no component gets a dark-only anything. |
| The hero in dark | Keeps its own gradient, untouched. |
| The skyline fix | The four values applied exactly as given, and the rule written beside them: the silhouette must be darker than every point of the sky behind it. |
| The light `--ink-3` | The owner says it "is being darkened to match". The new value has not been supplied, so the light token is **left as it is** and this is asked, rather than a darker navy-grey being invented — which is the one thing the kit's rules forbid. |
| The 22:45 note | Never reached this session (see the top of this file). Asked for. Nothing it ruled has been guessed at. |
