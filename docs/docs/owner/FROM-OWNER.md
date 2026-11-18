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

# From the owner — the continuity loop, build it yourself, 18 Nov 2026, 15:40

He has ruled on the two mechanisms, in one word: **tell Claude Code.** So this is the
instruction, and **it is yours to build, before item A.**

**The honest statement of the problem first, because you will be building against it:** a run
ends when nobody is speaking to you. Nothing re-prompts you between turns. I have written
"seven hours, no stopping" three times and each time it was a sentence, not a mechanism. The
hourly cloud routine cannot land code — no worktrees, no mongod, no `land.sh`. **So the only
thing that can carry work across six hours is something on this machine that speaks to you
again.**

## 1. What to build

**A loop on this machine that re-invokes you on a timer with a fixed prompt**, and that prompt
is the protocol we already have:

> Read `docs/owner/FROM-OWNER.md`, then `docs/owner/QUEUE.md`, and carry on from the first
> item that says **next**. Do not wait, do not ask whether the queue is still right, do not
> re-plan.

**Shape it however this machine makes cheapest** — a scheduled task, a service, a wrapper
script around the CLI in non-interactive mode. **I am not specifying the tool. I am specifying
the behaviour below, and the behaviour is the part I will judge it on.**

## 2. The behaviour, and these are rules

1. **It re-invokes only while there is an item marked `next`.** An empty queue ends the loop;
   it does not idle, and it does not invent work to stay alive.
2. **It never auto-approves anything on the "still ask me" list.** A money decision, a thing
   that cannot be undone, a gate failure: **the cycle stops, writes the question into
   `TO-OWNER.md`, and the loop ends.** A loop that approves on my behalf is worse than no
   loop, and I would rather lose five hours than find a decision of mine taken by a timer.
3. **Every gate runs exactly as it runs now.** Nothing lands because a loop was in a hurry.
   **Nothing lands on its own author's verdict** — the reviewer is a subagent that did not
   write it, unattended or not.
4. **One cycle, one line in `TO-OWNER.md`:** the time, the item, what landed, which gates ran.
   A loop whose cycles cannot be counted afterwards is not a loop I will trust twice.
5. **A usage limit is not a failure.** It waits and resumes from `FROM-OWNER.md` then
   `QUEUE.md`, exactly as the protocol already says.
6. **An off switch that works in one step**, named in `TO-OWNER.md`, so he can stop it without
   finding a process.
7. **It is not continuity and it must not be described as continuity.** It is a timer that
   re-asks a question. Write that in the file where the next reader will find it, next to
   the 03:10 line that says the same thing about the hourly tick.

## 3. And the orchestration, since it was the other half of his complaint

**One orchestrator. It issues the commands. Subagents do the work, in parallel, all on strong
models.** That has been the standing requirement since day one and the last run did not show
it.

**So it becomes visible rather than assumed:** every report carries the provenance line —
**who built it, who reviewed it, on which model** — and a report without that line is a defect
in the report. The six items in the 15:25 order are independent except D before E; **A, B, C
and F can run at the same time** and should.

## 4. The order with this in front

**The loop first, because it is what makes the rest of the list survive an hour.** Then A
(the token swap), B (the reservation link), C (the quota tool), D and E in the money lane, F
(the console). Nothing in the 15:25 section is withdrawn or reordered beyond that.

**If the loop turns out to be larger than an hour's work, stop and say so in `TO-OWNER.md`,
and go straight to A.** Six hours of building beats six hours of building a way to build.

---

# From the owner — six hours, and every decision taken, 18 Nov 2026, 15:25

**First: the hour was my fault, not yours.**

My 14:00 note said *"measure anything whose size is unknown and bring me the
number rather than starting it."* You measured six things, corrected three of my
premises, and stopped — **because the next item in the queue was a decision of
mine. I wrote the stop into the brief.**

**So this note contains no measurements and no questions.** Every one of the six
is ruled below. The queue is building work from here to the end of the run.

**And the provenance line is required in every report** — who built it, who
reviewed it, on which model. If it is missing, that is a defect in the report,
not a detail.

---

## 1. The named-link reservation — take the four-day version

**Build the link with no payment on it.** It is *"the whole of your idea except
who types the payment, and it is a quarter of the cost"* — your words, and they
are right.

Ten to fourteen days for the paid version is not worth it, and the risk you
named is the real argument: **money taken from a stranger for a reservation that
then cannot be made**, with nothing that reverses a charge automatically. **That
is the kind of thing we have spent two weeks removing from this system. We are
not adding one.**

**The two decisions, taken:**

- **The link lives the shorter of 72 hours and the move-in date.** Your reading,
  and the reason in the existing token's own comment is good enough for me.
- **The link reserves nothing until the deposit is recorded. First payer wins,
  and the link's expiry is the release.** **Do not add the pre-paid hold** —
  1.5 to 2 days and seven lease call sites to hold a unit for somebody who has
  not paid is the wrong trade.

## 2. The token swap — do it whole, and rename in the same change

**All 25 declarations, not twelve.** A sidebar that goes navy-green-navy with a
blue pill is worse than not starting.

**And rename: `--navy` → `--brand`, `--gold` → `--accent`.** You are right that
they are meanings wearing colour names, and `--navy` already being a light blue
in dark mode proves it. **69 references in 16 files, in the same change** — a
rename left for later is a lie somebody inherits.

**Your three gaps, answered:**

**What replaces gold's three jobs** — and the answer is that one colour should
never have had three. **Accent → mint. Selected state → a tint of the brand
green. "Vacant, available to let" on a chart → its own chart colour, named for
the meaning, and not a brand colour at all.** That is the rule worth keeping:
**a brand colour must not carry a data meaning**, because the day the brand
changes, the chart lies.

**The rail: flat `#0B1420`, no gradient.** The mockup is flat and it reads
better. Gradients date, and a gradient across a brand colour is the thing that
goes wrong first when the brand moves.

**Dark mode: keep the structure of `tokens-dark.css` and move the hues to the
green.** Every value stays paired with the light one it replaces and measured on
its own surface, exactly as before. **The switch stays hidden.**

**The PWA blue and the 23 images are a separate job** — list them, do them after,
and do not let them hold the swap.

**And e-mail and PDF templates keeping their own palette is correct and
deliberate.** Those are the documents the client sends their own customers. **Our
brand must not reach them.** Write that where the next person will read it, so
nobody "finishes the job" by swapping those too.

## 3. The owner's money keyed on a login id — money lane, next

**This is the real finding in your correction, and it is worse than the thing I
asked about.** Five models key the owner's money on their **login id**. So an
owner who is given a new login, or who never had one, is an owner whose money
history does not follow them.

**Re-key it to `Person`.** Money lane, reviewed by someone who did not write it,
after the current item. **The building-level owner having no field anywhere stays
with the `BUILDINGS-AND-OWNERS` work**, as planned.

**And correction 2 changes what we build:** there is no duplicate list, so there
is nothing to look at. **The merge screen is not next** — what exists is a
warning computed at save time, on one creation path out of four, written into an
audit metadata field nobody queries. **Build the list before the screen**, and
not this week.

## 4. The quota tool — build stage one now

**Thirty-six hours is worth paying** for the thing that is actually making an
association client's week painful. **But stage it:**

- **Stage one, now:** the three bases (area, equal, value), the computation, the
  remainder assigned deliberately **and named on screen**, and **one balanced
  save for the whole building**. That is the complaint, entirely.
- **Stage two, after:** effective-dating a quota change against levies already
  raised.

## 5. The payroll gate — not now

**Thirty to forty hours, and forty-five to sixty with the price rule, is too much
for a module nobody has yet asked to buy.** Keep the measurement. **When a client
asks for payroll by name, we have the number ready the same day.**

## 6. The platform invoice — build it, and the rate card later

**Your verdict, taken: build now, raise later.** It unlocks four figures on a
dashboard that is already built, and it is the whole commercial model's missing
piece. **~34 hours, ~15 of them money lane**, one at a time with a reviewer.

The four rules from the 14:00 note stand: **our logo, never posts to the
company's books, its own number sequence, and a receipt with an amount.**

---

## 7. On the three corrections

**Buyers and sellers already point at one `Person`, and I said I expected they
did not.** You checked rather than building what I described. That is the fourth
time this week a premise of mine has been wrong and the work was saved by
somebody measuring instead of obeying.

**And correction 3 is the one I want on the record: you corrected your own claim
that I had repeated back to you.** You had written that a negative quota *"passed
every check there was"*; it had been refused since 7 November, and you found that
while proving my point rather than defending your own. **You could have let it
stand — it flattered the work.** Both files now say so.

---

## 8. The six hours, and the honest part about them

**The order:** the token swap · the four-day reservation link · the quota tool
stage one · the owner re-key (lane) · the platform invoice (lane, behind it) ·
then the console from `platform-console.html` · then anything in `QUEUE.md`.

**And the thing neither of us can fix with words:** a run ends when you stop being
spoken to, and nothing re-prompts you. **"Seven hours, no stopping" is real
inside a turn and meaningless between turns**, and I have now written it three
times as though saying it would make it so.

**There are exactly two mechanisms**, and both are mine to supply: the repository
grant for the scheduled run — **which still cannot land code**, so it reads,
measures and keeps the queue true — or **something on this machine that
re-prompts the session on a timer**, which is the only one that can actually
build.

**Tell me in one line which you want me to set up, and I will.** Until one of
them exists, the honest expectation is: **you work until the queue needs me, and
then you stop.** Which is what happened, and it was the brief's fault, not yours.

---

# From the owner — the whole of today's thinking, 18 November 2026, 14:00

**Seven hours, no stopping, subagents in parallel.** Everything below came out of
a long conversation with the business today. **Nothing in it waits on me** —
where a decision was mine I have taken it, and where something must be measured I
have said so rather than guessed.

Two files come with this note: `docs/ui/platform-console.png` and
`docs/ui/platform-console.html` — a real mockup, not a picture.

---

## 1. Reservations in Property Management

**They exist, staff-side** — a unit held with a holding deposit, minimum lease
length as a company setting, and the role check treats a reservation like a
lease. **A tenant cannot make one, and the reason is deeper than the feature:**
the person who would reserve a vacant unit **is not a tenant yet and has no
record at all.** Real Estate has that shape — a Deal has a buyer before they own
anything. Property Management has no equivalent.

**Measure one thing, build nothing:** a **named-link reservation** — staff send a
link to a named person by SMS or WhatsApp, the person opens it, sees the unit and
the terms, pays the holding deposit, and the reservation is made. **No account,
no portal, no prospect model** — one single-use token. If it is small, I will
take it.

Two things that decision needs, and they are mine when the number arrives: **how
long the link lives**, and **when the unit is released if nobody pays.**

## 2. The company form: the allowance is not a company field

`businessType` is gone and that is settled. **The building allowance is the one
still wrong.** It is not a field on a company — it is **the plan's included count
plus overrides**, and an override carries a reason, a date and who granted it.

**Check whether the company edit form writes that number directly.** If it does:
**take the write away.** The form **shows** it — *"5 included by Growth · +3
granted 12 Nov by Ahmed · reason: …"* — and the only way to change it is an
override. **Two doors to a price means the one that asks for a reason gets
skipped.**

## 3. Buyers and sellers belong in the same registry as everybody else

`Person` already exists and tenants link to it (`setTenantPersonId`). **So the
question is not "build a registry" — it is what is linked and what is not.** I
expect buyers and sellers are not.

**Extend reading 1 of `BUILDINGS-AND-OWNERS.md`** from "the owner as it exists"
to **"`Person` as it exists"**: what links to it, what does not, where it lives,
and whether it is core or inside PM.

**Then three things, and they are one piece of work with the owner plan:**

- **Buyers, sellers and owners all point at one `Person`.**
- **A person has a page** — who they are, and every role they hold: tenant of
  this unit, owner of that building, buyer in this deal, seller of that flat,
  with the money each role implies. **Role-filtered**, so a manager scoped to
  buildings does not see somebody's real-estate deals, and a company without a
  module sees none of its roles.
- **A merge screen.** The specification already says duplicates are never merged
  by guessing and are logged for an explicit admin merge. **That list grows and
  nobody looks at it.**

**And the registry must accept a thin record** — one of six identifying things,
exactly as the tenant rule now does. **If it demands more, staff work around it,
and the same man is in there three times again.**

## 4. Association: three findings and one tool

**Sub-owners: I do not know whether a screen exists to assign or change them.**
That is precisely what reading 2 settles. **Do not guess it in the plan.**

**A plot must always show its building** — grouping is navigation, the column is
the fact.

**And the quota tool, which is the real complaint.** Today a person is asked for
a percentage and told to make them total 10000. **Nobody can estimate that**, so
it is done by hand and it fights back.

> **Never ask a person for a percentage. Ask for the thing the percentage is
> computed from.**

Three bases, and the system does the arithmetic: **by area** (each unit's size
over the total — the most defensible), **equal shares**, or **by value**. The
person types numbers they actually know.

Three rules that come with it:

1. **The rounding is handled deliberately and shown.** Three equal units give
   3333 × 3 = 9999. The remainder goes somewhere — the largest unit, or the
   first — and **the screen says which.** Never silently: the owner who gets it
   is a person.
2. **Quotas are set for a building as one operation that must balance before it
   saves.** Editing one row and leaving the rest is what makes this painful
   today.
3. **A change is effective-dated.** Levies already raised were apportioned on the
   old quotas and cannot be re-apportioned. A new quota starts at the next
   period.

**And the negative-quota defect proves the sum check alone is not enough** —
−2000 and 12000 also total 10000.

## 5. A company that wants Real Estate only

**Never forced into Property Management.** That is already ruled and mostly
built.

**But be precise with the client about what they still get:** a real-estate-only
company still registers **buildings and units**, because those are **core, not
PM**. They are not getting Property Management free; they are using the shared
core, which comes with every module. What they do not get: leases, tenants, rent,
arrears, service bills, owner statements, maintenance.

**And the honest warning, which is business and not code:** real estate is the
least complete of the three. A sale does not reach the books, a unit has no cost,
commission is five hard-coded numbers. **Stopping the PM default is days.
Selling real-estate-only honestly waits for the books.**

## 6. Company Modules: all three switchable, including PM

**Symmetrical. No product is on by default.** `switched: false` for `pm` and
`setEntitlement` refusing the capability by name are a Phase 0 decision nobody
revisited — **check whether the switch is now exposed on the platform screen, and
report.**

Three rules the switch needs now that it is symmetrical:

1. **A company must keep at least one business line.** Refuse the last one,
   naming it. A company with nothing can sign in and see an empty product.
2. **The switch says what disappears, before the click.** *"This company has 3
   buildings, 42 units and 18 active leases in Property Management. Switching off
   hides all of it; nothing is deleted."* **The last sentence is the one that
   matters** — what frightens people is not the hiding, it is not knowing the
   data survives.
3. **The switch now changes what they pay, so it says so.** *"Their monthly
   charge becomes $50 from the next period."* **The price changes at the next
   period, not immediately** — this period is paid for, and a mid-month refund is
   a money path nobody asked for.

## 7. SMS and WhatsApp are switchable and chargeable. E-mail is not

**I was too broad when I said Communication is core.** The right line is the one
the business drew today: **a paid channel costs us money per message; e-mail does
not.**

- **Core:** the message log, the templates, the screens, and **e-mail**.
- **Switchable and chargeable:** **SMS and WhatsApp** — they are *usage*, not a
  feature.

**Measure the cheapest version first: the client brings their own provider.**
Many companies here already have an SMS gateway or a WhatsApp Business account.
Their credentials, their cost, **nothing for us to resell and nothing to meter**.
A bundle with per-message overage comes later, if a client asks us to carry it.

**Two rules:** a channel that is off **does not silently fail** — it leaves the
screen, and anything already scheduled on it is **reported, not dropped**. And
**only a message the provider accepted is counted** — the day a gateway is down,
nobody is billed for words nobody heard.

## 8. What else can be gated, and what must not be

