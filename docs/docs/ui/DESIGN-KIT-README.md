# Sukaan dashboard design kit — v2

14 November 2026. Supersedes v1.

| File | What it is |
|---|---|
| `DESIGN-SPEC.md` | **Read first.** What v2 changes and why, every component, the build order, the risks. |
| `dashboard.html` | The mockup. Self-contained — no CDN, no fonts to fetch, opens offline. |
| `dashboard.png` | The same thing rendered, 1440 wide. |
| `tokens.css` | The tokens ready to lift. Do not re-pick the values by eye. |
| `mark.png` | The Sukaan mark. |

## The headline

v1 took the colour out and got the density right. v2 puts the warmth back — a hero band
with a drawn skyline, icon chips, an occupancy ring, illustrated building cards — without
giving back the faults v1 fixed.

**The one thing v2 had to fix:** the richer draft showed a "NO PHOTO YET" chip sitting on
top of a photograph. The chip said there was no photo while a photo was plainly there.
Both states are now in the mockup, side by side, and they are genuinely different.

## Three things on the mockup are not real

1. **"Jazeera Block 4" and "Lido House"** are invented names with invented figures. Only
   Dayax Apartments is real.
2. **The sparklines need a real twelve-month series.** If no existing endpoint returns one,
   delete the sparkline and keep the number. No endpoint is invented to feed a chart.
3. **The photo counts** are illustrative.

## Why there are no photographs in the kit

The building panels are original SVG illustrations, not stock photos. Not because a photo
would be better and we lacked one — because photographs do not load where no file store is
configured, and a building can simply have none. **The illustration is the product's answer
to "there is no photograph", not a placeholder waiting for one.**

## The order, which is not optional

1. Tokens only → re-capture the baseline → sweep every page at the new scale and **report
   what broke before fixing it**.
2. The dashboard composition.
3. The sidebar.

## The rules this kit rests on

- The existing structure is the law. Presentation changes; behaviour, data and endpoints
  do not.
- Colour carries meaning or it is not used.
- A number is shown with what it is compared against.
- An empty state is designed, and it never contradicts what is on the screen.
