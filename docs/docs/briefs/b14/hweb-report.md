# Brief 14, H web follow-up: the manager's read-only SMS section, and the refusal sentences in the docs

Built on Opus (Fable out of usage; the owner approved). Read first: BUILD-RULES, b13 SECTION-BRIEF, `h-report.md` section 3, PHASE-0-answers-round-10 (manager SMS scope approved; frozen-price sentence approved), CONTEXT.md and docs/decisions.

**Status: the code and the docs are committed and pushed. The proof run was stopped by Claude Code's low-memory reaper at about 17:28, during `next build`. Per the reaper's notice I did not restart it. The click-through, the screenshots and harness:compare have NOT run.**

## 1. Web: sukaan-web `spike/b14-hweb` @ 2719bec (from phase-0/screens @ 46af7e6), pushed

**Closest existing screens, and the shapes I copied:**
- `app/dashboard/admin/users/_components/List.tsx`: `const { kind } = usePortal()` with `kind === "manager"` gives one admin page two portal forms. `buildings/_components/List.tsx` (`canCreateBuilding`) does the same thing to hide a create button.
- `app/dashboard/admin/leases/archive/page.tsx`: a page that is only a `redirect(...)`.

**Pointing the three pages at /manager/sms/\*: no edit was needed.** The three manager pages re-export the admin pages. `lib/api-client.ts:97-103` (`apiFetch`) already rewrites every `/api/v1/admin/...` call to `/api/v1/manager/...` on a `/dashboard/building_manager` path. So the overview (`/sms/analytics?days=7`), the log (`/sms/messages?...`) and the send page's recipient list (`/sms/recipients?limit=200`) already call `/api/v1/manager/sms/*` on the manager portal. Before 3d455f8 those calls got 404, and that 404 is what the baseline pinned (R9-23). From 3d455f8 on they get answers. No web page calls `/sms/batches`.

**Hiding "Send SMS" for managers (2 files, both PM, both fail the guard):**

| Path | Change | Reason |
|---|---|---|
| `app/dashboard/admin/notifications/page.tsx` | `const { kind } = usePortal();` and the "Send SMS" button is wrapped in `{kind !== "manager" ? (...) : null}` | The manager's SMS section is read-only (R10 H2 (b), approved). `/manager/sms` has no send route, and the owner's rule is "Do not suggest an action the system refuses". For an admin the page renders exactly as before. |
| `app/dashboard/building_manager/notifications/send-sms/page.tsx` | The re-export of the admin send page is replaced by `redirect("/dashboard/building_manager/notifications")` (the `leases/archive` redirect idiom) | Without it, a manager who types the URL gets a full send form whose submit posts to `/manager/sms/bulk` and gets 404. |

**Not changed, on purpose:**
- `SidebarRoutes.tsx`: `managerRoutes` has no "Send SMS" item. Line 480 is `{ id: 52, label: "SMS", href: ".../notifications" }`, and it should stay because the section is still readable. Appendix B A1 also requires `managerRoutes` to stay byte-identical.

**Left as they are, for the orchestrator to decide** (the brief said to change nothing else):
- The overview subtitle still reads "Send bulk SMS Messages to tenants, owners and staff, and review delivery." on the manager portal too. `users/_components/List.tsx:126` shows how a manager-only subtitle would be written.
- The analytics strip's "Latest bulk sends from SMS → Send SMS" (`_components/SmsAnalyticsStrip.tsx:100`) also still shows for managers.

**Guard (`npm run guard`): FAIL, as expected, with exactly 2 violations.** The orchestrator should add both to the allowlist at landing:
- `M app/dashboard/admin/notifications/page.tsx`: Send SMS hidden when `usePortal().kind === "manager"` (R10 H2 b); the admin render is unchanged.
- `M app/dashboard/building_manager/notifications/send-sms/page.tsx`: the manager re-export becomes a redirect to the manager's SMS overview (R10 H2 b, no send route).

A NUL-byte scan of both files found 0 NUL bytes.

## 2. Docs: docs repo `main` @ 68aa323. Only these two files are committed:
- `docs/ui/PATTERN-CATALOGUE.md` pattern 16:
  - **Quotas row:** now lists the seven reason sentences exactly as `quota-rules.ts:41-54` builds them at 3d455f8. Units are named by number, and shares are given as percentages through `formatBasisPointsPercent`. The row also gives the "Participation Quotas refused: " wrapper (`association.service.ts:181`, 400), the 409 for a Unit that is already attached (`:172`), and the levy run's own sentence (`levy-apportionment.ts:84`).
  - **New row `PRICE_FROZEN` (409):** the two sentences from `listing-rules.ts:84-87`.
  - **New row `BAD_TRANSITION` (409):** "A listing cannot move from {Label} to {Label}." with the plain labels from `state-labels.ts` and the staff/deal hint (`listing-rules.ts:64-66`), plus the race sentence (`listing.service.ts:155`).
  - **Raw-id note:** says quota refusals now name Units by number and give percents. The levy-run and exclusion messages still carry raw ids.
