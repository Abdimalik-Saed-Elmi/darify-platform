# BUDGET, until Monday 3 PM — read before spending anything

The weekly limit was at **96%**. Until the reset:

1. **Builders on Fable. Reviewers on the strongest model available** — the five false greens were all
   caught by review, and that is not where we save.
2. **Work from this queue as it stands.** Do not re-read or re-plan anything already ruled.
3. **TO-OWNER goes short:** what changed, what landed, what needs his word. No restating history.
4. **Two agents at most.** Depth over width.
5. **If the limit cuts a cycle, that is rule 5** — wait, then resume from FROM-OWNER and this file.
   Nothing is lost.

## New item Z — 19 Nov 06:50

| # | item | status | the ruling |
|---|---|---|---|
| Z | **Excel import/export everywhere, with downloadable templates** | next — after the stack lands; not money; may run beside the lane | FROM-OWNER 06:50. **One engine**: template, export and validator generated from one column declaration per entity. **Import goes through the same service layer as the form — never raw to the database.** Dry-run first; rejected rows come back as an Excel with a Reason column. **No money through Excel in v1**: no payments, invoices, journal entries or leases. Export shows what the screen shows and never recomputes money. Off means gone covers templates too. Order: (a) one-hour inventory of existing sites, (b) buildings/units/tenants/owners, (c) unit types + plots + quota basis, (d) migrate the ad-hoc sites onto the engine |

# The queue after the theme split and the building owner — 18 November 2026, 21:10

**Read `FROM-OWNER.md`'s top section first — "two brands, one colour token, and the building's
owner".** My token-swap scope was wrong: one token was serving two brands. **The repair is a split,
not a revert. Nothing that landed this afternoon is undone.**

