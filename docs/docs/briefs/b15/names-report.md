# Brief 15 E and F: the predecessor's name, the property owner's menu, and the Bank Deposits button

Builder on Opus. The web hold was **stopped by the low-memory reaper during harness:compare** (step `compare`, started 23:26:52). It was not restarted, as ORDER.md requires. Everything before that step is green and recorded below.

## Branches (pushed)
- **API:** sukaan-api `spike/b15-names` @ **3cedd91**, cut from phase-0/boundaries @ ee28fae. One commit: `platform-email-defaults.ts` and its test.
- **Web:** sukaan-web `spike/b15-ownernav` @ **85cc91b**, cut from phase-0/screens @ 5809c60. Two commits:
  - 6f742b4: the owner's menu and the units page;
  - 85cc91b: Bank Deposits.

## E: the predecessor's name in API text
**Count before (ee28fae):**
- **0** occurrences of "SkyProperty", "Sky Property", "Sky Nova", "SkyNova" or "Sky Nova Technology" in user-visible API text. H3 had already removed them all: e-mail templates and defaults, SMS, OTP, PDF texts and footers.
- What H3 left was the predecessor's **contact details in both platform e-mail footers**: 8 strings in all. Each template had two phones (0771993322, 0771993311), info@skyport.so, and "Enza Home, Wabari District / Mogadishu, Somalia".

**Count after (3cedd91):** 0 brand names and 0 predecessor contacts in user-visible text.

**Placeholders left for the owner (nothing invented).** Each appears once in the Company welcome template and once in the login credentials template:
1. `[phone to be supplied]`, which replaces the two phone numbers. In the welcome footer, the phone table now has one cell.
2. `[e-mail to be supplied]`, which replaces info@skyport.so.
3. `[postal address to be supplied]`, which replaces the whole address, including "Mogadishu, Somalia". The city is a fact only the owner has too.

These are visible text, so an e-mail sent before the owner supplies the facts will show the brackets. Supplying them is a one-line change in each template, plus a marker bump.

**The check at `platform-email-template.service.ts:186`:**
- `PLATFORM_EMAIL_TEMPLATE_VERSION_MARKER` is now `sukaan-platform-email-v3`. A stored v2 default is upgraded once; after that it is never rewritten on a read.
- The new placeholders contain none of the three legacy test strings ("Welcome aboard", "Account access", "emailShell"), so they cannot trigger a rewrite on every read. A new test pins this.
- New test in `platform-email-defaults.test.ts`: no predecessor contact appears, the three placeholders are present, and no legacy test string appears.

**Kept: identifiers, contracts, and things that are not text (reported, not changed):**
- **The logo image.** `assets/email/sky-logo.png` is the predecessor's "SP" mark. It is attached to every platform e-mail as `{{platformLogo}}`, with alt text "Sukaan". It needs the owner's Sukaan logo file. The attachment filenames "sky-logo.png" and "nova.jpg" are visible as attachment names in some mail clients.
- **The developer logo.** `nova.jpg` (the developer logo) is still attached to every outbound platform e-mail, although the defaults no longer use it. It stays because a saved template may still use `{{developerLogo}}`.
- **Content ids and file names.** `skyproperty-logo` and `sky-nova-logo`, and the `sky-logo.png` / `nova.jpg` file names, are contracts.
- **Fabricated values (ADR-038 territory, not display text):**
  - `AuthController.ts:26,664`: the login `domain` default `'skyport.so'` (an input default);
  - `lib/audit-logger.ts:81`: the fallback actor `'system@skyport.com'`, which is a stored value;
  - `digitalocean-spaces.ts:15`: the bucket `'skyport-documents'`;
  - the JWT issuer and audience `skyport-*`.
- **Not served to users:** `package.json` name and description, README, the deploy scripts, `.env.example`, and the database names in scripts and tests.
- **Not swept:** platform templates already saved in a database that are not defaults. They are data, not code.

**Golden master:** none of the changed strings appears in any of the 31 outputs (checked against base-steps before editing).

