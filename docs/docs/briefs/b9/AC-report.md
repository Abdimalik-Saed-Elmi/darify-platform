# Brief 9 AC: private ACL for title evidence (report)

**Branch:** `spike/b9-ac-private-acl`, from `spike/three-lines-integration` @ `9fad621`. Worktree `C:\dev\sukaan-wt\b9-ac`, mongod port 27175.
**Commit:** `73a37f6` (one commit, pushed).
**Read first:** BRIEF-9 F; BRIEF-9-contracts §1, §4 (amendment 1); R6-H-6; ADR-047(b); ADR-014; CONTRACT-REVIEW items 1 (1c, 1f), 2 (2.7, 2.8) and 24, plus 5.6, which item 2 points at.

## The release blocker (word for word, for `docs/plans/PHASE-0-plan.md`'s gate table)

> the sales module is not usable with real data until title evidence is private with signed URLs

What closes it is listed below, for the orchestrator's "closed when" column if the table has one. This branch delivers 1 to 4. Items 5 to 7 are outside it.
1. Title evidence is uploaded `private`. The key contains no filename. The `original-name` metadata is gone (this branch).
2. Every read of title evidence signs its URL at read time, with a 300 s expiry: the chain view and the Unit documents list (this branch).
3. A public Document can no longer be attached as evidence (this branch).
4. The ACL-change script for objects already uploaded public is written, not run (this branch).
5. **SA applies the deal-paper interface below to `deal.service.ts:436`.** Deal papers are in scope (ruling below).
6. The production bucket is confirmed (ADR-047(b), Q1 S7). Before any real title evidence goes in, the script's dry run on production shows `makePrivate: 0`, or the human approves its `--apply` (round 7, R7-AC-4).
7. The integration pass merges this branch. The mocked-S3 tests pass on the merged tree.

## What was built

All edits are in `// ----- brief 9 AC -----` blocks.

| File | Change |
|---|---|
| `src/lib/digitalocean-spaces.ts` (AC owns) | **Additive.** `uploadFile(..., { visibility: 'private' })` branches to a new `uploadPrivateFile`:<br>• `ACL: 'private'`;<br>• the key is `private/{context}/{owner}/{nanoid}{ext}`, with no filename and no document type (`identity_card` in a path says what the file is);<br>• the metadata has no `original-name` and no `document-type`;<br>• the filename is never logged;<br>• the fallback URL carries no filename.<br>The public path (every PM upload) is byte-for-byte unchanged.<br>New: `PRIVATE_URL_TTL_SECONDS = 300`, `generatePrivateFileKey`, `fileKeyFromUrl`, `fileUrlForKey`, `configuredBucket`, and `setObjectAcl` / `copyToPrivateKey` (the script's only S3 writes). `generateSignedUrl` is unchanged. |
| `prisma/schema.prisma` | `Document.visibility String?` at the end of the model, with a comment. `"PRIVATE"` or null/absent (the legacy public object). No enum and no index. |
| `src/lib/prisma-client-options.ts` | `document: { visibility: true }` in `FROZEN_RESPONSE_OMIT`. Document existed before Brief 8, and `CompanyController.ts:425,459,629` read it as `documents: true`. |
| `src/areas/core/document/document.service.ts` | **`recordDocument`:** takes `visibility` and writes it explicitly (null when public). It **refuses a `TITLE_*` row that isn't private** (`DocumentNotPrivate`, 422, `DOCUMENT_NOT_PRIVATE`).<br>**New:** `assertCompanyDocumentPrivate`; `documentReadUrl` (a private Document gets a signed URL, a public one its stored URL, and **null if signing fails, never the raw private URL**); `signDocumentUrls` (`keepVisibility: false` keeps a response's shape and field order). |
| `src/controller/admin/sales/TitleController.ts` | **The upload call (`:173`)** passes `visibility: "private"`, and `recordDocument` gets `visibility` from the upload's own result.<br>**An existing `documentId`** is refused unless it is private: 422 `DOCUMENT_NOT_PRIVATE`, through `fail()`, which now passes that code through. |
| `src/areas/sales/title/title-chain.service.ts` | **`:299`:** `DOCUMENT_SELECT` adds `visibility`.<br>**`:324`:** the evidence Documents pass through `signDocumentUrls` as they are read, so every chain view (HTTP, double-sale and hold) carries signed URLs. |
| `src/controller/admin/unit/UnitCompanyController.ts` | **`:72-85`:** `unitDocumentsInclude` selects `visibility`.<br>**One more line, in the response (`getCompanyUnitById`, `:298`):** `documents: await signDocumentUrls(unit.documents, { keepVisibility: false })`. The signing can't be done inside `:72-85` (see "Brief is wrong", 3). |
| `src/lib/private-acl-plan.ts` (new; explicit `code-area-map.ts` line, platform) | The pure plan for the ACL-change script. |
| `scripts/b9-ac-private-acl-batch.ts` (new) | **The ACL-change script. Written, NOT run.** See below. |
| `src/architecture/code-area-map.ts` | One AC block mapping `src/lib/private-acl-plan.ts` to platform. |
| `src/controller/admin/sales/TitleController.test.ts` | **One fixture line,** in an AC comment: the existing Document it attaches as evidence is now created `visibility: "PRIVATE"`. A public one is refused, which is the point. |

