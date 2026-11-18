# Buildings and owners — the plan

Owner's plan, 18 November 2026. **This is the largest structural change since
"one building, three businesses", and it is the one that makes that sentence
true in the product rather than only in the data.**

Three faults, one principle, and a list of what must be read before any of it is
built.

---

## 1. The three faults

**A building can only be registered inside Property Management.** So a company
that bought Association Management alone cannot register a building without
walking through a product it did not buy. **We have spent a week making
Property Management switchable and the front door still goes through it.**

**The business line is compulsory on the form, and defaults to Property
Management when nothing is chosen.** A default is a decision taken on the user's
behalf, and this one is taken wrongly for two of our three customers. **A company
that only does associations is not a property-management company with a box
unticked.**

**An owner behaves like a tenant.** The record exists, but it carries none of
what an owner actually is in each of the three businesses — and in two of them,
the owner is the party the money belongs to.

---

## 2. The principle, and it is the one already in the system

**A building is a core record. A business attaches to it.**

That is not new. It is exactly the shape the units already have: one
`core.unit`, with `RentalUnit`, `AssocUnit` and `SalesInventoryItem` attached per
business, effective-dated and never deleted. **Brief 16 added the same shape at
building level for all three businesses.** The data is right; the screens never
caught up.

So:

- **One building record**, owned by core, with the facts that are true whatever
  business touches it: name, address, plot, floors, photographs.
- **One attachment per business**, carrying only what that business needs.
- **Three front doors, one record.** Property Management's "Add building",
  Association's and Real Estate's each write the same core building and attach
  their own business.
- **A building in two businesses is one building with two attachments** — never
  two rows, never a copy.

**Nothing in the data model is being invented here.** The work is screens,
forms and the owner — which is the part that genuinely is new.

---

## 3. Owners — one registry, three roles

**Today there is an owner record and it behaves like a tenant.** What an owner
*is* differs by business, and in two of the three the owner is the person whose
money the company is holding.

### What each one means

| | **PM owner** | **Association owner** | **Real estate owner** |
|---|---|---|---|
| Who | The party the rent belongs to | The party above the unit owners — the developer or the person who sold an eight-floor building | The seller |
| What the company does for them | Collects rent and manages the building | Runs the association on behalf of the owners | Sells on their behalf, or sells its own |
| How the company earns | **A percentage of every tenant's rent** — 8%, or whatever the unit's fee terms say | The association's management fee | The commission on the sale |
| What the company owes them | Rent collected, less the fee | Their share of association money | The proceeds, less the commission |

**The fee machinery already exists** — a unit's fee settings are the 8%, and
they are already effective-dated and guarded. **This plan does not rebuild
them; it gives them an owner to point at.**

### The shape

**One party registry, and an owner role attached per business.** The same Role
Object pattern as the units, for the same reason: a person can be a PM owner of
one building, a unit owner in an association, and a seller in a third — and
should be **one record** that each business reads differently.

- **The registry is core**, not PM's.
- **An owner role is effective-dated** — attached from a date, detached to a
  date, never deleted. Who the rent belonged to last March must still be
  answerable next March.
- **A unit owner in an association is an owner too**, with a quota. The
  association's existing quota machinery is where that lives.

### On the building form

**Search first, create second.** The owner field searches the registry by name,
phone or ID; if the owner is not there, **a new owner is created inline without
leaving the form** — name, contact, ID, and nothing else at that moment. The
rest of an owner's details belong on the owner's own screen, later.

**The rule that keeps the registry clean:** a new owner is only created when the
search found nothing, and the search runs across the whole registry — not within
one business. **The reason a company ends up with the same person three times is
always a search that only looked in one place.**

---

## 4. Registration — three doors, one record, no default

**Each business gets its own "Add building", with its own form.**

- **Property Management's** asks what a managed building needs: the owner, the
  fee terms, the units.
- **Association Management's** asks what an association needs: the head owner,
  the units and their quotas, the budget period.
- **Real Estate's** asks what a listing needs: the seller, what is for sale, the
  asking terms.

**No business line is compulsory, and nothing defaults to Property Management.**
The business line is decided by **the door the user came through**, which they
have already chosen by being on that screen. **A company with one business line
never sees the question at all.**

**And a building already in one business is added to another by attaching it,
not by registering it again.** From the building's own page: *"Also manage this
building in Association Management"*. The form that opens asks **only what the
second business needs** — because everything else is already known.

**The optional section:** when a building is in both Property Management and an
Association, a short extra block appears, once, asking the handful of things that
only matter when both are true. **It is optional, and it is not shown to a
building in one business.** What belongs in it comes out of the reading in
section 6 — I will not invent the questions.

---

## 5. Association — buildings first, then plots

Today opening Association Management shows **every plot at once**. It should
show **the buildings**, and a building opens to show its own plots.

That is not a preference; it is the structure the data already has since Brief
16, and the screen is the only place it is not visible. **A list of 200 plots
with no building above them is a list nobody can navigate** — and it is the first
screen an association client sees.

**The same question applies to Real Estate and is not answered here** — see
below.

---

## 6. What must be read before any of this is built

**Three readings, and none of them is a guess.**

