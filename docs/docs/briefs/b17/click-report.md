# Click report: step 25 (rewritten) and step 27 (rulings of 13 November)

Demo: web 3215, API 4215, company Dayax Holdings, driven as the administrator (and Hassan for 27e). Screenshots are in `docs/demo/dayax/run4/`. Script commit on `spike/b15-demo-seed`: c87468d.

| Check | Result | Exact words seen | Screenshot |
|---|---|---|---|
| 25 arrears row shows Faarax alone | PASS | "Faarax Yuusuf +252615551004 · 2 open levies · oldest due 05 Nov 2026 1–30 days $333.00 $333.00" | 25a-arrears.png |
| 25 arrears link opens pre-filled statement | PASS | opened `/dashboard/admin/reports/association-owner-statement?association=...&owner=...`; "Dayax Apartments / Faarax Yuusuf ... Arrears $333.00 ... Levy 2026-11 $166.40 ... Levy 2026-11 $166.60 ... LVY-2026-00009 due Nov 5, 2026 $166.40 ... LVY-2026-00010 ... $166.60 ... Total arrears $333.00 ... Credit held $0.00" | 25b-statement-from-arrears-link.png |
| 25 pickers by name | PASS | Association picked "Dayax Apartments"; owner picker offered "Cali Nuur \| Faarax Yuusuf \| Hodan Cumar \| Zahra Maxamed"; chose Faarax Yuusuf, Filter: same statement, $333.00, $166.40 and $166.60, no $720 or rent | 25c-statement-picked-by-name.png |
| 25 Property Management owner ledger | PASS | Owner ledger shows "$720.00" (lines: $720.00, +$400.00, $760.00, -$40.00, $360.00, +$400.00, $400.00); no $333.00 on it | 25d-faarax-owner-ledger.png |
| 27a dialog calls only POST /api/v1/admin/persons | PASS | only writing call on Save: `POST /api/v1/admin/persons` (plus a `GET /api/v1/admin/persons` list refresh). Used the offer form (/real-estate/deals/new) | 27a-new-person-dialog-offer-form.png |
| 27a new person selected in picker | PASS | Buyer picker reads "Maryan Xasan" after saving, dialog closed | 27a-buyer-picker-selected.png |
| 27a not in owners, tenants, users | PASS | owners screen (no search box, list read): not shown; tenants and users (searched "Maryan"): not shown | 27a-owners-no-maryan.png, 27a-tenants-no-maryan.png, 27a-users-no-maryan.png |
| 27a duplicate phone warning | PASS | "This may be someone already on record. Maryan Xasan Duplicate is saved. The same phone number or ID number is already held by: Maryan Xasan · +252615700321 · SO-MX-13111. To use one of them instead, close this and search for them in the list." Buttons: Close, "Use Maryan Xasan Duplicate" | 27a-duplicate-warning.png |
| 27a dialog from committee picker / building wizard Businesses step | NOT CLICKED | the offer form was usable so these were not needed; both use the same PersonSelect/NewPersonDialog component per the source | |
| 27b Dayax building page sentence | PASS | "This building has no single owner: its flats are owned separately and the association runs the shared parts." | 27b-dayax-building-page.png |
| 27b association's building block | PASS | same sentence | 27b-association-building-block.png |
| 27b first company building without association | PASS | Waberi Heights and Bakara Plaza (as ahmed@gmail.com): no such sentence, no Association row | 27b-first-company-building-*.png |
| 27c country field, map loads | PASS | country "Somalia (+252)"; map container present, 12 of 12 tiles loaded (tiles did load); hint "Tap the map to place the pin, then drag it to adjust. Or type the latitude and longitude below." Typed 2.0371, 45.3438 | 27c-location-step-before.png |
| 27c save and read back | PASS | toast "Building saved Changes saved successfully."; reopened form shows lat 2.0371, lon 45.3438 | 27c-pin-read-back.png |
| 27c pin source in network | PASS | `GET /api/v1/admin/buildings/:id/location` 200: `{"country":"Somalia","pin":{"latitude":2.0371,"longitude":45.3438,"accuracyM":null},"defaultCountry":"Somalia"}`. The ordinary `GET /api/v1/admin/buildings/:id` (a direct 200 read, 2390 chars) has no latitude, longitude or pin; the browser's own copy was a 304 (cached) | 27c-pin-saved.png |
| 27c pin outside Somalia | PASS | toast "Could not save building Coordinates 51.5, -0.12 are outside Somalia. Enter WGS84 decimal degrees, latitude first (for Mogadishu about 2.04, 45.34)." also shown inline under Map pin; a fresh form still reads 2.0371, 45.3438 | 27c-pin-outside-somalia.png |
| 27d upload cover photo (108 KB PNG, 200x200) | PASS | Basic Info has one file field; save made `PUT /admin/buildings/:id` then `POST /admin/buildings/upload/:id/image`; toast "Building saved" | 27d-edit-form-cover-chosen.png |
| 27d new photo renders on building page | DEFECT | not rendered: naturalWidth=0. URL is `local://companies/6af70c3d5d3d7249e33a9652/logo/moNZGsjPplMGSt5sTAhDD-dayax-cover-27d.png` | 27d-building-page-after-upload.png |
| 27d step 1 photographs render | DEFECT | cover and both gallery images (dayax-front.png, dayax-lobby.png) all naturalWidth=0, all `local://companies/...` URLs. Only the Sukaan logo (a normal `/_next/image` URL, 256 wide) renders | 27d-building-page-photos-step1.png |
| 27d association photograph | N/A | the association record has no photograph field; its page shows the same building images, same `local://` URLs, naturalWidth 0 | 27d-association-page-photos.png |
| 27e Hassan: Units | PASS | rows "Floor 4 Dayax Apartments · 2 apartments 0 vacant 2 occupied" and "Floor 5 ... 2 apartments ..." (4 flats, floors 4 and 5 = flats 7 to 10; the screen groups by floor and does not name each flat) | 27e-hassan-units.png |
| 27e Hassan: Owners | PASS | names Zahra Maxamed and Faarax Yuusuf only | 27e-hassan-owners.png |
| 27e Hassan: dashboard | PASS | Apartments "4", All units 4, 0, 4 | 27e-hassan-dashboard.png |
| 27e lease form unit picker has no flats 1-6 | PASS, but see note | the Apartment picker offers nothing at all: "No apartments found." (the four managed flats already hold leases, so it is empty). Flats 1-6 are absent, but the check is weaker than intended; a vacant managed flat was not available to prove it offers those | 27e-lease-form-unit-picker.png |
| 27e Owner Invoices preview, November 2026 | PASS | rows only for Zahra Maxamed and Faarax Yuusuf; no Hodan, no Cali. Also: "0 owner invoices for 0 units / 2 owners skipped for missing rates / No owners are ready to invoice" (the owner service charge rate is not set, so nothing can be generated) | 27e-owner-invoices-preview.png |
| 27e Occupancy & Vacancy report | PASS | "100% · 4 rented · 0 owner-occupied", UNIT 7 to 10 listed, "Showing 1–4 of 4" | 27e-occupancy-vacancy.png |
| 27e Occupancy report (by building) | PASS | "OCCUPANCY RATE 100.0%"; Dayax Apartments bar at 100% (no tooltip text readable in the headless run) | 27e-occupancy-report.png |
| 27e administrator's Units register | PASS | 5 floors of Dayax, 10 apartments (floors 1-3 "2 vacant", floors 4-5 "2 occupied") | 27e-admin-units-register.png |
| 27f title page score | PASS | Unit 1: "65 / 100", "4 items missing", "8 of 12 checks met" | 27f-title-page.png |
| 27f no identity number asked of Dayax Holdings | PASS | check row reads "Every owner has a national ID or passport number on their Person record (the Company itself, which has none, is not asked for one). 10 / 10". Missing list: "No sale deed for the transfer to: Hodan Cumar." / "Fewer than 2 identified witnesses for the transfer to: Dayax Holdings, Hodan Cumar." / "No elders' approval with a document." / "Tax receipts are recorded, but none is dated since the current owner acquired it." Dayax Holdings is named once, for witnesses, not for an identity number | 27f-title-page.png |