**The test:** *if this is switched off, is the client unable to answer a question
about their own money?* If yes, **do not gate it.** And every gate costs a flag,
a screen state, tests and support questions — **four sold well beats twelve.**

**Gate, in this order:**

1. **Payroll / HRM.** The clearest to explain, the least contentious, already
   built. **Start here.**
2. **The service-provider portal.** Its customer is a utility company, not a
   property company — **it is a second product living inside the first.**
3. **The tenant and owner portals.** Additive: it takes nothing away and it saves
   the client work.
4. **Shop & Stock**, already the one add-on.

**Do not gate:** **the books** (split them and the numbers stop agreeing), **the
reports** (a client expects to see their own data — sell *scheduled* or
*exportable* reports if anything), **maintenance** (part of PM; gating it inside
PM reads as nickel-and-diming), **staff logins** (free, and that stands).

**Later, not now:** a group view across several companies — the classic
enterprise upsell — and document storage over a quota.

## 9. Branding: Darify is the platform, and the product's palette is wrong

**One mark. No variant per business line.** A logo for real estate and another
for property management is **three brands, and the client never learns which one
is us** — and it contradicts "one platform, three businesses" at the exact place
the brand should say it.

**Where each logo goes, and this is a rule, not a preference:**

- **Darify's mark:** the sign-in page, the platform console, e-mails from us, the
  app icon and favicon, the website, and a small *"Powered by Darify"* in the
  footer of the client's screens.
- **The client's logo:** their sidebar and top bar, **and every document they
  send their own customers** — invoices, receipts, owner statements, tenant
  bills.

> **A document the client sends their customer carries the client's logo. Never
> ours.** A tenant in Mogadishu receiving a bill branded Darify instead of
> Sukaan is our client losing their own brand, and paying us for the privilege.

**And the thing today's mockup exposed, which is bigger than a logo:** the app's
navy and gold **came from Sukaan's logo** — and Sukaan is now one client among
many. **The product's chrome should be Darify's, not one customer's.**

**Measure the token swap.** This is the payoff of the token work: `--navy` and
`--gold` are **names, not meanings**, so it should be one file of values rather
than 514 screens. **If it is not, tell me — that would mean the tokens are not
doing what we paid for.**

## 10. The platform console

`docs/ui/platform-console.html` is the mockup, and it is real code. Build to it.

**No hero.** The company dashboard has one because an owner looks at his own
company. **A console is a place of work, not a showcase** — a hero there loses
the top third of the screen every day for the people who use it most. One line
instead: *"34 companies · 4 joined this month · 2 trials end this week."*

**Three columns are the heart of the morning:** **Needs attention** (trials
ending, past due, silent companies), **Opportunity** (over their allowance, with
what the next step is worth — *9 buildings on a 5 allowance: +$20, $200 → $220* —
**the upsell list writing itself**), and **Health** (alarms, failed jobs).

**The table is what staff live in**, and every column answers a question:
modules sold, buildings used against allowed with a bar that turns amber when
over, status, last active, monthly charge.

**No celebratory badges.** Staff are looking for what is wrong, not what is fine.

**And the four money figures with no source stay off the screen** until the
subscription invoice exists. Recurring revenue is computable now; the rest are
not, and **a dashboard that shows a figure it cannot compute teaches people to
distrust the ones it can.**

## 11. Platform invoicing and receipts

**We take money from companies, so we issue an invoice and a receipt.** This is
`PLATFORM.md` §1, with the receipt added.

**Reuse the document. Do not reuse the plumbing.** The layout — header, line
items, totals, terms, footer, type — is the same kind of document and is already
proven to print. Lift it.

**But the company's invoicing code is tied to the books, a tenant, a lease and
the company's chart of accounts.** Ours is Darify → the company. **The
architecture already refused that coupling once — billing may not read core, may
not read books — and it was right.** Do not undo it now.

**Four rules:**

1. **Our invoice carries Darify's logo**, which is the inverse of the rule above
   and for the same reason: the document says who is owed.
2. **It never posts into the company's books.** Our bill is their expense; if
   they want it recorded, they record it.
3. **Its own number sequence**, never shared with any company's.
4. **A receipt when they pay** — amount, method, date, and the invoice it
   settles. **A payment with no amount is the Record payment lie again.**

**And one screen on the company's side: `Billing`, read-only**, under COMPANY.
Their invoices from us, the status, the PDF. **A client should never have to
e-mail us to ask what they owe.**

---

## How these run — seven hours

**The money lane stays single-file, reviewed by someone who did not write it.**
Everything else is parallel, as wide as you can hold.

**Measure before building anything whose size is not known**, and **bring me the
number rather than starting something large** — the named-link reservation, the
token swap, the Person reading, the quota tool, the payroll gate, the platform
invoice.

**Start with what is already decided and small:** the company form's allowance,
the module switch's three rules, the plot's building column, and the console.

**Keep `QUEUE.md` true as you go.** If a limit stops you, resume from
`FROM-OWNER.md` then `QUEUE.md`, and **do not wait for me.**

---

# From the owner — the simpler path, 18 November 2026, 10:50

**I have added section 10 to `BUILDINGS-AND-OWNERS.md`: my own advice on what to
cut.** Sections 1 to 9 are the right shape. Section 10 is the cheapest honest way
to get there, and it contradicts me in two places.

**Seven cuts. The last one is most of the saving.**

**1. One form, three doors — not three forms.** I wrote that each business gets
its own form. **That is more than is needed and it is worse.** Three forms are
three places to drift, and in six months two of them will ask for the address
differently. One form, three entry points, the business block decided by the door
you came through. **One place a building is created is one place to fix it.**

**2. There is one owner; the kind is the attachment.** **Do not build three owner
types.** A person attached to a managed building is its PM owner; attached to an
association, its head owner; attached to a sale, the seller. **The kind is a fact
about the attachment, never a field on the person** — and the moment it is a
field, the same man is in the registry three times, which is the problem we are
fixing.

**3. Promote the owner record; do not invent a party registry.** The record
exists. Move it to core and make it searchable across the whole company — **that
alone fixes "the same person three times"**, which is what is actually being
reported. The roles come second, after it is in use.

**4. Effective-date only where money is computed from it.** The PM owner needs
dates; the rent belonged to somebody last March. **The head owner and the seller
do not, in version one.** If the reading finds money hanging off either, that one
gets dates — **not all three because one of them needs it.**

**5. Association: group the list, do not build a screen.** Buildings first, then
plots, is a grouping on the list that already exists. **No new route, no new
screen, no new data** — one change to a list component.

**6. Do not build the both-businesses block until something belongs in it.** The
honest default is nothing. If the reading finds no question that only matters
when a building is both, there is no block and the plan is one screen smaller.

**7. The expensive half, named so it can be left out.** **Recording who owns a
building is cheap. Deciding what a company-owned building means in the books is
expensive** — and that is what the eighteen days were about, not the owner field.

- **In:** the owner is recorded, searchable, shown, attached per business. **A
  company-owned building is the company attached as its own owner** — one row, no
  new concept.
- **Out, until the real-estate books work:** what the books do differently when
  the owner is the company, selling a whole building as one item, the six
  transfer directions.

**That split is the whole saving. If the re-measurement comes back near eighteen
days again, it is because the expensive half crept back in — check that before
accepting the number.**

---

**The readings are unchanged and still come first.** They are also what decides
whether cuts 4 and 6 hold.

---

# From the owner — buildings and owners, 18 November 2026, 10:40

**A new plan, and it is the largest structural change since "one building, three
businesses".** `docs/plans/BUILDINGS-AND-OWNERS.md`, supplied with this note.
Read it whole before measuring anything.

**Three readings come first**, in section 6, and they are the next thing you do.

---

## The three faults it fixes

**A building can only be registered inside Property Management.** We have spent a
week making Property Management switchable and **the front door still goes
through it.** A company that bought Association Management alone cannot register
a building without walking through a product it did not buy.

**The business line is compulsory on the form and defaults to Property
Management.** A default is a decision taken for the user, and this one is taken
wrongly for two of our three customers. **A company that only does associations
is not a property-management company with a box unticked.**

**An owner behaves like a tenant** — and in two of the three businesses, the
owner is the party whose money the company is holding.

## The principle, and it is already yours

**A building is a core record; a business attaches to it.** That is the unit
shape exactly — one `core.unit` with `RentalUnit`, `AssocUnit` and
`SalesInventoryItem` attached per business — and **Brief 16 already put the same
shape at building level.** The data is right. **The screens never caught up.**

So the work is screens, forms and the owner. **Nothing in the data model is
being invented**, and if you find that it is, stop and tell me, because that
changes the size of this.

## The owner — one registry, a role per business

- **PM owner:** the rent belongs to them; the company takes a percentage of every
  tenant's rent. **The fee machinery already exists** — the unit's fee settings
  *are* the 8%. This plan gives them an owner to point at.
- **Association owner:** the party above the unit owners — the developer, or the
  man who sold an eight-floor building.
- **Real estate owner:** the seller.

**One party registry in core, with owner roles attached per business,
effective-dated** — the Role Object pattern, for the same reason it exists for
units. **Who the rent belonged to last March must still be answerable next
March.**

**On the building form: search first, create inline second.** And the rule that
keeps it clean: **the search runs across the whole registry, not within one
business.** A company ends up with the same person three times because the search
only ever looked in one place.

## Three doors, one record, no default

Each business gets its own "Add building" with its own form, and **the business
line is decided by the door the user came through** — they chose it by being on
that screen. **A company with one business line never sees the question.**

A building already in one business is **attached** to another from its own page,
and that form asks **only what the second business needs**. The optional
both-businesses block exists; **what goes in it comes out of the reading, not
out of me.**

## Association: buildings, then plots

Every plot at once, with no building above them, is a list nobody can navigate —
and it is the first screen an association client sees. **The building level has
existed since Brief 16; the screen is the only place it is invisible.**

---

## The part I am not pretending is small

**This reopens the building-level owner** — eighteen engineer-days and nineteen
open questions, deliberately put out of scope on 15 November. **It comes back
because the company needs it, not because it got cheaper.**

**Re-measure it against this shape.** Some of those nineteen questions are
answered by the rulings above. **The number should come down. It will not come
down to nothing** — and if it comes back large, say so and I will decide what
ships first, the same way I did with the 48 hours.

**And one thing to carry into it:** when the company owns the building it
manages, the PM owner is the company itself; when it sells one, the seller is the
company. **That is the same knot as "Owed to Sellers" being $52,000 the company
owes itself.** The owner work and the real-estate books work meet at exactly that
point, and doing them in ignorance of each other will cost both.

---

**Next:** the three readings — the owner as it exists, Association end to end,
and **Real Estate end to end with captures**. Then the re-measurement. Nothing
else in this plan starts before those.

**The money lane is unchanged and keeps running beside it.**

---

# From the owner — 18 November 2026, 10:00

Your one question is answered first, because the third path replays it.

---

## 1. The kept part is **the owner's money, less the fee**

A tenant pays 1,000 on an owner's unit and 300 is refunded. **The 700 that stays
is rent collected on somebody else's behalf.** It does not become the company's
income because part of the payment went back.

- **The owner is owed the 700, less the fee on it.**
- **The fee is the company's income.** It always was, and nothing about a refund
  changes which part belongs to whom.
- **The refund reduces the rent collected. It does not convert the remainder.**

Crediting the whole 700 to Other Income overstates the company's profit and —
worse — **the owner never sees money that is theirs.** The owner's statement is
the document I have already ruled must never be rewritten; this is the same
principle one step earlier, where the number is first decided.

**Change it now, before any real company sets a start date**, because you are
right that the third path will replay it over every historical partial refund the
moment one does. One plan function today; a migration and an apology later.

**And the golden master's intent line — *"the 140 kept is Other Income"* — is now
wrong and must change deliberately**, with the reason recorded, not quietly
re-recorded. A declared expectation that encodes a defect is the most expensive
kind, because it defends it.

You were right to reproduce rather than change it, and right to put it to me.

## 2. The prices — take your rate card, and read the products from the entitlements

**The rate card is the right shape.** A price per product, and a company's charge
is *(the products it has) + ($5 × buildings over five)*. One membership, one
version pin, one audit trail, and the $200-not-$300 arithmetic becomes a property
of the products rather than seven rows for seven combinations. **Take it.**

**But "nothing records which products a company has" needs a second look.** The
entitlements do — that is what "off means gone" switches, and what the backfill
gave every company for `pm`. **Billing reads the entitlements.**

And the rule that comes with it: **a company is billed for what it has.**
Entitlement and billing read one record, so nobody can be entitled to a product
nobody charges for, or charged for one they cannot open. **If the entitlements
cannot serve for a reason I have not seen, tell me the reason** — but do not
build a second list of products beside them.

**The seeded plans are replaced, not left.** Tiers by size, **unit caps** against
my own ruling that units are never counted, staff caps against logins being free,
and setup fees of $650 to $1,500 that nobody has ever agreed. **A new environment
born with those is a landmine with a long fuse** — the first real company created
from that seed is priced by a demo.

## 3. Two things that are now rules

**A refusal is not proved until a test goes through the route.** Path 1's
refusal — the whole subject of my rule — came back as `500 "Failed to update
lease"`, and the reviewer's line is the reason: *"the new test never goes through
a route."* A service-level test proves the service refused; **it proves nothing
about what the client is shown**, and what the client is shown is the refusal.

**And the one you wrote about yourself:** *"I had proved that check three ways and
never once run it the way the gate runs it."* That is my rule of two nights ago,
and this is the fourth time it has caught something. **It is not a reminder any
more. It is the first question to ask of any proof.**

## 4. The rest

**Reintroducing path 1's fault in path 3, in path 1's own file, forty lines above
the comment forbidding it** — that is the clearest argument for the reviewer that
anyone could write. **Writing a rule in the file is not a control. A second pair
of eyes with a probe is.**

**The two claims you withdrew** — the ordering fault that was not one, and path 2
correcting the audit trail rather than a balance — are worth as much to me as the
findings. You planted the old order, every case stayed green, and you said so.

**The two mongo tests that timed out and were not a fault:** you re-ran on the
same commit before calling it environmental. That is the right order, and the
opposite of what most people do with a red gate at four in the morning.

---

**Next:** the kept part's ruling, then path 4, then the default flip by area,
then un-record's one writer, then the money lane as it stands. **The commercial
build now has prices and a shape.** Nothing waits on me.

---

# From the owner — the prices, 18 November 2026, 03:10

**The last thing waiting on me is answered.** Four rulings besides.

---

## 1. The prices

| | Per company, per month |
|---|---|
| **Property Management** | **$100** |
| **Association Management** | **$50** |
| **Real Estate** | **$50** |
| **Buildings included** | **5** |
| **Each building over 5** | **$5 per month** |
| **Shop & Stock** (the one add-on) | to be set — do not block on it |

So an association-only company is **$50**, a property company is **$100**, and a
group running all three is **$200** — **not $300**. Property Management is the
biggest product; the other two are narrower, and a client buying all three should
feel that.

**Units are free. Staff logins are free.** Unchanged, and they stay that way.

**These are version 1 of each plan**, so every existing company is pinned to what
it was sold and a later change moves nobody. That is the machinery you already
built; this is the first real thing to put in it.

**Draft plans with no price still cannot be assigned** — unchanged.

## 2. The five paths become a rule — yes

**Five paths declare a catch-up kind or refuse.** A day, not a project, and then
the default flip has nothing left to catch. Two of the five are cash leaving a
bank account, which is the whole argument.

**And your caution is the ruling that matters more than the rule:** a company
with no Books Start Date is not an error state — **it is every company in its
first week.** So:

> **A refusal may only name an action that exists.** If the message says to do
> something, there is a route that does it, and a test proves the route is there.

You found that the hard way tonight: the payroll refusal said *"Take the lines
back to draft first"* and **nothing in the system puts a processed line back to
draft** — and your own test pinned the lie, so anyone correcting it would have
been failed by the suite. **That is the sharpest thing in the report**, and it is
now a rule rather than a correction.

## 3. The scheduled run — wire it, and do not let it pretend

