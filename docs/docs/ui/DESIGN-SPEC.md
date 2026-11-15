# Sukaan dashboard — design specification, v2

14 November 2026. Supersedes v1. Open `dashboard.html` beside the running app.

v1 fixed the density and took the colour out. v2 puts warmth back in — a hero band, icons,
an occupancy ring, illustrated building cards — without giving back the faults v1 fixed.

---

## The one thing v2 exists to fix

The richer draft put a **"NO PHOTO YET" chip on top of a photograph**. The chip said there
was no photo while a photo was plainly there. A screen that contradicts itself in one
glance teaches the user not to read it.

So the two states are now genuinely two states, and both are in the mockup side by side:

| State | Header of the card | Chip |
|---|---|---|
| The building has photographs | the photograph | `1 photo` / `3 photos`, camera icon |
| The building has none | the illustrated empty state | `No photo yet`, struck-through camera icon |

**Never both.** The chip reports what is there; it does not decorate.

---

## Photographs, and why the mockup has none

The mockup uses **original SVG illustrations**, not photographs, for three reasons, and the
third is the one that matters:

1. There is no stock photograph in this project we have the rights to ship.
2. A generic stock building means every client sees a building that is not theirs.
3. **Photographs do not load where no file store is configured**, and a building can simply
   have none. The empty state is not an edge case here; it is the common case until
   somebody uploads something.

So the illustration is not a stand-in waiting to be replaced. **It is the product's answer
to "there is no photograph".** When a real photograph exists, it fills the same 124px panel
and the chip changes to the count. Everything else is unchanged.

The illustrations are flat, brand-coloured, and vary by card. The gold windows are the
brand accent and are what stop them reading as grey clip-art.

---

## The hero band

A navy gradient with an **original SVG skyline** on the right, veiled left-to-right so the
text sits on flat colour and the skyline fades in behind the clock. A 3px gold rule down
the left edge.

Three rules:

- **The skyline is drawn, not photographed.** It never 404s, it weighs nothing, and it is
  the same on every client's screen without pretending to be their building.
- The veil is a gradient, not an opacity on the image — text contrast stays fixed no matter
  how the skyline is cropped at other widths.
- **If the company has a building photograph and wants it here, it replaces the skyline**
  under the same veil. That is a later decision, not this one.

### The clock — kept, by the owner's instruction

It stays because the company likes it. It is now 24px on the hero rather than the largest
thing on a white page.

- hours and minutes at 24px, weight 650, white
- **seconds in their own span** at 14px, weight 500, `#9FC2DE` — the eye rests on the hour
  and the ticking stops pulling at it
- date below at 11px `#A9C8E2`
- `font-variant-numeric: tabular-nums`, without which a live clock changes width every
  second

---

## Stat cards

White. A 32px rounded icon chip on the left, label, figure at 26px, and one line of
context. The context line is never omitted — it is what makes the number mean something.

```
TOTAL UNITS   16   across 3 buildings
OCCUPIED       4   25% occupancy          + a 46px ring showing 25%
VACANT         0   none available for rent
TENANTS        4   all leases active
```

**Colour lives in the icon chip only** — navy, green, grey, amber. The card itself stays
white, so four cards in a row read as one family rather than four competing blocks.

**Vacant is grey, not amber.** No vacancies is good news; it does not get a warning colour.

The ring on Occupied is `stroke-dasharray` on a circle, green, rounded cap, with the
percentage in the middle. It appears **only on Occupied**, because it is the only figure
that is a proportion. A ring on a count would be decoration.

---

## Money cards

A 28px icon chip beside the label, the figure at 23px, a footer carrying the comparison,
and a twelve-bar sparkline with the current period in navy.

The footer is the point: `↑ 100%` on a green pill, then the words it is compared against.
`$1,600.00` on its own is not yet information.

**If no existing endpoint returns a twelve-month series, delete the sparkline.** The card
still works. No endpoint is invented to feed a chart.

---

## Building cards

**They sit directly under the money row, above the charts.** That order is deliberate: the
buildings are what the business is, so they are what the eye should land on; the charts are
what you scroll down for.

A 152px illustration or photograph, then the name, the address with a pin, and three
figures across a divider: Units, Occupied, This period. A navy circular arrow sits **on the
boundary** between the panel and the body, half over each — the card is its positioning
context, not the panel, or it is clipped.

**The status badge sits on the image, top right**, not beside the name. That keeps the
title line clean and gives the picture something to carry.

### Making them catch the eye

Three things do the work, and all three are cheap:

1. **Each illustration is a different building.** A five-floor block with balconies, a
   single-storey villa with a terracotta roof and a palm, and the empty state. Three
   identical pictures would read as wallpaper and the eye would skip them.