- `docs/spec/features-guide/content.md`:
  - **:368** now quotes "Participation Quotas refused: The quotas add up to 70%. They must add up to exactly 100%." I dropped the basis-points parenthetical, because the sentence now says the percentage itself.
  - **:508** now quotes "The asking price cannot change while an offer is being considered. Let the offer close or fall through first."

## 3. Gates

| Gate | Result |
|---|---|
| tsc (web, `tsc --noEmit`) | **0 errors** (17:26:38-17:27:55, in the slot) |
| eslint on the 2 files | **did not run.** ESLint 9.39.4 crashed loading the repo's config ("Converting circular structure to JSON" in `@eslint/eslintrc` config validation). This is a tooling fault with the config, not with these files. |
| `next build` | **not finished.** It was at "Creating an optimized production build" when the reaper stopped the parent run. The build process kept running as an orphan; I stopped it (its exit made the script print BUILD_FAIL, which is my stop, not a build error). |
| guard | FAIL, the 2 PM paths above (expected; for the allowlist) |
| harness:compare | **not run** |
| click-through as hassan.manager, screenshots | **not run** |

**The reap:** the single hold `C:\dev\sukaan-wt\.b14-hweb-scripts\run.sh` took the slot at 17:24:05. It copied node_modules (robocopy rc=1 for both, which means files were copied), ran `prisma generate` (ok), tsc (0 errors) and eslint (config crash), then started `next build` at 17:28:28. Claude Code stopped it for low memory at about 17:28. I stopped the orphaned build. The script's trap released the slot at 17:29:16. Ports 3245, 4245 and 27245 never opened and are closed. mongod was never started.

**To finish (one hold, about 45 min):** `bash C:\dev\sukaan-wt\.b14-hweb-scripts\run.sh`. Everything is prepared, and node_modules are already in place, so the copy steps are skipped. In order, it does:
1. `next build` with `NEXT_PUBLIC_API_URL=http://localhost:4245`.
2. A plain reset on 27245 (`.b14-hweb-scripts\mongo`), the same seed as the baseline and re-seeded on the day.
3. The API on 4245 with the rate-limit pass-through, and `next start` on 3245.
4. `harness/dom-snapshot.mjs compare --parallel 2`.
5. `h/sms-fixtures.ts`: four SMS rows in my database only, added after the compare. They are a batch to one of Hassan's Buildings (one row delivered, one failed), a batch to a Building he does not manage, and a company-wide message to a Tenant in his Building.
6. `click.mjs`, as hassan.manager and then ahmed for contrast. It covers the overview, the log and the send-sms path, records every `/sms/` call, calls the four manager GET routes directly, and checks that `POST /manager/sms/bulk` gives 404. Screenshots go to `C:\dev\sukaan-wt\.b14-hweb-scripts\shots\`.
7. Stop everything and confirm the ports are closed.

Logs: `run.log`, `compare.log`, `click.log`.

**Demo API:** detached worktree `C:\dev\sukaan-wt\b14-hweb-api` from origin/phase-0/boundaries @ 3d455f8. `spike/b13-guide-seed-2` (2740c13) **merged clean** as local merge 101ca88, which is not pushed and is on no branch. Besides `scripts/demo`, that merge brings the seed branch's `RATE_LIMIT_MAX_REQUESTS` line in `index.ts`, the `LOCAL_STORAGE_DIR` driver and the inventory start-of-day change.

**Differences to expect from the compare:**
- The manager SMS pages: `manager/notifications` (data instead of an error, no Send SMS), `manager/notifications/sms-logs` (an empty table instead of "Route not found"), and `manager/notifications/send-sms` (a redirect to the overview).
- Changes driven by 3d455f8 that are not from this branch: the R9-31/R9-33 report pages (`admin/reports/occupancy`, `occupancy-vacancy`, which answered 500 at baseline), and `platform/settings/email-templates` (SkyProperty becomes Sukaan, R9-35).
- The fresh-seed id noise that c-report also saw (truncated ids on the lease, owner and user pages; the order of the maintenance-summary bars).

## 4. Ledger review
None needed. No money code was touched.

## 5. What the brief got wrong
1. "Point the three SMS pages at /manager/sms/*": `apiFetch` already does this for every manager page, so only the hiding needed code.
2. h-report's "hide Send SMS from `managerRoutes` (`SidebarRoutes.tsx:480`)": the sidebar has no Send SMS entry. Line 480 is the SMS section itself, which stays. The button is on the overview page, and the send form is reachable only by its URL.
3. h-report gives `PRICE_FROZEN` and `BAD_TRANSITION` as 400. `sales.controller.ts:44` answers 409 for every `ListingRuleError` except `BAD_PRICE` and `BAD_INITIAL_STATE`, so the catalogue says 409.
4. The Features Guide screenshot `f4-03-price-refused` and the quota screenshot still show the old wording. They need a re-capture (`demo:click`) before the guide PDF is rebuilt.
