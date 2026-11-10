# The v3 Features Guide: anatomy (the specification for v4)

Source: `Sukaan-Features-Guide-v3.pdf` (27 pages; reference copy in `docs/spec/`, untracked). Measured with PyMuPDF.

## Page
- US Letter, 612 x 792 pt. Text column 72 to 540 pt (one-inch side margins). Fonts: Calibri (Carlito where Calibri is missing).
- Colours: navy headings `#052d4e`; blue subheadings, rules, tagline `#116dbb`; body `#1b2733`; grey (captions, header, footer, cover lines) `#5b6b78`; hairlines `#d7e0e7`; green `#4a9142` on `#eff7ee`; blue callout `#116dbb` on `#eaf2fa`; table zebra `#f1f5f8`.
- Header on every page except the cover: the logo mark (10 x 17 pt) then "SUKAAN · FEATURES GUIDE", 8.1 pt, letter-spaced, grey, right edge at 540 pt, y 38 to 55.
- Footer on every page except the cover: a hairline at y 738, "Page N of M" 8.1 pt grey centred at y 746.

## Cover (page 1, no header or footer)
Logo (the Sukaan wordmark, 315 x 107 pt) centred at y 177. "Property Management Platform" 17.1 pt blue, y 290. A 2 pt blue rule 72 to 540 at y 343. "Features Guide" 22 pt bold. One-line subtitle 12 pt grey. At y 494 the audience line, then the year, 11.1 pt grey.

## Contents (page 2)
Heading "Contents" with the blue rule beneath. "What Sukaan Does" then the numbered features then "Additional Modules", each with a dotted leader to its page number. One line per entry, about 9 pt.

## What Sukaan Does (page 3)
Heading, two-sentence intro, subheading "The monthly cycle, handled for you" with bullets, subheading "Who uses it" with a navy-headed two-column table (Who, What they see), a blue callout "Every company is separate".

## Feature page (pages 4 to 26), in this exact order
1. Heading, 18 pt bold navy, "N. Name — benefit", a 1 pt blue rule under it at y 93.
2. One or two sentences of introduction, 10.4 pt.
3. A full-width screenshot (468 pt wide, 1.6 ratio, so about 293 pt tall), centred italic 9 pt caption directly under it.
4. Subheading "What it does" (13.4 pt bold blue) and bullets, each a bold lead phrase, a colon, plain language.
5. One callout, flowed after the bullets: bold coloured 10.4 pt title, 9.9 pt text; a 2.9 pt coloured left bar on a pale tint. Green for "why it matters" or an outcome, blue for a fact about the product.

Callout colours in v3, by feature number: 1 green, 2 blue, 3 green, 4 green, 5 blue, 6 blue, 7 green, 8 green, 9 blue, 10 blue, 11 green, 12 green, 13 blue, 14 blue, 15 green, 16 green, 17 blue, 18 green, 19 blue, 20 green, 21 blue, 22 green, 23 blue.

## Additional Modules (page 27)
Heading, one-sentence intro, a two-column table (Module, What it gives you; navy header, zebra rows), a green callout "Ready to see it live?", the logo centred below.

## The 23 features of v3, in order
1 Dashboard · 2 Buildings · 3 Register a New Building · 4 Apartments · 5 Tenants · 6 Register a New Tenant · 7 Tenant Profile · 8 Leases · 9 Create a Lease · 10 Invoices · 11 Invoice View · 12 Invoice & Receipt Design · 13 Send Payment Reminders · 14 Payments & Receipts · 15 Messages · 16 Automation · 17 Owners · 18 Maintenance · 19 Expenses · 20 Finance · 21 Staff & Payroll · 22 Reports · 23 Integrations. Then Additional Modules.

## The logo
The web project's `public/logo.png` is the SkyProperty logo, not Sukaan's. The only Sukaan wordmark on file is the one embedded in the v3 guide, which the owner supplied; `assets/logo-cover.png` and `assets/logo-mark.png` are those two images extracted unchanged (608 x 207 and 116 x 207 px). Replace them with higher-resolution files of the same name when the owner has them.
