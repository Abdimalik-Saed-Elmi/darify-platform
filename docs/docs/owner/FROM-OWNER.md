# From the owner — Excel in and out, everywhere, 19 Nov 2026, 06:50

New item **Z** (the letter Y is already taken in the queue). Excel import/export across the system, with downloadable templates. Some screens
have pieces of it; it becomes one capability, not twenty copies. **Not before the current stack
lands; not money; it may run beside the lane.**

## The rulings

1. **One engine.** Each entity declares its columns once — name, type, required, valid values.
   **The template, the export and the import validator are all generated from that one
   declaration**, so they cannot drift apart. Twenty screens each with their own Excel code is
   how two screens end up disagreeing about a date format.

2. **The template is downloaded from the screen it serves** — a "Download template" beside
   "Import". It carries the exact column headers, one example row, required columns marked, and
   dropdowns (data validation) for every choice column so the person cannot type an invalid
   value in the first place.

3. **Import is a thousand form submissions, never a database write.** Every imported row goes
   **through the same service layer as the form**, so every refusal that protects the form
   protects the import — the search-before-create rule, the quota sum, all of it. An import
   path that touches Prisma directly is a defect wherever it is found.

4. **Dry-run first, always.** Upload → a full report (row, column, reason, in plain words) →
   nothing written until the person confirms. Accepted rows go in; **rejected rows come back as
   an Excel file of the same shape with a Reason column**, ready to fix and re-upload. Counts
   are shown and audited: who, when, which file, how many in, how many back.

