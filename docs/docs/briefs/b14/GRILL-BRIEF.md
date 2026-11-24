# Brief 14, the question round (grill-with-docs): common brief

Every interrogator reads this whole file first. You are read-only: no code, no commits, no servers, no databases, and no run slot.

## Where things are (read these, do not modify them)
- **API:** sukaan-api `phase-0/boundaries` @ eab3ecb. The worktree `C:\dev\sukaan-wt\b13-p21` is at that commit. Read it in place with `git -C` and the file tools. Never check anything out or edit there.
- **Web:** sukaan-web `phase-0/screens` @ ab1e71a. The worktree is `C:\dev\sukaan-wt\b13-land-web`, read-only in the same way.
- **Docs:** this repo.
  - `CONTEXT.md` (the glossary).
  - `docs/decisions/` (every ADR, plus `ALL-QUESTIONS-CLOSED.md` and `RUN-DECISIONS.md`).
  - `docs/questions/` (rounds 1-9 and their answers).
  - `docs/spec/features-guide/content.md` (what the client was shown).
  - `docs/plans/PHASE-0-plan.md` and `PHASE-1-tasks.md`.
  - `docs/briefs/b13/` reports.
- **Never open** `copyData.js` or its history.

## What to produce
Run the `grill-with-docs` skill against your item(s): the client's request (below, verbatim), the code, and the decisions.
- **Never re-ask** what an ADR or an answered round already settles. If the request contradicts a settled decision, that contradiction is itself the question; cite the decision.
- **Look first for:**
  - where the code contradicts the request;
  - where two readings of the request are possible;
  - where a decision would be expensive to reverse, especially before real data exists;
  - where the client's description does not match what is there (e.g. "ownership requires a User" is checked, not assumed);
  - any place a builder has already silently answered the question.
- **Write the file** `docs/questions/r10/<your item letters>.md`. Do not commit it.
  - Begin with **"What is there today"**: a short, evidenced account of the current behaviour, with file:line.
  - Then the questions, numbered `R10-<letter><n>`. Each has:
    - the question;
    - the evidence (file:line, ADR, round);
    - the options;
    - **"Default proposed"**;
    - **"If wrong"** (the cost of reversing);
    - a tag: *blocks <item>* or *does not block*.
  - Write questions the owner can answer: plain words, one decision each. Put the technical detail in the evidence.
- **Reply** to the orchestrator in at most 15 lines: the count of questions, the 3 that matter most, any fact that contradicts the client's description, and what is safe to build before the answers come.

## The owner's items (verbatim)

> Items A, B and F wait for the answers; C, D, E and G may build meanwhile. … Everything here touches PM, so the diff guard and the page comparison apply at every landing.

**A — THE BUILDING-LEVEL OWNER, AND MOVING A BUILDING BETWEEN THE THREE LINES. Design.**
The owner has ruled: every building has ONE owner, required at registration — the single party the company accounts with, however many floors. In property management that owner owns everything and everyone else is a tenant; no sub-owners. In association management sub-owners exist, each holding floors or units with a quota. A whole building must move between the three lines in one operation.
Today ownership is per unit with no building-level owner, so one landlord is recorded fifteen times for a fifteen-floor block.
Design: the building-level owner; units inheriting it; a per-unit override kept possible but off by default in property management; and the whole-building transfer as one attested operation over the existing role tables — attach and detach every unit at once, nothing deleted, the history readable afterwards. Engineer-days, and what migrates.
IN THE SAME DESIGN: the owner record must say whether the COMPANY ITSELF owns the building or manages it for someone else. The postings differ completely — when the company owns it, rent is revenue, with no owner liability and no management charge. Registration is where that is asked, and before real data exists is when it is decided.

**B — THE OWNER IS A PERSON, SHARED ACROSS THE COMPANY. Design plus the first slice.**
Owner identity is tangled with the login: Ownership requires a User, which is why a buyer must have an owner login. The owner should be a Person — a human or a company — who may or may not have a login, and the same Person should serve as owner in property management, owner in an association and party to a sale, WITHIN ONE COMPANY. Never across companies: that boundary does not move.
Already decided — ADR-026, and reversing Person.userId into User.personId — and it sits in the step 5 remainder and the kernel split. The client is asking for it, so it moves up. Take the first slice that stands alone and leaves the golden master unchanged.

**C — THE REGISTRATION FORM. Build.**
Countries pre-populated, Somalia the default. Somalia fills +252 automatically. A map picker using OPENSTREETMAP, not Google — the owner has chosen it; it needs no key and costs nothing. The map opens on the selected country; the person searches for a place or a landmark and the pin sets the coordinates.
Build the picker ONCE and use it twice: here, and for the real estate title chain, which already takes coordinates. Round 7's precision rule — a reading below four decimals is no location evidence — is satisfied naturally by a pin, which closes that gap.
Owner assignment comes from A's design; if A is unfinished, leave the field out rather than guessing its shape.

**D — RESERVATION, AND THE LEASE MINIMUM. Build.**
Property management has no reservation: holding a unit for a prospective tenant before the lease starts, with a holding deposit. Real estate already has one — follow its shape; the modules may not read each other but the pattern is there.
The lease minimum becomes a COMPANY SETTING defaulting to one month, not a hard-coded rule. Some companies let by the day.

**E — THE UNIT CAP. Investigate, then fix.**
Registering a building fails beyond five units. Establish whether that is a plan limit or a hard-coded number and say which before changing anything. Either way five is unusable for a real building: the plan limits need realistic numbers, and the error must name the limit it hit and how to raise it rather than failing bare.

**F — THE PLATFORM CONSOLE. Assessment, then one build.**
Assess the whole global platform: onboarding a company, plans and entitlements, per-company integrations, subscriptions and billing, support access, audit, per-company branding, usage and health. Say what it has and what it needs.
THE FIRST BUILD IS PER-COMPANY INTEGRATIONS — SMS sender ID, WhatsApp number, email settings, WaafiPay merchant credentials. There is no screen for them today, so onboarding a company needs a developer, which defeats the SaaS model. It is a go-to-market blocker, not a quality item. Design how credentials are stored, who sees them and who changes them, BEFORE building the screen. Merchant keys in plain text would be a defect shipped on purpose.

**G — THE TIMEZONE DEFECT. This is wider than it was reported, and it is money.**
R9-32c says a handover dated "today" is refused in the early Mogadishu morning because the API computes the date in UTC. That is not a handover bug. Somalia is UTC+3, so between midnight and 3am local the API believes it is still yesterday — and that affects EVERY dated operation: rent runs, levy runs, invoice due dates, payment dates, period boundaries. A month-end run at 1am on the first posts into the previous month.
Find every place the API derives a date or a period from the server clock, and fix them as one piece of work with a stated rule — the company's timezone decides the day, never the server's. Not one patched call site. Ledger review, because it is money.

**H — THE SMALL DEFECTS THIS RUN FOUND. Build.**
The occupancy-and-vacancy report fails in every state (R9-31). The meter-readings report fails (R9-33). The manager's SMS logs page calls a route the manager API does not have (R9-34). The API's own email texts still say SkyProperty (R9-35).
And two refusal messages leak internals to the user: the shares refusal says "basis points" while the form asks for percent, and the frozen-price refusal shows the raw code "UNDER_OFFER". Both should read as a sentence a person understands.

**Rulings already made (do not re-ask):** R9-29, sales deposits visible in the trial balance with Real Estate off, is BY DESIGN. R9-30, the three read-only write buttons, are HIDDEN. Both are in `docs/questions/PHASE-0-answers-round-9.md`.
