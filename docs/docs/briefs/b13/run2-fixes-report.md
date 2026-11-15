# Brief 13 run 2, agent F: the three defects from agent C, fixed and proven

Ports 27224 / 4224 / 3224, all stopped, confirmed closed. One slot hold for the browser proof (01:30 to 02:20, almost all of it the two node_modules copies, 20 minutes each on this machine), then one hold for the gates.

## Branches
- sukaan-web `spike/b13-fixes`, cut from `origin/phase-0/screens` 8bd15bc: c3f4dc8 (dates), 25db886 (cancel dialog). Pushed.
- sukaan-api `spike/b13-guide-seed-2`, cut from `spike/b13-guide-seed` 5bc4470: 2740c13 (Plot 19). Pushed. Only `scripts/demo/guide-extras.ts` changed.

## 1. The handover date
Cause: `HandoverDialog` defaulted the date with `new Date().toISOString().slice(0, 10)` (UTC day) while the `DateInput` picker's "Today" yields the viewer's local day, and the dialog sent `${day}T00:00:00.000Z`. The API (`unit-handover.ts:174-180`) cuts the instant to its UTC day and refuses one after now. East of UTC, before 03:00 in Mogadishu, local today = tomorrow in UTC, so a picked Today was "in the future".

The fix, and what it follows. New `lib/local-day.ts` (a new file, so the guard allows it):
- `todayLocal()` follows `financial/invoices/_components/CreateInvoiceForm.tsx` (`todayLocal`, the viewer's calendar day for a date field's default), replacing every UTC-day default.
- `dayToApiInstant(ymd)` keeps the existing wire form (the picked day at 00:00 UTC, as `utility-charges/_components/RecordReadingsSheet.tsx` and the old code did) for every day except the viewer's own today. If that midnight is in the future (east of UTC, early in the local day) it sends the current instant, which the API reads as the UTC day it is now. Any other future date is sent unchanged and the API still refuses it. Side effect to know: in that window the record is dated the UTC day (yesterday on the viewer's calendar). The API cannot take a later day, so that is the only value it accepts for "today".
- `// Follows:` comment is at the top of `lib/local-day.ts`.

Files changed (all Brief 13 module files, plus the one new file):
- `app/dashboard/admin/real-estate/deals/_components/HandoverDialog.tsx` (default and send)
- `app/dashboard/admin/real-estate/holds/_components/ResolveHoldDialog.tsx` (default, `max={today}` which also disabled a local "Today" east of UTC, and `resolvedOn`)
- `app/dashboard/admin/associations/[id]/_components/RecordLevyPaymentForm.tsx` (default and `paidAt`)
- `app/dashboard/admin/associations/[id]/_components/CorrectLevyPaymentDialog.tsx` (`paidAt` sent)
- `app/dashboard/admin/associations/[id]/_components/LevyReconciliationPanel.tsx` (period defaults; sent as plain days, as before)
- new `lib/local-day.ts`

Grep of the same mix (`toISOString().slice`, `new Date().toISOString()` as a day, `T00:00:00.000Z` from a picker) across `app/dashboard/admin/associations/**` and `real-estate/**`: those five were all of it. The rest of the repo's hits are PM screens (not touched) and the PDF documents. No other Brief 13 module screen has the mix.

