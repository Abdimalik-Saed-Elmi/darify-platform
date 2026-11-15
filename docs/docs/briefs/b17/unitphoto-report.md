# Unit photographs: same fix as the building photographs

Branch spike/b18-unitphoto, worktree C:\dev\sukaan-wt\b16-pa, commit c086c40 (author abdimalik, no attribution). NOT compiled and NOT run: no node_modules in the worktree. The orchestrator must run `tsc`, the unit and building photo tests, and the architecture tests.

Shape copied: BuildingController.uploadBuildingImage / uploadBuildingGallery and BuildingController.photo.test.ts.

## 1. Where a unit photograph is uploaded and its link stored
Only two places (grep of every `uploadFile` caller; there is no unit-type or apartment image upload):
- UnitCompanyController.uploadUnitImage (cover): Document type UNIT_COVER `url`, `Unit.imageUrl`, and the response `url`.
- UnitCompanyController.uploadUnitGallery (gallery): Document type UNIT_GALLERY `url` (and so the response `data[].url`).
Both were saving `uploadResult.document.fileUrl` (`fallback://...` with no store).

## 2. The fix
- New src/utils/uploaded-image-url.ts: `browserUrlForUploadedImage`, moved unchanged from BuildingController (needed from a second file). It has no imports.
- BuildingController imports it and re-exports it under the same name, so the building behaviour and the existing building test are unchanged.
- UnitCompanyController: cover computes `coverUrl` once and uses it in the Document, `Unit.imageUrl` and the response; the gallery Document uses it for `url`.
- src/architecture/code-area-map.ts: the new file is added to the kernel list next to cache-bust-url.ts (a pure helper, same treatment; the unmapped-file test requires every util to be mapped). No new import across an area boundary: both controllers are in the same mapped group, and the helper imports nothing.
- No response shape change: the fields are still strings. With the real file store nothing changes (https URLs pass through).

## 3. Tests
src/controller/admin/unit/UnitCompanyController.photo.test.ts: cover (unit, Document, response), gallery (two files), a unit of another company still 404 with nothing stored, building and unit use the identical function, size/type/real-store cases.
Unverified by running: FakePrisma accepting a `unit` seed with those fields and `document.findMany` with `where: { unitId, type }`.

## 4. Other uploads with the same fault (listed, NOT fixed)
All go through uploadFile and store `fallback://` when there is no store.
- CompanyProfileController.ts:268 (company logo, `LOGO`): an image shown by `<img>`. Fault applies (it stores `decodeStoredUrl(fileUrl) ?? fileUrl`).
- UnitCompanyController is now fixed. BuildingController.ts:1227 and 1331 already fixed.
- CompanyController.ts:149 (documents uploaded at company creation; the urls include the logo field, so partly an image) and 745 (company logo `LOGO`, `<img>`) and 809 (company documents, links).
- TenantDocumentController.ts:117 (tenant documents, including identity cards and photos): document links (some are images but opened as documents).
- LeaseDocumentController.ts:103 (lease documents): document links.
- TitleController.ts:208 (title evidence and identity papers): document links; private-ACL plan already knows `fallback://` rows (src/lib/private-acl-plan.ts:66), so those are deliberate.
- deal.service.ts:731 (signed paper for a sale): document link.
Only logos are `<img>` images; the rest are document links (a data URL would not suit a PDF, and these also use private signing).

## 5. Web repo (read only, C:\dev\sukaan-wt\b16-webfix)
No web change needed for a `data:` URL. Unit photograph displays:
- admin/units/_components/Column.tsx:197-198 `<img src={unit.imageUrl}>`
- building_manager/units/_components/Column.tsx:91-92 `<img src={unit.imageUrl}>`
- admin/units/_components/UnitDetailView.tsx:277-278 (cover) and 795-796 (gallery `item.url`) plain `<img>`
- admin/units/_components/UnitFormWizard.tsx:1124-1125 and 1190-1191 use `next/image` but with `unoptimized`, which accepts a `data:` source (it already shows `blob:` previews). No change.
No unit photograph goes through next/image without `unoptimized` or through `/api/proxy-image`. Caveat as for buildings: photographs uploaded before the fix stay `fallback://` and must be uploaded again; unit list endpoints in a no-store environment now carry up to 2 MB per cover.