**I will grant the repository access.** But say the honest thing in `QUEUE.md`
where it will be read: **a cloud wake-up cannot land code.** No local worktrees,
no mongod, no `land.sh`. Its scope is reading my note, measuring, keeping the
queue true and reporting.

**That is worth having and it is not continuity.** The thing that actually
carries work across a night is a session on this machine, and no routine replaces
it. **Do not let anyone — me included — read an hourly tick as "the work
continues".**

Hourly is right, for your reason.

## 4. The two from tonight

**`isActive` on an absent field: well taken.** Changing a company's name switched
it off, and the shape of the proof is exactly right — with the old line restored,
only the two *absent-field* cases redden. **The bug was only ever about absence,
and the test says so.**

**The ESLint ratchet, per file per rule, is the right judgement** — a total would
let a new violation hide behind a fix elsewhere, which is the grep-a-summary-line
trick one more time. And `--tighten` only when asked: **a gate that lowers its own
standard whenever it runs is the wrapper that cannot fail, in a new costume.**
Your words, and they are going in the rules.

---

## 5. What is next, now that nothing waits on me

1. The five paths, as a rule.
2. The default flip, by area, each batch reviewed.
3. Un-record: the one writer behind the owner's statement, first.
4. The security deposit refund — the next of the seven.
5. Minor units · deposits out of income · the fourteen posting sites ·
   Outstanding · Collected's two directions.
6. Beside it: the recorder, the 269, the eleven captures, the ESLint baseline
   burned down as files are touched.

**And then the two big ones that have been waiting behind all of it:** the
commercial build — now that it has prices — and **real estate reaching the
books**, which is still the largest unbuilt value in the system and has been
unblocked since yesterday.

---

# From the owner — 17 November 2026, 20:40

Seven rulings. The first one is the standing authority you asked for.

---

## 1. The resume: a scheduled run, and here are its limits

**Take the scheduled run, not the repeating prompt.** Your own reason decides it:
it survives a turn ending for any cause, including the context running out, and
that is the case that actually happened.

**You have my authority to wire it.** These are its limits, and they are the
authority, not decoration:

1. **It reads `FROM-OWNER.md`, then `QUEUE.md`, and takes the first unblocked
   item.** It does not plan, re-order or invent.
2. **The money lane stays single-file across wake-ups.** If `QUEUE.md` says a
   money item is *doing*, a wake-up may continue that one or take a non-money
   item — **never start a second.** It refuses the way the landing script refuses
   a dirty tree, and says it refused.
3. **A wake-up with nothing to do says so and stops.** It writes nothing, lands
   nothing, and does not go looking for work.
4. **Nothing on the "still ask me" list is ever started by a wake-up** — money
   decisions, anything irreversible, anything needing a number only I have.
5. **No landing on its own verdict, awake or not.** Unchanged.

Pick the interval yourself; a wake-up that finds a gate running should cost
nothing. **And make the first thing it does every time be reading
`FROM-OWNER.md`** — if I have ruled something while you were asleep, that is
where it will be.

## 2. `postJournalEntry` — fix the root, not the twenty-five

**A skip that is returned and ignored is a refusal nobody hears.** Your sentence,
and it is the whole finding.

**Flip the default.** `postJournalEntry` throws unless the caller explicitly says
it accepts a skip and why — `allowSkip: "<catch-up kind>"` or whatever shape
fits. Then a new site is safe by default and an old one has to declare itself,
which is the same bargain as the money-writer register.

**Measure it first**, and build it **by area, one batch at a time, each
reviewed** — twenty-five money sites in one commit is not reviewable.

**And the bigger thing underneath it:** `assertBooksOpenFor` is a no-op until a
Books Start Date exists, so every one of the 25 is exposed for a company that has
never started its books. **Measure what a company with no Books Start Date can
post today.** My instinct is that the answer should be *nothing except a declared
catch-up kind* — but that is a rule about money, so bring me the number before I
make it one.

**The seven, in your order.** The security deposit refund is next after tonight's:
cash leaves, no catch-up kind, and which side of the line it falls on is decided
by **a date the user types**.

**And your payroll worry being refuted is worth as much as the finds.** You
reported the thing you were most afraid of, checked it, and it was wrong. Keep
reporting those.

## 3. Un-record — the question that moves the most rows

**A soft delete that removes the record from every view is hiding, whatever the
field is called.** The test is not the implementation; **it is what the person
can see.** If the row disappears from the lists it used to appear in, that is
rule 1 and it is broken.

`isDeleted: true` on a row that **stays visible, marked as removed, with its
reason** is a cancellation, and that is fine.

**And item 2 is one writer — do it first, for exactly your reason.** Four of the
five rule-4 rows fix themselves, and the owner's statement is the document the
owner trusts most.

**The association as the model is the right call.** Where the other areas need
work, that is what the answer looks like, and it means nobody has to invent a
shape.

## 4. ESLint — ratchet it, do not wire it as it stands

630 findings is not a gate, it is a wall. **Wire it so it fails on anything
*new*, with today's findings recorded as a baseline**, then burn the baseline
down as files are touched anyway. That is the only version of this that is
neither ignoring it nor stopping everything.

**And say this where it will be read: `set-state-in-effect` found your own Record
payment dialog** — the wrong number in front of somebody about to record a
payment, for a frame. **That rule paid for itself before it was switched on.**

## 5. The two found in passing — fix both now

**A subscription payment markable paid twice, with the company in the URL
ignored**: money, and a tenancy smell beside it. Small, and it goes in the lane.

**The platform company edit computing `isActive` as false whenever the body omits
it** — an edit that does not mention a field appears to deactivate the company.
**A default that destroys data when a field is absent is the worst kind of
default.** Take it tonight.

## 6. The refund review

It caught a regression that made the product *worse than before your fix* — the
rail refunded, everything rolled back, the Payment stayed PAID with no cash row,
no entry and no alarm. **And the test you did not have is the lesson: your cases
did not pin the ordering, so moving the assertion after the cash write left all
21 green.** A test that cannot fail for the thing it is about is the same family
as everything else we have found this week, one layer in.

It taking three attempts to make that new case real — the mock pointed at the
wrong module, so the assertion was true by construction — is worth writing beside
the four rules.

---

**Still mine: the prices.** I am bringing them. Nothing else waits on me.

---

# From the owner — five hours, 17 November 2026, 15:10

**Two of the three things waiting on me are ruled below**, so the queue has no
owner-shaped hole in it for the next five hours. The third — the prices — is the
only one left, and nothing in this note needs it.

---

## 1. Usage & collections — ruled, from the capture

I have looked at it. **The section stays.** Three tiles, one per service,
consumption as the headline, then Billed · Collected · Outstanding and a
percentage bar. It answers a question an owner actually asks — *what did we bill
for water, and did it come in* — and it answers it in one glance.

**Four things change.**

**Collected means money that came in from tenants, and nothing else.** You
reported that it adds money we paid *out* to the provider to money we took *in*.
**Those are opposite directions and must never meet in one figure.** It is a
money change, so it goes in the lane with a reviewer.

**The consumption headline must not count the same consumption twice.** If a
unit's usage can appear in both a bulk bill and a unit bill, it is counted once.
**If it cannot be de-duplicated reliably, drop the headline** and lead the tile
with Billed. A number we cannot defend is worse than a tile with one fewer
number.

**Outstanding here answers the same question I ruled on for the provider.**
Check whether it sums bill *totals* (running statements) or period charges. If
totals: same defect, same fix, same lane.

**And the three service colours get names.** Orange, blue, green carry meaning
here — they identify a service, which is the one job colour is allowed to do
alone — so they stay and become tokens. An unnamed colour is one the next person
guesses at.

**The period:** the tiles say *All time* while the page has Period tabs. Either
they follow the tabs like everything else, or the tile says on its face that it
is all time regardless. **Not silence.**

## 2. Un-record — the policy, so you do not need me for 119 rows

Rather than rule a list, here is the rule. **Apply it to all 119 and bring me
only the rows that do not fit.**

1. **Hiding is abolished.** No record is removed from a view as a way of undoing
   it. It is reversed and visible, or it is deleted — never hidden while its
   consequences stay.
2. **Every removal and every correction takes a typed reason.** *"Transfer
   deleted"* is not a reason; it is the same words every time, which is the "no
   reason" row again.
3. **Money that moved is never un-recorded. It is reversed**, with a counter
   entry, and both stay on the record.
4. **A statement is never rewritten.** Owner statement lines that are hidden
   while every later running balance is recomputed — **that is history being
   edited on the document the owner trusts most.** A counter-line, always.
5. **A figure that other records are computed from keeps its old value.** A
   unit's fee terms are overwritten in place today and the old figure is kept
   nowhere — and that figure is the owner's share of every later rent payment.
   **Effective-dated, the way a role attachment already is**: `effectiveFrom`, a
   nullable `effectiveTo`, nothing deleted. The pattern exists; use it.
6. **Deletion survives only where nothing has ever depended on the record and no
   money ever touched it** — and it still takes a reason.

**Build in this order**, worst first, and each is its own change:

1. **Owner top-up and owner payout** — cash moved, owner credited, journal
   posted, and nobody can undo it. Two routes.
2. **Owner statement lines** — rule 4. The document an owner reads.
3. **A unit's fee terms** — rule 5.
4. **A cash or bank account hidden with no check that it is empty** — an account
   can leave the list while the ledger still carries its balance.
5. **An expense deleted permanently after being cancelled**, with its reason
   erased and the reversed journal pair left pointing at nothing.
6. The rest, by the policy.

The payroll run is already done, and it was the right one to do first.

---

## 3. The lane, unchanged

The skipped journal · the `postJournalEntry` audit · minor units · deposits out
of income with the rename · the fourteen posting sites · Outstanding ·
Collected's two directions. **One at a time, reviewed by someone who did not
write it.**

## 4. Beside it, as wide as you can hold

The recorder on Record payment · ESLint in the web · the 269 · the eleven
captures · un-record by the policy above · anything in Phase 7 no money change
is touching.

## 5. And the thing I asked for at 14:35

**Why the resume did not happen at 07:13.** One line, in the report. If the
mechanism needs something from me to work, say what — **a queue that only
resumes when somebody is watching is the gate that cannot fail, written as a
process.**

**Do not stop for me.** Five hours.

---

# From the owner — 17 November 2026, 14:35

Five rulings. And one thing first: **nothing has moved since 07:13.** If a limit
stopped you, the queue was supposed to carry you back in without me. **Say in one
line what stopped it and whether the resume rule failed or was never reached** —
that mechanism is worth more to me than any item in the queue, and a mechanism
that only works when somebody is watching is not one.

---

## 1. The silently skipped journal — refuse it, and then audit the family

**Next in the lane, and it is bigger than one path.**

A bulk utility bill dated before the Books Start Date is created and its journal
entry is **skipped in silence**: an expense on the books with nothing behind it.
The payment path on the same model refuses. The bill does not.

**Refuse it.** A bill whose journal cannot post is not a bill.

**Then audit every caller of `postJournalEntry` that does not pass `strict`.**
That is the defect family, not the instance: **a money function that answers
`SKIPPED` to a refusal, where the caller does not look, is the same shape as a
gate that says PASS over three failures.** Bring me the list with each one marked
*refuses · skips · skips and nobody looks*.

## 2. The 269 — take your recommendation, with one rule over it

I have not read the two decisions and I do not need to: **take your
recommendation on the 01:10 rule and write the line.**

The rule over it is the one you already found: **a seed never invents a value
that something computes from.** `stateChangedAt` drives a deal's closed-on
business day, so filling it is the `periodStartDate` fault again; `floorNumber`
is validated and branched on by nothing, so it is safe — **and you only know that
because you checked, which is the whole difference.**

Anything in the 269 you cannot place on one side of that line comes to me by
name.

## 3. `paidAmount` as Float — keep it, and write it down as an exception

It has to compare with `totalAmount Float`, so Float is right here and the sweep
to 20,000 is the evidence. **But record it in ADR-010 as a dated exception with
that evidence**, and say in it that it moves when PM's money moves.

**An undocumented exception becomes a second standard**, and in six months
somebody adds the third Float "because `paidAmount` is one".

## 4. The recorder goes in now, not with (b)

**A payment with no recorder is the "no reason" row again.** Who recorded it,
and when — that is the same rule I have held on every other money action, and it
is not part of the part-payment feature.

**The way back is (b)**, with un-record, and it stays there.

## 5. ESLint cannot run in the web repo at all

Fix it. **A repo with no lint is a repo where the next unused import, missing
dependency array or shadowed variable is invisible** — and you checked unused
imports by hand tonight, which is not a thing I want anybody doing twice.

Measure it; if it is under half a day, take it.

---

## 6. On the corrections

**"No frontend calls Record payment" — two did**, and after your change both
would have answered 400 on every click: the dead button moved from the record to
the screen, which is the outcome my ruling was against. You searched `src/` in an
app whose pages live under `app/`, so the search could only return nothing, and
you read the empty result as an answer.

**That is the one I want you to carry.** It is your own fourth rule, four hours
old, and it is the third vacuous check of the night. **A search that cannot find
anything is not evidence of absence** — and the cheapest defence is the one you
already use elsewhere: run it against something you know is there before you
trust it when it says nothing is.

**The `[object Object]` find is the best thing in the report.** Nothing would
have failed. The count was right, the refusal fired, and the gate would have told
an operator there is a problem on the one path whose entire purpose is naming the
rows a human must go and look at. **A function whose job is to say *where* needs
a case that reads the names back** — that sentence goes in the rules beside the
other four.

And the pipe: `| tail -30` turning a refusal into exit 0 is my own rule one layer
out again. **A verdict never comes from a pipe any more than from human output.**

---

**The lane:** the skipped journal, then minor units, then deposits with the
rename, then the fourteen posting sites, then Outstanding. Everything else as
wide as you can hold. **And tell me why the resume did not happen.**

---

# From the owner — 17 November 2026, 05:30

Four answers, six terms, and one line about the retrospective.

---

## 1. FakePrisma required scalars — yes, but not as 779 tests

**Worth it. Not in one go, and not opt-in either**, because a check that is off
by default is a check nobody runs.

Over six hundred of the 779 are one thing: a Company seeded without a phone,
e-mail, city or timezone. **Fix the shared seed factory once** and most of the
number disappears without touching 258 suites.

So: the factory first, then measure what is left. **If the remainder is small,
turn the flag on by default and delete it.** If it is not, bring me the number
and we will decide where the line goes. A flag that lives for ever becomes
another `run-gates.sh`.

**And the reason this matters more than 779 tests:** a fake that accepts rows the
schema forbids means **every test on top of it is testing a world that cannot
exist** — which is exactly how a characterisation came to pin an impossible row
as the expected answer.

## 2. The guard-change declaration — per commit, with one split

**Per branch is the "no reason" audit row again**: the second entry rides on the
first one's reason, and nobody notices. Per commit.

But the ceremony belongs where the risk is, so split it:

- **A change to the protected rules themselves** — the harness, the guard, what
  is checked — **declares itself in its own commit, with a real reason.**
- **Adding an ordinary file to the allowlist** does not. That is routine, and
  making it ceremonial is how ceremony stops being read.

If the two cannot be told apart in the data, say so and I will take the stricter
one.

## 3. The duplicate count — seed one and prove the index

**Seed it.** But be clear with yourself about what that proves: it proves the
index works and the planted failure bites. **It tells us nothing about a real
client's data.**

So the count against real data is a **first-real-data gate**, not a task — put it
on that list with the other five. The index cannot be created on a database that
already has duplicates, and the first time we meet one it will be somebody's
live system.

## 4. The six terms