**Not touched:** `deal.service.ts` (SA's file), `module-switch.ts`, `mirror-snapshot.json`, `deposit-posting-plans.ts`, and every other PM upload call site.

### 4. The bypass: refused, not re-ACLed

An existing `documentId` attached as evidence must already be `visibility: "PRIVATE"`. Otherwise the request gets **422 `DOCUMENT_NOT_PRIVATE`**, with the message "Upload the file itself as title evidence: it is then stored private". A Document not in the Company still gets the service's 404, as before.

**Why refuse rather than re-ACL:**
- The public Document is someone else's row, typically a PM Unit document. Its URL has already been handed out, and may already be in browser histories and messages.
- Flipping its ACL breaks the PM link, and it doesn't make the copies already sent private.
- Re-uploading as evidence creates a new private object under a filename-free key. That is the only state that is actually private.

`recordDocument` refuses a non-private `TITLE_*` row as a second line.

### 5. The Unit documents list: title evidence stays in, signed

ADR-014 settles this: "Evidence about land and people stays visible whatever Modules are switched off." So title evidence stays on the core Unit screen, with its URL signed at read time. The `visibility` field is selected, then dropped before the response, so the list's shape and field order are unchanged.
- **Public rows:** byte-identical.
- **Private rows:** the `url` is a signed one.
- **The golden master:** none of its rows is touched (Document isn't in its outputs, CONTRACT-REVIEW 4.3).

**Who may see a witness's ID scan** (any Company user who can open the Unit, including PM-only staff) is a round 7 question (R7-AC-1). Filtering it out would contradict ADR-014.

### 6. Deal papers (`deal.service.ts:436`): IN scope

**Ruling: in scope for the release blocker.** SA must make the change. AC did not edit SA's file.

**Why:**
1. A sale agreement and a transfer deed name the buyer and the seller, carry their signatures, and usually carry their ID numbers. Witnesses sign them too. R6-H-6's reasoning (third parties' identity documents) applies unchanged.
2. A transfer deed **becomes the title evidence** of the buyer's link on the next resale. Leaving it public just puts the same document behind a different door.
3. Both are recorded on the same Unit, so they appear in the same Unit documents list.
4. ADR-047(b) already makes every non-logo upload private. There is no argument for keeping these public.

**The exact interface for SA,** in `attachSignedPaper`:

```ts
import { DOCUMENT_PRIVATE, recordDocument } from "@/areas/core/document/document.service";

const upload = await uploadFile(input.file, deal.companyId, "OTHER", {
  name,
  description: `Signed ${kind} for a sale`,
  uploadedBy: input.uploadedById,
  context: "unit",
  companyId: deal.companyId,
  visibility: "private",                       // <- new
});
// ...inside the transaction, in place of tx.document.create(...):
const document = await recordDocument(tx, {
  companyId: deal.companyId,
  uploadedById: input.uploadedById,
  name,
  fileName: input.file.originalname,
  description: `Signed ${kind} for a sale`,
  type: `SALES_${kind}`,
  url: upload.document.fileUrl,
  fileSize: input.file.size,
  fileType: input.file.mimetype,
  buildingId: unit?.buildingId ?? null,
  unitId: deal.unitId,
  visibility: upload.document.visibility === "private" ? DOCUMENT_PRIVATE : null,   // <- new
});
```

**Notes for SA:**
- If SA keeps `tx.document.create`, the minimum is `visibility: "PRIVATE"` in its `data`.
- `recordDocument` returns `{ id, ... }`. The DealDocument create is unchanged.
- **No read change is needed in sales.** `getDeal` returns DealDocument link rows, not URLs, and the Unit documents list already signs a private Document.
- **After SA lands,** the orchestrator (or AC) adds `"SALES_"` to `PRIVATE_ONLY_TYPE_PREFIXES` in `document.service.ts`, one line, so that core refuses a public sale paper too. It isn't added now, because SA's current code bypasses `recordDocument` and the line would guard nothing.

### 7. Already-public objects: `scripts/b9-ac-private-acl-batch.ts` (written, NOT run)

Nobody has run it against any bucket or database.

**How it acts:**
- **The default is a dry run** that changes nothing. It prints the plan and a summary.
- **It acts only with both** `--apply` **and** `--confirm-bucket <name>`, where the name equals the configured `DO_SPACES_BUCKET`.
- **It refuses `--apply`** when Spaces isn't configured, and refuses `--delete-old` without `--rekey`.

**Its scopes:**
- `title` (the default): `TITLE_*` Documents, plus every Document a TitleEvidence row points at. That catches PM documents attached before this fix.
- `sales`: adds `SALES_*`.
- `all-but-public-types`: ADR-047(b)'s batch, which leaves out logos.

**For each in-scope row:**
1. `PutObjectAcl private`.
2. Optionally `--rekey`: CopyObject to a filename-free private key, with the metadata replaced, then repoint `Document.url`.
3. Set `Document.visibility = "PRIVATE"`.
4. Optionally `--delete-old`, only after the row is repointed.

**Its safety properties:**
- **The ACL flips first,** so a failure part-way leaves a dead link, never a public object marked private.
- **It is idempotent:** private rows are skipped.
- **It skips, with the reason:** fallback rows; URLs outside the configured bucket; and objects shared with an out-of-scope row. Those are listed for a human, not guessed.
- **A shared object is ACL-flipped once and never re-keyed.**
- **`--out` writes the plan and the results as JSON.**

**The rollback** is `setObjectAcl(url, 'public-read')` plus `visibility: null`. There is no flag for it: a rollback of a privacy fix should be a deliberate act.

## Tests (mocked S3; the golden master doesn't run Spaces)

| Test | Proves | On the parent `9fad621` | After |
|---|---|---|---|
| `src/lib/digitalocean-spaces.private.test.ts` › title evidence is uploaded with ACL private, and its key holds no part of the filename | `PutObject` `ACL: 'private'`. Key matches `^private/units/<co>/<21 chars>.jpg$`, without `passport`, `ahmed`, `warsame` or `identity`. No `original-name` or `document-type` metadata. Filename not in the log. | **FAIL**: `AssertionError: expected 'public-read' to be 'private'` | pass |
| … › generatePrivateFileKey keeps only a cleaned extension | key shape | **FAIL** (no such export) | pass |
| … › a private Document is served by a signed URL with the short expiry; a public one by its stored URL | signed at read, `X-Amz-Expires=300` | **FAIL** (no `documentReadUrl`) | pass |
| … › if signing fails the reader gets null, never the stored URL of a private object | fail-closed | **FAIL** | pass |
| … › signDocumentUrls signs a list, and can drop `visibility` | shape kept | **FAIL** | pass |
| … › setObjectAcl / copyToPrivateKey | the script's two S3 writes | **FAIL** ×2 | pass |
| … › a public upload (every PM upload) is unchanged | characterisation: `public-read`, filename in the key and metadata | pass (unchanged, as it must be) | pass |
| … › a private upload still validates the file type | no S3 call for `.exe` | pass on the parent: there, the option is ignored and validation refuses anyway | pass |
| `src/controller/admin/sales/TitleController.private-acl.test.ts` › an existing PUBLIC documentId attached as evidence is refused (422 DOCUMENT_NOT_PRIVATE), and nothing is recorded | the bypass is closed: absent and explicit-null visibility; another Company's doc is still 404 | **FAIL**: `AssertionError: expected 201 to be 422` | pass |
| … › an uploaded file goes up private with no filename in its URL, is recorded PRIVATE, and is read back signed | `uploadFile` called with `visibility: 'private'`. Stored URL `fallback://private/units/…` with no `ahmed`. Document `PRIVATE`. **The chain view and the Unit documents list both return the signed URL**, and `visibility` isn't in the list response. | **FAIL**: `AssertionError: expected undefined to be 'private'` | pass |
| … › a public Unit document in the Unit documents list keeps its stored URL, unsigned | PM rows unchanged | pass (characterisation) | pass |
| … › core recordDocument refuses a TITLE_* Document that is not private | the second line | **FAIL**: `promise resolved "{ status: 'APPROVED', …(17) }" instead of rejecting` | pass |
| `src/lib/private-acl-plan.test.ts` (2) | the script's plan: scopes, skips, shared objects, re-keyed once | (new module) | pass |

**How "fails on the parent" was shown:**
- I made a throwaway worktree `C:\dev\sukaan-wt\b9-ac-check`, detached at `9fad621`, with its own `npm ci` and `prisma generate`.
- I copied in only the two test files and ran them: **10 failed, 3 passed** (the 3 are the characterisations above).
- Then I deleted the copies.

**The S3 mock:**
- `@aws-sdk/client-s3`'s `S3Client` and its commands, and `@aws-sdk/s3-request-presigner`, are replaced.
- The endpoint is `https://spaces.invalid`. The credentials are the literal placeholders `placeholder-not-a-key` and `placeholder-not-a-secret`.
- Nothing reaches a network.

## Gate results

- **Golden master: 31/31 identical, compare exit 0.**
  - Baseline: `three-base/golden-master-out/base-steps`.
  - Hook: `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts`, `--from-seed golden-master-out/t2-seed` (copied from three-base). The log shows "restored seed … t2-seed (taken at code 676528b)" and "running GM_BEFORE_EXERCISE".
  - mongod 127.0.0.1:27175, dbpath `C:\dev\sukaan-wt\.mongo-b9-ac`, db `gm_b9_ac`.
  - Held `.gm-slot-1` from 11:22:33 to 11:26:04, then released it. mongod stopped.
  - The run was on the exact tree that was then committed (`ac-c1`; files in `C:\dev\sukaan-wt\b9-ac\golden-master-out\`).
- **Architecture test on my tree: 82/82.**
- **Against GU's tip `spike/b9-gu-guards` @ `6336853`** (ADR-048 check-without-merge, in the throwaway worktree):
  - steps: my diff as a detached throwaway commit, then `merge --no-commit --no-ff`, then `prisma generate`, then the architecture test;
  - result: **90/90 passed**, `[architecture] … unmapped: 153 (composition roots: 88, not yet mapped: 65)`;
  - then `merge --abort`. Nothing was merged into my branch.
- **`tsc --noEmit`: clean.**
- **vitest (full):** **1,275 passed, 67 skipped, 0 failed** (base 1,260; +15 new).
- **Safety:**
  - no secrets, and no real credentials anywhere (the test uses placeholders, the script reads env);
  - nothing touched real Spaces, and the script wasn't run;
  - no stash, force-push, delete or merge;
  - `mirror-snapshot.json` untouched.

## 10. Estimate: the same treatment for every upload (ADR-047(b), F1)

**Number: 9 engineer-days** (range 7 to 11). That is on top of this branch, whose mechanism F1 reuses as is: the lib option, the visibility field, the core signer and the script. It excludes waiting for the human's production facts.

**What was counted (backend at `9fad621`, web at `live-web` `79e1274`):**

| Kind | Count | Where |
|---|---:|---|
| `uploadFile` call sites | **12** in 8 files | `BuildingController.ts:1087` (LOGO type, Building cover → `Building.imageUrl`), `:1190` (building docs); `LeaseDocumentController.ts:103`; **`TenantDocumentController.ts:117` (tenant ID documents, and the passport photo copied to `Tenant.photoUrl`, `:153`)**; `CompanyProfileController.ts:237` (logo); `UnitCompanyController.ts:461` (LOGO type, Unit cover → `Unit.imageUrl`), `:565` (unit docs); `CompanyController.ts:142` (company application files), `:756` (logo), `:820` (company docs); `TitleController.ts:173` (**done**); `deal.service.ts:436` (SA, interface above) |
| …of which stay public by ADR-047(b) (logos) | 2 | `CompanyProfileController.ts:237`, `CompanyController.ts:756` |
| …whose status is undecided | 2 | the Building and Unit cover images stored with type `LOGO` (`:1087`, `:461`): R7-AC-2 |
| …to make private | **8** (10 if covers) | each is `visibility: 'private'` plus `visibility` written on its Document create |
| Backend Document read sites | **11** files | `BuildingController.ts:326`, `LeaseController.ts:233`, `LeaseDocumentController.ts:51`, `TenantController.ts:283`, `TenantDocumentController.ts:57`, `UnitCompanyController.ts:76` (**done**), `CompanyController.ts:425,459,629` (**platform: can't import core, so the signer must move into `src/lib`**), `src/utils/tenant-identity-files.ts:189`, `title-chain.service.ts` (**done**) |
| Upload responses that return the stored URL | ~10 | each upload handler echoes `fileUrl` |
| URL stored outside Document | 5 fields | `Tenant.photoUrl`, `Person.photoUrl`, `Building.imageUrl`, `Unit.imageUrl`, `Company.logo` (logo stays public) |
| Whole-row Tenant reads that carry `photoUrl` into responses | **38** | `tenant: true` / `prisma.tenant.find*` across `src/` |
| Web files reading a stored file URL | **45** files, 102 references | `photoUrl`, `imageUrl`, `fileUrl`, `doc.url`, `.logo` in sukaan-web `app/`, `components/`, `hooks/`, `lib/`, `contexts/`; plus `/api/proxy-image`'s host allowlist (`lib/proxy-image-url.ts`) for PDFs |

**Engineer-days:**

| Work | Days |
|---|---:|
| 8 upload call sites: the option plus the Document field, with a mocked-S3 test each | 1.0 |
| **Backend read sites, signed at one choke point:** an Express `res.json` wrapper that signs any string starting `${endpoint}/${bucket}/private/` (every private key has that prefix). It covers the 11 Document read files, the ~10 upload echoes and the 38 Tenant reads, including the platform `CompanyController` with no core import. Then route-level tests and an ADR-018 note (responses change only for private rows). *Per-site signing instead is about 60 sites and about 4 days, and one forgotten site is a dead link, not a leak.* | 1.5 |
| **The web:** 45 files. Most work unchanged with signed URLs. The rest need: refetch-on-expiry for long-lived screens and `<img onError>` refresh; the proxy-image allowlist accepting signed query strings; PDF generation with images | 2.0 |
| **The migration script, extended past Document rows** (`Tenant.photoUrl`, `Person.photoUrl`, cover images, application files). Shared keys need care (`tenant-identity-files.ts` documents `companies/{type}/{companyId}.ext` keys overwritten by several tenants: ACL-flip once, never re-key into one owner). Plus a dry run against a production copy and a runbook | 2.0 |
| **Executing it with the human:** ACL flip first, verify, then rekey, verify, then delete old; CDN purge if the Spaces CDN is on | 1.0 |
| Independent security review, characterisation tests and golden master | 1.5 |
| **Total** | **9.0** |

**What migrating the existing objects needs** (tenant ID documents are already in production):
1. **The production bucket confirmed** (ADR-047(b): unconfirmed until Q1 S7), and its listing re-checked.
2. **Counts from a read-only production query:**
   - Document rows by `type`;
   - non-null `Tenant.photoUrl`, `Person.photoUrl`, `Building.imageUrl` and `Unit.imageUrl`;
   - rows sharing an object.

   Those counts aren't knowable from the repo. They size step 4, not the engineering.
3. **Order:**
   1. ACL flip first. It is fast, reversible (`public-read` again) and closes the leak for URLs already handed out.
   2. Rekey second. The old keys still carry filenames, so they are copied to filename-free keys, the rows are repointed, and they are verified.
   3. Delete the old keys last, as a separate approval.
4. **The CDN:** if the Spaces CDN fronts the bucket, purge it. Cached public copies outlive the ACL change.
5. **The server logs:** `uploadFile`'s public path logs `fileName: file.originalname` (`digitalocean-spaces.ts`, "uploadFile called with"). Rotating the logs that hold tenant filenames is part of F1. The private path here never logs it.

## RUN-DECISIONS

- **AC-RD-1. Refuse, don't re-ACL, a public `documentId` as evidence.** It is 422 `DOCUMENT_NOT_PRIVATE`, for the reasons in §4.
- **AC-RD-2. Title evidence stays in the Unit documents list, signed** (ADR-014). `visibility` is dropped from that response, so the shape is unchanged.
- **AC-RD-3. `Document.visibility String?`,** with `"PRIVATE"` or null. It is not an enum, and the privacy is not inferred from the key prefix, because a migrated object keeps its old key until rekeyed. It is hidden by `FROZEN_RESPONSE_OMIT` and written explicitly as null on public `recordDocument` creates.
- **AC-RD-4. The signed-URL expiry is 300 s** (`PRIVATE_URL_TTL_SECONDS`). `generateSignedUrl`'s own 3600 s default is left alone for other callers.
- **AC-RD-5. The private key is `private/{context}/{owner}/{nanoid}{ext}`.**
  - It drops the filename **and the document type**.
  - It keeps a cleaned extension: one of the validated allowed ones, at most 10 characters.
  - The `private/` prefix lets the bucket be audited and policed, and lets F1 sign at one choke point.
- **AC-RD-6. Private objects drop the `original-name` and `document-type` metadata,** and the filename is never logged on the private path.
- **AC-RD-7. Signing fails closed:** the URL is null, never the raw private URL.
- **AC-RD-8. Every chain view is signed,** inside `loadTitleChainViews`. That includes double-sale's bulk read, where presigning is local HMAC. A signing failure can't block a close (null, not a throw).
- **AC-RD-9. Where the public-doc check sits.** It is in `TitleController` (AC's lines), not in `addTitleEvidence` (SA's lines), to avoid colliding with SA's A3 fixes. `recordDocument`'s `TITLE_*` guard is the second line. *Follow-up:* SA or integration may move the check into `addTitleEvidence`, which is a stronger place.
- **AC-RD-10. Deal papers are IN scope.** SA gets the interface above, and AC did not edit `deal.service.ts`.
- **AC-RD-11. The script's safety properties:**
  - the dry-run default, and `--apply` together with `--confirm-bucket`;
  - the ACL flips before the row changes;
  - rekey is optional, and deleting the old object is separate again;
  - a shared object with an out-of-scope Document is skipped and listed.
- **AC-RD-12. One fixture line changed in SA's `TitleController.test.ts`,** commented: a public evidence document is now refused by design.
- **AC-RD-13. `src/lib/private-acl-plan.ts` is platform,** with an explicit map line. Test files aren't scanned by the checker (`load-repo.ts:21`), so they have no lines.

## Round 7 candidates

- **R7-AC-1 (user-visible, real data). Who may see title evidence?**
  - Today any Company user who can open the Unit can see it, PM-only staff and building-scoped managers included.
  - The documents are witnesses' and prior owners' ID scans.
  - ADR-014 keeps it visible across Modules. A role restriction (sales staff and company admins only) would be a deliberate ADR-014 amendment.
- **R7-AC-2 (F1 scope). Building and Unit cover images.** They are uploaded with `documentType: "LOGO"` (`BuildingController.ts:1087`, `UnitCompanyController.ts:461`). Are they "logos" (public by design under ADR-047(b)) or private? It decides whether 8 or 10 call sites change, and whether every `<img>` of a property needs a signed URL.
- **R7-AC-3 (user-visible). The signed-URL expiry.** It is 300 s here. Screens left open longer show dead links until they refetch. The human picks security against convenience, possibly per type (ID documents 300 s, photos longer).
- **R7-AC-4 (real data, irreversible in effect). Running the ACL-change script on production.** It needs the bucket confirmation (ADR-047(b), Q1 S7), the dry-run output reviewed, and an approval for `--apply`, and a separate one for `--delete-old`.
- **R7-AC-5. F1's design.** It is either the one choke-point `res.json` signer keyed on the `private/` prefix (recommended, 1.5 d) or per-site signing (about 60 sites, 4 d).
- **R7-AC-6. Platform staff and title evidence.** The global `CompanyController` (`:425,459,629`, `documents: true`) lists a Company's title-evidence rows to platform staff. Their raw URLs are dead now (private), so nothing leaks. But should platform staff see that a witness ID exists at all? And platform can't import the core signer, which is why F1 needs the signer in `src/lib`.
- **R7-AC-7. Round 2 Q5 (which data-protection law applies) is now load-bearing,** as R6-H-6 says. The system will hold third parties' identity documents.

## Anything in the brief that is wrong

1. **Brief 9 F and contract §2: "only the upload call … keeping the change to the upload call site."** That can't be done (CONTRACT-REVIEW 1c). Amendment 1 fixed the ownership. This report follows the amendment.
2. **"Using the existing `generateSignedUrl`".** It can't be used raw at the read sites:
   - it **throws** on failure, which would fail a chain view or a double-sale check;
   - it returns the URL **unchanged** when Spaces isn't configured;
   - its default expiry is an hour, not short.

   It is used through core `documentReadUrl`, which fails closed (null) and passes the 300 s expiry.
3. **"`UnitCompanyController.ts:72-85` … sign it if so."** Lines 72-85 are the select only, so signing can't happen inside them. The response is built in `getCompanyUnitById` (`:298`), and one line there, in an AC block, does the signing. The orchestrator should treat that line as AC's at integration.
4. **"The original filename sits in the path."** True, but incomplete. The **document type** also sits in the path (`…/identity_card/…`), and it says what the file is just as plainly. So does the `document-type` metadata. Both are dropped for private objects.
5. **"Estimate … with a number … including tenant ID documents already in production."** The engineering is countable, and it is counted above. **The number of production objects to migrate isn't knowable from the repo.** It needs a read-only production query, and the bucket isn't yet confirmed (ADR-047(b)). The estimate's days don't depend on it; the execution day does.
6. **"Title evidence … readable by anyone with the URL"** is fixed for new uploads. But a "private" object stays exposed through a URL already handed out until the script flips its ACL. On the spike none should exist (R6-H-6: "(a) is fine on a spike with no real evidence uploaded"). So the blocker's closure includes item 6 above.

## Summary

1. Title evidence uploads `private` through an additive `uploadFile({ visibility: 'private' })`. PM's public uploads are byte-for-byte unchanged.
2. The private key is `private/{context}/{owner}/{nanoid}{ext}`. No filename, no document type, no `original-name` or `document-type` metadata, and the filename is never logged.
3. `Document.visibility` ("PRIVATE"/null) is added and hidden by `FROZEN_RESPONSE_OMIT`. Core `recordDocument` refuses a non-private `TITLE_*` row.
4. Reads sign at read time with a 300 s expiry, failing closed (null): the title-chain view (`:299/:324`) and the Unit documents list, whose shape is unchanged.
5. A public `documentId` offered as evidence is **refused**, not re-ACLed: 422 `DOCUMENT_NOT_PRIVATE`.
6. Deal papers are **in scope**. SA has the exact interface; `deal.service.ts` was not touched.
7. The ACL-change script is written and **not run**. It is a dry run by default, and acts only with `--apply --confirm-bucket <bucket>`. Rekey and delete-old are separate flags.
8. The tests use a mocked S3 client: private ACL, no filename in the key, signed read and the refusal. 10 failed on the parent; all pass after.
9. Golden master 31/31 identical. Architecture 82/82, and 90/90 against GU @ 6336853. tsc is clean.
10. Release blocker, word for word: "the sales module is not usable with real data until title evidence is private with signed URLs". Every upload: **9 engineer-days** (12 call sites, 11 Document read files, 38 Tenant reads, 45 web files).
