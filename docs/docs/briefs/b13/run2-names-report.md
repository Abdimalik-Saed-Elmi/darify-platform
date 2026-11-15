# Run 2, agent D: deal names and integrations

## Cause
Section 6's deals screens (deal-api.ts usePartyNames) resolved a Person's name only from association owners and the unit's
ownership history. A buyer in Offer, Reservation or Closing is not yet an owner, so no read named them. The unit label
also came only from GET /units/:id.

## Fix: an existing endpoint served it. No API change, no new read, no API branch.
GET /api/v1/admin/sales/title/deals/:dealId/double-sale (sales module gated, admin) returns data.record.thisSale with
buyer.name, seller.name and unitNumber. It is a read: it raises no hold. Web: new hook useDealParties in deal-api.ts, used by
DealList and DealDetailView, falling back to the old lookups. Cost: one preview call per deal on the list (4 in the demo).
Branch sukaan-web spike/b13-deal-names @ df2bba8 (3 files, real-estate only), pushed.

## Gates
- tsc --noEmit: clean. next build: exit 0.
- npm run guard: FAIL, 3 violations, all the three real-estate files above. The guard rejects any edit to an existing file that is
  not on the PM allowlist; it has no exemption for new-module files. No PM path touched. The orchestrator should allowlist them or accept.
- API gates (vitest, architecture, golden master): not run, no API change.

## Browser proof (demo on 27222/4222/3222, as ahmed@gmail.com)
C:\dev\sukaan-wt\.b13-names-scripts\shots\deal-list.png : buyers Bilaal Maxamuud Nuur / Mukhtaar Xasan Jaamac / Hodan Cumar Shire /
Faadumo Cabdi Xasan, units Plot 18 / 17 / 14A / 14.
C:\dev\sukaan-wt\.b13-names-scripts\shots\deal-page.png : Plot 18, Buyer Bilaal Maxamuud Nuur, Seller Xaawo Faarax Dheere.
(Units already showed on the list in this run; the unit fallback only matters if /units/:id fails.)
Manifest and env in the same .b13-names-scripts folder. Demo stopped, ports closed.

## Job 2: decision (b)
"Configured" needs a real credential: SMS provider password stored encrypted (invoice-reminder.service.ts:245, SmsSettings
apiPasswordEncrypted), email API key plus from-address (EmailSettingsController.ts:41), a live WhatsApp session
(WhatsAppSettingsController.ts:119). Nothing fakeable without a secret-shaped value. Not seeded. Paragraph added to
C:\dev\sukaan property\docs\DEMO.md (uncommitted, before "What is there to see").
