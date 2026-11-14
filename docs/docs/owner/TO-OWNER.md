# To the owner

Saturday 14 November 2026, 19:10 — written mid-run, because a stop at any moment must lose nothing. Your mandate is recorded word for word in `docs/questions/b16/RULINGS-2026-11-14-INTERFACE.md`.

## 1. Where we are

- The interface run is under way. **Phase 1 is built** (the tokens and the sidebar width), not yet judged on a screen; the stack is coming up for the baseline and the sweep.
- Rulings G and J are built and reviewed twice, and **every gate is green except one line of the golden master** — decision L below, which is why nothing has landed.
- API `phase-0/boundaries` `5340557`, web `phase-0/screens` `980bfa1`. Tonight's work is on `spike/b21-ui` in the worktree the demo itself builds from, so phase 6 rebuilds onto it.
- The demo is **down**: it gave up the run slot at 18:10 for the gates and the sweep. Phase 6 rebuilds it and leaves it running, as you ruled.
- Four decisions are open: L, M, N, O below. Three of them come from tonight's tokens.

## 2. What is next, in order

1. **Phase 1's last step**, the comparison baseline re-captured on the new scale — about 40 minutes, chunked, on the same API the last baseline used so the tokens are the only variable.
2. **Phase 2, the sweep.** A tool is being written that measures the breakages instead of eyeballing them: page overflow at 1366, text clipped where it was not, tables past their container, controls that no longer fit. **The whole list reaches you before anything is fixed**, as you ruled.
3. **Phases 3 to 5** — the fixes by area, the dashboard composition, then the sidebar styling.
4. **Phase 6** — one combined check run, the demo rebuilt, the Dayax story clicked, the demo left running.

## 3. Landed and done

**Nothing landed.** Built and committed on `spike/b21-ui`:

- **Phase 1, the tokens** (`f407c21`) and **the sidebar width** (`b8545fa`). tsc clean. The mapping is `docs/briefs/b21/phase1-tokens.md`: 17 of the rows needed judgement, each one written down rather than improvised.
- **Your occupancy question is answered from the code**, with file and line: `docs/briefs/b21/occupancy-question.md`. It is decision M.
- **G and J's last two gates ran**: live MongoDB 194 of 194; golden master 27 of 31 identical where the landing rule is 28. `docs/briefs/b21/gates-g-and-j.md`. That is decision L.

**The sentence you would be angry to learn later: the sidebar you told me to narrow is not the one I was pointed at.** `tokens.css` and the shadcn component both describe a sidebar the live app does not use — every role layout imports its own, at 15.625rem, which is your "248". Changing only the file named in the kit would have moved no page at all. Both are now 216px, and going past the named file is recorded here rather than buried in a commit.

## 4. Decisions waiting

**L. The golden master has a fourth differing file, and it is two record ids. Recommended: accept it and land G and J.**
In the whole run, beyond the three files already declared, exactly two lines changed, both of them an invoice id inside the payment gateway's own record — `174228840000013` became `174228840000026`. No amount, no date, no reference, no balance moved anywhere. The cause is understood: the new guards write one extra document inside the transactions they protect, so the gateway's counter stands further along by the time those records are made. Re-baselining is not mine to decide (ADR-049).
- **Accept the fourth file as declared and land (recommended).** Cost: the 40 minutes of gates already spent; the landing itself is minutes.
- Or **hold G and J** until the gateway's fake counter is made stable per step. Test-harness work, **not measured**.
- If left: four reviewed money guards stay unlanded at `b4ede00` with every other gate green.

**M. Occupancy: 4 of 4, not 4 of 16 — and today's 25% is neither.**
The stat card divides a role-scoped numerator (4 occupied of the managed) by a register denominator (16 of every unit). The buildings overview, from the same endpoint, already says 100% because both its numbers are role-scoped. So the two readings already contradict each other on today's screen, and your ruling of 13 November already chose: occupancy follows the role.
- **Occupancy means the business, 4 of 4 = 100% (recommended):** the stat card reads 100%, its context line carries "4 of 4 managed", the register stays its own figure, and the donut's grey slice carries the 12. Card and ring then agree. Cost: small, one controller and one page; **not measured**.
- Or **the portfolio**: then the numerator must change too, counting every let unit on the register, or the mixture stays.
- Nothing has been changed either way.

