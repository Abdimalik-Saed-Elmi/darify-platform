# Item F — the platform console

Built to `docs/ui/platform-console.html` under the owner's ruling of 18 November 2026 §10. Committed
at `4c1a75b` on `spike/b21-ui`. `npx tsc --noEmit` and `node harness/diff-guard.mjs` both exit 0,
re-verified by the orchestrator rather than accepted on report. **It has not been rendered in a
browser** — nothing beyond the type check, lint and guard was run.

## What is on it

A greeting and one summary line (*"N companies · N joined this month · N trials end this week"*),
four stat tiles, the three columns, then the table. **No hero. No celebratory badges.** The buildings
bar turns `--warn` when a company is over its allowance; its width is used only for drawing and no
number is printed from it. **No price is computed in the browser** — every money figure is the API's
own.

Route: `/dashboard/global`. The page file is three lines rendering a new
`app/dashboard/global/_components/PlatformConsole.tsx`. Data is one read of
`GET /api/v1/global/dashboard/platform`, through the fetcher and query key the overview page already
had.

## What is deliberately NOT on it, and this is the point of the item

> *"A dashboard that shows a figure it cannot compute teaches people to distrust the ones it can."*

Every number names an API field. Roughly a dozen of the mockup's own figures are **absent**, each with
the field it would need:

| Left off | Why |
|---|---|
| The four tiles' twelve-bar sparklines | the endpoint returns this month and last month only |
| *"$450 outstanding · oldest 21 days"* | **no subscription invoice exists** — that is item E |
| *"Dayax Holdings — 21 days past due — $200 since 28 Oct"* | the API gives a past-due **count** and names no company, amount or date |
| *"+$20, $200 → $220"* exactly | the list carries neither `extraBuildingCharge` nor the pinned plan price. The row shows what they pay beside the next plan's price and **performs no subtraction** |
| *"Real Estate only · asks about rent · +$100 add PM"* | no source for the note or the figure |
| Table column **Modules** (modules sold) | `usage.perCompany` carries only `switchedOffModules`, which appear in Status as "ASSOC off" |
| Table column **Last active** | `lastLogin` is returned only for silent companies; it appears as "Silent N days" in Status |
| The **"Active"** / **"Past due"** pills per row | `membershipStatus` is not returned per company. Status is empty when nothing is known to be wrong |
| *"Mogadishu · since Jun 2026"* | no city and no `createdAt` per row; the sub-line is plan and pinned version |
| Health's *"no alarms in 24 hours"* row | no field, and it is a reassurance row — which the ruling excludes anyway |
| This month / Quarter / Year switch | the endpoint takes no period |

**To show the mockup in full**, `usage.perCompany` and `nearOrOverAllowance` would need `lastLogin`,
`createdAt`, `membershipStatus`, the entitled modules, `extraBuildingCharge` and the pinned monthly
price; past due would need a named list rather than a count.

## Four disagreements, resolved and recorded

1. **Silent companies.** The API files them under `health`; the ruling and the mockup put them under
   **Needs attention**. The ruling wins.
2. **"No new building in 90 days."** The API offers it as opportunity; the ruling defines Opportunity
   as **over-allowance only**. It stays on the overview page.
3. **Ended trials.** `companies.trials` includes companies long past their trial end, **and the data
   cannot say whether they converted.** Needs attention shows those ending within seven days first,
   then ended ones, most recent first.
4. **The stat tiles.** My brief's layout line said summary → columns → table; the mockup has a
   four-tile row between the summary and the columns. The mockup is the specification, so the tiles
   are there — and **none of the owner's four unsourced money figures is among them.** They are
   recurring revenue, companies, in trial, past due.

## The 20-row cap, surfaced rather than hidden

The API slices trials, silent, opportunity, alarms and failed jobs at **20**. Where a list arrives
full, the screen says so — the table carries a one-line note that Status may be incomplete, and the
"end this week" clause is omitted rather than computed from a truncated list. A capped list presented
as a complete one is the same lie as an unsourced figure.

## An error of mine the builder caught

**The token names in my brief did not exist.** I wrote `--t1/--t2/--t3`, `--ok`, `--soft` and
`--warnbg` — those are the **mockup's** names, and I asserted they were the app's. The real ones are
`--ink/--ink-2/--ink-3`, `--good/--good-bg`, `--bg`, `--warn-bg` and `--bad-bg`. The builder checked
rather than trusting me and used the real ones; all 15 tokens it used were confirmed present. Zero
hex literals and zero `--navy`/`--gold` references in the new files.

## Two guard weaknesses, both now declared rather than ridden

- `app/dashboard/global/page.tsx` existed on the baseline with **no allowlist entry**, so the guard
  failed until one was added. The builder added it and said so; the orchestrator read the diff,
  confirmed the wording and owns it.
- **`guardChange` only has to DIFFER from the merge base**, not to describe the change in front of it.
  It already differed on this branch (for the catch-up label map), so every later allowlist edit today
  rode in on a declaration about something else. All three of today's edits are now declared in it by
  name. That is the same class of weakness as the guard matching entries by path rather than content.

## Nothing left the product

The old platform dashboard — rent collected, occupancy, top companies by rent, SMS traffic — is **not
deleted**. It stays on `/dashboard/global/overview`, reading the endpoint it always read, and the
console links to it (`DETAIL_HREF`). Verified by the orchestrator. One route changed what it shows.

---

**Built by:** a frontend subagent on Fable 5.2 (`claude-fable-5-2`).
**Reviewed by:** the orchestrator, Claude Opus 5 — `tsc`, the guard, the token-name claim, the
allowlist entry and the survival of the old page all re-verified. **Not reviewed by an independent
subagent**: not a money-lane item, where the standing rule requires a reviewer who did not write it.
**Model:** Fable 5.2 building, Claude Opus 5 orchestrating and verifying.