## F: the property owner's menu
**Before (5809c60):** one section, "Home", with Dashboard, My Unit, My Requests, Owner Invoices.
- No create actions.
- No duplicates.
- No "utility" anywhere in the owner portal: its 7 pages, the shared owner-invoice components, and the owner PDFs.

**Changed (labels only, no href or route change):**
- The menu's "My Unit" now reads **"My Units"** (`SidebarRoutes.tsx:701`). An owner can hold several Units, or a plot (ADR-006: a Unit includes plots). The portal already said "My units" on the Dashboard tile and "Back to my units" on the unit page.
- `property_owner/my-unit/page.tsx`: the eyebrow "My unit" now reads "My units", and the heading **"Your apartments" now reads "Your units"**. This is the Apartments to Units correction.

**Left, and why:**
- The section title "Home". Admin, manager and tenant use "Overview". With four entries there is nothing to group, and "Home" is not wrong.
- "My Requests" (the Maintenance page). It matches the page's own heading, "My requests".
- "Owner Invoices". It matches the page heading, "Owner invoices".

**Count:** 4 entries before, 4 entries after. There were no create actions to remove, no "utility" in the owner portal to rename, and so no Service Bill label to add.

## Small fix: Bank Deposits
`bank-deposits/_components/List.tsx`: three labels now read **"Record Deposit"**: the page button (126), the dialog title (168), and the dialog's submit button (256), which had the same literal text.

**Left, as text not asked about (the owner decides):**
- the toast "Transfer recorded";
- the field "Transfer date";
- the empty state "No transfers yet" / "Record your first transfer…" and its button "Record first transfer";
- the confirm text "Record a transfer of…";
- "Error loading transfers";
- the page description "Move money between Cash & Bank Accounts…".

## Gates
| Gate | Result |
|---|---|
| API tsc | 0 errors |
| API vitest | 163 files passed, 15 skipped; **1730 passed**, 112 skipped, 0 failed. Nav had 1729; the new pin is the extra test. |
| Golden master | **31/31 identical** (port 27253, hook `phase0-through-step9-with-8`, run 0, compare 0) |
| Web tsc | 0 errors |
| next build | green, on the parent 5809c60 and on the tip 85cc91b |
| Guard | FAIL as expected. Allowed: `bank-deposits/_components/List.tsx` and `app/sidebar/_components/SidebarRoutes.tsx`. **Violation: `app/dashboard/property_owner/my-unit/page.tsx`**, which needs an allowlist entry. |
| Parent capture (5809c60, re-seeded today 22:56) | done, `C:\dev\sukaan-wt\.b15-names-scripts\cap-parent`. admin 196 pages, owner 7, plotOwner 7, tenant 10, manager 111, platform 18. |
| harness:compare (tip) | **NOT RUN to the end: the low-memory reaper stopped it** during the compare step, partway through the admin and manager pages. No result. |
| Screenshots, offline parent-against-tip diff | not reached |

## The stop (a provable boundary)
- **Which step:** `run-web.sh`, step `compare` (`harness/dom-snapshot.mjs compare`), started 23:26:52. The reaper stopped the background shell.
- **Cleanup:** the trap did not run, so I stopped my own processes on 3253, 4253 and 27253 and removed the slot directory I had created (SLOT_RELEASED 23:32:21). The ports are closed. The web worktree is back on `spike/b15-ownernav` @ 85cc91b.
- **To finish (about 20 min):**
  1. start the API on 4253 and `next start` on the existing tip build;
  2. run the harness compare with `--out cap-mine`;
  3. run `shots.mjs` and `diffcap.mjs`.

  The parent capture is day-bound to 11 Nov. Re-seed first if the run falls on another Mogadishu day; then the parent must be re-captured too.

## Machine
- Hold 1: 22:45:56 to 22:52:10.
- Hold 2: 22:52:55 until the reap; slot released by hand at 23:32:21.
- Scripts and logs are in `C:\dev\sukaan-wt\.b15-names-scripts\`.

## What the brief got wrong
- E: H3 had already removed every brand name. What remained was the contacts and the logo image, not the names.
- F: the owner's menu had no create actions and no "utility", so "the same treatment" amounts to one label (My Unit to My Units), plus the "apartments" heading on the page.