1. **The owner, as it exists today.** Every field on the record, every screen
   that writes it, every place that reads it, and what each of the three
   businesses already does with it. **Including: is there one owner model or
   several?**
2. **Association Management, end to end.** What a plot is, what sits above it,
   what the screens show, and where the building level added in Brief 16 is
   already used and where it is ignored.
3. **Real Estate, end to end — with captures.** Every screen, what it shows, and
   what the seller is on each of them.

**Bring the readings before the plan's details are settled.** The shape in this
document is ruled; the questions inside each form are not, and they come out of
what is actually there.

---

## 7. The part I am not pretending is small

**This reopens the building-level owner**, which was measured at about eighteen
engineer-days with nineteen open questions and deliberately put out of scope on
15 November. **It comes back because the company needs it, not because it got
cheaper.**

Two things follow:

- **Measure it again against this shape.** Some of those nineteen questions are
  answered by the rulings above — one registry, roles per business,
  effective-dated, no default business line. The number should come down. **It
  will not come down to nothing.**
- **The company-owned building is inside this.** When the company owns the
  building it manages, the PM owner is the company itself — and when it sells
  one, the seller is the company. **That is the same knot as "Owed to Sellers"
  being $52,000 the company owes itself.** The owner work and the real-estate
  books work meet at exactly this point, and doing them in ignorance of each
  other will cost both.

---

## 8. The order

| # | What | Note |
|---|---|---|
| 1 | **The three readings** | Nothing below starts without them |
| 2 | **Re-measure the building-level owner** against this shape | The number decides how much of 3–6 is one piece of work |
| 3 | **The owner registry and its roles** | Core, effective-dated, search-then-create |
| 4 | **Three front doors, no default business line** | The visible fix, and the one a client meets first |
| 5 | **Attach an existing building to a second business** | Including the optional both-businesses block |
| 6 | **Association: buildings, then plots** | The structure made visible |
| 7 | **Real Estate's equivalent** | Decided by the reading, not here |

**Nothing in 3 to 7 ships without the money rules it touches being reviewed by
someone who did not write them** — the fee terms, the owner's share and the
seller's proceeds are all money.

---

## 9. What stays out

- **Selling a whole building as one item.** Named in the 15 November scope list
  and still out.
- **The six transfer directions** — moving a building between businesses. Each
  has its own entry conditions; **attaching a second business is not the same
  thing as moving one**, and this plan does only the attaching.
- **Anything that changes what an existing tenant or owner is shown**, beyond
  the navigation above, until it is ruled on its own.

---

## 10. The simpler path — my own advice, added 18 November, 10:50

Sections 1 to 9 describe the right shape. **Here is the cheapest honest way to
get there, and where I would not spend the money.**

### 10.1 One form, three doors — not three forms

I wrote "each business gets its own form". **That is more than is needed and it
is worse.** Three forms are three places to drift apart, and in six months two of
them will ask for the address differently.

**One building form. Three entry points. The blocks shown are decided by which
business the user came from.** Core facts always; the business block beneath;
nothing else rendered. **One place a building is created means one place to fix
it.**

### 10.2 There is one owner. The kind is the attachment

**Do not build three owner types.** A person attached to a managed building is
that building's PM owner; attached to an association as its head owner, they are
that; attached to a sale, they are the seller. **The kind is a fact about the
attachment, never a field on the person** — and the moment it is a field, the
same man is in the registry three times.

This removes an entire axis from the work.

### 10.3 Promote the owner record; do not invent a party registry

The owner record exists. **Move it to core and make it searchable across the
whole company** — that alone fixes "the same person three times", which is the
problem actually being reported.

**Two stages, and the first one delivers most of the value:**

- **(a) The owner is core, searchable everywhere, created inline from the
  building form, and attachable to a building in any business.**
- **(b) Owner roles, effective-dated.** Only after (a) is in and being used.

### 10.4 Effective-date only where money is computed from it

**The PM owner needs dates** — the rent belonged to somebody last March and the
fee was taken from somebody's money. **The association's head owner and the
seller do not, in version one.** Record them, show them, and let the existing
history entry carry a change.

If the reading shows money hanging off either of them, that one gets dates too —
**but not all three because one of them needs it.**

### 10.5 Association: group the list, do not build a screen

Buildings first, then plots, is **a grouping on the list that exists** — collapse
by building, open one. No new route, no new screen, no new data. **The structure
is already there; this is one change to a list component.**

### 10.6 Do not build the both-businesses block until something belongs in it

I said what goes in it comes out of the reading. **The honest default is
nothing.** If the reading finds no question that only matters when a building is
both, then there is no block, and the plan is smaller by one screen.

### 10.7 The expensive half, named so it can be left out

**Recording who owns a building is cheap. Deciding what a company-owned building
means in the books is expensive** — and that, not the owner field, is what the
eighteen days were about.

So, explicitly:

- **In scope:** the owner is recorded, searchable, shown, and attached per
  business. **A company-owned building is the company attached as its own
  owner** — one row, no new concept.
- **Out of scope, and staying out until the real-estate books work:** what the
  books do differently when the owner is the company, selling a whole building as
  one item, and the six transfer directions.

**That split is the whole saving.** If the re-measurement comes back near
eighteen days again, it is because the expensive half crept back in — check that
first before accepting the number.
