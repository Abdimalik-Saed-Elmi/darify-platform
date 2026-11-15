# The sidebar: the collapse, the measurement, and the undoing of it

Three notes in one evening, in order: your 23:05 collapse (built and measured), and your 23:40
note undoing it. Web commits `5a795e3` then `0cb4680`.

> **Where it ended, 23:45.** The three business lines are labels again — always open, no chevron.
> The hairline is `.04` and stays: at that weight it is still doing something. **No heading wraps,
> and the tracking did not have to change**: all seven sit on one line at `.14em`. The wrap you saw
> was the chevron I had added at 23:05 taking about 17px out of that line.
> The one-screen rule is withdrawn, so there is no number to report against 768 any more.

---

## 0. What the 23:05 build measured, before you undid it

Kept because it is the evidence behind your own reversal, and because the typography it measured is
still in.

---

## 1. What was built

**The three business headings collapse, and only where there is more than one.**

- **PROPERTY MANAGEMENT**, **ASSOCIATION MANAGEMENT** and **REAL ESTATE** carry a chevron.
- **One open at a time**, as a second accordion one level up — with its own state, so that opening a
  module group *inside* a line does not close the line around it.
- **The line holding the current page opens itself**, from the route, stored nowhere: the same shape
  the module groups already use, and it lapses the moment the route changes.
- **A company with one business line never sees any of it**: no chevron, no collapse, the heading is
  a label exactly as today. The level appears only where there is something to choose between.
- **OVERVIEW, FINANCE, SERVICES & SUPPLY and COMPANY stay labels**, as you ruled.
- In the **collapsed icon rail** nothing collapses: there are no headings there to click, so every
  module keeps its icon.

**Then the 14:10 typography**, on every heading: a hairline above (`rgba(255,255,255,.07)`, none
above the first), **16px above and 4px below**, 10px uppercase, tracking `.14em`, weight 600, colour
still `--ink-on-navy`. The module labels brighten to a new token **`--ink-on-navy-strong`**
(`#e9eff5`) at 13px — measured **11.75:1** on `--navy-deep`, **13.15:1** on `--navy-ink`, **8.40:1**
on `--navy`, and **6.22:1** even on `--navy-lift`, where `--ink-on-navy` may not go. The indent is
untouched; no name, order or group moved.

## 2. The measurement, at 1366×768, Hamar Homes (all three lines), every module group closed

| What is on screen | Content | Room | Over |
|---|---|---|---|
| **Before today** (seven headings, nothing collapsible) | 802px | 642px | **160px** |
| After, **no business line open** (the Dashboard, and every FINANCE / SERVICES / COMPANY page) | 642px | 642px | **0 — it fits exactly** |
| After, **Real Estate open**, every module group closed | 739px | 642px | **97px** |
| After, **Association Management open** (its Register group opens itself on that page) | 745px | 642px | 103px |
| After, **Property Management open** with its Register group open | 882px | 642px | 240px |

**The room is 642px**, measured: 768 less the logo block and the profile block, which are fixed.

## 3. Where the height goes, so the next decision is not a guess

On the Real Estate page above — 739px of content:

| | |
|---|---|
| **Seven headings** | **281px — 38% of the whole column.** OVERVIEW, FINANCE, SERVICES & SUPPLY and COMPANY are 44px each; the three business headings are 35px each |
| Twelve module rows | 376px (29–33px each) |
| The nav's own padding | 16px |

And the two changes against each other:

- the **collapse saves about 217px** (the seven module rows of the two closed lines),
- the **typography costs about 154px** (+22px on each of seven headings: the hairline, and 16px
  above where there was 0),
- **net −63px**, from 802 to 739.

Your estimate was 593 against 626. The difference is almost all the typography: it costs more per
heading than the arithmetic assumed, and there are seven headings.

## 4. What I did not do

I did not shave. Not the 16px, not the hairline, not the row height, not the heading size. You told
me twice today that you would rather take a module out of the top level than have me make your
arithmetic true, and this is me stopping at that line.

## 5. The levers, measured — all of them yours

1. **Take three modules out of the top level** (your own lever). A module row is **33px**; three is
   99px and it fits with 2px to spare in the worst ordinary state. Which three is a structure
   decision, and structure is yours.
2. **Drop the hairline and the 16px above the three business headings only** — they already have a
   chevron to separate them, so the line is doing a job the space was doing. Saves about **27px**;
   it is **not enough on its own** (70px would remain).
3. **Accept the scroll while a line is open.** The column fits whenever no business line is open,
   which is the dashboard and every money, services and company page; it scrolls while you are
   working inside a business, where the open line is what you are using. **This is the one I would
   choose** if nothing is to be removed: the overflow now lands on the screens where the extra rows
   are the ones you asked for.
4. Shaving the 14:10 spacing back. **Listed only to say I am not doing it.**

## 6. One thing to look at while you are in there

The page shows a **React hydration warning** (`#418`) on the admin dashboard — the live clock in the
hero renders one second on the server and another in the browser. It is not from this change and it
costs nothing visible, but it is the kind of thing that hides a real mismatch later. On the list,
not fixed.

---

# 7. The 23:40 note, carried out

**"Undo it."** The chevron, the second accordion and all its state are deleted. PROPERTY
MANAGEMENT, ASSOCIATION MANAGEMENT and REAL ESTATE are labels again — always open, nothing to
click — exactly as they were this morning. The **module-level accordion is untouched**: closed by
default, one open at a time, the group holding the current page opening itself. That part was never
in question and I did not touch it.

**"The one-screen rule is withdrawn."** No measurement against 768 appears in this report's new
sections, and none will. For the record only, since you may want the shape of it once: with
everything open again the column is 1007px in 642px of room, and it scrolls.

**"The hairline is too strong."** It is now `rgba(255,255,255,.04)`, six of them, none above the
first heading. **Judged on screen at 1366×768, and kept**: at 3× magnification it reads as a clear
block boundary; at ordinary size it is at the edge of what the eye registers — *felt rather than
seen*, which is what you asked for. It is doing something, so I did not remove it. The capture is
`docs/demo/dayax/run13-sidebar-2340/01-sidebar-hairline-04-1366x768.png`, and you can see it
yourself on the running demo.

**"No heading may wrap."** Measured in the browser, at the real 216px column with the real font:

| Heading | Width at `.14em` | Lines |
|---|---|---|
| ASSOCIATION MANAGEMENT | **179px** | 1 |
| PROPERTY MANAGEMENT | 158px | 1 |
| SERVICES & SUPPLY | 125px | 1 |
| REAL ESTATE | 82px | 1 |
| OVERVIEW | 65px | 1 |
| COMPANY | 61px | 1 |
| FINANCE | 55px | 1 |

The usable width inside the column is **192px** (216 less 12px of padding each side), so the longest
heading has 13px to spare. **The tracking did not have to come down at all, and I did not touch
it** — the wrap you saw was mine: the chevron I added at 23:05 sat on the same line and took about
17px out of it. Removing the collapse removed the wrap.

**"Nothing else."** Nothing else. One comment in the file was rewritten, because it still carried
the 11:10 instruction to *drop* the padding and the rule that the 14:10 typography had just put
back — a contradiction left in the code is a trap for whoever reads it next.
