# The top bar, and dark mode

Design spec addendum, 14 November 2026. Owner's ruling. This replaces nothing in
`DESIGN-SPEC.md`; it adds one region that the spec did not cover and answers
decision O.

---

## 1. The top bar has four things on the right, in this order

Left to right, ending at the right edge:

| # | Element | What it is | Why it is there |
|---|---|---|---|
| 1 | **Company chip** | A small square mark, the company name, a chevron | Nothing else on any screen but the dashboard hero says whose data you are looking at |
| 2 | **Light / dark** | Two segments, sun and moon, one lit | The only control in the bar that changes the page you are on |
| 3 | **Notifications** | A bell, with a count badge when the count is not zero | The one place the system speaks first |
| 4 | **Profile** | Avatar, name, role, a chevron | Sign out, my account |

Between the breadcrumb and the company chip: empty space. The bar is not a
toolbar and gains nothing else without a ruling.

### The company chip is the one that was not asked for

The reference design the owner sent shows a stack of overlapping avatars with a
`+4` — a presence stack, the pattern used by design and document tools to show
who else is in the file right now. **It is not being copied**, for three reasons:

1. It needs machinery the system does not have. Live presence means a websocket
   connection, a session register and a heartbeat. That is new infrastructure in
   a run whose rule is *presentation only*.
2. The metaphor is wrong. Two accountants are not "in" a rent ledger together
   the way two designers are in a canvas. Nothing is being co-edited.
3. It would promise a capability that does not exist. A user who sees four faces
   assumes four people are working alongside them and that their own edits are
   visible to those people. Neither is true.

The chip replaces it because it answers the question the avatars only looked
like they were answering: *whose screen is this?* A platform administrator moves
between companies; today, once scrolled past the hero, nothing tells them which
one they are entering data into. **That is a safety element, not decoration.**

### Conditions on the other three

- **Light / dark ships only now that dark values exist.** They are in
  `tokens-dark.css`, supplied with this note. No value in it was invented by eye;
  every one is paired with the light value it replaces and measured on its own
  surface. Light remains the default and the stored default.
- **The bell ships with the screens behind it.** Ruling B — the alarm screens —
  is scheduled for day 3. A bell that opens nothing is a dead button, and a dead
  button in the top right of every page is worse than no bell. Until B lands,
  build the bell but do not show it.
- **The profile appears in one place.** It is currently in the top right **and**
  in the sidebar footer. That is the same two-places fault already flagged in the
  dashboard. Keep the top right, because that is where every user has been
  trained to look for it; the sidebar footer becomes **Help & shortcuts**.

---

## 2. Dark mode

`tokens-dark.css` is the answer to decision O. Three rules govern it:

1. **The switch is the top bar's two segments, and nowhere else.** No setting
   page, no system-preference detection in this phase. A user who has never
   touched it sees light, on every machine.
2. **Only the tokens change.** No component gets a dark-only layout, a dark-only
   size or a dark-only piece of copy. If a screen needs changing to survive dark
   mode, that screen has a bug in light mode too.
3. **The hero keeps its own gradient.** It is a picture of a city, not a surface.
   Inverting it would put a black sky behind a building at midday.

Four surfaces had to be named that the light kit never needed, because in light
they are the word `white`: the top bar, the segmented control's trough, the
button face and the sparkline's empty bars. They are in the file.

---

## 3. What this costs

The tokens, the four elements and the two-state switch are a styling change to
one region plus one stylesheet. **Not measured.** The bell's screens are ruling
B and already have their own estimate.