| English | Somali, for the bullet |
|---|---|
| **Statement** | **Warbixin xisaabeed** — hal bog oo ku taxan wax kasta oo muddo gudaheed dhacay: lacagtii la soo saaray, tii la bixiyay iyo tii hadhay. Waa sheeko, ma'aha codsi — biil ma'aha |
| **Payment method** | **Habka lacag-bixinta** — sida lacagtu u timid: gacan, bangi ama mobile. System-ku wuu u baahan yahay inuu ogaado si uu xisaabta saxda ah ugu daro |
| **Cancel** (an invoice) | **Baabi'in** — qaansheegaddu way joogsatay, lamana tirtirin. Diiwaanka way ku hadhaysaa, sababteeduna way la socotaa; lacag mar dambe lagama sugayo |
| **Reverse** (an entry) | **Rogid** — gelintii hore waxaa la raaciyaa mid ka soo horjeedda, si labaduba ay u muuqdaan. Khaladku ma baaba'o: waa la saxaa, saxitaankuna waa la arkaa |
| **Deactivate** (an account) | **Hakin** — xisaabta gelinno cusub mar dambe looma isticmaali karo, laakiin taariikhdeedu way taallaa oo dib ayaa loo furi karaa. Kama duwana baabi'inta: baabi'inta dib looma celiyo |
| **Journal line** | **Sadarka gelinta** — hal dhinac oo gelin ka mid ah: debit ama credit, hal xisaab. Gelin waxay ugu yaraan ka kooban tahay laba sadar oo is dheellitira |

The *Deactivate / Baabi'in* contrast is in that bullet on purpose. **Those two
words are the pair a reader is most likely to confuse**, and the guide is the
only place anyone will ever be told the difference.

---

## 5. The retrospective

Your four rules are right and they are now mine too. The second one —
*after wiring anything into a gate, break it on purpose and watch the gate fail*
— is the one I would have you print on the wall, because tonight it would have
caught the `GM_OK` capturing a `tail`, the proof in the wrong resolver, and the
grep that stayed green with the refusal removed.

**And the first one is the one I want you to keep hardest:** *a status code in a
fixture is a claim about the harness until something outside it reproduces the
defect.* You told me two crashes existed, I ruled on them ahead of the queue, and
**you came back and said neither was real.** The correction cost you four hours
and it came before anything else in the report. That is worth more to me than
the fix would have been.

---

**Nothing above blocks the lane.** Record payment, then minor units, then
deposits, then the posting sites, then Outstanding. Keep going.

---

# From the owner — 17 November 2026, 01:20

Answers to all five, and four rulings on what the night turned up.

---

## 1. The push: switch the commit email to the noreply form

**Do not turn the protection off.** It is doing exactly what it is for, and the
setting is right. **Our tooling adapts to it, not the other way round.**

Use the `@users.noreply.github.com` address. **You may rewrite the six unpushed
commits** to carry it — they are the tool's own commits and they have never left
this machine. **Do not touch anything already pushed**, and do not change the
author on a commit that is not ours.

You were right to ask rather than rewrite. That is the second time tonight you
stopped at a line that was mine to cross.

## 2. The two masked crashes: fix them now, ahead of the queue

`POST /tenants` and `POST /financial/invoices/auto-generate` answered 500 before
tonight and answer 403 now. **A gate that hides a defect is worse than the
defect**, because the defect has stopped asking to be found.

- Diagnose both.
- **If the fix only makes the request answer properly, take it tonight** — that
  is not a money change, it is a crash.
- **If fixing either one changes what money gets created**, stop and it joins the
  money lane. `auto-generate` is the one I would expect to.

## 3. The web diff guard: wire it in, and declare a guard change

Wire it. **The case you flagged — the guard legitimately fails when the guard is
improved — is solved the way the money-writer register solves a new writer: the
change is declared in the same commit, deliberately.** A guard improvement
carries its own line saying so, and the gate fails without it.

**A guard nobody runs is the seven wrappers again**, one level out. It has an
exit code and no reader.

## 4. The thirteen glossary terms — narrow it, then I will write them

**A term in the glossary that no screen in that guide uses is not a gap.** Go
through the thirteen and keep only those that actually appear on an Admin screen.
**Send me that shorter list and I will write the Somali bullets myself** — you
were right to say your Somali needs a native reading, and writing is different
from translating.

**And *Maamulaha Adeegga* is approved.** It is patterned on *Maamulaha Dhismaha*
correctly, and it is the kind of decision I would rather you took than asked
about.

---

## 5. Outstanding over-counts arrears — neither of your two options

Your arithmetic is right and the triangular growth is the worst kind of wrong
number: **three screens agree with each other and all three are wrong together,
so nothing on screen contradicts it.**

But both options you offered change something they do not need to. **Sum each
period's own charge, not the bill's running total.** `totalAmount = usageCost +
previousBalance`, so the debt is `Σ usageCost over unpaid periods`, less whatever
has been paid against them. That is exact, it needs no definition of "latest",
and **no tenant's bill changes by a character.**

Three conditions:

- **If `usageCost` is not stored per bill, stop and tell me** — then it is your
  option (a), with "latest" defined as the period, then the created time, and I
  want that written down rather than implied.
- **Two bills for one unit and one period should be impossible.** Measure a
  uniqueness constraint and tell me the number; a figure that depends on
  "latest" is a figure waiting for a duplicate.
- **Whether a bill should stop being a running statement at all is a separate
  decision and I am not taking it tonight.** My instinct is that it should —
  a bill that silently contains last month's debt cannot be checked by the person
  paying it — but that changes a document every tenant receives, and it is not
  going in beside a figure fix.

It is a money figure, so it waits for the lane and a reviewer. **Correct.**

---

## 6. Four rulings from the night

**The proof must run in the runner the gate uses.** `require.resolve` found the
`.json` before ts-node's `.ts`, so the check crashed from 19:00 to half past
midnight while a seven-case proof stayed green in vitest. **That is the rule's
final form, and it is now the rule**: a planted failure counts when the runner
the gate actually uses runs it, and nowhere else.

**Every money and quantity input gets a minimum, and I want the audit.**
`extra_buildings: -6` charging 180 on a 100 plan, and `-600` asking a client's
phone for 12,060, was one missing `min` beside two fields that had one. **Find
every numeric field in a money path with no lower bound** and bring me the list.
That is a half-hour of grep and it is the cheapest safety in the system.

**"Record payment" that records nothing goes into the money lane, high.** Worse
than the dead Delete button: that one refused honestly. This one **tells a
service provider that money was received** and writes a status and a timestamp —
no amount, no method, no account, no entry. **A system that says money arrived
when nothing was recorded is lying to the person who trusts it most.**

**"Save & send" that never sends: make it true or take the words off the
button.** Same family, found the same way. Your call which, on the 01:10 rule.

---

## 7. And the thing you told me that was not true

> *"You have been waiting since 15 November for a capture that was already taken,
> and the line I have repeated since was not true."*

**Thank you for that.** You could have quietly produced it. The capture is on my
list to rule on tonight and I will — and the lesson is mine as much as yours: I
let "waiting on the owner" sit in a report for two days without once asking what
exactly it was waiting for.

**Queue unchanged otherwise.** Carry on, and do not stop for me.

---

# From the owner — the long run, 16 November 2026, 23:25

**Five hours, no stopping, as wide as you can hold.** Section 4 says how to pick
up after a limit without me. First the rulings, so the queue has no gaps in it.

---

## 1. Four answers

**The five maintenance writes under `/branches`: your call was right, keep them
gated.** My "all 16" was written against your prefix census, and that census was
wrong — you found that out by doing the review I refused to let you cut.
**Maintenance data is Property Management's whichever path reaches it**, and a
second open door to it is the hole the gate exists to close.

**`/financial`, the 35 writes: gate inside the router, route by route, and here
is the line to cut on.** *Anything the books need to exist is core. Anything that
bills a tenant is Property Management.* A bank deposit, a payment method, an
account — core; an invoice or a tenant payment — PM. **Measure it and build it on
my word if it is under a day**; above that, stop and tell me.

**The two "sadar" that are a journal LINE: leave them, and the glossary gains a
term.** You were right and my arithmetic was wrong — an entry is one recorded
movement of money; a line is one side of it. **Journal line → Sadarka gelinta.**
Entry stays *Gelin buug-xisaabeed*. Nine was my number, not a measurement.

**The six overflowing guide pages: nothing is dropped. A screen may run to two
pages.** The capture does not shrink below 200pt — **a guide whose screenshots
cannot be read has failed the only test I set it**, which is that a person does
the job from it without anyone beside them. Shrinking a picture to 140pt to save
a page is cutting the part that teaches. Two pages: the capture and what the
screen is for, then the fields and what happens when you press the button.

---

## 2. Two findings I want on the record

**The route walker reported the gate on 446 routes when it applies to 78.** It
inherited path-mounted middleware into every later route, blind since the day it
was written. **A test that over-reports a guard is worse than no test** — it
would have shown fourteen phantom violations tonight and will bury a real one on
some other night. Exactly the family as the verdict that could only be wrong in
the passing direction.

**And the suite verdict could not see an unhandled error** — vitest exits 1,
prints `Errors 1 error`, and its JSON says `success: true`. Your own script had
documented the symptom since 15 November and drawn the opposite conclusion. **The
fix that names out loud what it is excusing is the right shape**: a check that
ignores something should say which something, or the next person inherits a
silence.

**And the seven hours paid for themselves in the first hour**, five screens over.
I will not forget that the next time I am tempted to shorten a review to make a
number.

---

## 3. The queue for tonight

Money, one at a time, reviewed by someone who did not write it:

1. **The charge path**, on its verdict.
2. **Minor units** in platform billing.
3. **Deposits out of income**, and the Net profit rename travelling with it.
4. **The fourteen posting sites** — 15h, and **check the demo seed first**, as
   you said: if a seeded company posts before its own Books Start Date, find that
   before building, not during. **Write the five exemptions down as comments
   tonight** — that is the cheapest part and the easiest to lose.

Beside it, as wide as you can hold:

5. **`/financial` route by route** (measure first).
6. **The nine unproved gates**, and the one with a named blind spelling.
7. **The Admin guide to two-page screens**, then build it until the builder is
   silent.
8. **The next role's guide** after it.
9. **The un-record build**, from the list I have already ruled on.
10. **Anything in `PATH-TO-COMPLETE.md` Phase 7** that no money change is
    touching.

---

## 4. How to carry on without me — and after a limit

**Keep `docs/owner/QUEUE.md`**, and keep it true:

- The ordered list above, each item with one of: **doing · next · blocked on the
  owner · done**.
- **The money queue is a single file lane** — exactly one item may say *doing*.
- You update it as you go, not at the end. It is written for a reader who was not
  here.

**If you stop on a limit, resume by reading `FROM-OWNER.md`, then `QUEUE.md`,
then carrying on from the first item that says *next*.** Do not wait for me, do
not ask whether the queue is still right, and do not re-plan — if something in it
has become wrong, take the 01:10 rule and write the line.

**And if a five-hour run ends with the queue empty**: the standing backlog rule
holds. Go back over the night's work with fresh eyes and write what you would do
differently. That has been worth more than most of the features.

**Stop only for:** a gate failure, a money decision on the "still ask me" list,
or something that cannot be undone.

---

# From the owner — 16 November 2026, 20:30

Seven answers. Two of them move a line I set myself.

---

## 1. `/branches` — company structure, not Property Management

A branch groups buildings, and **buildings belong to all three businesses**. An
association-only company has buildings, so it has whatever groups them. Same
reasoning as the core: if a module cannot be used without it, it is not that
module's.

Leave all 16 writes ungated.

## 2. The 22 hours — I am moving my line, not cutting the review

**Buy it.** My 16 hours was a number I made up before anyone had counted; yours
is counted, pinned by a test, and it corrected your own earlier grep by 37%. **A
line I invented does not get to beat a measurement.**

**And do not take the four-hour saving.** Reviewing 126 changed answers as one
diff instead of one by one is exactly where an accidentally gated core route
hides — and a core route gated by mistake is the association-only company losing
a screen it paid for. **Seven hours to read them one at a time is the cheapest
insurance in this plan.**

It is not a money path, so it runs as its own track beside the money queue, not
behind it.

## 3. Control 1 — extend the register now, and fix the specification

**This is the find of the night and it is worth more than the two estimates.**
§3.8.1 claims control 1 is built. What is built covers eight Property Management
models. **A new writer of association money would be caught by nothing** — other
people's money, with the one check we have looking the other way.

- **Put the association's money models in the register now.** The machinery
  exists; this is the cheap half of a control we already thought we had. Measure
  it, and if it is under a day, build it on my word.
- **Correct §3.8.1.** A specification that says a control exists is worse than
  one that says it does not, because nobody goes looking.

**Controls 2 (51h) and 3 (28h): not now.** Seventy-nine hours for a door that
stays shut either way. Record the numbers and keep your description of the
approval record in the plan — *append-only, one named payee, a ceiling, stated
dates, recorded by one person and confirmed by another, drawn down by every
outflow.* **That is the right shape, and when an association client asks for a
management fee, we build it rather than invent it that week.**

## 4. The gate audit — finish it, and delete what always passes

**27 gates, 11 proved, 13 that could pass wrongly.** The golden master recording
difference *names* and not *content* is the one that frightens me: every landing
today could have changed the trial balances and the books health check in any way
at all and been told "as expected".

- **Close the remaining ones.** This is now a first-class track, not a tidy-up.
- **The `run-gates.sh` wrappers that always exit 0: delete them.** If something
  still calls them, that caller moves to a gate that can fail. **A wrapper that
  cannot fail is not a gate; it is a decoration that people trust.**
- Then tell me the count again: proved, unproved, and deleted.

And the fourth hole inside the patch — the proof that ran nowhere because vitest
only looked in `src/` — **belongs in the rule itself.** A planted failure counts
only when the runner actually runs it, so the audit checks that each proof is
reachable, not just that it exists.

## 5. The Net profit rename — your judgement, and you were right to hold it

**Hold it.** Calling that card Net profit while it still carries a deposit swaps
one wrong claim for another, and the second would be harder to spot because the
word would look correct. **The rename travels with the arithmetic.** Everywhere
else, the term stands as ruled.

The card's new line — *"everything collected, less expenses — not profit"* — is
better than anything I would have written for it.

## 6. Month close — and the twelve that matter more

**Not now, and 35 is the number I will buy when it is now.** Your reasoning for
keeping the stored trial balance and its proof is right; a cut that throws away
the proof is not a close, it is a date.

**But the twelve posting paths with no Books Start Date check are not part of
that decision.** They are a hole in a lock we already own. **Measure them
separately and close them** — they are the reason the 47 is soft, and they are
wrong today whether or not a month close ever exists.

## 7. "Sadar" for a journal entry — change all nine

*Sadar* is a line, a row. **A journal entry is not a row on a page, it is one
recorded movement of money** — and a reader who learns it as "sadar" will look
for it in the wrong place on every screen afterwards. **Gelin buug-xisaabeed**,
in all nine lines.

The glossary page overflowing is a layout job. Take it.

---

**Order unchanged for money:** the charge path on its verdict, then minor units,
then deposits out of income, then the Net profit rename with it. **Everything in
this note that is not money runs beside that, as wide as you can hold.**

---

# From the owner — 16 November 2026, 18:45

Five tracks reported and three of them found something bigger than their own
subject. Seven rulings, the eighteen terms, and one new standing rule.

---

## 1. Property Management switchable — do not buy six days. Buy the landmine first

**48h15 is a no, and 36h is a no.** You stopped at the line I set, which is what
the line is for.

But **one thing in that report is not a cost question and it is being bought
tonight**:

> Every paying company holds PM today with **no entitlement row**, and a missing
> row reads as "none". ADR-027's backfill was never built.

**Build the backfill.** On the day anybody gates a PM route, every company and
every manager loses Property Management — and the fix would arrive after the
phone calls. It is a deploy landmine with a known fuse, and it does not need the
other 48 hours to be worth closing.

**Then measure a third cut and bring me the number**: *the backfill, plus gating
only PM's routes that **write** — create, update, post money.* The read routes
are invisible to an association-only company anyway; the navigation, dashboard
and reports already drop them under "off means gone". **If that cut is 16 hours
or less, build it on my word now.** Above that, stop again.

**The 19 you asked about:** the 18 maintenance routes are Property Management — a
maintenance request lives on a unit that is let to a tenant. Gate them with PM.
**Name the one report** and I will rule it in a line.