2. **Warmth and depth.** A sky that graduates to warm sand at the horizon, a sun, a ground
   shadow under each building, layered greens. The first draft was pale blue throughout
   and receded into the page.
3. **A few gold windows.** They are the brand accent and they are what stop the
   illustrations reading as grey clip-art.

### The crop line, which will bite whoever edits these

The panel is wider than the artwork's aspect, so `preserveAspectRatio="xMidYMax slice"`
scales to fill and **crops about 24px off the TOP**. Anchoring to `YMax` keeps the ground
line, which matters more than the sky.

So **nothing meaningful may sit above y≈36 in the viewBox.** The first draft lost a
building's cornice and put the sun behind the status badge. If an illustration is edited,
re-render and look before believing it.


---

## The two charts

They sit **below** the buildings, so the first screen stays as it is, the buildings are what
the eye lands on, and the charts are what you scroll to.

### Left: rent collected against what was billed

Twelve months. Each month is **one bar in front of another**: the light bar is what was
billed, the navy bar in front is what was collected. Where the light bar shows above the
navy one, that gap is the shortfall. Where no light shows, the month was collected in full.

This is the question a property manager asks every month, and the form answers it without
a second axis, a second colour or a legend anyone has to study.

**One colour for collected.** An earlier draft used two shades of navy to mark the full
months; it only made the chart look random. The absence of a light cap already says it.

**Before building, confirm the endpoint.** This needs billed and collected per month from
the rent collection report. **If the report returns collected only, draw collected only
and drop the word "billed" from the title and the legend.** No endpoint is invented to feed
a chart.

### Right: where the units stand

A donut over all the company's units, with three slices:

| Slice | Colour | Why |
|---|---|---|
| Occupied | green | earning |
| Vacant, available to let | gold | the opportunity, and the only one anyone acts on |
| Not in property management | grey | owned but not ours to let |

**This chart exists to explain a number that currently looks broken.** The dashboard says
16 units, 4 occupied, 0 vacant — and 16 − 4 is not 0. Twelve units are owned but not
managed, so they are neither let nor available. Before the Property Management scope
ruling they were counted as vacant, which is why the figures used to add up and no longer
do. A footnote under the donut says exactly that, in one sentence.

The counts come from what the dashboard already holds. Nothing new is fetched.

### A question the donut raises, which I want answered rather than guessed

**"25% occupied" is now ambiguous.** Four of sixteen units is 25%. Four of the four units
the company actually manages is 100%. The first measures the portfolio; the second measures
the business.

The mockup shows 25% in the centre, matching the stat card, so nothing changes silently.
**Which one the business means is the owner's call**, and whichever it is, the stat card
and the donut must say the same thing.

---

## Sidebar

218px, a soft vertical navy gradient with two wave shapes at the bottom at low opacity.
Active group is a blue gradient pill; the open child is a faint white wash. Section labels
at 9px uppercase.

The grouping is unchanged — that work is already landed.

---

## Tokens

`tokens.css`, unchanged from v1 except the additions below. Both brand colours are sampled
from the Sukaan logo, not chosen.

```
--navy-lift  #0A5A96   hero gradient top
--gold-soft  #F6C669   illustration accents
radius        10px     cards (was 8px — the icons and photos need the extra softness)
```

Everything else — the colour roles, the type scale, the spacing — stands.

---

## What must not be copied from the mockup

1. **"Jazeera Block 4" and "Lido House" are invented**, with invented figures. Only Dayax
   Apartments is real. The cards come from the existing buildings read.
2. **The sparkline series is illustrative.**
3. **The twelve months of bars are illustrative.**
4. **The photo counts (`1 photo`, `3 photos`) are illustrative** — they come from however
   the gallery already counts.

---

## Build order, unchanged and not optional

1. **Tokens only.** Re-capture the comparison baseline. Sweep every page at the new scale
   and **report what density broke before fixing it** — tables with fixed columns,
   truncation, buttons that no longer fit.
2. **The dashboard composition.**
3. **The sidebar.**

All three at once and nobody will know which one broke what.

### Risks

- A token change touches every page; the comparison will show every page differing. Plan
  for a second baseline re-capture.
- The building cards need an existing read returning buildings with unit counts and
  occupancy. **If one does not exist, say so and stop.**
- The SVG illustrations are markup, not images. They are part of the component, so they
  belong in the component file, not in a sprite or an `<img>`.

---

## Open for the owner

- Whether the hero skyline should later be replaced by the company's own building photo.
- Which three figures belong on a building card. The mockup uses Units, Occupied, This
  period.
- Whether the sidebar is dense enough.