| # | item | status | the ruling |
|---|---|---|---|
| M | **The theme split** — `--brand*` (Darify) and `--company-primary` / `--company-secondary` (the client's) | **LANDED** `8260df5` | **`--company-primary` defaults to `#00467A`**, the navy that was always there, so **the company dashboard goes back to the blue of his third capture** and nothing changes for a company that never opens the setting. Darify's green stays on **the sign-in page, the platform console, our marks** |
| N | **The guard that keeps them apart** | **LANDED** `8260df5` | **`--brand*` forbidden inside a company surface; `--company-*` forbidden inside a platform surface; the meaning colours (paid, due, overdue, vacant, occupied, alarm) forbidden from both settings screens and never themeable.** Pinned in the web diff guard the way the money-writer register is pinned. **The coupling existed because one token did two jobs and nothing could see it** |
| O | **The company theme setting** — two values on the company's own Settings screen | **WEB LANDED** `46600fe`; the API half waits for the gate | **Primary and Secondary. Nothing else.** Live preview on a real piece of their dashboard. **The readable foreground is computed, never chosen.** A colour failing contrast is **refused with the reason named**. Dark mode derived from the same two. Reset to default in one click. Audited: who, when |
| P | **Storage and cache** | **WEB LANDED** `46600fe`; the API half waits for the gate | Two hex values + `updatedAt` on the company record. **No stylesheet per company.** Served with the company context already fetched; applied as CSS custom properties on the root element, one object, set once. **Cache key = `companyId` + the theme's `updatedAt`** — a key that is only the company id never notices a change. The platform reads the same source |
| Q | **The Darify logo** | **LANDED** `8260df5` | `docs/ui/darify-logo-horizontal.png` is committed (3172×1545, mark and *Dar* `#0F6B5F`, *ify* `#0B1420`). **Use `docs/ui/darify-horizontal-v2.svg` wherever it scales; the PNG only where a vector cannot go.** In a company's sidebar: **their logo when they have uploaded one, the Darify lockup when they have not.** Invoices and receipts keep their own palette and mark — already ruled, unchanged |
| R | **The building's owner — built this cycle** | **FIT TO LAND** — PM and sales end to end, reviewed twice; **waiting on a gate run.** Assoc door, building-page owner, change dialog and entry links still out | `docs/plans/BUILDINGS-AND-OWNERS.md` **section 10, not re-litigated**. One form, three doors. **The owner field is required**, search-first across the whole company, create inline if not found. **One owner record; the kind is the attachment, never a field on the person.** *"This company owns it"* in one click attaches the company as its own owner — one row, no new concept. **Effective-dated only for the PM owner.** The owner record moves to core: **stage (a) only; owner roles with their own dates are stage (b) and not in this cycle.** The reading happens inside the build, not as a round of its own — **but if it contradicts the shape (more than one owner model, money hanging off the seller), stop and write the line.** Out and staying out: what the books do when the owner is the company, selling a whole building as one item, the six transfer directions |

**Everything already in the queue below stands** — C lands with largest-remainder, B lands with its
three answers, then H, I, J, D, E, K, L.

---

# The queue after the eight answers — 18 November 2026, 20:15

**Read `FROM-OWNER.md`'s top section first — "the eight answers".** Everything that was held on me
is answered. **Nothing in this queue is waiting for the owner.**

| # | item | status | the ruling |
|---|---|---|---|
| A | the brand swap, whole | **DONE** `c815aae` + `64fb32a`, every gate green | — |
| F | the platform console | **DONE** `4c1a75b` | — |
| C | the quota tool, stage one | **LANDED** `dd207bb`, on an independent reviewer's verdict | **largest-remainder**, one point at a time to the largest fractional parts. **Tie-break deterministic and named: unit number ascending**, said in the response and on the screen. `tookRemainder` = "took one of the leftover points"; several rows carry it; the screen names all of them. Use `standingSharesWithDesignatedHolder`. **Zero share is refused** — a non-owing unit is an exclusion from the basis, not a zero, and comes to me as its own item |
| B | the reservation link | **land with the three answers** | **1. Redact the body** — token replaced by a marker in the message log. **2. The line goes on the page:** *"This is an offer, not a reservation; the unit may be taken until your deposit is recorded."* **3. Record the mismatch, do not refuse it** — copy the quoted figures onto the reservation's event facts |
| H | the granter's name on the allowance line | **DONE** `33e23d2` | `createdById` exists; the API does not return it. Add it to the payload. Never invent a name |
| I | **the Prisma alignment** — `^6.19.0` / `^6.12.0` made one | next, **its own run, its own gate** | and **re-measure the five driver behaviours on the aligned pair before it lands**: the null filter, the silent coercion of a plain number into `BigInt`, the refusal of a fractional one, the legacy row needing no backfill. The suites' headers already record the versions |
| J | **the durable loop** — a real scheduled task that survives the session ending | **BUILT** `7a4b8b2` — **one line short of installed; registering it is yours** | over the hour: stop, write the line, back to the queue. Same seven rules. **Rule 7 holds however durable it is: it is not continuity** |
| D | owner money re-keyed off login ids onto `Person` | next (lane) | unchanged |
| E | the platform subscription invoice | next (lane, behind D) | unchanged |
| K | **the supplier's share of a kept utility payment booked as the client's income** | next (lane, behind E) | a defect. Same family as "Owed to Sellers, $52,000 the company owes itself" — **a figure that reads as profit and is not** |
| L | the FIXED management fee's third answer | **DONE — the page is written**, `docs/questions/b23/THE-FIXED-FEE-THREE-ANSWERS.md` | today's code, ADR-046 and the third answer side by side, **with the figure each produces on the same building**. No fee is ruled from a description of a disagreement |
| S | **A gate whose answer depends on the machine, not the code** | next, **small, its own run** | Two found tonight, same family. **(a)** `tsconfig.json`'s `include` names `.next/dev/types/**/*.ts` explicitly, so excluding `.next` does not save it, and web `tsc` fails on an invalid file **the dev server writes** - Next edits that config itself, so the verdict turns on whether a dev server ran recently. **(b)** fixed already (`973a891`): the env guard blanked only keys a local `.env` happened to define, so a machine without one - i.e. CI - got no protection. **The rule to take from both: a gate must not be able to answer differently on two machines with the same code** |
| T | **C's residuals, from the money review** | **DONE** — four fixed, the fifth left with a reason | **(a)** the save path's label is numbers-only, so a refusal raised without the preview still prints "Unit A-1" twice; **(b)** an N+1 **inside** the repeated-number branch is unpinned - the no-repeat case asserts zero reads, the two-Building case does not assert one; **(c)** "where those are equal" has no plural antecedent in the one-point sentence; **(d)** `compareUnitNumberThenId` is exported and imported nowhere; **(e)** `period-owners` still orders by raw id, now the only unit ordering in the file that is not the house order |
| W | **The diff guard cannot be told about a deletion** | **needs your word** | A `D` is always a violation and the refusal says *"on the allowlist for modification, not deletion"*, so **a dead file this guard watches cannot be removed at all** without changing the guard. It bit tonight: a dead, unmeasured second writer of the company's theme tokens was deleted **on the colour guard's own written advice** - *"delete the file, or rename its hook"* - and a different guard refused it. I built the fix (a declared `deleted` list that answers only a `D`, with a **stale declaration failing** so it cannot become a standing permission) and **the attempt to edit the guard was correctly stopped as undermining oversight. I did not work around it.** The file is restored and still pinned. **Your call: close the gap, or rename the hook instead and leave the file.** |
| X | **Two doors to a colour nobody measured** | next, **with V, not before it** | **(a)** `companySchema` accepts a **3-digit** hex and does **not** lower-case, and it governs **two API routes** - `POST /global/company/setup` and `PUT /global/company/update/:id` - not the create form, which sends no colour and has no input bound to either field. Closing it forces the lower-casing and contrast questions together, so it belongs **with V**. **(b)** `pdfBrandColor` and `pdfAccentColor` have **no hex validation at all** and are painted straight into a document - now more visible because the corrected copy sends people to that screen |
| Y | **Line endings decide whether a plant tests anything** | **DONE** — `harness/plant.mjs`, committed, self-testing, **in review** | `core.autocrlf=true`, **no `.gitattributes`**, so a file's endings on disk depend on who last wrote it - and an agent's own plant moves them. **Three-way, measured both languages:** Python with any anchor is safe (its read translates `
`); node with a **single-line** anchor is safe; node with a **multi-line** anchor **silently does nothing**. One plant came back green having never applied. **The API worktree has no Python at all**, so a plant there defaults to node - and that is exactly where the CRLF file with the unguarded change lives. **The fix is that a plant must ASSERT IT APPLIED** (anchor found, bytes changed, revert byte-for-byte), in something committed, recording the table as the REASON and not as a rule to remember. **A `.gitattributes` is NOT the fix and could make things worse**: tonight's Python writes are benign *because* autocrlf normalises on commit, and `* -text` or `eol=crlf` would turn each of them into a whole-file diff retroactively. That safety rests on an unversioned local setting nobody has written down |
| V | **The server does not measure contrast** - only the screen does | next, **your call on the shape** | A direct `PUT` can store an unreadable pair. **MY FIRST RULING ON THIS WAS WRONG: I said the consequence was bounded because such a pair paints nothing. It painted invoices.** `pdf-settings.ts` fell through to the dashboard pair for a document's brand colour, which is printed on the invoice, the bill, the owner invoice and the association owner statement - **including the line carrying the amount due** - and the PDF form arrived pre-filled with it, so an administrator pressing Save was enough. **Fixed:** document colours now come only from the PDF settings screen, with three tests and both plants red. **Still true that the API does not measure contrast**, and still right not to copy the recipe there - *"a ratio measured on one mix and painted with another is a number nobody measured"*. Closing it properly needs **one implementation both repos read** |
| U | **B's unexplained exit code** | **blocking B** | One mongo run **exited 1 while its own JSON reporter said 8 passed, 0 failed, success true**. Four further runs exited 0. It coincided with two agents on one mongod. **B does not land until this is clean**: a suite green in its own words and red in the shell is a question, not a pass. The rule it tests is yours - a verdict comes from a JSON reporter or an exit code - and this is the first time the two have disagreed rather than one being absent |

## Two standing rules added today

1. **A change ships with its unproved parts labelled unproved.** A step that looks load-bearing and
   is not will one day be "simplified" by somebody who trusts the file.
2. **A figure that moves between two identical saves is a figure nobody can defend in front of an
   owner.** Every apportionment names its tie-break.

---

<!-- LIVE-QUEUE-ENDS-HERE -->
<!--
  Everything ABOVE this line is work. Everything below it is the record of finished rounds, kept for
  reading and not for working from.

  The durable loop's rule 1 - "it re-invokes only while an item says next, and an empty queue ends it" -
  is decided by scripts/owner-loop/queue-has-next.ps1, which reads ONLY the rows above this marker.
  It is a declared boundary rather than a guess at the file's shape, because both guesses were wrong:
  reading the whole file found seventeen items "next", seven of them from rounds finished weeks ago, so
  the loop could never have stopped; and reading only the first table found one, because the live queue
  is two editions deep whenever a new note arrives in front of the old one.

  IF THIS MARKER GOES MISSING the script exits 2 - "could not read" - and the loop stops and says so.
  It does not fall back to reading the whole file, and it never reports "nothing is next", because
  "I cannot tell" and "the work is finished" must not share an answer.

  MOVE IT when an edition is finished: down past the table that is now history.
-->

# The run of 18 November 2026, 15:25 — six hours, nothing left to measure

**Read `FROM-OWNER.md`'s top section first — "six hours, and every decision taken".** All six
measurements of the 14:00 run are ruled there. **This run contains no measuring and no questions.** **A, B, C and F are independent — run them in parallel, one orchestrator issuing the commands.**

**Why the last run was an hour:** my 14:00 brief said *measure anything whose size is unknown and
bring me the number rather than starting it.* It did, and then the queue's next item was a decision
of mine. **The stop was in the brief. It was not a fault of the work.**

**Every report carries the provenance line** — who built it, who reviewed it, on which model. A
report without it is a defect in the report.

## The order for these six hours

| # | item | status | the ruling it rests on |
|---|---|---|---|
| 0 | **The continuity loop on this machine** — a timer that re-asks the protocol question, with the seven rules | **DONE (15:36)** — minutes, not an hour: the timer already exists on this machine (Claude Code's own self-paced loop), armed with the protocol prompt verbatim. **Session-scoped, so it dies with the terminal**; the durable scheduled-task version is NOT built and is the hour he said not to spend. Rules 1–4 are my behaviour, not the timer's, and TO-OWNER says so. Off switch: "stop the loop". | FROM-OWNER 15:40. **Never auto-approves anything on the "still ask me" list; stops and writes the question. Every gate runs as it runs now. One line per cycle in `TO-OWNER.md`. An off switch in one step. It is not continuity and must not be called continuity.** If it is bigger than an hour, say so and go straight to A. |
| A | **The token swap, whole** — all 25 declarations, `--navy` → `--brand`, `--gold` → `--accent`, 69 refs in 16 files, same change | **DONE — `c815aae`** on `spike/b21-ui`, 22 files, 69 live references → 0. **`--gold` became `--highlight`, not `--accent`**: that name is shadcn's hover/selection fill read by every component, and `--brand-accent` is overwritten per company at runtime — both verified before accepting the deviation. Four small decisions left for him in the brief, incl. the dashboard hero still being a navy illustration. | FROM-OWNER §2. Accent → mint; selected → a tint of brand green; **"Vacant" gets its own chart colour, not a brand one**; rail flat `#0B1420`, no gradient; dark keeps `tokens-dark.css`'s structure with green hues; **switch stays hidden**. PWA blue and the 23 images are a separate job, listed and done after. **E-mail and PDF templates keep their own palette — deliberately. Write that down where the next reader will find it.** |
| B | **The reservation link, four-day version — no payment on it** | **BUILDING** — schema landed (`4442cb7`, `ReservationLink`). Deviation recorded: with no payment there is nothing for "single-use" to mean at the moment of reading, so `usedAt` is stamped by the act that consumes it — staff recording the deposit — and expiry does the rest, which is his own release rule. | FROM-OWNER §1. Life = shorter of 72h and move-in. **Reserves nothing until the deposit is recorded; first payer wins; expiry is the release. No pre-paid hold.** |
| C | **The quota tool, stage one** | **BUILT AND HELD — a money decision is with him.** 24 plants, all red. But the single remainder holder carries up to (units − 1) points: at 70 equal units, 202bp against 142, ~42% more levy for one owner. Arithmetic re-checked by the orchestrator. **Not landed, and no screen is being built on it**, until he answers "largest-remainder" or "leave it as one holder". Independent review in progress. | FROM-OWNER §4. Three bases, the computation, the remainder **assigned deliberately and named on screen**, one balanced save per building. Effective-dating is stage two. |
| D | **Owner money re-keyed off login ids onto `Person`** — money lane, behind the current item | next (lane) — **not started**, waiting for C to clear the worktree and for the lane | FROM-OWNER §3. Five models key an owner's money on their login id. Reviewed by someone who did not write it. |
| E | **The platform subscription invoice** — money lane, behind D | next (lane) | FROM-OWNER §6 and the 14:00 four rules: our logo, **never posts to the company's books**, its own number sequence, a receipt with an amount. Rate card raised later. |
| F | **The platform console** from `docs/ui/platform-console.html` | **DONE — `4c1a75b`**. Built to the mockup; roughly a dozen of the mockup's own figures left off, each listed with the API field it would need, because "a dashboard that shows a figure it cannot compute teaches people to distrust the ones it can". The old platform dashboard is NOT deleted — it still answers at `/dashboard/global/overview`. | the mockup is ruled; build it as it stands. |
| G | anything still marked **next** below | — | in the order it already has |

**Not now, and keep the number:** the payroll gate (30–40h, 45–60 with the price rule). **When a
client asks for payroll by name, we answer the same day.**

**Not now, and it is not what I thought:** the duplicate-person list. There is none — what exists is
a save-time warning on one creation path out of four, written to an audit field nobody queries.
**Build the list before the screen, and not this week.**

---

---

**The retired queue of 16 November (and its lane rows, all DONE or restated above) is in
`QUEUE-ARCHIVE.md`.** The live queue is this file, above this line. Do not read the archive
in a routine cycle.