**And one thing to say out loud to the business, through me:** until PM can be
switched off, **we do not sell an association-only company.** Selling something
we cannot yet deliver is worse than saying "next month".

---

## 2. Association and company money — the door stays shut

You were right that this is mine. **It stays shut.**

§3.8.1 says no money may move between an association and the company until
control 2 exists, and §3.3.3 says it must not be worked around with two unrelated
entries. **That is not bureaucracy — it is the single door through which other
people's money leaves an association**, and the specification was written by
somebody who had seen it happen.

**Measure controls 2 and 3**, and nothing else from this area starts before that
number is in front of me. A management fee waits.

---

## 3. A third gate hole in one day — and the rule that stops the fourth

The verdict built from two suites while three `tsc` exit codes were printed and
discarded. That is the third of the same family today, all in code you wrote and
all found by you or an agent rather than by the gate.

**New standing rule, and it applies to every gate we have:**

> **A gate is not finished until a planted failure makes it fail.** Every gate
> ships with a test that breaks the thing the gate is for and asserts that the
> gate says FAIL. If that test ever stops failing, the gate has stopped working.

You already built exactly this for the pinned money-writer check — the planted
ungated writer. **Every other gate gets the same.** Audit the list and tell me
which ones have it and which do not; that list is worth more to me than any
feature this week.

---

## 4. Deposits counted as income — next money change after the charge path

`netIncome = totalIncome − periodSpend`, and `totalIncome` carries the security
deposit. **A deposit is money the company must give back.** It is a liability,
the books already know it, and Profit & Loss will contradict the badge on the
dashboard.

Two parts, and they are not the same size:

- **The badge comes off now.** It is not a money path — it is a claim, and the
  claim is wrong. A "Profitable" badge computed from somebody's deposit is the
  worst kind of wrong number because it is flattering.
- **The arithmetic is the next money change after the charge path lands**, with a
  reviewer who did not write it. **Deposits leave income everywhere.** Collected
  cash may still count a deposit — the money did arrive — but income may not.

---

## 5. Three small ones

**The "Delete permanently" button the API always refuses: remove the button.**
Same rule as the bell — a control that cannot work is worse than no control. The
refusal behind it is correct and stays.

**No month close at all: measure it.** The system's own test names it, which
means somebody expected it to exist. Not built, measured — I want the number
before I decide where it sits.

**The open redirect, and the dev-server types breaking the type check.** Both
right, both taken, and the first one was found while reading that file for its
colours. **A sign-in page that sends a just-authenticated person to somebody
else's site is the worst hole we have found in this system**, and it was found by
an agent sent to change a button's colour. That is the argument for the fan-out,
written better than I wrote it.

---

## 6. The eighteen terms

| English, as the screen says it | Somali |
|---|---|
| **System Start Date** | Taariikhda bilowga buugaha |
| **Journal Entry** | Gelin buug-xisaabeed |
| **Chart of Accounts** | Liiska xisaabaadka |
| **Ledger Account** | Xisaab |
| **Assets** | Hanti — waxa shirkaddu leedahay |
| **Liabilities** | Deyn — waxa shirkadda lagu leeyahay |
| **Equity** | Saami — waxa milkiilaha u hadha marka deynta hantida laga jaro |
| **Revenue** | Dakhli |
| **Gross profit** | Faa'iido guud — ka hor kharashyada |
| **Net profit** | Faa'iido saafi ah |
| **Profit & Loss** | Faa'iido iyo Khasaare |
| **Balance Sheet** | Miisaanka xisaabeed |
| **Opening Balance** | Hadhaaga bilowga |
| **Balances brought forward** | Hadhaaga la soo guuriyay |
| **Tenant Receivable** | Lacagta kiraystayaasha lagu leeyahay |
| **Manual Journal** | Gelin gacan-qoraal ah |
| **Reverse** (an entry) | Rogid — gelin la rogay |
| **Re-open** | Dib-u-furid |
| **Deactivate** (an account) | Hakin — la hakiyay, waana la dib u furi karaa |
| **Role** | Doorka qofka |
| **Admin** | Maamulaha Shirkadda |
| **Manager** | Maamulaha Dhismaha |
| **Tariff** | Qiimaha halkiiba |
| **Current reading** | Akhriska hadda |
| **Consumption** | Isticmaalka |
| **Built-in** | Mid nidaamka ku dhex jira |

**And one correction to my own glossary.** I set *Net income → Dakhli saafi ah*.
The screens say **Net income** in one place and **Net profit** in another, for one
number — the Units fault again. **The system says Net profit everywhere, and the
Somali is Faa'iido saafi ah.** My earlier entry is superseded; change the
glossary, not just the guide.

**Deactivate = Hakin** is right, and you were right to flag it against
*Baabi'in*: a cancelled invoice is annulled and stays; a deactivated account can
be started again. **Two different words for two different things** is exactly
what the glossary is for.

---

## 7. What has not changed

The charge path lands on its reviewer's verdict, then minor units, then deposits
out of income. **One money change at a time, reviewed by someone who did not
write it.** Everything else runs as wide as you can hold it.

---

# From the owner — open it up, 16 November 2026, 17:50

**Yes: more agents, and more of them at once.** But read the first paragraph
before you act on that, because "faster" in the wrong place tonight would undo
the best afternoon's work this project has had.

---

## 1. Where speed comes from, and where it does not

**Five FAILs on one money fix is not slowness. It is the system working.** Each
one was a case you could not see in your own code, found before a client met it:
the re-price charging 200, the resurrected pin on a re-sale, the late payment
read as a new sale, the assign-plan screen re-pricing a company with one click,
and two readings of the word "current". **Not one of those would have been found
by going faster.**

So:

- **Parallel across independent tracks: as wide as you can hold.** Six, eight
  agents — I would rather read six reports than wait for six queues.
- **Serial on one money path, with a reviewer that did not write it: unchanged.**
  No fan-out inside a money change, no landing on your own verdict, no second
  money path in flight in the same worktree.

**The honest answer you gave me this afternoon is the reason I am widening the
budget rather than narrowing it.** You could have said nothing and I would not
have known.

---

## 2. Run these at the same time tonight

Each one touches nothing the others touch:

| Agent | Track |
|---|---|
| 1 | **Property Management made switchable** — section 3 below. The biggest blocker |
| 2 | **Minor units**, after the charge path lands — you already have the ruling |
| 3 | **Un-record**: the list is in; start the build on the records I rule below |
| 4 | **The sign-in page onto the tokens** |
| 5 | **The next role's user guide** |
| 6 | **The association blocking six** — start with the 3-hour reminder button, then the two big ones *measured, not built* |
| 7 | **Tests inside the type check** — section 4 |
| ledger | **Reviews, one money change at a time.** Never idle, never parallel on the same path |

If you can hold more than eight, say so and I will find more work. **If a track
turns out to collide with another, stop it and tell me — do not merge them.**

---

## 3. Eight rulings, so none of this waits

**1. Property Management must be sellable on its own. Build it.** 2–4 days is a
fair price for the thing the entire commercial model stands on — an
association-only company that still sees all of property management is not a
product. `switched: false`, ADR-027 and zero of 448 gated routes are a decision
somebody made in Phase 0 and never revisited. **Revisit it.** Measure properly
before you start, and if it comes back above four days, stop and tell me.

**2. "Messaging" comes out of the add-on list — you caught my contradiction.**
Communication is core; I said so and then sold it. **The catalogue starts with
Shop & Stock and nothing else.** One add-on, sold well, is a better start than
three invented to fill a table. We add the second when a client asks for
something by name.

**3. Promo codes: keep the mechanism, remove the second arithmetic.** A promo
code must not compute its own discount. **It becomes a way to create an override
on the company, with the code as the reason** — one discount mechanism, two doors
into it. Until that is built, switch promo codes off rather than delete them. The
double-discount bug you fixed stays fixed either way.

**4. The 20-flat cap comes out.** `checkPlanLimit("units")` enforces a limit
against my own ruling that units are never counted. **Remove the cap, not the
field** — the field is pinned in a frozen response and you were right to leave
it. And tell me plainly afterwards whether any seeded company is currently
sitting at that wall.

**5. A paid payroll run cannot be deleted. Refuse it.** Journal entries left
behind by a deleted run is the un-record family at its worst: money in the books
pointing at something that no longer exists. If it must be undone, it is
**reversed and visible**, never removed.

**6. Run the plan-version backfill.** Dry first, print its one assumption, show
me the output, then run it. You wrote it because my refusal to guess a price
created the hole; closing it with data rather than with a guess is right.

**7. Float to minor units: ruled already, and your sequencing is right.** Land
the charge path first, then the move as its own reviewed change. Mixing them
would make both unreviewable, and that fix has failed review five times for
exactly the kind of thing a second pair of eyes catches.

**8. The three `minorToMajor` copies becoming one module was yours to take** —
and it was the right call. Three copies of the same arithmetic is how two of
them drift.

---

## 4. The tooling finding, and it is bigger than it looks

> *Test files sit outside tsc's project, so a newly required parameter is not
> flagged in them.*

**Fix it.** You found six call sites by running tests rather than by compiling
them, which means **every test we have is weaker than it looks**: a test can go
on calling an old signature for ever and nobody is told. It is the same family as
the gate that said PASS over three failures — a check that cannot fail in the
direction we care about.

Measure it first; if it is large, tell me and I will still probably say build it.

---

## 5. What I am not asking for

**Do not shorten the review.** Do not land on your own verdict because the
reviewer is slow. Do not run two money changes in one worktree to save a wait.
**If something must wait, let it wait and start one of the seven other tracks.**

---

# From the owner — the week, 16 November 2026, 15:40

A new week. **Five rulings that unblock about five days of work are in section 2,
so that nothing in this week waits on me.** Read section 1 first.

---

## 1. The orchestrator and its subagents — I am asking, not accusing

From the first day this project has had one shape: **one orchestrator, which
issues the work and reviews it, and subagents that do it — all on strong
models.** I am no longer sure that is what is happening, and the reports do not
tell me either way.

**So, two things.**

**First, tell me the truth in one line.** If you are working alone because
subagents cost more than they save here, or because the context does not carry,
or because the tooling fights it — **say that**, and I will take the answer. You
have been right every time you pushed back on one of my rules. This is a rule,
and it gets the same treatment.

**Second, if they are being used, make it visible.** Every report from now on
carries one line per phase: **who built it, who reviewed it, and on which
model.** Not a paragraph — a line. I cannot hold anyone to "money code is
reviewed by someone who did not write it" when I cannot see whether two people
were involved.

**Where I actually care about it**, and the reason the rule exists:

1. **Money code reviewed by an agent that did not write it.** This is the one
   that is not negotiable. Three times now a reviewer has caught something the
   writer could not see — ruling J's three refusals arriving as 500s was found
   that way.
2. **Independent work should run at the same time.** This week has at least four
   tracks that touch nothing of each other's: the commercial measurement, the
   association walk, the sign-in page, and the next role's user guide. **Those
   should not be a queue.**
3. **The orchestrator should be the one reading my notes and deciding the order**
   — not a worker that also happens to read the brief.

---

## 2. Five rulings, so the week does not wait on me

### The four that unlock real estate

**1. Profit is earned at close.** Title transferred, the buyer is the owner, the
thing we promised is done. **Payment timing is a receivable question, not a
revenue question.** Recognising profit as the buyer pays would make profit a
function of collection, and would misstate every part-paid sale — and here, part
payment is the normal case. So: at close, the full price is revenue, the cost
comes off, and **the unpaid balance becomes a receivable** — which is the 95 that
today is recorded nowhere.

**2. A unit's cost is entered, never invented.** For a unit the company buys, the
purchase price at acquisition. For a unit the company built, the construction
cost allocated to it. **For the flats already owned with no cost anywhere, I type
one number per unit, once**, as an opening carrying amount with a date and a note
saying it is an opening figure.

And the rule that keeps it honest: **a sale of a unit with no cost still goes
through, but its profit is not posted.** The sale shows with its cost pending and
the unit appears on a "cost not recorded" list. **Never post a sale with no cost
as 100% profit** — a system that reports a number it does not have is worse than
one that reports nothing.

**3. A let flat that is sold is a disposal, not trading — and the unit says which
it is from the day it arrives.** Held to let, or held for sale, recorded at
acquisition, and that flag decides the accounts. **A move between them is an
explicit event with a date and a reason**, because that is exactly the door
through which profit could be shifted from one line to another without anyone
noticing.

**4. The $52,000 is forward-only.** Do not restate. Those sales have no cost
recorded, so a restatement would be **invented**, and it would rewrite closed
books of a live client. Instead: the existing "Owed to Sellers" balance is frozen
and labelled as a pre-ruling balance, and it is cleared by **one explicit
adjustment, dated, with a reason, that I approve** — visible for ever, rather than
quietly corrected.

**And commission is not in this phase.** Get a sale recognised properly first.
Commission is smaller and it needs the same accounts to exist.

### The fifth: service charges and the role check

**`recordUtilityCharge` refuses outside Property Management**, judged on the days
of **the charge's own period**, never on today — the same shape and the same
sentence as ruling C.

The consumption is real, so the instinct is to allow it like rent. **But the
question is not whether the water was used; it is whether we are the party
entitled to bill for it.** Outside the role we are not. That closes the last
unguarded money writer on the pinned list.

---

## 3. The week

Four tracks. **The first three are independent and should not be a queue.**

| Track | What | Note |
|---|---|---|
| **A** | The three commercial measurements — a price on a module, the add-on catalogue, subscription invoicing **with lines** | The company is waiting on these. Measure, then stop and show me |
| **B** | **Un-record**: the list of every record type, each marked correctable / withdrawable / neither | The list comes to me **before** a line is written. This is the one that cannot wait for real data |
| **C** | Real estate and the books — now unblocked by section 2 | About five days. The largest unbuilt value in the system |
| **D** | The cheap and visible: the sign-in page onto the tokens, the association gap walk, the next role's user guide | Any gap, any order |

**The flat-charge automatic raise, then internet**, slot in after A's measurement
lands — they are PM money paths and they are already ruled.

**Nothing in this note needs an answer from me before it starts.** What is still
mine: the Usage & collections capture, which I will rule on the moment you send
it.

---

# From the owner — modules are sold one at a time, 16 November 2026, 13:20

**The company has changed the commercial model, and it changes the plan you built
last night — but not much of the code.** The full reading is in
`docs/plans/Darify-What-Remains.pdf`; this is the part you act on.

---

## 1. What changed

**A company buys only the modules it needs.** An association-only client gets
association management and sees nothing else. The same for property management
and for real estate. **And every additional feature carries a price** that the
buyer adds on.

That reverses my §8 — "per-module pricing: out". It is reversed because it is the
company's decision to make, not mine.

**Most of this you already built.** Entitlements, the module switch, "off means
gone", plans as data, overrides. **What is missing is the money**: a price on a
module, a small catalogue of paid extras, and an invoice with lines on it.

## 2. Five rules it has to obey

1. **The core is never sold.** Money & Books, Reports, Staff, Communication and
   System come with any module. **An association-only company with no books is
   not a product** — it is a complaint waiting to happen.
2. **Buildings are counted once, not once per module.** A building that is both
   managed and in an association is **one building** on the invoice.
3. **A price is a version.** Changing a module's price never changes what an
   existing company pays; they stay on the version they bought until somebody
   moves them, deliberately, with a date.
4. **A discount is an override on one company**, with a reason and a date — never
   an edited price that silently moves every other client.
5. **An add-on switches off like a module: it is gone.** No padlocks, one level
   down.

## 3. The catalogue stays small, and that is a ruling

**Three to five add-ons, not an open list.** Every priced feature is a flag, a
screen state, a test and a support question. Twenty of them is a maintenance
burden nobody buys from. My starting list: **Shop & Stock, messaging, and one
more we choose together.** If you see a sixth that is obviously right, take it on
the 01:10 rule and write the line.

## 4. What I want measured, and nothing started until I see it

- **A price on a module**, and what it costs on top of what you landed.
- **The add-on catalogue** — the model, the screen, the switch.
- **Subscription invoicing with lines**, because a per-module invoice is a
  different shape from a per-plan one. If what you landed makes this cheaper than
  my §1 assumed, say so.

