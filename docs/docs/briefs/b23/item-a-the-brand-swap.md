# Item A — the brand swap, whole, with the rename

Built to the owner's ruling of 18 November 2026, 15:25 §2. Landed on `spike/b21-ui` at `c815aae`.
`npx tsc --noEmit` exits 0, `node harness/diff-guard.mjs` exits 0, both verified by the orchestrator
and not taken on the builder's report.

## What was asked, and what it cost

All 25 declarations rather than the twelve that merely *name* the tokens — thirteen more held navy or
gold as literals and would not have followed a value swap, which is why "do it whole" was the ruling.
`--navy/-lift/-deep/-ink` → `--brand/-lift/-deep/-ink`; `--ink-on-navy*` → `--ink-on-rail*`. Values
taken from `docs/ui/platform-console.html`'s own `:root`. **69 direct references were live; none is
now**, and the single remaining mention of the old names is a comment recording what the colour used
to be.

## The one deviation from the ruling, and why

**`--gold` could not become `--accent`.** The owner ruled the name; the name was taken.

- `--accent: var(--line)` is declared twice in `globals.css` (light and dark) and mapped to
  `--color-accent`, which **every shadcn component reads** as its hover and selection fill.
- `--brand-accent` is also taken: `hooks/useCompanyTheme.ts` overwrites it per company **at runtime**.

Both verified by the orchestrator before the deviation was accepted. The product accent is
**`--highlight`**, with `--highlight-soft` and `--on-highlight`. Taking the word "accent" means moving
the shadcn role across every component first, which was not asked for and is its own change.

## Gold's three jobs, split as ruled

| Job | Was | Now |
|---|---|---|
| Accent | `--gold` | mint (`--highlight`) — `AuthShell`, the sign-in spinner, the hero rule (now flat) |
| Selected state | `--gold` | `--brand-tint` with `--brand` text — `NavbarThemeSwitch` |
| "Vacant, available to let" | `--gold` | **`--chart-vacant-to-let`** — its own data colour |

The third is the rule worth keeping: *"a brand colour must not carry a data meaning, because the day
the brand changes, the chart lies."* The slice **keeps the amber it always had** (`#ea9e18` light,
`#f0b544` dark), so the chart reads exactly as before — it simply is no longer a brand token.

## Four things found while doing it

1. **An existing contrast comment was already wrong**, before this change: dark `--navy #4A9EDC`
   claimed *"6.3:1 on #142230"* and measures **5.55:1**. Replaced, with the error recorded beside it.
   Every ratio beside a moved token was recomputed, and the method reproduces the old file's own
   numbers (6.82 / 7.64 / 4.88 / 3.61) exactly — which is why the 6.3 stood out.
2. **The mockup's own rail heading grey fails AA.** `#64798C` on `#0B1420` is 4.10:1, at 9px. The next
   grey up (`#7E93A5`, 5.82:1) is used for `--ink-on-rail-faint`. **The mockup is wrong here, not the
   code.**
3. **Mint cannot be seen on a light surface** — 1.74:1 on white. The sign-in shield went to `--brand`
   instead. **The "Start here" card border did go to mint and is now faint**, on cream beside an amber
   chip. That one needs a decision (below).
4. **`--brand-accent-strong: var(--warn)`** — a status token feeding a brand token — is left wired as
   instructed, and the visible consequence is that the sidebar scrollbar thumb now runs **mint, amber,
   mint**.

## For the owner — four small decisions, nothing blocked on them

1. **The "Start here" card border**, now faint mint on cream. Brand green or the old treatment?
2. **Chart series 1, 2 and 4 are now three greens**, 1.31:1 and 1.47:1 apart — too close to tell
   apart. It is **latent**: no `.ts`/`.tsx` file reads any `--chart-N` today, and `--chart-2`/`-3` are
   now aliases rather than copies by value, so the series are honest but unreadable the moment
   something uses them. They need distinct hues before any chart does.
3. **`SidebarWaves`** moved from two navy literals to the pill tokens. **The mockup has no waves at
   all** — whether they stay is a design call.
4. **The dashboard hero is still a navy illustration** — a three-stop navy gradient, an `rgba()` veil
   and about a dozen blues in the skyline, plus the building drawings' blue roofs and amber windows.
   **It is the most visible navy thing left in the product.** Recolouring an illustration is drawing
   work the ruling did not decide, and the measurement had already set those two pictures aside as
   deliberate. Say the word and it becomes its own item.

## Beyond the measured scope, done so the chrome is not half-swapped

Flagged by the builder, kept by the orchestrator: four copies of the navy tint `#E9F1F8` and its dark
twin became `--brand-tint`; three navy `rgba()` shadows moved off navy; both avatar fallbacks lost
their gold gradient (mint on the rail, the primary pair in the top bar, as the mockup has them); four
dead `body.dark` rules now read the tokens. Each is revertible on its own.

## What was deliberately not touched

- **E-mail and PDF templates keep their own palette.** *"Those are the documents the client sends
  their own customers. Our brand must not reach them."* Written at the top of the token block in
  `app/globals.css` **and** at the top of `components/pdf-html/types.ts` — 16 lines, comment only, the
  single touch inside the protected folders, so that somebody "finishing the job" reads it first.
- **The PWA blue and the 23 brand images** — listed in
  `docs/briefs/b23/brand-swap-the-separate-job.md`, to be done after. 21 of the 23 are generated from
  `public/sky-logo.png` by a script.
- **The theme switch stays hidden.** Dark values are declared and paired, not exposed.
- **The mockup's text, line and status values** (`--t1/2/3`, `--line`, `--warn`, `--bad`, `--ok`) were
  left alone: the ruling scoped the navy and gold declarations, and moving these would invalidate
  measured ratios across the app.

## Declared in the allowlist, and a weakness in the guard worth knowing

Eleven paths were amended with a per-file sentence, and one new entry added for
`components/pdf-html/types.ts`. **The diff guard matches by PATH, not by content**, so a file already
listed is accepted under whatever rule it already carries — the brand swap would have been waved
through under a rule about "off means gone", and the allowance form under one about removing
`businessType`. Both now say what they actually accept. That is a real limitation of the guard, not of
these entries: it cannot tell which change it approved.

---

**Built by:** a frontend subagent on Fable 5.2 (`claude-fable-5-2`).
**Reviewed by:** the orchestrator, Claude Opus 5 — `tsc`, the diff guard, the zero-live-reference
count, the `--accent` collision claim and the single touch inside the PDF folder all re-verified
rather than accepted on report. **Not reviewed by an independent subagent**: this is not a money-lane
item, where the standing rule requires a reviewer who did not write it.
**Model:** Fable 5.2 building, Claude Opus 5 orchestrating and verifying.
