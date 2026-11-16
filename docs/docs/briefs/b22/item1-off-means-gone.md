# Item 1: off means gone — built

The owner's order, 05:10: *"1. **Off means gone** (6h30, with the cut-off deleted) — it is in front of
a paying client today, and the 19 padlocked doors go with it."*

Two commits, one landing: `697ba14` (API) and `a56279b` (web).

---

## 1. The fault that was in front of a client

`lockedSection()` in the sidebar kept every route of a business line the company had not bought and
**swapped its icon for a padlock**. That was ADR-008 as amended — *"the Module is shown locked, not
hidden, so the Company can see that it exists and could be bought"* — and his ruling on seeing it:

> *"A company that does not have Association Management should not see Association Management. Not
> greyed out, not read-only, not explained — gone... A product that shows you three doors and locks
> two of them is a product that reminds you twice a day of what you did not buy."*

**Nineteen doors are now absent rather than locked**: Association Management's 15 routes and Real
Estate's 4. `lockedSection` is deleted, and the `Lock` icon import went with it.

**At both levels**, which was the one thing I flagged rather than decided, and he ruled on it:

> *"A staff login without a grant sees no padlocks either. A locked door is a locked door at every
> level, and a person who cannot use a screen is not helped by being shown where it would have been.
> If they need it, they ask their administrator — and the administrator's own screen is where a
> person is told what they have."*

**A typed URL is gone too.** One `ModuleGuard` sits behind both lines' layouts and sends the person
to their own dashboard **with nothing said**. That silence was my decision under his 01:10 rule: the
other answer was a 404, and a 404 tells you something is there.

**A building page** no longer lists a business line the company cannot open. It used to answer a
locked entry with no periods — the same padlock, one surface along — and the module's own reader was
never called, which is still true: nothing is reachable, and now nothing is advertised.

## 2. The cut-off that would have taken a product away over a weekend

Three branches in `current-use.ts` lapsed a trial, an active entitlement and a past-due one to
read-only **the moment a date passed, with nobody touching anything**. His ruling:

> *"A company would arrive on Monday to a product that had taken itself away over the weekend, and
> the first they would know is a tenant asking why the invoice did not go out. Delete all three.
> Nothing in this system ever reduces what a paying company can do without a person deciding it and
> a record of who decided."*

**All three are deleted.** `trialEndsOn` and `endsOn` still mean something — the platform dashboard
lists trials by end date, soonest first, so a person sees it — but they do not act.

## 3. Two states, and what happened to the third

| | |
|---|---|
| `CurrentUseLevel` | `full \| read_only \| none` → **`full \| none`** |
| `ENTITLEMENT_STATUSES` (what may be **set**) | 6 → **5**: `read_only` cannot be set again |
| `PHASE_0_WRITABLE_STATUSES` | `active, read_only` → **`active, suspended`** — on and off, because somebody has to be able to switch a module off |
| `useAllows(use, mode)` | the mode no longer changes the answer; the parameter stays so every caller reads the same and there is one place to put it if a mode ever matters again |
| Web `ModuleUse` | the same two states; the hooks no longer return `readOnly` |

**A row that already holds `read_only` reads as FULL**, with its own reason word
`READ_ONLY_WITHDRAWN`. This is the one decision in item 1 that could have gone either way, and the
reasoning is his own rule: reading it as `none` would have **switched off every company anybody had
put in the half-state, the moment this shipped**. The reason word exists so those companies can be
listed and given a decision — on or off — by a person.

The same care on the web: `moduleUseFor` **normalises an unknown answer to on**, so a new web
against an old API cannot hide a module from a company that has it.

`MODULE_READ_ONLY` survives in the refusal table, unreachable, with a note saying why: an old client
may still hold the code and a reader of that table should find out what happened to it rather than
wonder. A test proves nothing can produce it any more.

## 4. The seventeen screens, and the thirty-five test cases

**The screens:** `readOnly` is out of the hooks, so `tsc` named all seventeen; each one's write
actions are simply the screen's write actions now. The unwrapping was done by matching brackets, not
by regex, and the script was written to **refuse and print** anything it did not recognise rather
than risk mangling a screen. **20 files, 83 insertions, 119 deletions.**

**The tests** were the real cost, as measured: **35 cases across 7 files**, read one at a time.
Nothing was deleted to make a number true — every case was either **inverted** (it now pins the
opposite behaviour, with the ruling quoted above it) or **re-pointed** at `suspended`, which is what
"off" means now:

| File | What it proves now |
|---|---|
| `current-use.test.ts` | rewritten: no date takes anything away; two states; the withdrawn status reads as full |
| `module-switch.test.ts` | **off refuses every method, GET included** (it used to prove reads passed) |
| `module-switch-proof.test.ts` | the whole sweep inverted: every route of an off module answers `MODULE_DISABLED` and touches no model; and nothing can answer `MODULE_READ_ONLY` any more |
| `module-use.test.ts` | two answers, plus the withdrawn row reading as full |
| `building-businesses.test.ts` | an off business line is **not listed at all** |
| `levy-payments.service.test.ts` | a company with assoc **switched off** gets no reminder |
| `entitlement.service.test.ts` | `suspended` is settable and logged; `read_only` is refused |

## 5. ADR-008

**Superseded, not edited.** `SUKAAN-SPECIFICATION.md` 5.4.1 now says the module is hidden, with his
words and the date; 5.4.1a records the two states and what happens to a row holding the withdrawn
one; 5.4.1b records that nothing switches itself off; 5.6.1's 60-day wind-down is struck through
with the half-state it rested on, and replaced by *platform staff export the data* — one named task
on our side rather than a permanent state in the client's product; 7.3.7 is marked superseded.

## 6. The gates

Run by `land.sh`, which refuses to push on any failing verdict — see
`every-verdict-audited.md`. The numbers are in the landing log.