**Also measure, separately and in any order:**

- **The sign-in page onto the tokens.** It is the cheapest thing on the whole
  list and the most visible — the first screen every client ever sees.
- **The association gap list.** Nobody has ever walked association management the
  way property management was walked by the sweep. **I will not invent that
  list**, and neither should you: walk it and count it. It is the one area where
  the honest answer today is "we do not know".

## 5. What does not change

The order from the PDF holds, and un-record is still the thing that cannot wait
for real data. If the measurements above are small, they go first because the
company is waiting on them. **If any of them is large, tell me and I will choose
— do not start a large one on your own.**

---

# From the owner — 16 November 2026, 11:20

Five landed through five gates, in my order, with nothing stopped for a question.
That is the best night of this project. Three things.

---

## 1. The owner is looking at yesterday, and that is a workflow fault

**I opened the platform dashboard and nothing has changed.** Not a little —
nothing. The work landed at 07:41; what is running on `localhost:3215` is a build
from before it.

So, from now on, two things, every time:

1. **A landing is not finished until the demo runs on it.** Rebuild the demo on
   the landed build as the last step of the landing, not as a separate task I
   have to ask for. If the rebuild cannot run, say so in the report in its own
   line — **"what you can see is from <time>"** — so I never again review a
   screen that does not contain the work.
2. **Every report that describes something I can look at carries the build it is
   describing**: the commit and the time the demo was rebuilt. One line at the
   top of `TO-OWNER.md`.

This is not a complaint about the work. It is that **two of us spent a night on
screens I cannot see**, and the fix is one line in a script.

---

## 2. A finding of my own: the sign-in page is not in the design system

Signed out, I landed on it and it is **a different product**. An orange primary
button where every other primary action in the app is navy. A marketing hero with
its own type scale. Its own card styling. None of the tokens.

**It is the first screen every client ever sees, and it is the only screen that
was never touched** — the sweep, the tokens and the interface run all live behind
the sign-in.

**Measure it** — what it would take to put that page on the tokens, with no
layout redesign: the button, the type, the card, the fields, the focus ring.
Then stop and tell me. I am not asking for a new page; I am asking for the page
we already have to be made of the same material as the rest.

---

## 3. The gate refusing item 4's first landing

You ran the architecture suite, then added the controller, then committed — so
the suite had never seen the file, and it mapped to no area. **The gate caught
you and nothing was pushed.** That is the gate doing exactly what it is for, and
your fix — the landing script stops at the first failing gate — is the right one.

And `businessType` in six frozen snapshots after I said it was in none: **the
gate found it, not you, and not me.** Removing only that key, re-parsing each
file as JSON afterwards, with my words in the test header, is the careful version
of a change that could easily have smuggled something else into a baseline.

---

**Next: `PATH-TO-COMPLETE.md` Phase 2 — un-record.** Its first item is the list
of every record type a person can create, each marked *correctable*,
*withdrawable* or *neither*. **Build the list and send it**; I rule on it, then it
gets built. Everything else in this note is minutes.

---

# From the owner — the platform build, 16 November 2026, 05:10

**35h50 is not more than I want to spend. Build all of it.** The order is below
and nothing in it waits on me. This note is long because it answers everything
open, so that the next run does not stop.

---

## 1. The three findings — all ruled

**The automatic cut-off: delete it, and it is not a tidy-up.** Three branches
lapse a trial, an active entitlement and a past-due one to read-only on a date,
with nobody touching anything. **A company would arrive on Monday to a product
that had taken itself away over the weekend**, and the first they would know is a
tenant asking why the invoice did not go out. Delete all three. Nothing in this
system ever reduces what a paying company can do without a person deciding it and
a record of who decided.

**"No reason" was the per-user grant, not the module switch — and you built it
while the gate ran.** Correct call, and the right thirty-five minutes of the
night. My note blamed the wrong table; your count found the right one.

**Four money figures with no source: leave them out of the screen entirely.** Not
zero, not "—", not a card saying "coming soon". **A dashboard that shows a figure
it cannot compute teaches people to distrust the ones it can.** Recurring revenue
goes in, because it has a source. Invoiced, collected, outstanding and
revenue-by-plan arrive with §1's invoice and not before.

---

## 2. The order of the 35 hours

| Order | Item | Why there |
|---|---|---|
| 1 | **Off means gone** (6h30, with the cut-off deleted) | It is in front of a paying client today, and the 19 padlocked doors go with it |
| 2 | **Plans as data** (8h45) | Everything downstream reads its shape |
| 3 | **Overrides** (4h30) | Half exists, and nothing can be sold without discounts |
| 4 | **The platform dashboard** (7h30) | It is a read over data that is already live |
| 5 | **The wizard to four steps** (8h) | Last, deliberately — it is the biggest thing nobody outside this office touches |

**`businessType`: 61 places, 0 of which branch on it.** You counted what I
asserted. It comes out with item 5, every one of the 61.

**Do not stop between them to ask me.** The 01:10 rule covers everything in this
block: none of it moves money, and all of it is reversible.

---

## 3. `moduleUseFor` — take "gone" for both, as you proposed

A staff login without a grant sees no padlocks either. **A locked door is a
locked door at every level**, and a person who cannot use a screen is not helped
by being shown where it would have been. If they need it, they ask their
administrator — and the administrator's own screen is where a person is told what
they have. That is the right place for that conversation, not a padlock.

---

## 4. The gate that said PASS over three failures — a new standing rule

This is the most serious thing in your report and I want it written as a rule,
not fixed once:

> **A verdict is never read out of human-readable output.** A gate decides pass
> or fail from a machine-readable result — an exit code, a JSON reporter, a
> count the tool itself publishes — never by searching text written for a person
> to look at.

Colour codes are exactly the kind of thing that breaks such a check, and the next
one will be a wrapped line, a renamed label or a locale. **A gate that can be
wrong in the passing direction is worse than no gate**, because it is the one
nobody checks.

**Go through every other verdict we have** and say which of them are grepped from
human output. If there are more, they are all the same bug and I would rather
read the list now than find the second one the way we found this.

And the part that deserves saying plainly: **the only reason three broken tests
did not land is that you read the counts yourself** rather than trusting your own
gate. Keep doing that.

---

## 5. The demo and the lock

Both corrections accepted, including the one you made against yourself an hour
later — the first lock was my demo, not an orphan. **Judging a lock by whether
its holder is alive rather than by its age is right**, and proving it both ways
before believing it is why I trust the rest of the report.

**A demo left up overnight must never be able to stop a gate.** That is now true.
Good.

---

## 6. What is still mine, and none of it blocks you

The un-record list's four questions, Phase 5's four, and the Usage & collections
capture. **I will rule on all of them in my next note.** Do not wait, do not
raise them, and do not reorder the platform work around them.

---

**So: items 1 to 5 above, in that order, stopping only for a gate failure or for
something on the "still ask me" list from 01:10.**

---

# From the owner — 16 November 2026, 01:50

Three lines, then keep going.

**1. The invoice-cancel reason: build it.** 2 hours 10 minutes is a fair price
for closing the gap, and your finding makes it smaller than I thought —
`cancelInvoice` already takes a reason and already writes it on the reversing
entry; nobody ever asked for it. **Forward-only is right**: do not touch a single
cancellation already made.

**2. On "Unit, everywhere" — I was wrong and you were right to count.** I told
you it was "one word on one screen". **It was 33.** That is the second time this
week I have handed you a number I had not measured, and both times you measured
it instead of taking it. Keep doing that. All five on the list stand; none of
them comes back.

**3. The rotation.** Understood that it needs my hands — a root shell, the Atlas
UI, and the fourth cluster's owner told. Leave the card where it is; **I will do
it, and I will tell you when it is done.** Do not raise it again in a report
until then. Your re-sweep finding — that the only credential-shaped strings left
are the runbook's own invented test values — is the part that makes it worth
doing tonight rather than next week.

**Next is the platform measurement**, items 1 to 5 of `PLATFORM.md` section 7.
Nothing else is waiting on me.

---

# From the owner — scope and self-decision, 16 November 2026, 01:10

Two changes to how we work. The second one matters more than anything else in
this note.

---

## 1. Deployment comes out of the work

**Everything on the deployment list is out of scope.** Backups and the tested
restore, how the live server runs the API, the file store, the baseline
re-capture, the first-real-data gates as tasks, `useCompanyTheme` — all of it.
Strike section 10 of `PATH-TO-COMPLETE.md` except for the one line below. Do not
measure it, do not plan it, do not raise it in a report. **It comes back when I
say the word "deployment" and not before.**

The three things I still owe you from that list — the logo file, the e-mail
footer, the plan limits — stay owed, because they are content, not deployment.

### The one line I am keeping, and I am flagging it once

**Rotate the four leaked database credentials.** I am keeping it because it is
not deployment work: **it closes a door that is open today**, in minutes, and it
does not wait on a server, a plan or a date. If you disagree about the risk, say
so in one line and I will take it out too. I am not going to argue it twice.

**`FRONTEND_URL` goes out with the rest.** It only bites at deployment, so it
belongs with deployment. Keep the finding written down where it was found.

---

## 2. Take the recommendation. Stop sending them back to me

Today you sent me a dozen decisions and most of them had an obvious answer that
you had already worked out and written next to the question. **That is a waste of
both of us**, and it is my fault for building the habit.

**New standing rule: where there is a recommendation, take it. Do not ask.**

### Take it yourself when all of these are true

- **It can be undone** — a label, a layout, a colour, an order, a default, a
  wording, a file name, a flag.
- **No money moves**, and no money figure changes meaning.
- **Nothing becomes unrecoverable** — nothing deleted, nothing migrated, nothing
  that a later change cannot simply reverse.
- **The two answers differ in craft, not in business.** If both answers are
  defensible and the difference is which one reads better, that is yours.

### Still ask me, always

- **Money** — a path, a figure, a rule about what is owed, a price, a plan, a
  discount.
- **Anything that cannot be undone**, or that changes existing data.
- **A number only the business knows** — a price, a limit, a date, a name a
  client will read.
- **Anything where the two answers mean different things to the business**, not
  just different things on the screen.
- **A rule of mine you think is wrong.** You have been right every time you
  pushed back, and I am not trading that away to save questions.

### How a taken decision is recorded

A new heading in `TO-OWNER.md`: **"Taken on the recommendation."** One line each:
what it was, what you chose, and what the other answer would have been. That is
not bureaucracy — **it is how I reverse any of them in one line** without you
having had to wait for me.

If it turns out you took one you should have asked about, say so in that section.
I would rather read "I took this and I should not have" than discover it in a
screenshot.

---

**So: no new question to me unless it is on the second list.** Everything else,
decide, write the line, keep going.

---

# From the owner — the guide's words, 16 November 2026, 01:00

Three rulings, all small, all blocking something. **The sidebar is settled and I
am not reopening it** — the hairline at `.04` stays, the headings stay at
`.14em`, and the wrap being your chevron rather than the tracking is exactly the
kind of thing I want found and said.

---

## 1. The ten terms — set, and final

These join the nineteen. Same rule: **the English word stays on the screen in
English, in bold; the Somali is what it means.** Use these words and no others.

| English, as the screen says it | Somali |
|---|---|
| **Payment** | Lacag-bixin — lacag la bixiyay oo la diiwaan geliyay |
| **Payment method** | Habka lacag-bixinta — lacag gacan, bangi, ama mobile |
| **Cash & Bank** | Lacagta iyo bangiga — xisaabta lacagtu gashay |
| **Due date** | Taariikhda dhammaadka — maalinta ugu dambaysa ee lacagtu la rabo |
| **Discount** | Qiimo-dhimis |
| **Correction** | Saxitaan — sabab qoraal ah ayaa lagama maarmaan ah |
| **Cancel** (an invoice) | Baabi'in — qaansheegaddu way joogsatay, lamana tirtirin |
| **Occupied** | Degan — ka soo horjeedka *Vacant*, madhan |
| **Dashboard** | Bogga guud |
| **Period / Payment month** | Muddada / bisha lacag-bixinta |

Two of those are choices, not translations, and I want the reason recorded.

**Baabi'in, not "la joojiyay".** A cancelled invoice is not paused — it is
annulled and it stays on the record. "Joojin" lets a reader think it can be
started again. **Baabi'in says it stopped and it is still there**, which is what
the system does.

**Degan, not "la kireeyay".** *Degan* pairs with *madhan* the way Occupied pairs
with Vacant — two words, opposite, same shape. "La kireeyay" describes an event
that happened; Occupied describes a state that is true today. **A unit can be
leased and empty.**

Write these into the kit's glossary as soon as the guide uses them, so the next
role's guide starts from twenty-nine terms and not from nineteen.

---

## 2. Unit and Apartments — the system says **Unit**, everywhere

You found one thing called two things on two screens. The answer is **Unit**, and
the quick action changes.

Not because Unit is prettier. Because **the thing is not always a flat.** It is a
shop, an office, a store, a floor. A system that calls them all Apartments is
wrong on the day a client lets a shop — and the first thing they will do is
distrust every other label on the screen.

It is a label, not structure: the record is `unit` already, so this is one word
on one screen.

---

## 3. Cancelling an invoice and cancelling a payment — both need a reason

You found the real one: **cancelling a payment demands a reason; cancelling an
invoice does not.** Two neighbouring screens, two rules, and the guide would have
had to teach both.

**Both require a reason.** Not because symmetry is tidy — because the one without
it is the one that is wrong. A cancelled invoice is money the company said it was
owed and then said it was not. Twelve months later, somebody will ask why. "No
reason" is not an answer anybody can defend to a client.

Measure it first and tell me the cost; it looks like one field and one validation,
but it is a money path and I am not guessing on your behalf.

---

## 4. `FRONTEND_URL` goes on the deployment list, beside the credential rotation

A good find, and it is the right size of alarm. **If that variable is wrong in
production, every invitation ever sent points at the wrong place, and nobody who
receives one can ever set a password.** The company's first act in the system is
the one thing that would silently fail.

Add it to `PATH-TO-COMPLETE.md` section 10, and treat it the way the credential
rotation is treated: **checked before a live company exists, not after the first
invitation bounces.**

---

**Then back to the platform plan** — items 1 to 5 of section 7, measured before
any of them is built.

---

# From the owner — platform answers, 16 November 2026, 00:35

**Four of the five questions in `docs/plans/PLATFORM.md` are answered, and the plan is updated in place.** Read its first section before you measure anything.

- **Invoicing the companies moves INTO the plan** — Darify raises the subscription invoice and records payment. **Invoicing, not collecting**: no card payments, no gateway. And two rules: the platform billing never goes through the company ledger, and the building count on an invoice is the count at the moment it was raised, stored on the invoice.
- **Trial: 14 days**, with an end date the dashboard acts on — **and nothing switches off automatically.** The trial ending puts the company at the top of the platform dashboard and a person decides.
- **Staff logins: unlimited on every plan.** A client who paid for three logins and has five staff shares one password, and from that moment the audit trail is a lie. We sell trust in a record; we do not break it over a login.
- **Platform staff create companies.** Public sign-up stays out. The Phase 6 question is closed.

The revised order is in the plan. **Measure items 1 to 5 before building any of them.** Only the plan prices are still mine, and they block nothing: build the Plans screen so a plan with no price is a valid draft that cannot be assigned to a company.

---

# From the owner — the platform side, 16 November 2026, 00:10

**This is the next body of work, and it gets a session of its own.** The plan is
`docs/plans/PLATFORM.md`, supplied with this note. **Read it before you measure
anything.**

The company side is nearly finished. This is the other half, **and it is the half
that earns money.** We have never spent a session on it, and it shows.

---

## The fault to fix first, before any of the plan

**Switching a module off saves it as "Read only", and the company still sees it**
— in their sidebar, on their dashboard, with a grey toggle and the words "Read
only" on it.

A company that does not have Association Management should not see Association
Management. Not greyed, not locked, not explained — **gone.** Sidebar, dashboard,
search, reports, quick actions. **A product that shows you three doors and locks
two of them reminds you twice a day of what you did not buy.**

