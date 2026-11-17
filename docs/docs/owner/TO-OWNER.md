# To the owner — 17 November 2026, 06:30

## First, a correction, and it is the same one as last night

**I told you in a commit message that no frontend calls Record payment.** Two do, and after my change
both would have answered **400 on every click** — the dead button moved from the record to the screen,
which is the outcome your ruling was against.

The independent money review found them. I had searched `src/` in a Next.js app whose pages live under
`app/` — a directory that does not exist there — so the search could only ever return nothing, and I
read the empty result as an answer.

**That is my own fourth rule, four hours after I wrote it:** an estimate that rests on a classification
names the classification. "The web repos" was a classification I invented, and it was wrong twice over
— about where the files are, and about which checkouts count. It is also the third vacuous check of the
night: a grep that cannot fail is a grep that proves nothing, and I keep writing them.

The screen is fixed and landed with the API, so nothing shipped broken. But you ruled on my sentence,
and the sentence was wrong.

---

## Record payment records the payment

Taken on the recommendation, since you put it first in the lane without choosing: **(a) now**, (b) when
a provider asks for a part payment. `markUtilityBillPaid` wrote exactly `{ status: PAID, paidAt: now }`.
It now records the amount, how the money arrived and a reference, and **refuses the two things it cannot
hold honestly** — more than the bill asks, and less than it asks, with the refusal naming what is left
to come. The screen asks for all three and shows both refusals before sending.

The method is a three-value enum in your own words from this morning — *gacan, bangi ama mobile* — and
deliberately **not** a pointer at the company's `PaymentMethod`: a provider has no books here, and
pointing a receipt at the company's accounts would claim a link that is not there.

**The review found three things, and the worst was mine.**

1. **A basis that claimed a control that is not there.** I wrote that `assertBooksOpenFor` stands over
   the bulk bill create. It does not — both calls in that file are on the payment paths. Your words are
   *"a specification that says a control exists is worse than one that says it does not"*, and I put one
   in the register hours after correcting §3.8.1 for exactly this. **The gate could not catch it:** it
   proves a basis's control *names* are real, never that the call is present.
2. **Recorded and never returned.** `billSelect` was untouched, so the amount went into the database and
   into no response — the provider would still read "paid, at 06:12" with no amount. The same sentence
   your ruling was about, one layer out. All three bill selects now return it, the tenant's included.
3. **The status check was not atomic.** Two requests could both read SENT and both write, the second
   silently replacing the first receipt on a row that holds one amount and no history. Now the status is
   in the `where`, with a 409 — the house pattern from the very file this area's register points at.

And **a hole my own refusal opened**, which the reviewer proved at runtime: a PAID bill was still
editable, so marking it paid for 120 and then raising its total to 620 left `{ PAID, total 620, paid
120 }` — exactly the state the partial refusal exists to prevent, one route over. A paid bill is now
frozen, which is what the guide already said: *"Paid dib ugama dhigi kartid Unpaid"*.

Twelve cases, the three new ones proved both ways. The race one is a real simulation, not a text pin.

---

## This needs your ruling, and it is money

**A bulk utility bill dated before the Books Start Date is created, and its journal entry is silently
skipped.** `postJournalEntry` is called without `strict`, so the gate says no and the function returns
`SKIPPED` rather than throwing. The reviewer proved it: bill created, `totalAmount: 3000`, journal
entries with that source type — **zero**. A company expense on the books with nothing behind it.

The payment path on the same model *does* refuse (`assertBooksOpenFor`, two places). It is the bill that
does not.

I have not fixed it, because it changes what the bulk path does with money, and that is its own change
reviewed on its own. **One line from you and it is next in the lane.**

---

## The four answers, done

**The seed factory — and the number you asked for.** There is no shared seed factory; every suite seeds
inline, so the fix went into `FakePrisma.seed` itself. **799 → 269 tests in 100 suites.** `company` was
2563 of the original 2684 field misses on its own. 269 is not small, so the number comes to you:
`docs/briefs/b23/required-scalars-the-remainder.md` has it field by field, with two decisions and my
recommendation.

The one worth your eye: **`stateChangedAt` looked like safe bookkeeping and is not** — a deal's
closed-on business day is computed from it, so inventing it would be the `periodStartDate` fault again.
`unit.floorNumber` went the other way, and only because I checked: validated, never branched on.

It has already found something. `pdfContactPhone` and the whole effective-contact block were `null` in
every recorded PM answer — **a letterhead with no way to reach the company on it.** The PDF settings
were not wrong; they were faithfully reporting a company that cannot exist.

**The guard declaration — per commit, with your split.** A change to the protected rules declares itself
with a reason; adding an ordinary file to the allowlist does not. Tonight's web change is the routine
kind, so it is an allowlist entry and nothing more. The two *can* be told apart in the data, so I did
not need the stricter reading.

**The six terms — and three of them already had a bullet.** My narrowing compared `glossary.md` against
the guide's *screen* text rather than against the glossary block's own bullets, so "has no bullet" was
the wrong test and I gave you three terms to write that already had one. **Your writing is used anyway**,
because for those three it is better and in one case it is the point: *Reverse* was four words that said
what it is called and not what it does, and *Deactivate* was **missing the contrast you put in on
purpose**. The bullet that was there did not tell them the difference.

With your fuller definitions the glossary ran 21pt over and the builder refused — *"only a screen may
run to two"*. **I let the glossary flow instead**, taken on the recommendation: your reason for a
two-page screen reaches further than its letter, and the alternative was dropping your words or
shrinking them until nobody reads them. 48 definitions, split between bullets, never through one.