**N. One of your tokens fails contrast, measured, not guessed.**
`--ink-3` `#7B8EA0` is now the app's muted text, and it is **3.38:1 on white** — below the 4.5:1 needed for body text. `--ink-2` `#44586B` is 7.36:1. You said you would change the token rather than patch the screen, so: shall muted body text use `--ink-2`, with `--ink-3` kept for the 10px uppercase labels only? Also measured, for your eye: `--gold` on white is **2.23:1**, so gold must never carry text or a thin icon on a white card — it is a chip and rule colour; `--good` is 4.34:1 and `--warn` 3.86:1, both large-text only.

**O. Light goes navy, dark stays orange.**
The kit has no dark values and inventing them is exactly what you forbade, so the `.dark` block is untouched. Dark mode now contradicts the brand. Leave it until the kit covers it, or drop dark mode from the product until it does — your call.

## 5. Found, not fixed

| Finding | Severity | In anyone's path today |
|---|---|---|
| Much of the chrome is hard-coded hex, not tokens: the navbar `#1a2234`, the page background `#f4f7f9`. The tokens cannot reach them, so those surfaces stay the old colours | Medium | **Yes, on every page, until phase 3** |
| `useCompanyTheme.ts` still overrides the brand accent per company at runtime, so a company's own colour can override the new brand | Medium | No, no company has set one |
| shadcn inputs use `text-base` to stop iOS zooming on focus; at 14px that zoom may return on a phone | Low | Only on a phone |
| `--secondary`, `--muted` and `--accent` all became one kit tint, so three roles now look identical and orange-tinted hovers are blue-grey | Low | Yes, as flatness |
| **DEF-1 family: the system can record but cannot un-record** — a photograph, an entry in a flat's history, a recorded person | Medium | Yes, at the first mistake in live data |
| A refusal can still reach the client as a server error in two pre-existing places (a lost retry on the letting guard; a failed second read while naming the unit). Brief 19's, not this batch's | Medium | Rarely, and it looks like a crash |
| Another money path with no role check is to be expected until the pinned build check (I) is built | Medium | No, while these are shut |
| The letting-guard document is now written inside every rent-money transaction. **Not measured against a real database** | Medium | No, until the live system is busy |
| Five places leave a request hanging with no answer when an error escapes. Not money | Medium | Yes, rarely |
| The scheduled jobs log a failure and raise no alarm. Switched off; fix before switching on | Medium | No |
| Rulings B, C, D not built: the alarm screens, the hand-made rent schedule, the two-process re-post race | Medium | B silently; D only with more than one process |
| An open-ended lease lifts the role refusal for an invoice period years ahead | Low | No |
| A lease that began inside the role keeps taking the Service Fee after the flat leaves. **Deliberate, and ruled** | — | Yes, and correctly |
| The corrected start date is not marked on the period row; Real Estate and Association periods cannot be corrected at all | Low | No |
| An expense edit that moves its date outside the role is not re-judged | Low | No |
| A lease made before the rule and still pending can be made active without the role check | Low | No |
| Company logo and document links do not load where no file store is set up | Low | No |
| Guided onboarding of a new company: decided, not built | n/a | Yes, at the first sign-up |
| Features Guide v5 lacks four built features | Low | Yes if shown |

Three import gates are on their own list, `docs/plans/FIRST-REAL-DATA-GATES.md`.

## 6. What only the owner can supply

- **The restart with `CLAUDE_CODE_DISABLE_BG_SHELL_PRESSURE_REAP=1` in the environment.** A running session cannot restart itself with a new environment, so this one could not carry out that instruction. Heavy steps are being kept short in the foreground instead.
- The e-mail footer phone, e-mail and postal address.
- The real plan limits: units and buildings per plan.
- A corrected logo file (every document still reads "SUKAAN PRORPERTY L.L.C").
- Which of three things caused the five-unit failure on the live site.
- How the live server runs the API: one process or several, and whether the process manager restarts it and rotates its log.