## Defects
1. 27d: no building photograph renders on the building page or association page (naturalWidth 0), including the step 1 photographs and the new upload. The URLs are `local://companies/...`, the demo's dev storage driver (`LOCAL_STORAGE_DIR`), which a browser cannot load. The API's signed-URL step turns these into `file://` URLs only for private files; building images are sent as the raw `local://` value. Likely a demo-storage artefact, but it means photographs cannot be shown in this demo, and it is not proved for a real bucket.

## Notes (not defects)
- 27e lease picker is empty rather than filtered (see row).
- Owner Invoices preview cannot generate: "2 owners skipped for missing rates".
- Test data added to the demo: persons "Maryan Xasan" and "Maryan Xasan Duplicate" (phone +252615700321 / SO-MX-13111...), a new Dayax cover photograph (dayax-cover-27d.png), and Dayax Apartments' map pin 2.0371, 45.3438.
- The statement screen shows "Arrears at Nov 14, 2026" while today is 13 Nov (time-zone edge).
- Script: running step 27 a second time adds more "Maryan" persons and another cover photo; `DAYAX_PARTS=e,f` runs only chosen parts.

## After the photograph patch (commit 15d45bf on the API; script commit below)

| Check | Result | Exact words seen | Screenshot |
|---|---|---|---|
| Re-upload cover on the edit form | PASS | toast "Building saved Changes saved successfully."; the cover is now a `data:image/png;base64,...` URL | 27g-gallery-chosen.png |
| Re-upload gallery | PASS | a new 200x200 lobby photograph (110 KB) and the front image saved as data URLs. The story's front image is the same bytes as the cover, so the building page shows it once (it folds identical addresses into one); a distinct image was used to prove the gallery renders | 27g-building-page.png |
| Remove the old broken gallery photographs | NOT POSSIBLE | the Gallery step shows 0 Remove buttons on photographs already saved; the form offers Remove only on photographs just chosen. The old ones were left | |
| Building page | PASS for the new photographs | cover (data URL, naturalWidth 1, twice: hero and "Dayax Apartments — Cover"), lobby (data URL, naturalWidth 200) all render. DEFECT (leftover, not fixable from the form): 4 older photographs still `local://companies/...` with naturalWidth 0 (two covers, "dayax-lobby.png", "dayax-front.png") | 27g-building-page.png |
| Buildings list | PASS | 1 photograph, data URL, naturalWidth 1 | 27g-buildings-list.png |
| Association page | PASS for the new photographs, same 4 old `local://` ones still broken (naturalWidth 0) | | 27g-association-page.png |
| "New person" on the committee picker | PASS | the association's page has no committee picker; the committee picker is on the building edit form, Businesses step, under "Change details" on the Association row. One "New person" button opens dialog "New person" with fields name, phone (Somalia +252), national ID; buttons Cancel / Save. Same title and fields as the offer form's dialog. Escape closed it, no writing calls | 27h-dialog-0.png |
| "New person" on the building wizard's Businesses step (other pickers) | PASS, one only | after clicking "Change details" and "Change units" there is exactly 1 "New person" button (the committee row); the Property Management units editor has none | 27h-businesses-step-before-0.png |

Script changes (step 1 now fails if a photograph does not render, its lobby fixture is its own 2x2 PNG, 27g and 27h added). Defect carried over: photographs saved before the patch stay `local://` and broken, and the form cannot remove them.

Incident, disclosed: while checking the new fixture I ran `node -e "require('./scripts/demo/dayax-click.cjs')"`, which starts the whole click run. It ran for about two minutes and created a second building named Dayax Apartments (id ...ff374) before I stopped it. It made no listings or deals. I deleted the stray building and its 10 units through the API (as the administrator) and restored `.demo/dayax-state.json` `buildingId` to 6af70c631da234e53eb1d3ff. The real building is unchanged (10 units). The saved notes for steps 1 to 3 in that state file were overwritten by the stray run.