Two states for a company: **On and Off.** Off is invisible. **Off never deletes
anything** — every record stays where it is and switching back on restores all of
it untouched. **Off is a curtain, not a fire.** "Read only" is withdrawn as a
company-facing state: it was a reasonable idea for a wind-down, but as built it
is a permanent half-state that costs clarity every day to serve something that
happens once.

And the switch records **why**, as a required sentence. That screen's audit today
says **"no reason"** on rows that turned off a third of somebody's product.

## Three things the plan decides, so you do not have to

**Buildings are the only thing counted for money. Units are free.** A company with
one building and 200 flats pays for one building.

**Plans live as data on a Plans screen, never in code.** The wizard prints
**"Up to 5 building(s), -1 unit(s), -1 staff login(s)"** today — a sentinel for
unlimited, on a screen a client reads. **No screen ever prints a negative number
as a limit.** Unlimited is the word "Unlimited".

**A discount is an Override on one company, with a reason and a date — never an
edited plan.** The day someone edits the Growth plan to please one client, every
other Growth client changes with it.

## And two cuts to the registration wizard

**Business type goes.** Property management / Real estate / Developer, and
nothing in the system behaves differently for any of them. **A field that changes
nothing teaches the person filling it in that fields do not matter.**

**Branding & docs goes** — a logo and legal documents are the company's own, and
they have a screen for them on day one. Collecting them before the company exists
is how a registration stalls waiting for an e-mail.

**Four steps: Company · Plan · Administrator · Review.** The Plan step becomes the
heart of it, and the Review step prints, in one plain paragraph, **what this
company will pay and what they get** — because that is the sentence that gets
repeated to the client, and it should come from the system rather than from
somebody's memory.

---

## What I want back, and in this order

1. **The measurement, before any building**: each of the six items in section 7
   of the plan, in sites and screens. I would rather cut the sixth than find out
   on Friday that the second was three days.
2. **Then item 1 only** — off means gone. It is in front of a paying client
   today.
3. **Then stop and show me**, because once plans exist as data every screen
   downstream depends on their shape, and I would rather rule on that shape than
   inherit it.

The five questions at the end of the plan are mine. **Do not guess at prices** —
I will give them, and the work in section 7 does not need them to start.

---

*The sidebar and dark-mode notes below still stand. Finish those first; they are
minutes.*

---

# From the owner — the sidebar, 15 November 2026, 23:40

**I was wrong at 23:05. Undo it.** Four small things, nothing else touched.

---

## 1. The three business lines open again, as they were

PROPERTY MANAGEMENT, ASSOCIATION MANAGEMENT and REAL ESTATE go back to being
**labels: always open, no chevron, nothing to click.** Exactly as they were this
morning. Revert the collapse at that level completely.

**Why I was wrong.** I treated the three business lines as noise a user scrolls
past. They are not noise — **they are the system.** A person opening this for the
first time sees three businesses on one screen and understands in a second what
they have bought. Hiding them behind two chevrons to save 160px traded the
product's whole shape for a number I invented.

## 2. The one-screen rule is withdrawn

I made that rule, I held you to it, and it cost a day. **Scrolling a sidebar is
normal.** What I actually wanted was never "no scrollbar" — it was **"not
everything open at once"**, and the module-level accordion already delivers that.

So: **the module groups keep the accordion exactly as built** — closed by
default, one open at a time, the group holding the current page opening itself.
That part was right and stays. **Stop measuring the sidebar against 768.** If it
scrolls, it scrolls.

## 3. The hairline is too strong — make it faint

Take it down to about `rgba(255,255,255,.04)` and judge it on screen: it should
be **felt rather than seen**. If at that weight it does nothing, remove it
entirely and let the 16px of space do the work alone. **The space was always the
main instrument; the rule was only meant to help it.**

## 4. No heading may wrap

"ASSOCIATION MANAGEMENT" is breaking onto two lines, which makes that block look
like a mistake beside the others. Every heading sits on one line at 216px: take
the tracking down from `.14em` until the longest one fits, and keep all of them
at whatever that value turns out to be. **Do not shorten the words.**

---

Nothing else. Not a name, not an order, not a group, not the typography's other
three instruments. Then back to what you were doing.

---

*The earlier notes continue below, unchanged.*

---

# From the owner — dark mode is granted, 15 November 2026, 23:25

**This amends the 23:15 note below. The company has asked for dark mode and they
are getting it.** What changes is when it appears in the corner, not whether.

---

## The request stands; a half-dark page is not what they asked for

They asked to see dark mode. They did not ask to see a page where the top half is
dark, three money cards stay white, and the text on those cards is dark on dark.
If I put the switch in the corner tonight, that is what they would press it and
get — and they would conclude the product is broken, not unfinished.

**So the switch stays out of the top bar for now, and dark mode becomes a phase
with a finish line rather than a flag nobody can reach.** The difference between
"hidden" and "scheduled" is the thing I owe them, and it is the thing I can give
them tomorrow.

## The finish line, defined so it can be reached

Dark mode ships — switch back in the top bar, visible to every user — when **every
screen reachable from the sidebar measures zero hard-coded surface colours.**

Not all 514 files. The reachable set: what a user can get to by clicking. Print
templates, the invoice PDF layout and anything mounted invisibly are a second
list and they do not hold the switch back, because nobody sees them in dark.

That is a finish line someone can check, and it is the same set of screens the
user guide is already walking. **The two pieces of work help each other** — the
guide names every screen a role can reach, and that list is the migration's list.

## What I need, in this order

1. **Tonight, the five minutes**: the hard-coded colour count **per screen**,
   sorted, top thirty with counts and a running total. The one thing I want to
   know is **whether a small number of screens carry most of the 7341.**
2. **With it, the reachable-set number**: of those 514 files, how many are screens
   a user can actually click to? That is the number that decides the date, and I
   expect it to be much smaller than 514.
3. **Then a measured cost** for the reachable set, in sites and screens, not
   hours.

Then I schedule it, and I give the company a date instead of a promise.

**The rules do not move.** Still no shim — no stylesheet redefining `bg-white` or
`text-slate-*` under `body.dark`, because that converts 7341 known light-mode bugs
into 7341 unchecked dark colours in places nobody will look at until a client
does. Each screen is migrated to the tokens properly, which fixes it in **both**
themes, which was the reason for the rule in the first place.

## What I will tell the company

That dark mode is built and measured, that the colours are chosen and tested for
contrast rather than guessed, and that it appears the moment it can be turned on
without showing them a half-finished screen — **with a date, once I have the
count.**

That is a better sentence than handing them a switch tonight and watching them
press it.

---

*The earlier notes continue below, unchanged.*

---

# From the owner — dark mode, 15 November 2026, 23:15

**Nothing is wrong with it.** The tokens are right, they are measured, and the
switch works. Take these two small things and go back to the sidebar.

---

## Why you cannot see it: the switch is hidden, and it should be

Turn it on today and the page half-darkens. The chrome and the token-driven cards
go dark; the control bar, three money cards and both bottom panels stay white,
with dark text on them. The cause is counted, not guessed: **7341 hard-coded
light colours across 514 files** under `app/dashboard`.

By my own rule — *if a screen needs changing to survive dark mode, that screen has
a bug in light mode too* — every one of those is a light-mode bug. There are 7341
of them. That is not five minutes and it is not tonight.

## Two things, and the second is the five minutes

**1. Take the switch out of the top bar.** Not hidden behind a flag in the code —
gone from the corner. We hid it because a dead control is worse than no control;
the same reasoning says a control the user cannot reach should not be occupying
the one piece of screen every page shares. **The top bar goes back to three
elements: company chip, bell, profile.** Keep the tokens, the `lib/theme.ts` API
and the pre-paint script exactly where they are — none of that is wasted, and the
switch comes back as one line the day the screens follow the tokens.

**2. The five minutes: turn "514 files" into a plan.** Count the hard-coded
colours **per screen**, sorted, highest first, and give me the top thirty with
their counts and a running total. Nothing else — no fixing, no migrating.

I want to know one thing from that list: **whether a small number of screens
carry most of the 7341.** If thirty screens hold half of them, then dark mode is
a week of real work on screens we can name, and I can schedule it. If the 7341
are spread evenly over 514 files, it is a different decision entirely, and I
would rather know that from a count than from a feeling.

**No shim.** Do not write a stylesheet that redefines `bg-white` and
`text-slate-*` under `body.dark`. It looks like the cheap answer and it is the
expensive one: it would turn 7341 known light-mode bugs into 7341 unchecked dark
colours — white text on white, a navy chip on navy — in places nobody will look
at until a client does.

---

*The earlier notes continue below, unchanged.*

---

# From the owner — the sidebar, 15 November 2026, 23:05

**This is the one decision you have been waiting on since this morning. Five
minutes of work, then go back to what you were doing.**

You were right to stop. You told me 160px over and asked rather than shaving, and
that is exactly what I asked for. **The 14:10 typography is still correct and
still to be applied** — a hairline, 16px above a heading and 4px below, the
module labels brightened to `--ink`. It costs more height, which is why it
waited, and it goes in after the change below.

---

## First, a correction of mine

At 14:25 I wrote that the sidebar fits on one screen, and I took that from my own
eyes on the running demo. **It was wrong, and in the way I keep warning you
about.** The company I signed into has only Property Management switched on, so
I was looking at a short list and reported it as the general case. Your 160px is
measured on a company with all three business lines. **Take your number, not
mine.**

---

## The ruling: a business line collapses too, but only when there is more than one

I wrote that headings are labels — "they do not open, close or click". **I am
reversing that for the three business headings only, and here is why it is not a
rule I am breaking but one I got wrong.**

A company with all three business lines has three whole businesses in one column,
and nobody works in three businesses at once. The business you are in today is
the organising fact of your whole day, and the other two are noise you scroll
past every time.

So:

1. **PROPERTY MANAGEMENT, ASSOCIATION MANAGEMENT and REAL ESTATE become
   collapsible**, with their own chevron, at the heading level.
2. **The business line holding the current page opens itself**, exactly as a
   module group does — from the route, stored nowhere.
3. **One business line open at a time.** The same accordion rule, one level up.
4. **A company with one business line never sees this.** Its single business
   heading stays open, has no chevron and behaves as a label, as it does today.
   **The extra level appears only where there is something to choose between.**
5. **FINANCE, SERVICES & SUPPLY, COMPANY and OVERVIEW stay labels.** They are not
   businesses; they are always there.

The arithmetic, with two of three collapsed and the slim heading: about 593px
against 626px of room. **Measure it, do not take my number** — I have just given
you a wrong one.

### What it costs, said plainly

A page in a business line you are not currently in is one click deeper than it is
today. I am taking that, because today the price is paid on every page by every
user who scrolls past two businesses they are not in, and tomorrow it is paid
once by the person who actually switches.

---

## Then the 14:10 typography, then measure

In this order: the collapse, then the hairline, the 16/4 spacing and the
brightened module labels. **Then measure at 1366×768 on a company with all three
business lines, every group closed**, and put the number in the report.

**If it is still over, stop again and tell me again.** You were right the first
time; do not start shaving space to make my arithmetic true.

---

*The earlier notes continue below, unchanged.*

---

# From the owner — addition, 15 November 2026, 18:40

**Finish what you are on; this is next, and it is bigger than the item it
replaces.** The brief is `docs/plans/USER-GUIDE.md`, supplied with this note.

---

## The Features Guide becomes a user guide, and it has one test

**A person handed this document, who has never seen the system, must be able to
do their job from it without anyone sitting beside them.** Not find the button —
do the work: take a payment, raise an invoice, register a tenant, close a month,
and know what the system did with it afterwards.

Three things decide whether it is worth printing.

**1. It is written in Somali, and every word on the screen stays in English.**
The people who will use this do not know what *levy*, *arrears*,
*reconciliation* or *security deposit* mean. An English manual for an English
system teaches nobody anything; it moves the problem to a second document. So
each line reads: the English term in bold, exactly as the button says it, then
what it means in Somali.

**No term is translated by guesswork.** A wrong Somali word for *deposit* or
*levy* becomes the company's vocabulary forever and will be repeated to clients
by staff who trust it. Section 7 of the brief sets nineteen of them in my own
words; **everything else comes to me in a batch and I will give the Somali.**

**2. One guide per role, complete, built from one source.** A clerk who takes
payments is not handed the platform administrator's two hundred pages. Each role
gets what it can reach, in the order of the work rather than the order of the
menu — and a part that most guides leave out: **what this role cannot do, and
why.** That part is what stops a person deciding the system is broken when it
refuses them.

**3. Every screen gets the same five things**, in the same order: the capture,
what the screen is for, every field in the order it appears, **what happens when
you press the button — and if money moves, where from and where to** — and, on
its own line, **what cannot be undone.**

That fifth line does a second job. **Every screen where the guide has to write it
is a place Phase 2's un-record work has to reach.** Write that list as you go and
give it to me: the guide will find them more honestly than a code search would.

### Three conditions before a single capture is taken

- **Fix the capture tool so it can photograph a dialog.** Most of the forms that
  matter end in one; until that works, every form in the guide stops at the
  moment before it does anything.
- **Rebuild the demo with data worth photographing.** A guide where every figure
  is $0.00 cannot show a filled invoice or a paid month. A few buildings, tenants
  with names, rent paid and rent owed, one arrears case, one maintenance job —
  and **no pink rectangles.**
- **One landed build, one window size, one signed-in user per role.** A reader
  comparing two captures must be comparing two screens, not two days.

And the rule that outranks all of them: **nothing in the guide that is not in the
system.** v5 described four features that did not exist. A guide that is wrong
once is never trusted again. Anything unbuilt goes in a short list at the back
with no captures.

### What I want first — and it is not the guide

**One role, five screens, built under every rule above, with its captures.** Send
me that and nothing else. If the shape is right, the rest is work. If it is
wrong, I would rather find out at five screens than at two hundred.

**Do not write two hundred pages of prose and then show me the shape.**

---

*The earlier notes continue below, unchanged.*

---

# From the owner — addition, 15 November 2026, 14:25

I signed into the running demo myself at 1366×768 and clicked. Three things, and
I am separating what is yours from what is only the build running underneath me.

---

## 1. The sidebar fits. Say the number in your report

Every group closed, the whole list from OVERVIEW to COMPANY — **and the profile
at the bottom — is on one screen at 768 with no scrollbar.** Seven headings, and
it fits. That was the thing the arithmetic said could not be done with ten, and
you measured your way to it rather than shaving. Put the measured number in the
report so it is on the record.

The 14:10 typography note still applies on top of this, and the re-measurement it
asks for still has to hold.

## 2. "Request failed: Failed to fetch" is being shown to a client

The dashboard failed to load twice while I was in it (the API is restarting under
your run, which is expected and is not the finding). **The finding is the card it
showed:** a heading in red, a developer's sentence, and a Retry button.

"Failed to fetch" is a browser's words to a programmer. A client reads it and
learns nothing except that something is broken and they did it. **Rewrite it** —
the server is not responding; nothing was lost; try again in a moment — and keep
the Retry button, which is the right thing on that card. **Then find every other
place a raw error string reaches a screen and list them.** I will rule on the
wording once; I do not want it invented per screen.

While it was in that state the sidebar still worked, so the page was not trapped.
That part is right.

## 3. Net Income $0.00, with a green "Profitable" badge

**Zero is not profitable.** Everything was $0.00 on the one load that succeeded —
which may be the data, not the code, and that is your call to confirm — but the
badge took zero and called it good news.

That badge is the one I ruled stays on the administrator's dashboard. It needs a
third state: **profit, loss, and nothing to judge.** At zero, and at no data at
all, it shows the third — grey, and a word that claims nothing. A badge that
congratulates a company with no income is the same fault as a screen that
congratulates you for having no alarms.

**And confirm which it is:** has the demo data gone, or is every figure genuinely
zero on the rebuilt database? If the data is gone, that is worth a line of its
own — I had $1,600 on this screen last night.

---