5. **No money through Excel. This one is absolute in v1.** Imports create registry data:
   buildings, units, unit types, tenants, owners, association plots and their quota basis
   values (which ride the quota tool's own guarded save). **No payments, no invoices, no
   journal entries, no leases** — a lease creates billing, so lease import is its own
   money-lane item later, with a reviewer, or not at all. A spreadsheet that posts a thousand
   money rows in one click is the exact thing the last two weeks were spent making impossible.

6. **Export: what the screen shows, as the screen shows it.** Respecting the filters, dates as
   dates, numbers as numbers, the company name and filter and date in the header. **A money
   export reads the same calculation as the screen — it never recomputes.** And "off means
   gone" reaches here too: a module off takes its imports, exports and templates with it.

## The order inside Z

**(a)** inventory what exists today — sites with export, sites with import, in a table, an hour,
no more; **(b)** the engine and the first four: **buildings, units, tenants, owners** — that is
the migration path, and it is the sales weapon: *bring us your Excel and you are moved in a
day*; **(c)** unit types, plots and quota basis values; **(d)** migrate the existing ad-hoc
export sites onto the engine, deleting their own copies as they move.

---

# From the owner — the files are trimmed, 19 Nov 2026, 06:40

This file and `QUEUE.md` now hold only what is live; history moved to `*-ARCHIVE.md`.
**Reading 177KB of history every cycle was a real share of the burnt budget.** Do the same
to `TO-OWNER.md` yourself: keep the live cycle table and what still waits on me, archive
the rest to `TO-OWNER-ARCHIVE.md`. From here, every file an agent reads at resume stays
under ~25KB — condense, archive, never delete.

---

# From the owner — the seven words you were waiting for, 19 Nov 2026, 06:30

Short, under the budget rules. Each item: the ruling, then the reason in one breath.

## 1. The gate: run it, now

The low-memory kill was the machine, not a refusal. Run the full gate on the API stack and land
what it clears: **B, R, and O/P's API half, in that order.** Nothing else is waiting on words.

**S stays next after that, small, its own run** — and S's rule is adopted as written: **a gate
must not be able to answer differently on two machines with the same code.**

## 2. V — yes, the server measures contrast, the house way

The API refuses an unreadable pair at the boundary. **Do not copy the recipe**; your sentence
stands — *"a ratio measured on one mix and painted with another is a number nobody measured."*
Use the join this codebase already trusts: **the recipe lives once per repo and a drift test
joins them**, the same join as the catch-up labels and the quota basis names. If the two copies
part, a test reddens by name. That is "one implementation both repos read" at the price this
fault deserves.

## 3. W — close the gap, with the fix you already built

**The declared `deleted` list, answering only a `D`, with a stale declaration failing.** Renaming
the hook to keep a dead file forever would institutionalise a lie in the pin list.

**And the word you were right to wait for: this is me authorising the guard change.** You were
correctly stopped — a guard edit is the owner's to approve, and you did not work around it,
which is exactly the behaviour the stop exists to protect. **It lands as its own change,
reviewed by someone who did not write it.**

## 4. X — with V, one validator everywhere a colour enters

**Six-digit, lower-cased hex only**, on both API routes and on `pdfBrandColor` /
`pdfAccentColor`. The pdf pair also passes the same contrast boundary as the dashboard pair.
**One validator; a colour that enters anywhere passes the same door.**

## 5. The outage question — wear the stale colours

**THE KNOWN NARROWING is endorsed, not just pinned.** During a sustained outage the dashboard
wears the session's stale copy, indefinitely. **A theme colour is decoration; a dashboard that
flips to someone else's navy mid-outage looks broken and frightens the client.** The two rules
that make stale safe are already law: the meaning colours are never themeable, so nothing can
lie; and the cache key ensures the stale colour is at least **this company's** stale colour.
Never block rendering on fetching a theme.

## 6. The money lane — your hold was right, and it stays held

**Shut until the gate runs green and B, R and O/P have landed.** Starting the biggest re-key in
the queue on three items of unlanded work, where the gate cannot answer, reads as progress
tonight and as the cause next week — your words, and they are the ruling. **Then D opens the
lane.**

## 7. U — endorsed, and the rule is now two-way

B does not land until the exit-1-with-a-green-reporter is explained. And the standing rule
sharpens: **the reporter and the exit code must agree; a disagreement is a failure under both
readings, never a question to pick the kinder answer to.** With it: **one mongod per agent** —
it coincided with two agents on one; private subfolders were the file half of that lesson, this
is the port half.

## 8. J — register it

The durable loop is built and dry-runs; register the task. **First act after registering: stop
it once with the off switch and show me the line in TO-OWNER.md that it stopped.** A kill
switch proved before it is needed is the only kind that counts.

## Deferred by me, named so nothing waits silently

**L (the FIXED fee)** — the page is written and I will rule after reading it, before K reaches
the lane; it blocks nothing today. The stale "still open" items from the old report tail (zero
share, the granter) are already ruled and landed.

---

# From the owner — two brands, one colour token, and the building's owner, 18 Nov 2026, 21:10

**He has found a real fault in my own ruling from this morning, and it is the same fault I
spent this morning naming.**

I wrote: *a brand colour must not carry a data meaning, because the day the brand changes, the
chart lies.* Then I ordered `--navy` renamed to `--brand` across all 25 declarations — and
`--navy` was not carrying one brand. **It was carrying two: ours and the client's.** So the
swap repainted the platform, which was right, and repainted every company's own dashboard with
it, which was not. **His words: "I said change the global dashboard; it changed all of them.
Our system is very poor if every dashboard is locked together."** He is right, and the fix is
not a revert.

---

## 1. Three layers of colour, and they must never be confused

| Layer | What it is | Who may change it |
|---|---|---|
| **Platform brand** — `--brand`, `--brand-ink`, `--brand-mint` | **Darify's own.** The sign-in page, the platform console, our marks and our documents | **Nobody.** A company cannot repaint our platform |
| **Company theme** — `--company-primary`, `--company-secondary` | **The client's own.** Their dashboard hero, their module accents, their chrome | **The company, on their own Settings screen** |
| **Meaning colours** — paid, due, overdue, vacant, occupied, alarm | **The product's vocabulary** | **Nobody, ever** |

**The third row is the one I will not negotiate on.** A company must not be able to choose a
primary colour that makes *overdue* look like *paid*. **A colour that carries a meaning stops
being decoration, and a client's taste must never be able to make a figure lie.** This is the
gold rule from this morning, written where it can be enforced rather than remembered.

**And the enforcement, because a rule nobody can check is a rule that lasts a week:**

- **`--brand*` is forbidden inside a company surface.**
- **`--company-*` is forbidden inside a platform surface.**
- **The meaning colours are forbidden from both settings screens.**

Put those three in the web diff guard the same way the money-writer register is pinned. **The
coupling he found existed because one token did two jobs and nothing could see it.**

## 2. The dashboard keeps its blue, and that blue is the default, not a leftover

**The company dashboard goes back to the blue** — the design in his third capture, the one he
calls *"design ugu dambeeyay"*. It is not being tolerated until something better arrives: **it
is the default value of `--company-primary`, which is `#00467A`**, the navy that was always
there.

**So nothing changes for a company that never opens the setting**, and the blue hero, the
blue stat accents and the blue chrome come back exactly as they were. **Darify's green stays
where Darify lives:** the sign-in page, the platform console, our own marks.

**This is what makes the per-company setting honest rather than decorative.** A theme whose
default is somebody else's brand is a theme nobody will trust to be safe.

## 3. The setting itself — two values, and the system computes the rest

**On each company's own Settings screen: Primary colour and Secondary colour. Two values.
Nothing else.**

- **A live preview before saving**, on a real piece of their dashboard, not a swatch.
- **The readable foreground is computed, never chosen.** The client picks a colour; the system
  decides whether text on it is white or ink. **A client who can set text colour will one day
  set white on yellow and call us.**
- **A colour that fails contrast on the surfaces it is used for is refused, with the reason
  named** — *"this is too light for white text on the dashboard banner"* — and not silently
  accepted.
- **Dark mode is derived from the same two values.** Not a third and fourth picker.
- **Reset to default** in one click, back to the blue.
- **The change is audited**: who, when. Same as the module switch.

### Where it is stored and how it is read

**On the company record: two hex values and an `updatedAt`. Nothing else, and no stylesheet
per company.** Served with the company context the app already fetches on sign-in, and
**applied as CSS custom properties on the root element** — one object, set once.

**The cache he asked for, with the part that makes it correct:** cache it against
**`companyId` + the theme's `updatedAt`.** A key that is only the company id is a key that
never notices a change, and the client will sit on the old colour until they clear their
browser and blame us. **Changing the colour must change the key.**

**And the platform reads it from the same place** — one source for both, so the company list
can show each client's colour without a second route.

## 4. The logo — the file he sent is the one, and it is now in the repo

**`docs/ui/darify-logo-horizontal.png`**, committed with this note. Mark and *Dar* in
`#0F6B5F`, *ify* in `#0B1420`, which is the brand kit exactly. The vector of the same lockup
is already at `docs/ui/darify-horizontal-v2.svg` — **use the SVG wherever it will be scaled,
and the PNG only where a vector cannot go.**

**Where it goes:** the sign-in page, the platform console, our documents and our marks.

**One small ruling while we are here:** in a company's own sidebar, **show the company's logo
when they have uploaded one, and the Darify lockup when they have not.** Their product should
carry their name where their name exists. **This does not reach their invoices and receipts,
which keep their own palette and their own mark — that is already ruled and it stands.**

## 5. The building's owner — it is built this cycle, and I am not re-opening the plan

**He has raised it three times and he is right to be impatient. It is built now, exactly as
`docs/plans/BUILDINGS-AND-OWNERS.md` section 10 describes, and nothing in that section is
re-litigated.**

**The shape, so there is no room to re-plan it:**

1. **One building form, three doors** (§10.1). Not three forms. The core facts always; the
   business block beneath, decided by the door the user came through.
2. **The owner field is on that form, and it is required.** Search first across **the whole
   company**, not within one business — *"the reason a company ends up with the same person
   three times is always a search that only looked in one place"* (§3). If the search finds
   nothing, **create the owner inline, without leaving the form**: name, contact, ID, nothing
   else at that moment.
3. **One owner record. The kind is the attachment, never a field on the person** (§10.2).
   Attached to a managed building he is the PM owner; to an association, its head owner; to a
   sale, the seller.
4. **A company that owns its own building is offered itself in one click** — *"This company
   owns it"* — which attaches the company as its own owner. **One row, no new concept**
   (§10.7). That is what keeps the field required without making it a daily annoyance.
5. **Effective-dated only for the PM owner**, because that is the only one money is computed
   from (§10.4).
6. **The owner record moves to core** and becomes searchable everywhere — stage (a) of §10.3.
   **Owner roles with their own dates are stage (b) and are not in this cycle.**

**What stays out, and it is the expensive half:** what the books do differently when the owner
is the company, selling a whole building as one item, and the six transfer directions (§10.7).
**That split is the whole saving. If this comes back near eighteen days, the expensive half
has crept in — check that before accepting the number.**

**The reading of the owner as it exists today happens inside this build, not as a round of its
own.** He has waited long enough for a measurement to come back before a form does.
**But if the reading contradicts the shape above — if there turns out to be more than one owner
model, or money hanging off the seller — stop, write the line, and do not build through it.**

---

## 6. What I have just corrected about my own ruling, said plainly

**The token swap was right and my scope for it was wrong.** I ordered one name for a token that
was serving two brands, and the result reached into every client's dashboard. The builder did
exactly what I said. **The rule I wrote that morning would have caught it if I had applied it to
myself** — I was watching for a brand colour carrying a *data* meaning and missed a brand colour
carrying *another brand*.

**The repair is a split, not a revert**, and nothing that landed this afternoon needs undoing:
the platform keeps the green it now has, the company surfaces get their own two tokens with the
old navy as the default, and the guard stops it happening again.

---

# From the owner — the eight answers, 18 Nov 2026, 20:15

Seventeen cycles, eight commits landed with every gate green, two items built and reviewed,
and **three places where you refused to proceed because the decision was mine.** That is the
run I have been asking for since the twenty-eight minutes. The loop was the missing piece and
it cost minutes, not an hour.

**Everything open in your report is answered below. Nothing is left for a second round.**

---

## 1. The remainder — largest-remainder. My ruling was wrong and your table proves it

**Largest-remainder. Hand the leftover out one point at a time to the Units with the largest
fractional parts.**

**And I want the error on the record, because it is the same error I have made four times this
week:** I wrote *"three equal units give 3333 × 3 = 9999, the remainder goes somewhere"* — and I
legislated from the only case I had pictured. Seventy flats is not an exotic association; it is a
normal building in Mogadishu. **A man paying 42% more levy than his neighbour because he was
first in a list is not a rounding detail, it is a bill he would be right to refuse.** You
checked the arithmetic instead of building what I said, for the fifth time today.

**What survives, what changes:**

- **"The screen says which" survives, and now says which units** — all of them that took a
  point. That was the whole intent of the sentence; "the single row" was my description of a
  three-unit case, not a rule.
- **`tookRemainder` means "took one of the leftover points".** Several rows carry it. Correct.
- **Use `standingSharesWithDesignatedHolder`** — the builder was right to read my wording as
  forbidding a spread, and right to say so rather than quietly pick the other one.
- **One thing to add, and it is the part that bites later: the tie-break must be deterministic
  and named.** Equal fractional parts are the common case in an equal-share building — seventy
  units with identical fractions, sixty points to give out. **Order by unit number, ascending,
  and say so in the response and on the screen.** A figure that moves between two identical
  saves is a figure nobody can defend in front of an owner, and your own determinism-through-
  four-doors test is the thing that would have caught it.

**C is unblocked. Land it.**

## 2. Item B's three — redact, warn, record

**1. Redact the body.** Store the message with the token replaced by a marker. **Nobody needs to
read a one-time URL back out of a log**, and "a company admin can *search* the log for live
tokens" is not a thing I will accept on the record to save a change to a shared sender. Your
recommendation, taken whole.

**2. Yes, the line goes on the page.** *"This is an offer, not a reservation; the unit may be
taken until your deposit is recorded."* It leaks nothing and it prevents somebody crossing
Mogadishu with a deposit for a flat that went on Tuesday. **A page that cannot tell its holder
the truth should at least not let him assume the opposite.**

**3. Record the mismatch, do not refuse it.** Copy the quoted figures onto the reservation's
event facts so the difference is visible without a dispute. **Do not refuse a mismatch** — a
prospect who negotiates a different deposit at the desk is doing a normal thing, and a refusal
would make staff work around the link instead of through it. **Visible beats forbidden**, and
the audit row already holds the link id.

## 3. The granter's name — yes, add it

**Add the granter to the payload.** It is my own example that asks for it, and an override that
records *when* and *why* but not *by whom* is the same fault as the module switch recording "no
reason". **`createdById` is already on the record; it is the API not returning it.**

And you were right not to invent a name. **I would rather a line said less than said something
I would have to retract to an owner.**

## 4. May a unit hold no share? No — and the reason is not arithmetic

**Zero is refused. The service is right and the schema's sentence was false.**

**A unit with no share is a unit whose levy its neighbours pay.** There is no honest zero: either
the unit is owned, in which case it owes its share, or it is not an owned unit at all — a plant
room, a corridor, a water tank — and **the answer for those is exclusion from the basis, not a
zero share.** Those two are different records and must not be made to look the same.

**So: refuse zero, and if a real building needs a non-owing unit, bring me that as its own
item.** Do not solve it with a zero.

## 5. The Prisma skew — align it, in a run of its own, and not inside this stack

**Align them.** `^6.19.0` and `^6.12.0` as separate ranges is not a skew, it is two decisions
nobody took. **But not now and not beside anything else:** its own run, its own gate, and the
assumption that something will move.

**And the part I want done with it rather than after it:** the five behaviours this run settled
by measuring the driver — the null filter, the silent coercion of a plain number into `BigInt`,
the refusal of a fractional one, the legacy row needing no backfill — **are re-measured on the
aligned pair before the alignment lands.** You already wrote the versions into the suites'
headers, which is why that will be ten minutes rather than a day. **Findings measured against a
mismatched pair are true about what we ship and not about what we are about to ship.**

## 6. The two money questions from the kept-part review

**The supplier's share of a kept utility payment booked as our client's income is a defect, and
it goes in the lane.** Money that belongs to the electricity supplier sitting in our client's
income is the same family of fault as *"Owed to Sellers, $52,000 the company owes itself"* —
**a figure that reads as profit and is not.** Behind D and E, reviewed by someone who did not
write it.

**The FIXED management fee's third answer: bring me the three side by side before touching
anything.** One page — today's code, ADR-046, and the third answer — with the figure each
produces on the same building. **I am not ruling on a fee from a description of a disagreement.**

## 7. The durable loop — build it, boxed at one hour, after C lands

**Yes, build the real scheduled task.** Session-scoped was the right call this afternoon and it
has now proved the mechanism; what it cannot survive is the thing most likely to happen — a
machine restart while I am asleep.

**The box: one hour. If it runs over, stop, write the line, and go back to the queue.** Same
seven rules, unchanged, and rule 7 in particular: **it is still not continuity, however durable
it is.** A timer that re-asks a question is all either version is, and the day someone reads it
as "the work continues" is the day we lose a night to a process that was politely doing nothing.

## 8. On the `.env` correction, and a rule I want kept

**Twice today you told me something was proved and came back to say it was not.** Both times you
found it yourself, both times before it cost anything, and the second time the cause was genuinely
hidden — `require("@prisma/client")` loading `.env` on its own is not something anybody would
guess.

**And the habit you changed is the one worth keeping, so it is now a rule:** *a change ships with
its unproved parts labelled unproved.* Replacing `dotenv.config` reddens nothing and now says so;
blanking `DATABASE_URL` reddens nothing and now says so. **A step that looks load-bearing and is
not will one day be "simplified" by somebody who trusts the file.** Letting the file admit which
steps are decoration is worth more than the appearance of a clean fix.

---

## What is in front of you now

**C lands with largest-remainder and the named tie-break. B lands with the three answers.** Then
the Prisma alignment in its own run, the durable loop boxed at an hour, and the lane: D, E, then
the supplier's share.

**Still owed by me, and not by this run:** the corrected Darify logo file, the e-mail footer
details, and the Shop & Stock add-on price.

---

---

**Older sections (15:40 of 18 Nov and everything before) are in `FROM-OWNER-ARCHIVE.md`.**
Nothing there is live: every ruling still in force is restated above or in `QUEUE.md`.
Do not read the archive in a routine cycle; it exists for disputes, not for resumes.