**The duplicate count — the index is built and proved on a real mongod.** Ten cases, the planted failure
both ways in one file: the duplicate is refused while the index exists, and with the index dropped the
same insert succeeds and the count finds it. The real count is first-real-data gate **G8**, and it is
executable rather than a note — `scripts/utility-bill-index-up.ts` backfills, counts, **refuses with the
rows named**, and only then creates. It never cancels or merges a bill: deciding which of two bills for
one month is real is a conversation with the owner of the data, and the second may already be paid.

**Two things the precedent did not tell me, and both change the design.**

- **MongoDB cannot express "not cancelled" in a partial index filter** — no `$ne`, no `$in`. But a
  cancelled bill must not block its period, because the guide promises the record stays *and* that the
  period can be re-issued. So liveness had to become a field, `isVoided`, set beside the status by the
  one route that cancels. The other design — putting `status` in the index key — is wrong, and the proof
  says why: **cancelling a second bill for one period would collide with the first cancelled one**, so a
  cancel would fail because of an index. A cancel must always be allowed to succeed.
- **Prisma cannot deserialise a `listIndexes` reply that describes a `$type` filter.** It throws
  `Unknown tagged value`, and so does `$indexStats`. The mandate helper you already have works only
  because its filter is plain equality — so **its read path does not generalise**, and anyone copying it
  will hit this. `ensure`/`drop` here ask the database to act and read the answer instead:
  `createIndexes` is idempotent and its reply says which happened, `dropIndexes` throws when there is
  nothing to drop. That is better than a listing even where a listing works, because a listing can go
  stale between the read and the write.

---

## Also

- The utility guide's **Record payment screen is rewritten** for the dialog that now exists, and the
  glossary line that said *"Shaashadahaaga lagaama weydiiyo"* — you are not asked for the method — is
  corrected, because now you are. **Its capture `08-record-payment` is stale**, and goes on the
  outstanding list with the other eleven; I cannot retake it without the app running.
- **A false alarm killed.** The PM characterisation compared raw `JSON.stringify`, so a key moving
  position read as a behaviour change. **I nearly re-recorded on it.** What stopped me was a leaf-walk
  reporting no difference while a byte compare reported one — and then testing the walker against four
  known differences before believing it. Both sites now compare on sorted keys, as its sibling always
  has. The fixture is byte-identical to what was recorded; nothing was re-recorded for it.
- `paidAmount` is a new **Float** money field. ADR-010 leaves PM-era Floats alone in Phase 0 and it must
  compare with `totalAmount Float`, so it is in policy — but ADR-010's rejected option is literally
  "keep Float and round to 2dp at every step", and that discipline is now load-bearing here. It holds
  (swept every `k/100` to 20,000: no failure), but **it is a decision, not a side effect**, and it is
  yours if you want it otherwise.
- **ESLint cannot run in the web repo at all** — its flat config throws before reading a file. Not mine,
  and not fixed tonight; unused imports were checked by hand.
- Still open from the review and not fixed: the route records **no recorder**, and there is **no way
  back** from a recorded payment. Both are named in the register as what (b) would bring.

## Your rule earned its place a third time

**The duplicate count named no unit.** `countLiveBillDuplicates` returned **"[object Object]"** for
every unit and both dates — Prisma's raw commands hand back MongoDB extended JSON, so an ObjectId
arrives as `{ "$oid": … }` and `String()` on that is "[object Object]".

**Nothing would have failed.** The count was right, the refusal fired, and gate G8 would have printed,
for every duplicate it found:

    unit [object Object]  [object Object] .. [object Object]  2 live bills

A gate that tells an operator there is a problem and refuses to say where — on the one path whose whole
purpose is naming the rows a human then has to go and look at.

**It was caught in the runner the gate uses, not in mine.** My local run passed. The gate's run failed,
because the proof *uses* what it is handed — it cancels the duplicate the script told it to cancel, and
`new ObjectId("[object Object]")` throws. That is your rule of last night, and the third time tonight it
has found something my own run did not.

The lesson is written where the next person will read it: **a function whose job is to say *where* needs
a case that reads the names back, not one that counts the rows.**

## And two more of my own mistakes, since they are the part you said is worth most

**I edited the worktree while the gate was running — again.** The first `land.sh` run refused, and the
reason was mine: it picked up three uncommitted files, including a half-finished index test. Its own
dirty-tree check is what caught it. That is the same fault as the diff-guard proof earlier tonight, and
the lesson is sharper than I wrote it: **the forty-minute gate window is not free time in the same
worktree.** It is rerunning now on a clean tree, and I have not touched that tree since.

**And I let a pipe decide a gate's verdict.** I launched it as `./land.sh … | tail -30`, so the shell
reported **exit 0 for a refusal** — the pipeline's status, not the gate's. The gate said
*"REFUSED: a gate failed (static 0, mongo+gm 1). Nothing was pushed."* and the harness said success. It
is your own rule one layer out: a verdict never comes from a pipe any more than from human output.
Launched bare this time, with the exit code captured.

**And a seventh heredoc mangling.** A `
` inside a test file became a literal newline, which broke the
file into collecting zero tests. My own fifth rule says to stop using a tool the second time it fails
the same way, and I was on the seventh.

---

**Four landings tonight on `phase-0/boundaries`, the last at 07:13** - `3e8790c`, every gate green,
215 mongo tests with none skipped, so the index proof ran in the runner that counts. Six commits:
Record payment, the review findings, the seed factory, the floorNumber fill with the characterisation
fix, the index, and the naming bug the gate caught.

**It took three attempts.** The first refused because I had edited the worktree while it ran; the second
refused on the `[object Object]` naming; the third is green. Both refusals were worth having, and the
first one was mine.
