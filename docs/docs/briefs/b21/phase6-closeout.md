# Phase 6: the demo on the new interface, closed out

14 November 2026, 21:10. The demo is **up and running** at http://localhost:3215 on the whole
interface run: the tokens, the 216px sidebar, the sidebar styling, the dashboard composition and
the table fixes. Confirmed by signing in as `ahmed@dayaxholdings.test`, not by reading a log.
Screenshots: `docs/demo/dayax/run6-new-ui/`.

## What was run

Rebuilt from nothing, in foreground chunks so nothing could be reaped: reset, the three seed
extras, the walkthrough, the Dayax Holdings seed, then **all 26 story steps clicked, every one
passing**, including step 20 (the levy run), step 25 (the proof) and step 26 (what the manager
sees). The web was **not** rebuilt for the demo: the build made earlier tonight uses the identical
environment and ports, so it was reused, which saved about eighteen minutes.

**The story was clicked twice, and the first attempt is worth recording.** My first chunk was cut
mid-step-8 by the ten-minute foreground cap, so four flats were never handed to their buyers; the
levy run at step 20 then refused, correctly, because those units had no owner. A demo that fails
at step 20 is not a demo, so the whole thing was reset and re-clicked with chunk boundaries that
cannot fall inside a step. **Nothing was patched by hand to make it pass.**

## What the demo shows now

- **The dashboard**: the hero with the clock, four stat cards with the ring only on Occupied,
  three money cards (only Total collected carries a sparkline, because only it has a real series),
  the building cards above the charts, then Income collected and the units donut.
- **The donut tells the truth the design was built for**: Occupied 4, Vacant 0, **Not in property
  management 6**, with the footnote saying the grey units are owned but not managed. 10 units, 4
  occupied, 40% — and the stat card, the ring and the donut centre all read the same value.
- **The building page**: Real Estate Jan 2026 – Mar 2026 ended at $400,000 → $520,000; Association
  Management since Jun 2026 over 10 units; Property Management since Sep 2026 over 4 units.

## One thing on screen that a client would ask about

**The building card is a flat salmon rectangle under a `PHOTO` chip.** The card is telling the
truth: the demo seed stores the building's photograph as a **1×1 pixel PNG data URI**, and a single
pink pixel stretched across a 152px panel is a pink panel. The building page's gallery shows the
same two placeholder pixels as two coloured squares.

This is demo data, not the product: a real photograph fills the panel properly, and a building with
no photograph gets the drawn illustration and a `No photo yet` chip, which is what every other
building on the harness seed shows. Nobody saw it before because the old dashboard displayed no
building images at all.

**It needs the owner's word, and the two options are cheap:**

- **Seed no photograph for the demo's buildings (recommended).** The card then shows the
  illustration the design exists for, which the specification itself calls the common case. One
  line in the seed, but it needs a reset and a re-click: about 45 minutes.
- Or supply a real photograph of a building the company may use. The specification says there is no
  stock photograph in this project we have the rights to ship, so this one is the owner's to provide.

Leaving it as it is means the first card a client sees on the dashboard is a flat pink rectangle.

## Not run tonight: the comparison baseline re-capture

Declared droppable before phase 6 and dropped, as said. It cannot be run while the demo is up: the
baseline must be captured against the harness seed on the harness API, and a web build carries its
API address from the moment it is built, so capturing it would mean rebuilding the web the demo is
serving and taking the demo down. The old baseline stands; every page will differ against it, which
is the declared consequence of the token change.