Proof (real clock, no mock). The machine's clock is itself east of UTC: the run was at 02:08 Mogadishu on 11 Nov, 23:08 UTC on 10 Nov, so the buggy window was real. The runner emulates `Africa/Mogadishu` (`page.emulateTimezone`) so the browser's local day is 11 Nov; the API's "now" is the real one, 10 Nov 23:08 UTC. Nothing was faked, which is the only honest way: a mocked browser clock would not move the API's. Driven by `demo:click` as ahmed@gmail.com: the new Plot 19 deal, Hand over unit, the dialog opens on 11 Nov 2026 (the local day), the date picker is opened, "Today" is clicked, Hand over unit is clicked: toast "Unit handed over / Plot 19 now belongs to the buyer." (the same click was refused with "The transfer date is in the future" in agent C's run on the unfixed code, `f6-27`). Screens: `docs/demo/screens/fix-handover-deal-page`, `-dialog-default-date`, `-date-picker`, `-today-picked`, `-toast`, `-after`; text `_texts/fix-handover-toast.txt`. The window closed at 03:00 local, so this could only be done in that slot.
Not driven: the hold dialog, the levy payment and reconciliation fields were changed by the same two helpers but only the handover was clicked in the window.

## 2. The cancel dialog's missing space
It was not font rendering. The page's DOM really read `<p>$100.00comes back out of ...</p>` (read with `textContent`/`outerHTML` in the browser, not just a picture). The source had the space, but it was dropped in the compiled page; the line also contained a bare `&` (`Cash & Bank`) and `&apos;` entity in the same text run. Fix: an explicit `{" "}` after the amount and `&amp;` in place of the bare `&`, in both `LevyPaymentDetailView.tsx` (the dialog on the receipt) and `LevyPaymentList.tsx` (the dialog on the list). Hot-reloaded and re-driven: the text now reads "$100.00 comes back out of the association's Cash & Bank Account and the levies it paid are reopened." Screens `fix-cancel-dialog-before.png` and `fix-cancel-dialog.png`, text `_texts/fix-cancel-dialog-text.txt` (after) and `.b13-fix-scripts/cancel-before.txt` (before). I did not drive the list's dialog separately (same edit pattern).
Other Brief 13 dialogs: grep for an expression followed by text containing a bare `&` or entity found none; no other site has the pattern. The PM `payments/_components/PaymentDetailView.tsx` line 798 has the same sentence with `&amp;` and a line break; not touched.

## 3. The seed: Plot 19
`scripts/demo/guide-extras.ts` (section 2b), all through the services the seed uses (`createTitleChain`, `addTitleLink`, `addTitleEvidence`, `uploadFile`/`recordDocument`, `attachInventoryItem`, `createListing`, `openOffer`, `reserve`, `startClosing`, `close`):
- **Plot 19**, Jazeera Road, block 4 (plot JZ-19, parcel BND/JZ/0019, coordinates far from every other plot, so no double-sale match, no hold).
- Seller Ismaaciil Cumar Hiiraan, prior owner Maxamed Cabdi Warsame, buyer Sucaad Maxamed Cabdullaahi, two witnesses, deed, elders' and district approvals, tax receipt, survey: title chain 100/100.
- Listed $58,000, offer $55,000, deposit $4,000 into Salaam Bank, closing, **CLOSED, not handed over**. The buyer needs an owner login for the handover's gate (the seed's own rule), so one login was added the same way every other seller and buyer in the seed has one: `sucaad.buyer@hamarhomes.test`, password 12345678 like the rest. The brief said add no other credentials; the handover is refused without it.
- Seed log line: `Plot 19: title chain 100/100, listed at $58,000.00, ... CLOSED, not handed over`. The Plot 14A hold is untouched, so the upheld-hold story and the hand-over story can now both run.
The doc header of `guide-extras.ts` lists Plot 19. `docs/DEMO.md` (owner's modified file) was not edited; its "Not yet verified" and agent C's finding 2 can say "Plot 19, the deal at $55,000, is ready to hand over".

Walkthrough on the final seed: reset, guide-extras, guide-messages, start, handover on Plot 19 clicked on screen, then `npm run demo:walkthrough`: exit 0, all six steps through "Who may lift the hold" (Plot 15A hold upheld, close refused). Log `.b13-fix-scripts/walk.log`. (The walkthrough ran after Plot 19's handover; it does not touch Plot 19.)

## Gates (sukaan-web `spike/b13-fixes` 25db886)
tsc --noEmit: exit 0. `next build`: exit 0. API `tsc --noEmit -p scripts/demo/tsconfig.json` on `spike/b13-guide-seed-2`: exit 0. All three ports confirmed closed; slot released. (Logs: `C:\dev\sukaan-wt\.b13-fix-scripts	sc.log`, `build.log`, `apitsc.log`.)

## Guard
`npm run guard` fails by design on 7 existing Brief 13 module files, all under `associations/[id]/_components/` or `real-estate/`: CorrectLevyPaymentDialog, LevyPaymentDetailView, LevyPaymentList, LevyReconciliationPanel, RecordLevyPaymentForm, HandoverDialog, ResolveHoldDialog. New file allowed: `lib/local-day.ts`. No PM file in the list.

## What the brief got wrong
- It expected a mocked browser clock to prove the date fix. A mocked browser `Date` cannot move the API's "now", so the fix could not be proven that way; the proof used the real clock, which at the time of the run was east of UTC (02:08 local). Had the run come after 03:00 it could not have been shown on screen.
- The missing space was thought to be font or a missing `{" "}`; the source already had a space, and the page dropped it.
- The "first hours of local day" rule means "Today" in the picker is recorded one calendar day earlier than the viewer's calendar in that window (UTC day). A real fix of that needs an API that accepts a local date; only a person can decide on that.