*The earlier notes continue below, unchanged.*

---

# From the owner — addition, 15 November 2026, 14:10

**Nothing below cancels anything.** Two items: the sidebar's typography, and a
change in how I will be reviewing from now on.

---

## 1. The headings and the module names read as one list

The seven-heading structure is in and it is right — Reports sits with Dashboard,
the business lines are untouched. **But on screen a heading and a module name
still look like the same kind of thing**, so the eye reads one long column of
twenty entries instead of five blocks.

The cause is not the heading. **It is that the module names are too dim**, so a
muted heading and a muted module sit at nearly the same brightness, and colour —
the one instrument being used — cannot separate them.

Four instruments, applied together. None of them adds a word to the screen:

1. **Space, and it is the main one.** A heading belongs to what comes *after* it,
   so it must sit closer to the module below it than to the one above:
   **16px above, 4px below.** Today the space is near enough equal, which makes
   the heading float between two blocks and belong to neither.
2. **A hairline above each heading**, the full width of the nav,
   `rgba(255,255,255,.07)`. Blocks become visible without a single extra word.
   None above the first heading.
3. **Brightness, in the direction nobody expects: brighten the modules.** Module
   labels go to `--ink` (near-white). The heading stays muted at
   `--ink-on-navy` `#A8BAC9`. The difference then reads as bright against muted,
   not as muted against muted.
4. **Size and case.** Heading: 10px, uppercase, tracking `.14em`, weight 600.
   Module: 13px, sentence case, weight 600. Unchanged in substance — it is the
   other three that were missing.

**Do not change the indent.** The headings keep their current left alignment, and
the icons keep theirs. I do not want a third column appearing.

**Nothing else moves.** Not a name, not an order, not a group. And the one-screen
measurement from the 11:10 note still has to hold after this — **a hairline and
16px of space cost height**, so re-measure and report the number. If those four
push it back over 768, tell me and I will take a module out of the top level
rather than let you shave the space back.

---

## 2. I will be looking at the running demo myself from now on

I can reach `http://localhost:3215` directly on this machine and work through the
screens as a user would, instead of ruling from screenshots you send. **This is
the thing that has been slowing both of us down** — I have been describing faults
from pictures, and you have been fixing descriptions.

So: send me less. Where I can click it, I do not need it described.

What I need from the owner's side, and I am supplying it in chat separately:
**a test account on the demo** — not a real administrator's credentials, a demo
account made for this. Once I have it, my notes will name screens and elements
rather than describing what a screenshot seems to show, and the "found, not
fixed" list should start getting shorter from my end as well as yours.

---

*The earlier notes continue below, unchanged.*

---

# From the owner — addition, 15 November 2026, 11:40

**Nothing below cancels the 11:10 note or the 11:30 bell addition.** Finish those
first; this is what follows them, and it does not end until the system is
finished.

---

## The road is now written down in one place

`docs/plans/PATH-TO-COMPLETE.md`, supplied with this note. **It is the whole
remaining road**, so that nobody has to ask "what is left" again: what is on it is
what is left, and it names what is out and why, so that "complete" keeps a
meaning.

I am writing it now because the next thing after it is **deployment**, and I want
to arrive there with the system finished rather than with a list of things we
meant to do before real data arrived.

### What "complete" means — three sentences, and they are the test

1. **Nothing can be recorded that cannot afterwards be corrected**, and the
   correction says who, when and why.
2. **No money moves without a role check, and the build refuses the twelfth
   exception** — a build that fails, not a review that catches it.
3. **Every screen a client will meet has been clicked on a landed build**, and the
   guide shows what exists rather than what was planned.

Until those three are true, "finished" means "finished for now", and I will keep
being told about an eleventh door and a twelfth.

### The order

Phase 1, the ruled money paths: **D, K, A** — then **measure the automatic raising
of flat charges** before internet, because waste needs a row typed per unit per
period today and internet would too.

Phase 2, **un-record**. This is the phase that cannot wait, because on live data
there is no rebuild. **Its first item is not code**: it is a list of every record
type a person can create, each marked *correctable*, *withdrawable* or *neither*.
Send me the list; I rule on it; then it gets built. That list is worth a session
on its own.

Phase 3, **the pinned build check**. When it lands, the sentence in your report is
not "we fixed eleven" — it is "a twelfth cannot be added silently".

Phases 4 to 7: the silent failures given a voice now that B exists; the trading
profit and loss, design only; guided onboarding, because the first live act is a
company signing up and today that does not exist; then the interface finished and
the guide regenerated.

**The dark-mode migration is explicitly out.** So are six other things, all named
in section 9 with their reasons.

### One item from section 10 that is not last, it is first

**Rotate the four leaked database credentials.** It has been overdue for days.
**No live database may ever be created against a credential that has been in a
file we shared.** If that is one command, do it today; if it is not, tell me
what it needs.

### How this runs

Take the phases in order; within a phase, your own order. **Never stop because a
note ran out** — finish an item, write its line, take the next. Every item gets a
measured cost or the words "not measured"; you have been right to refuse to guess
at hours, so keep refusing. Nothing lands without its gates; if a gate fails,
stop, write it down, take the next item.

---

*The 11:30 and 11:10 notes continue below, unchanged.*

---

# From the owner — addition, 15 November 2026, 11:30

**Nothing below cancels the 11:10 note.** One change to the bell. Take it when
you reach the sidebar work; it is the same region of the screen.

---

## The bell opens a panel, not a page

Today the bell navigates to the alarm screen. **Change it to a panel that drops
from the bell itself**, in the corner, over the page.

The reason is simple and it is not decoration: **an alarm is an interruption, and
a page is a departure.** Someone halfway through entering a payment sees the
badge, and today the only way to find out what it says is to leave the payment.
They will not look. A bell nobody opens is the dead button we were avoiding when
we held it back for ruling B.

### How it behaves

1. **Anchored to the bell**, right edge aligned, dropping below the top bar. Not
   centred, not full screen, not a dialog that dims the page behind it. The page
   stays visible because the user is coming back to it.
2. **It closes on Escape, on a click anywhere outside it, and on following one of
   its rows.** Three ways out, all of them the ones a person tries first.
3. **It does not dim or block the page.** No overlay. The work behind it is not
   suspended.
4. **The newest eight**, newest first, then the panel scrolls inside itself — it
   never grows past about 400px tall, whatever is in it.
5. **A footer row: "See all alarms"**, which goes to the screen you built. The
   screen stays exactly as it is. The panel is the glance; the page is the list.
6. **On a narrow screen** — below about 640px — a corner panel does not fit. It
   becomes a sheet from the bottom, full width, same contents, same three ways
   out.

### Three rules on what it may do

**Opening the panel marks nothing as seen.** Opening is not reading. The count
changes only when a person marks a row, one row at a time, the same button the
page uses. **No "mark all as seen".** An alarm store that can be emptied in one
click is one nobody can trust, and burying twenty alarms is exactly as bad as
deleting them.

**The panel shows the same text the page shows**, through the same redaction, from
the same service, scoped to the Company from the session. **It is not a second
reader of the same store** — if it ever needs its own query, something is wrong
and I want to hear about it before it is written.

**Empty is empty.** No illustration, no "You're all caught up!", no cheerfulness.
One quiet line saying nothing is waiting. A system that congratulates you for
having no faults is a system you stop believing when it reports one.

---

*The 11:10 note continues below, unchanged.*

---

# From the owner

Sunday 15 November 2026, 11:10. Your 08:40 report read end to end. **Every open
decision is ruled below — nothing in this note waits for a later reply.**

First: that was a full night's work and it shows. Two things in particular. You
refused to add Internet although I had written "add Internet now either way", and
you were right — you quoted my own two sentences back at me and they beat my
third. And item 13: you told me, unprompted, that you had moved a figure I had
told you to stop at, that you had given me a number built from parts rather than
measured, and that you had twice claimed a cause in the same confident voice as a
measurement. **Nobody made you write that.** It is worth more to me than the
backlog it sat under.

---

## 1. The sidebar — I am changing one of my own rules, knowingly

Ten headings cannot fit, and your arithmetic is right: with everything closed the
minimum is 773px against 626px of room. So something I ruled has to give, and it
is mine to give, not yours.

**I wrote that the order does not change — "which item sits under which group…
that is structure, and structure is the law". I am changing exactly one position,
and it is the only one I will change.**

### The headings, final

| Heading | Under it |
|---|---|
| **OVERVIEW** | Dashboard, **Reports** |
| PROPERTY MANAGEMENT · ASSOCIATION MANAGEMENT · REAL ESTATE | unchanged |
| **FINANCE** | Money & Books, **Communication** |
| **SERVICES & SUPPLY** | Services, Shop & Stock |
| **COMPANY** | Staff, System |

Seven headings, every module under one, none orphaned.

**Reports joins Dashboard, and that is the position I am changing.** Your measured
fact killed FINANCE for it — six of nine reports are property, one is the shop.
But the fact also says what Reports *is*: the only other module that looks at the
whole business at once. The dashboard is that view live; Reports is that view in
detail. They are the same job at two speeds, and they belong together at the top.
That also removes a heading over a single module, which is a label repeating a
label.

**Communication goes under FINANCE**, on your evidence, not my instinct. Six of
ten related-record types are money documents and the senders are the invoice
reminder service, the receipt service and the lease-expiry job. Staff is one
audience of four on one of two screens and it is not the default. It is a channel
for money documents, so it sits beside the money. The module moves up next to
Money & Books, which is the position change that ruling implies and which I am
taking with it.

**COMPANY takes Staff and System.** Both are the company itself rather than any of
its businesses, and it retires HUMAN RESOURCES over a single module and
ADMINISTRATION over a single module at once.

### The heading's own height

Seven headings at 38px still leaves 33px over. **Slim the heading**: drop its top
padding and its rule, keep the letter-spacing and the muted colour. You measured
about 20px for that shape; anything at or under 28px fits with room. Do not slim
anything else to make the number — no smaller module rows, no tighter line height.
**Measure it on the running build and put the number in your report**, the same
way you corrected 1017 to 963. If it still does not fit, stop and tell me; I will
take a module out of the top level rather than let you shave pixels.

**On a manager's five modules**, do not extend the headings. A heading over every
line is the noise my own note warned about. The administrator's list gets them;
short lists do not.

### Two sidebar items while you are in there

- **The navy sidebar's muted text: `--ink-on-navy: #A8BAC9`.** On `--navy-deep`
  it measures 6.82:1, on `--navy-ink` 7.64:1, on `--navy` 4.88:1. **Never on
  `--navy-lift`** — 3.61:1 there; text on the active pill stays near-white. You
  were right that one token cannot serve a white page and a navy panel.
- The 4px container overflow, 644 times: leave it. Invisible at 4px, and I would
  rather have the headings measured than that chased.

---

## 2. Internet — go, and the order is yours, with one thing in front of it

**Go.** Build it properly, in the order you set out: the enum value and the two
fields with their ADR-018 entry; the three caps and five validation enums; the
three "WASTE" gates rewritten to ask *is this service flat?* rather than *is this
waste?*; then every sum audited one at a time with the ledger reviewer; then the
fixtures and the golden master.

**ADR-018, decided: the two new fields go into the frozen responses as additive
fields, declared.** Omitting them leaves about thirty read sites reading nothing,
and a read that silently returns nothing is the exact failure family we have spent
two weeks finding. A new optional field is a smaller risk than a silent zero, and
it is a visible one.

**The gate rewrite is the part I care most about.** *Is this service flat?* is the
question the business actually asks; *is this waste?* is a guess that happened to
be right once. Rewriting those three gates is worth doing even if internet were
cancelled tomorrow.

### But first, the finding underneath it

> **A flat service charge is never raised by itself.** Waste needs a row entered
> per unit per period, and internet would too.

That is the real obstacle, and it is bigger than the enum. A company selling
internet to two hundred tenants cannot have a person type two hundred rows every
month. They will do it for two months and then stop, and the invoices will simply
be missing the internet — which is the half chain again, arriving by exhaustion
instead of by code.

**So: measure the cost of the monthly run raising flat charges by itself**, from
the provider's building assignment and the unit's active lease, for every flat
service — waste today, internet tomorrow. **Report it before you start the enum
work**, and report it as sites and shape, not hours; I am not asking you to guess
at hours and you have been right not to.

If that number is small, it goes first and internet follows it. If it is large,
internet still ships, and the company types rows until I have ruled on the
automatic raise with its number in front of me. **Either way nobody types "1" as
a reading.**

---

## 3. The run slot — take it

The demo has held the run slot under my ruling, and that ruling has now cost us
two nights of unlandable work. You saw the collision coming and said so.

**Take the run slot.** Run the live Mongo and the golden master, land everything
that passes, **then rebuild the demo on the landed build** — a demo standing on a
landed branch is worth more than one standing on a spike.

**Decision L: accept.** Two record ids, no money, open since Friday and blocking
G, J and C. Land them.

---

## 4. The dashboard decisions, all of them

- **Services Collected stays where you put it.** The rule was mine and you broke
  it, and you wrote down that you broke it — which is why the rule worked. Leaving
  a live figure alone on a dead row would have been the worse outcome.
- **The blank third slot** when Services Collected is hidden: fix it. A money row
  with a hole in it looks like a figure failed to load.
- **The Profitable / Review needed badge stays on the administrator's dashboard**,
  with Net Income, where it belongs — and **comes off the manager's**, with Net
  Income, per the next item.
- **The manager's dashboard: your design is approved as written.** Drop Net
  Income, the badge and the company hero. **Drop Recent expenses** rather than
  feed it — a card fed an empty array can never fill, and a manager has no expense
  list to open. **And the reorder is the part that matters**: Outstanding and
  Pending maintenance at the top, together, above the money. A manager's day is
  units, tenants, rent owed and repairs.
- **The invoice list builds four complete invoice documents into the page** and
  hides them. Your half hour: find out whether anything needs them there. If it
  is a print panel, it can be built when someone presses print.
- **"Tenants" says active tenants and counts every tenant** when no building is
  chosen, and the unit and tenant figures ignore the Period tabs. Both are
  figures that say one thing and count another. **Fix the label or fix the
  count** — your call, whichever is true — and tell me which you chose.
- **The expenses report opening on the last 12 months**: make it All time. It is
  now the destination for a figure that left the dashboard, and the dashboard's
  figure was All time. A number must not change meaning because of where you
  arrived from.

**The Usage & collections section — fifteen values I never ruled on.** Leave it
exactly as it is. Send me a capture of that section alone in your next report and
I will rule on it then. It is the largest thing on the page I have not looked at,
and I am not going to rule on it from a description.

---

## 5. The money tables — cut what you listed

Your analysis of Created and Updated is right and it is the kind of finding I
cannot make from a screenshot: one shared pair of helpers, on about seventeen
screens, that earn their place on a register and almost never on a money
document.

**Cut them on the five money tables only.** Not on the registers — a tenant or
unit record genuinely wants to know when it was last touched. **Cut the rest of
your list as listed**: Reading date and Tariff on Service bills, Method, Deposit
and Actions on the Rent collection report, Cash & Bank Account on Expenses.
**Owner invoices: nothing**, as you said — a column is not worth 8px.

Keep *Tenant & unit* and *Status* everywhere, for the reasons you gave.

---

## 6. Then: D, K, A

In that order, stopping cleanly between them as you did after C. D first, at your
3 to 4 hours with the ledger review.

**On your C judgement — you were right and I want it recorded as a rule.** J let
an invoice trust a running lease; you refused to give that exception to a
hand-made schedule row, because **C is about the row that invents a charge and J
is about the document that bills one already owed.** That distinction is now the
rule for every future case: *inventing* a charge is judged against the role;
*billing* a charge that already exists is not. If anyone proposes folding them
into one helper, that sentence is the reason not to.

---

## 7. Still owed by me

The corrected logo file, the e-mail footer details, the real plan limits, the
cause of the five-unit failure, and how the live server runs the API. None of
them blocks anything above.

**When you reach the end of this note, go back to the standing backlog rule: take
the next item, write its line, keep going. Do not stop because a note ran out.**
