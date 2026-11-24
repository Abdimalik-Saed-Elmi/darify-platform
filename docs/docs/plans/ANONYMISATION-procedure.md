> **Dormant 2026-11-07 (ADR-049 D7), not superseded:** there is no production snapshot to anonymise, so nothing here runs now and Q4/Q5 gate nothing. The procedure stays written for the first time a copy of real data is made for testing, after the client's data is imported.

# Anonymisation procedure for the Phase 0 production snapshot

**Date:** 2026-11-06 · **Status:** defaults **approved** 2026-11-06 (ADR-039). The run still waits for round 2 Q4 (access, approver, operator) and Q5 (law and client contracts). §4.2's placeholder class is replaced by the domain report (ADR-038). **Read §8 before planning the run.**
**Inputs:** `CONTEXT.md`, ADR-013, ADR-016, ADR-022, ADR-024, ADR-026, ADR-030, ADR-035, `docs/plans/PHASE-0-plan.md`, `Backend/prisma/schema.prisma` (96 models, read in full for §3), `docs/conventions/backend-data.md`, `docs/conventions/backend-money.md`
**Implements as:** `Backend/scripts/anonymise-snapshot.ts` (step 1b). §6 sketches it.

This document is the written procedure that ADR-013 requires **before the first production snapshot is taken**. Nobody takes a snapshot until the human has approved it.

---

## 1. Purpose, scope, roles and where the data may live

### 1.1 Purpose

The Phase 0 merge gate is a golden-master comparison (ADR-013, ADR-016). The harness dumps the JSON behind invoice generation, payment allocation, the owner statement and the trial balance. It runs the Phase 0 migration, dumps again and diffs. At the cutover rehearsal this runs once on a copy of production. This procedure turns a production copy into one that:

1. **contains no personal data and no secrets**, and
2. **still behaves like production** for everything the golden master and the Phase 0 backfills read: ids and references, amounts, dates, statuses, enum values (legacy ones too), soft-delete flags, counts, null vs empty vs missing, legacy row shapes, **and the equality structure the backfills test**. The main cases are ADR-024's owner-occupier link (Tenant email = owner User email in the same Company, and the "Owner-occupied profile for &lt;name&gt;" label) and ADR-022's placeholder-email detection.

The anonymised copy is pseudonymous. Each value is replaced by a keyed hash (HMAC) under a per-run key that is destroyed at the end of the run. After that, nobody can reverse the values or recompute them.

### 1.2 Scope

- **In scope:** every collection behind the 96 models in `schema.prisma` (90 named after their model, plus 6 with `@@map`: `platform_email_templates`, `platform_waafipay_transactions`, `company_waafipay_settings`, `waafipay_transactions`, `waafipay_webhook_events`, `email_templates`).
- **Excluded at the source** (they never leave production):
  - `ScheduledDemoMessage` (TEMP demo data, §3).
  - Any collection in production that isn't in the schema, such as the legacy `RentPayment` that `purge-company-data.ts` still deletes. These are excluded unless the approver classifies them first (§2, step P4).
  - `system.*`.
- **This is not a migration.** ADR-001's up/down rule covers changes to the production database. This script is deliberately one-way: once the key is destroyed it can't be undone, and it **refuses to run against production** (§6 guard). It never runs anywhere except the isolated environment in §1.4.

### 1.3 Roles

| Role | Who | May | May not |
|---|---|---|---|
| **Approver** | The human product owner, acting for Sukaan as holder of the production data (open question Q-A2) | Approve this procedure. Approve each run's go/no-go, the verification report and the spot-check. Authorise export | Delegate approval to an agent |
| **Operator** | A named Sukaan engineer who already has production read access | Create the isolated environment, take the copy, run the anonymiser, run verification, export, destroy | Run it alone without the approver's go. Copy raw data anywhere not listed in §1.4 |
| **Witness / spot-checker** | A second authorised person, if one exists (Q-A3). Otherwise the approver does it | Run the spot-check (§5.4) inside the isolated environment | Take notes containing values |
| **AI agents** (backend, schema, reviewer…) | — | Write and review this document, the anonymiser code and the register. Read the anonymised copy, and run the harness on it | **Ever see, hold, query or receive the raw copy, the key, or any raw value.** No agent has production credentials, and none is given them for this |

### 1.4 Where the raw copy may and may not exist

**"Raw"** means any production data before §2 step A4 has passed: the dump stream, the restored database, any file, any log line that holds a value.

| May exist | Must never exist |
|---|---|
| Production itself | On any laptop or desktop, including the operator's. Docker Desktop on a workstation counts as a laptop |
| **The isolated environment**: one throwaway host made for this run, either (a) a cloud VM with an encrypted disk, no public IP, reachable only through the operator's bastion/SSH, outbound traffic denied, or (b) a throwaway Atlas project in production's region with an IP allow-list holding only that VM. It runs a single-node replica set (Prisma needs one) on the same MongoDB major version as production (Q-A6) | In git, in any branch, stash, PR, issue, CI artefact or CI cache |
| | In chat, email, tickets, screenshots, shared drives, or any object storage bucket |
| | In shell history or logs as values. The anonymiser logs counts and field paths, never values |
| | In any environment holding production secrets: no production `.env`, `DATABASE_URL`, encryption key, SMTP, Resend, Hormuud, Meta or WaafiPay credentials on the isolated host |

**Time limits.**
- The raw copy lives at most **24 hours** from the moment the dump starts to the moment the host is destroyed. The target is one working session.
- If the run hasn't passed verification by then, the operator destroys everything and starts again another day. Nobody pauses overnight with raw data "parked".
- The per-run key lives only for the same 24 hours, and only in the anonymiser process environment on the isolated host.

**After the run.** The raw database, the volume holding it, the host or Atlas project, and the key are all destroyed (§2 step D). Only the encrypted, anonymised archive leaves. The anonymised archive is still handled as confidential company data, not as public test data (§2 step E and Q-A5).

---

## 2. Step-by-step procedure

Each run is recorded in `docs/plans/PHASE-0-anonymisation-log.md`, one section per run, the same shape as the emergency log in ADR-017. The record holds **counts, field paths, times, names of people and checksums only**. It never holds a value, so it may be committed.

### P. Pre-flight (no production access yet)

| # | Step | Check |
|---|---|---|
| P1 | The approver has approved this document, and the anonymiser code at a recorded git SHA has been reviewed by the reviewer agent and the operator | SHA written into the run record |
| P2 | **The placeholder-email pattern is settled.** Either management has named it (answers file §4.2, ADR-022), and it is written into `PLACEHOLDER_PATTERNS` in the anonymiser config, or the approver has recorded "no pattern". The anonymiser will not start without this config, even if it is empty (Q-A7) | Config committed, and SHA recorded |
| P3 | **Schema drift check passes.** `anonymise-snapshot.ts --check-register` parses `schema.prisma` and fails if any `String`, `String[]` or `Json` field of any model has no entry in the register. The entry may be KEEP, but it must exist. A new field fails closed | Exit code 0 |
| P4 | **Collection census, metadata only.** Using the read-only user, the operator runs `listCollections` and `estimatedDocumentCount` on production. **No documents are read.** Every name not among the 96 expected collections goes on the exclude list, unless the approver classifies it now and adds it to the register | Collection list and counts in the run record |
| P5 | The isolated environment is created as in §1.4, with outbound traffic denied (allow the package registry only while installing, then close it). The anonymiser and harness code are checked out at the recorded SHA. No production secrets are present | Operator ticks it off |
| P6 | Generate the per-run key **on the isolated host**: `openssl rand -base64 32`, exported only into the anonymiser's environment as `ANONYMISE_KEY` and `ANONYMISE_SCAN_KEY` (two keys, §6). It isn't written to disk, printed or recorded | Recorded: "generated at HH:MM", never the value |

### C. Take the copy

| # | Step |
|---|---|
| C1 | Use a dedicated production user with the **`read` role on the application database only** (not `backup`, not `readWrite`). Make it for this run and delete it in D5. Connect with `readPreference=secondary`. If production has no secondary, use a quiet hour and record it (Q-A6). |
| C2 | Stream the dump straight into the isolated replica set, with **no dump file**: `mongodump --uri "<prod, read-only, readPreference=secondary>" --db <appdb> --archive --gzip --excludeCollection=ScheduledDemoMessage [--excludeCollection=<each P4 extra>] \| mongorestore --uri "mongodb://127.0.0.1:27017/?replicaSet=rs0" --archive --gzip --nsFrom "<appdb>.*" --nsTo "snapshot.*"`. Run this **on the isolated host**, so the stream never crosses a laptop. Indexes come across with the data, so unique indexes keep working as tripwires during anonymisation. |
| C3 | If production is on Atlas and a direct stream is impossible, the alternative is to restore an Atlas Cloud Backup snapshot into the throwaway Atlas project from §1.4(b). Then drop `ScheduledDemoMessage` and the P4 extras **before** anything else runs, and record that they existed briefly. |
| C4 | Record the start and end times of the dump and the per-collection counts as restored. These must equal the P4 counts give or take live writes. Record any difference. |

### A. Anonymise (on the isolated host)

| # | Step |
|---|---|
| A1 | **Dry run:** `npm run db:anonymise-snapshot:dry-run` (or `DRY_RUN=1`, because npm on Windows may not forward `--` args; repo convention). It writes nothing. It produces: (a) the **pre-census** (§5.2): counts per collection, `isDeleted` split, and null, missing, empty and distinct counts per registered field; (b) the **backfill census** (§4.6); (c) the **unknown-field census**: every field path present in the data that isn't in `schema.prisma`, with its BSON type and count but no values; (d) the **JSON key-path census** for every JSON field the anonymiser walks; (e) the **collision check** (every pseudonymised field is one-to-one); (f) the **predicate-preservation check** (§4). Any failure stops the run. |
| A2 | **Approver review of the dry-run report**, which holds counts and paths only. The approver classifies every unknown field and every unknown JSON key path, or accepts the defaults in §4.5. If the register changes, it is a code change: fix it, review it, record the new SHA, and run A1 again. |
| A3 | **Apply:** `npm run db:anonymise-snapshot -- --confirm-anonymise`. The script uses the **raw MongoDB driver**, not Prisma, so `@updatedAt` is never touched and unknown fields stay visible. It walks every document, soft-deleted ones included (ADR-030). It writes only `$set`/`$unset` on changed paths, by `_id`, in batches. At the end it writes the marker collection `_anonymised` (`{ runId, finishedAt, anonymiserSha, registerSha }`, no key material). The golden-master harness refuses to run against a database that has no marker. |
| A4 | **Verification** (§5): residual-value scan, pattern scan, post-census against pre-census, equality-structure and backfill census, two harness runs, and the spot-check sign-off. **Every check must pass.** On any failure: destroy the host and start again. Raw data is never patched by hand. |

### E. Export only the anonymised copy

| # | Step |
|---|---|
| E1 | `mongodump --uri "mongodb://127.0.0.1:27017/snapshot?replicaSet=rs0" --archive=snapshot-<runId>.anon.archive.gz --gzip`, marker included. |
| E2 | Encrypt it to the approver's public key (`age -r <approver key>` or `gpg -e`). Record the SHA-256 of the encrypted file. |
| E3 | Upload it to the **one designated location** (Q-A5). Record the location, the checksum and the **expiry date**: the default is Phase 0 cutover plus 30 days, then it is deleted and the deletion recorded. |
| E4 | The step-1b baseline **and** the post-migration comparison both restore **this same archive**. A second production snapshot, such as one for the cutover rehearsal, is a separate run with its own key. Its pseudonyms differ, and it must never be diffed against a baseline taken on another run. |

### D. Destroy the raw copy

| # | Step |
|---|---|
| D1 | Unset the keys in the shell and end the anonymiser process. Nothing was written to disk. |
| D2 | `dropDatabase` on the isolated replica set. |
| D3 | Destroy the encrypted volume and the VM, which crypto-erases it, or delete the throwaway Atlas project. Deleting files alone doesn't count. |
| D4 | Check that no local artefact other than the encrypted anonymised archive was made. If one was, destroy it and record it. |
| D5 | Delete the run's read-only production user. |
| D6 | Record the destruction time and method. **Raw lifetime = D3 time − C2 start.** It must be ≤ 24 h, and it is recorded either way. |

### R. Audit record (one section per run in `PHASE-0-anonymisation-log.md`)

Run id · date · operator · approver · witness · anonymiser SHA and register SHA · placeholder-pattern config SHA · production source (cluster, secondary or not, Mongo version) · read-only user created and deleted (times) · P4 collection list with counts · excluded collections · dump start and end · key generated at and destroyed at · dry-run result · unknown-field and JSON-path decisions · every §5 result (pass/fail with numbers) · spot-check sign-off (who, when, sample sizes) · encrypted archive location, SHA-256 and expiry · raw destruction time and method · raw lifetime · deviations from this procedure, and who allowed them.

**If anything goes wrong**, for example a raw copy turns up somewhere outside §1.4, or the time limit is broken: stop, destroy, write it down in the run record, and tell the approver the same day. Q-A9 asks who else must be told.

---

## 3. Field register

**Legend.** `PSEUDO` = **DETERMINISTIC-PSEUDONYM**: an HMAC-SHA-256 under the per-run key, with domain separation per function, applied to the value the function normalises (§4.1). The function is in brackets:

| Function | Output shape | Preserves |
|---|---|---|
| `NAME` | One invented word per whitespace token (5 consonant-vowel syllables, from a fixed alphabet), with case mirrored character by character; whitespace kept exactly | Exact equality, and equality after trimming, lowercasing and collapsing whitespace; token count |
| `ORG` | Like `NAME`, but generic words (Ltd, Company, Group, Properties, Real Estate, Services, Utility, Water, Electric, Supplies…) are kept | As NAME. Readable ("Bavokitemu Properties Ltd") |
| `BLDG` | Like `ORG`, keeping Tower, Building, Apartments, Block, Plaza, Residence, Complex, Villa, Head Office… | As NAME. In this market buildings are often named after a person |
| `EMAIL` | §4.2: letter-only local part with case mirrored; domain mapped to `*.anon.invalid` (placeholder domains kept exactly) | Exact and case-insensitive equality; placeholder class; local part that is a phone number (same digits as `PHONE`) |
| `PHONE` | §4.3: format, country code and 2-digit Somali operator prefix kept, subscriber digits replaced | Equality after normalising (`+252 61…` = `061…` = `61…`); shape |
| `IDNUM` | Each character replaced by one of the same class (digit to digit, letter to letter with the same case), punctuation kept | Equality after uppercasing and removing spaces; length and shape |
| `ADDR` | Like `ORG`, keeping generic address words (street, road, district, near, opposite, km, floor, waddada, degmada, xaafada…); digits turned into other digits | Exact and normalised equality, so ADR-029's shared Address records still group |
| `URL` | §4.4: host → `files.anon.invalid` (Spaces) or a pseudonym host; path segments pseudonymised except ObjectIds and structural words; extension kept; a `data:` URI becomes a 1×1 image of the same MIME type | Equality under `normalizeFileUrl` (trim, lowercase, query dropped), on which `utils/tenant-identity-files.ts` groups |
| `FILE` | Stem → `file_<letters>`, extension kept | Equality; extension |
| `DOMAIN` | `d<letters>.anon.invalid` | Equality |
| `DOB` | Same year and same time of day; month and day taken from the HMAC | Present vs null; year (so the age bracket holds) |
| `TEXT` | `txt_<12 letters>` | Exact equality; `""`, whitespace-only, null and missing are left as they are |
| `SCRUB` | The text is kept. Embedded emails, phone numbers and long ID-like runs inside it are replaced by `EMAIL`, `PHONE` or `IDNUM` | Readability of business vocabulary |
| `TMPL` | §4.4: known generated templates keep their fixed text, and the captured name goes through `NAME`, `ORG`, `BLDG` or `TEXT`; anything unrecognised gets `TEXT` | A name in generated text equals the pseudonym of the same name elsewhere |
| `JSON` | §4.5: walks the value, keeps keys, numbers, booleans and nulls, and treats string leaves by key | Shape, amounts, statuses |

The other treatments:
- **`CONSTANT`**: a fixed value, written only where the field is set. Null and missing stay as they are, so "is this configured?" still gives the same answer. Secrets → `"ANONYMISED-SECRET"`. Remote hosts → a fixed `*.anon.invalid` value. `User.password` → one bcrypt hash of a random password that is thrown away during the run.
- **`TRUNCATE`**: shortened to a non-identifying prefix.
- **`NULL`**: not used. Every optional field keeps its null-vs-set state (§4.1).
- **`DROP-COLLECTION`**: never copied out of production.

Every field of every model **not listed below is KEEP**: ids, references, amounts, dates, statuses, enums, flags, counts, numbering (invoice, receipt, OSC/OSR, SB-, POS-, MJ-), catalogue names. Fields marked KEEP below are personal-adjacent and are kept on purpose.

| Model (collection) | Field | Treatment | Reason |
|---|---|---|---|
| Company | name | PSEUDO (ORG) | Identifies the client. Sole traders are people. Equals `pdfCompanyName`, `AuditLog.companyName` and memo text, consistently |
| Company | phone | PSEUDO (PHONE) | Contact number, often a person's mobile |
| Company | email | PSEUDO (EMAIL) | `@unique`. Often equal to the admin User's email, and kept equal |
| Company | address | PSEUDO (ADDR) | Location |
| Company | taxNumber | PSEUDO (IDNUM) | Government identifier |
| Company | registrationNumber | PSEUDO (IDNUM) | Government identifier |
| Company | domain | PSEUDO (DOMAIN) | Identifies the client. Kept equal to the domain of their emails |
| Company | logo | PSEUDO (URL) | Public Spaces URL |
| UtilityCompany | name | PSEUDO (ORG) | Organisation name, often the client's own |
| UtilityCompany | email | PSEUDO (EMAIL) | Contact |
| UtilityCompany | phone | PSEUDO (PHONE) | Contact |
| UtilityCompany | address | PSEUDO (ADDR) | Location |
| UtilityCompany | contactPerson | PSEUDO (NAME) | A person |
| UtilityCompany | paymentInstructions | PSEUDO (TEXT) | Free text holding bank and mobile-money numbers |
| UtilityCustomer | houseNo | PSEUDO (IDNUM) | With `area`, locates a home |
| UtilityCustomer | customerName | PSEUDO (NAME) | A person |
| UtilityCustomer | area | KEEP | District-level only, and needed for readable portal lists |
| UtilityBill | notes | PSEUDO (TEXT) | Free text |
| CompanySettings | emailAddress | PSEUDO (EMAIL) | Sender mailbox |
| CompanySettings | emailPassword | CONSTANT | Secret (legacy SMTP) |
| CompanySettings | smtpHost | CONSTANT | Shows the client's mail infrastructure, and must never be reachable |
| CompanySettings | smtpUsername | CONSTANT | Credential identifier |
| CompanySettings | fromName | PSEUDO (ORG) | Usually the company name. Kept consistent |
| CompanySettings | resendApiKeyEncrypted | CONSTANT | Secret. Encrypted, but production holds the key |
| CompanyPdfSettings | pdfHeaderLogoUrl | PSEUDO (URL) | Public URL |
| CompanyPdfSettings | pdfSubtitle | PSEUDO (SCRUB) | Tagline. May hold contact details |
| CompanyPdfSettings | pdfCompanyName | PSEUDO (ORG) | Equals `Company.name` when set, and kept equal (invoice PDF data) |
| CompanyPdfSettings | pdfContactPhone | PSEUDO (PHONE) | Contact |
| CompanyPdfSettings | pdfContactPhoneAlt | PSEUDO (PHONE) | Contact |
| CompanyPdfSettings | pdfContactEmail | PSEUDO (EMAIL) | Contact |
| CompanyPdfSettings | pdfContactAddress | PSEUDO (ADDR) | Location |
| CompanyPdfSettings | pdfWebsite | PSEUDO (URL) | Identifies the client (host pseudonymised) |
| CompanyPdfSettings | pdfTaxId | PSEUDO (IDNUM) | Government identifier |
| CompanyPdfSettings | pdfFooterText | PSEUDO (TEXT) | Free text, often names and bank details |
| CompanyPdfSettings | pdfBankDetails | PSEUDO (TEXT) | Bank account numbers |
| UtilityCompanyPdfSettings | pdfHeaderLogoUrl | PSEUDO (URL) | As CompanyPdfSettings |
| UtilityCompanyPdfSettings | pdfSubtitle | PSEUDO (SCRUB) | As CompanyPdfSettings |
| UtilityCompanyPdfSettings | pdfCompanyName | PSEUDO (ORG) | As CompanyPdfSettings |
| UtilityCompanyPdfSettings | pdfContactPhone | PSEUDO (PHONE) | As CompanyPdfSettings |
| UtilityCompanyPdfSettings | pdfContactPhoneAlt | PSEUDO (PHONE) | As CompanyPdfSettings |
| UtilityCompanyPdfSettings | pdfContactEmail | PSEUDO (EMAIL) | As CompanyPdfSettings |
| UtilityCompanyPdfSettings | pdfContactAddress | PSEUDO (ADDR) | As CompanyPdfSettings |
| UtilityCompanyPdfSettings | pdfWebsite | PSEUDO (URL) | As CompanyPdfSettings |
| UtilityCompanyPdfSettings | pdfTaxId | PSEUDO (IDNUM) | As CompanyPdfSettings |
| UtilityCompanyPdfSettings | pdfFooterText | PSEUDO (TEXT) | As CompanyPdfSettings |
| UtilityCompanyPdfSettings | pdfBankDetails | PSEUDO (TEXT) | As CompanyPdfSettings |
| User | email | PSEUDO (EMAIL) | `@unique` sign-in id. ADR-024 compares it to `Tenant.contactEmail`, and ADR-022 tests it for placeholders. Both are preserved (§4.2) |
| User | password | CONSTANT | bcrypt hash. One valid hash of a random password thrown away during the run, so nobody can sign in |
| User | name | PSEUDO (NAME) | A person. Must equal the pseudonym in the ADR-024 label and in `Tenant.displayName` (§4.4) |
| User | phone | PSEUDO (PHONE) | A person |
| User | lastLogin | KEEP | Timestamp only. The dates-untouched rule applies |
| Building | name | PSEUDO (BLDG) | Often a person's name. Equals `OwnerInvoiceLine.buildingName` and memo text, kept equal |
| Building | description | PSEUDO (TEXT) | Free text |
| Building | location | PSEUDO (ADDR) | May be GPS coordinates or a landmark (a villa is a home) |
| Building | address | PSEUDO (ADDR) | Copied to Address in step 4. Grouping kept |
| Building | streetAddress | PSEUDO (ADDR) | As `address` |
| Building | phone | PSEUDO (PHONE) | Contact |
| Building | email | PSEUDO (EMAIL) | Contact |
| Building | imageUrl | PSEUDO (URL) | Public URL |
| Building | propertyManager | PSEUDO (NAME) | A person |
| Building | managerPhone | PSEUDO (PHONE) | A person |
| Building | managerEmail | PSEUDO (EMAIL) | A person |
| Building | notes | PSEUDO (TEXT) | Free text |
| Building | city, state, postalCode, country | KEEP | Coarse location, and step 4 copies it into Address |
| Unit | imageUrl | PSEUDO (URL) | Public URL |
| Unit | electricityMeterSerial | PSEUDO (IDNUM) | Physical identifier of a home's meter. Equals `UtilityCharge.meterSerial`, kept equal |
| Unit | waterMeterSerial | PSEUDO (IDNUM) | As above |
| OwnerLedgerTransaction | note | PSEUDO (TMPL) | Generated text ("Owner charge: &lt;expense title&gt;", fee lines) plus staff notes on top-ups and payouts. Shown on the owner statement |
| OwnerLedgerTransaction | feeName | KEEP | Fee catalogue name from `UnitFeeSettings.additionalFees`. Business vocabulary |
| Facility | description | PSEUDO (SCRUB) | Catalogue text. `name` is KEEP (unique per Company) |
| MaintenanceRequest | title | PSEUDO (TEXT) | Often names the tenant or the problem in their home |
| MaintenanceRequest | description | PSEUDO (TEXT) | Free text |
| Notification | title | PSEUDO (TEXT) | Message text with names |
| Notification | body | PSEUDO (TEXT) | Message body |
| NotificationDelivery | error | PSEUDO (SCRUB) | Provider error. May embed the recipient. `dedupeKey` is KEEP (ids only) |
| CompanySmsSettings | username | CONSTANT | Hormuud credential (required field, so never null) |
| CompanySmsSettings | apiPasswordEncrypted | CONSTANT | Secret |
| CompanySmsSettings | senderId | CONSTANT | Client brand name. Kept equal to the `senderId` snapshots |
| CompanySmsSettings | dlrWebhookSecret | CONSTANT | Secret |
| CompanyWhatsAppSettings | phoneNumberId | CONSTANT | Meta account identifier |
| CompanyWhatsAppSettings | businessAccountId | CONSTANT | Meta account identifier |
| CompanyWhatsAppSettings | accessTokenEncrypted | CONSTANT | Secret |
| CompanyWhatsAppSettings | webhookVerifyToken | CONSTANT | Secret |
| CompanyWhatsAppSettings | linkedPhone | PSEUDO (PHONE) | A staff member's phone |
| CompanyWhatsAppSettings | linkedPushName | PSEUDO (NAME) | A person's WhatsApp name |
| CompanyWhatsAppSettings | webClientId | CONSTANT | Session identifier |
| UtilityCompanySmsSettings | username | CONSTANT | As CompanySmsSettings |
| UtilityCompanySmsSettings | apiPasswordEncrypted | CONSTANT | Secret |
| UtilityCompanySmsSettings | senderId | CONSTANT | Brand name |
| UtilityCompanySmsSettings | dlrWebhookSecret | CONSTANT | Secret |
| UtilityCompanyWhatsAppSettings | phoneNumberId | CONSTANT | As CompanyWhatsAppSettings |
| UtilityCompanyWhatsAppSettings | businessAccountId | CONSTANT | As above |
| UtilityCompanyWhatsAppSettings | accessTokenEncrypted | CONSTANT | Secret |
| UtilityCompanyWhatsAppSettings | webhookVerifyToken | CONSTANT | Secret |
| UtilityCompanyWhatsAppSettings | linkedPhone | PSEUDO (PHONE) | A person |
| UtilityCompanyWhatsAppSettings | linkedPushName | PSEUDO (NAME) | A person |
| UtilityCompanyWhatsAppSettings | webClientId | CONSTANT | Session identifier |
| UtilityCompanyIntegrationSettings | emailAddress | PSEUDO (EMAIL) | Sender mailbox |
| UtilityCompanyIntegrationSettings | emailPassword | CONSTANT | Secret |
| UtilityCompanyIntegrationSettings | smtpHost | CONSTANT | Infrastructure, and must be unreachable |
| UtilityCompanyIntegrationSettings | smtpUsername | CONSTANT | Credential identifier |
| UtilityCompanyIntegrationSettings | fromName | PSEUDO (ORG) | Organisation name |
| UtilityCompanyIntegrationSettings | resendApiKeyEncrypted | CONSTANT | Secret |
| PlatformIntegrationSettings | smtpHost | CONSTANT | Infrastructure |
| PlatformIntegrationSettings | smtpUsername | CONSTANT | Credential identifier |
| PlatformIntegrationSettings | smtpPasswordEncrypted | CONSTANT | Secret |
| PlatformIntegrationSettings | fromEmail | PSEUDO (EMAIL) | Sender mailbox |
| PlatformIntegrationSettings | fromName | KEEP | Sukaan's own brand, not personal |
| PlatformIntegrationSettings | resendApiKeyEncrypted | CONSTANT | Secret |
| PlatformIntegrationSettings | smsUsername | CONSTANT | Credential |
| PlatformIntegrationSettings | smsApiPasswordEncrypted | CONSTANT | Secret |
| PlatformIntegrationSettings | smsSenderId | CONSTANT | Credential-adjacent |
| PlatformIntegrationSettings | whatsappPhoneNumberId | CONSTANT | Meta identifier |
| PlatformIntegrationSettings | whatsappBusinessAccountId | CONSTANT | Meta identifier |
| PlatformIntegrationSettings | whatsappAccessTokenEncrypted | CONSTANT | Secret |
| PlatformIntegrationSettings | whatsappWebhookVerifyToken | CONSTANT | Secret |
| PlatformIntegrationSettings | whatsappLinkedPhone | PSEUDO (PHONE) | A person |
| PlatformIntegrationSettings | whatsappLinkedPushName | PSEUDO (NAME) | A person |
| PlatformIntegrationSettings | whatsappWebClientId | CONSTANT | Session identifier |
| PlatformIntegrationSettings | merchantUid | CONSTANT | WaafiPay merchant credential |
| PlatformIntegrationSettings | apiUserId | CONSTANT | WaafiPay credential |
| PlatformIntegrationSettings | apiKeyEncrypted | CONSTANT | Secret |
| PlatformIntegrationSettings | apiUrl | CONSTANT | `https://waafipay.anon.invalid`, so nothing can reach the gateway |
| PlatformIntegrationSettings | webhookSecret | CONSTANT | Secret |
| PlatformIntegrationSettings | webhookSigningSecretEncrypted | CONSTANT | Secret |
| PlatformEmailTemplate | subject | PSEUDO (SCRUB) | Sukaan's own text, but may hold staff contacts |
| PlatformEmailTemplate | htmlBody | PSEUDO (SCRUB) | As above. Placeholders survive |
| SmsBatch | messageBody | PSEUDO (TEXT) | Message body |
| SmsBatch | senderIdSnapshot | CONSTANT | Same constant as the settings `senderId` |
| SmsMessage | toPhone | PSEUDO (PHONE) | Recipient |
| SmsMessage | body | PSEUDO (TEXT) | Message body (names, amounts, links) |
| SmsMessage | senderId | CONSTANT | As above |
| SmsMessage | providerResponse | CONSTANT | Webhook/provider payload → `{"anonymised":true}` where set. Nothing in scope reads it |
| SmsMessage | failureReason | PSEUDO (SCRUB) | Provider text. May embed the number |
| SmsMessage | dlrPayload | CONSTANT | Delivery-report payload → `{"anonymised":true}` where set |
| OutboundMessage | to | PSEUDO (EMAIL / PHONE) | `EMAIL` when `channel = EMAIL`, otherwise `PHONE` |
| OutboundMessage | subject | PSEUDO (TEXT) | Message text |
| OutboundMessage | body | PSEUDO (TEXT) | Message body |
| OutboundMessage | error | PSEUDO (SCRUB) | Provider text |
| ScheduledDemoMessage | message, emailTo, whatsappTo, error | DROP-COLLECTION | TEMP demo job ("remove later"). Nothing in scope reads it, and it holds bodies and recipients |
| Document | name | PSEUDO (TMPL) | Templates "Cover image for / Gallery image for &lt;building&gt;", "Logo for &lt;company&gt;", "&lt;type&gt; document for &lt;company&gt;". Otherwise an uploaded name, which keeps the photo markers `isPhotoDocument` tests (§4.4) |
| Document | fileName | PSEUDO (FILE) | Original file names often hold the person's name ("Ahmed_passport.pdf") |
| Document | description | PSEUDO (TMPL) | Same templates as `name` |
| Document | url | PSEUDO (URL) | **Public-read Spaces link to ID scans and photos.** The link is the file |
| Tenant | displayName | PSEUDO (NAME) | A person. For owner-occupier profiles it equals the owner's `User.name`, kept equal |
| Tenant | title | KEEP | Honorific (Mr/Mrs). ADR-026 copies it to Person, and it isn't identifying once the name is pseudonymised |
| Tenant | gender | KEEP | Copied to Person (ADR-026), and needed for copy counts. Not identifying alone |
| Tenant | contactEmail | PSEUDO (EMAIL) | ADR-024 equality with the owner's `User.email`, and ADR-022 placeholder class. Both preserved |
| Tenant | contactPhone | PSEUDO (PHONE) | A person |
| Tenant | idType | KEEP | Type label, not the number |
| Tenant | photoUrl | PSEUDO (URL) | Public link to a photo. Equality with `Document.url` kept |
| Tenant | emergencyContactName | PSEUDO (NAME) | A third person |
| Tenant | emergencyContactPhone | PSEUDO (PHONE) | A third person |
| Tenant | reference2Name | PSEUDO (NAME) | A third person |
| Tenant | reference2Phone | PSEUDO (PHONE) | A third person |
| Tenant | occupation | PSEUDO (TEXT) | Free text, often with the workplace |
| Tenant | employer | PSEUDO (ORG) | Identifying |
| Tenant | nationalId | PSEUDO (IDNUM) | Government identifier |
| Tenant | passportNumber | PSEUDO (IDNUM) | Government identifier |
| Tenant | nationality | KEEP | Country, copied to Person (ADR-026) |
| Tenant | dateOfBirth | PSEUDO (DOB) | Birth date. Present-vs-null and year kept for the Person copy counts |
| Tenant | notes | PSEUDO (TMPL) | **ADR-024 condition 4**: the "Owner-occupied profile for &lt;name&gt;" prefix is kept exactly, and the name goes through `NAME`. Other text → `TEXT` |
| Lease | notes | PSEUDO (TEXT) | Free text |
| Lease | termsAndConditions | PSEUDO (TEXT) | May name the parties |
| Lease | additionalNotes | PSEUDO (TEXT) | Free text |
| Lease | terminationReason | PSEUDO (TEXT) | Free text about a person |
| Lease | terminationNotes | PSEUDO (TEXT) | Free text |
| Lease | deductionNotes | PSEUDO (TEXT) | Free text |
| Lease | forwardingAddress | PSEUDO (ADDR) | A person's new home |
| Lease | forwardingPhone | PSEUDO (PHONE) | A person |
| Lease | forwardingEmail | PSEUDO (EMAIL) | A person |
| RentSchedule | notes | PSEUDO (TEXT) | Free text |
| ExpenseCategory | description | PSEUDO (SCRUB) | Catalogue text. `name` is KEEP (unique) |
| Expense | title | PSEUDO (TEXT) | May name a payee ("Paid Abdi for cleaning"). Feeds "Expense: …" and "Owner charge: …" text through the same function |
| Expense | description | PSEUDO (TEXT) | Free text |
| Expense | cancelReason | PSEUDO (TEXT) | Free text |
| Account | name | PSEUDO (SCRUB) | Usually "Cash" or a bank name, kept readable. A wallet number inside it ("EVC 61…") is replaced. Kept equal to `LedgerAccount.name` and "Opening balance: …" memos |
| Account | bankName | KEEP | Institution name, not personal |
| Account | accountNumber | PSEUDO (IDNUM) | Bank or mobile-money account number |
| Account | description | PSEUDO (TEXT) | Free text |
| PaymentMethod | description | PSEUDO (SCRUB) | Catalogue text. `name` is KEEP (unique) |
| Invoice | notes | PSEUDO (TEXT) | Free text. `rentPeriods` is KEEP (dates, amounts, kind; null on legacy rows, kept null) |
| UtilityCharge | meterSerial | PSEUDO (IDNUM) | Equals the Unit's meter serial, kept equal |
| UtilityCharge | notes | PSEUDO (TEXT) | Free text |
| InvoiceReminder | channelResults | PSEUDO (JSON) | Per-channel results holding recipients and errors. Statuses kept |
| InvoiceReminder | messages | PSEUDO (JSON) | Message bodies → `TEXT`, recipients → `EMAIL`/`PHONE` |
| FinancialPayment | notes | PSEUDO (TMPL) | "WaafiPay · &lt;referenceId&gt;" kept (no personal data). Other text → `TEXT` |
| FinancialPayment | cancelReason | PSEUDO (TEXT) | Free text |
| OwnerInvoice | notes | PSEUDO (TEXT) | Free text |
| OwnerInvoice | cancelReason | PSEUDO (TEXT) | Free text |
| OwnerInvoiceLine | buildingName | PSEUDO (BLDG) | Snapshot of `Building.name`, so the same function keeps the two equal |
| OwnerInvoicePayment | reference | PSEUDO (SCRUB) | Bank or wallet reference. May be a phone number |
| OwnerInvoicePayment | notes | PSEUDO (TEXT) | Free text |
| OwnerInvoicePayment | cancelReason | PSEUDO (TEXT) | Free text |
| BankDeposit | referenceNumber | PSEUDO (SCRUB) | Reference. May hold an account number |
| BankDeposit | notes | PSEUDO (TEXT) | Free text |
| AccountTransaction | description | PSEUDO (TMPL) | Generated text with owner, staff and supplier names ("Owner Top-up: &lt;name&gt;", "Salary payment: &lt;name&gt;") |
| Designation | description | PSEUDO (SCRUB) | Catalogue text |
| Allowance | description | PSEUDO (SCRUB) | Catalogue text |
| Deduction | description | PSEUDO (SCRUB) | Catalogue text |
| Employee | fullName | PSEUDO (NAME) | A person. Feeds "Salary: &lt;name&gt;" memos through the same function |
| Employee | email | PSEUDO (EMAIL) | A person. May equal their `User.email`, kept equal |
| Employee | phone | PSEUDO (PHONE) | A person |
| Employee | dateOfBirth | PSEUDO (DOB) | Birth date |
| Employee | address | PSEUDO (ADDR) | Home address |
| Employee | emergencyContactName | PSEUDO (NAME) | A third person |
| Employee | emergencyContactPhone | PSEUDO (PHONE) | A third person |
| Employee | bankAccountNumber | PSEUDO (IDNUM) | Financial identifier |
| Employee | bankAccountName | PSEUDO (NAME) | Account holder's name |
| Employee | username | PSEUDO (EMAIL / NAME) | Login id: `EMAIL` if it contains "@", otherwise `user_<letters>` |
| Employee | bankName, gender, joiningDate, employeeCode | KEEP | Institution, not identifying once the name is gone, the dates rule, and `employeeCode` is `@@unique` and not personal |
| SalaryStructure | notes | PSEUDO (TEXT) | Free text about pay |
| SalaryAdvance | reason | PSEUDO (TEXT) | Often personal (medical, family) |
| PlatformPayment | notes | PSEUDO (TEXT) | Free text. `referenceId` is KEEP (equal to the WaafiPay reference) |
| PromoCode | code | PSEUDO (IDNUM) | Redeemable secret (`@unique`, one-to-one). An active code mustn't leak |
| PlatformWaafiPayTransaction | phone | PSEUDO (PHONE) | Payer's mobile-money number |
| PlatformWaafiPayTransaction | responseMsg | PSEUDO (SCRUB) | Gateway text. May embed the payer |
| PlatformWaafiPayTransaction | rawResponse | PSEUDO (JSON) | Gateway payload: `accountNo` and payer fields → `PHONE`/`NAME`; amounts, state and ids kept |
| AuditLog | oldData | CONSTANT | Full before-image of records → `{"anonymised":true}` where set |
| AuditLog | newData | CONSTANT | Full after-image → as above |
| AuditLog | metadata | CONSTANT | Request context → as above |
| AuditLog | description | PSEUDO (TEXT) | Generated text naming users, owners and emails ("Created property owner &lt;email&gt;"). Nothing in scope parses it |
| AuditLog | ipAddress | CONSTANT | `0.0.0.0` where set |
| AuditLog | userAgent | TRUNCATE | Up to the first space ("Mozilla/5.0"). Device fingerprint removed |
| AuditLog | userName | PSEUDO (NAME) | Equals `User.name`, kept equal |
| AuditLog | userEmail | PSEUDO (EMAIL) | Equals `User.email`, kept equal |
| AuditLog | companyName | PSEUDO (ORG) | Equals `Company.name`, kept equal |
| CompanyWaafiPaySettings (`company_waafipay_settings`) | merchantUid | CONSTANT | Merchant credential (required) |
| CompanyWaafiPaySettings | apiUserId | CONSTANT | Credential (required) |
| CompanyWaafiPaySettings | apiKeyEncrypted | CONSTANT | Secret (required) |
| CompanyWaafiPaySettings | apiUrl | CONSTANT | `https://waafipay.anon.invalid` where set |
| CompanyWaafiPaySettings | webhookSecret | CONSTANT | URL token secret |
| CompanyWaafiPaySettings | webhookSigningSecretEncrypted | CONSTANT | Secret |
| WaafiPayTransaction (`waafipay_transactions`) | phone | PSEUDO (PHONE) | Tenant's mobile-money number. Equality with `Tenant.contactPhone` kept |
| WaafiPayTransaction | responseMsg | PSEUDO (SCRUB) | Gateway text |
| WaafiPayTransaction | rawResponse | PSEUDO (JSON) | As PlatformWaafiPayTransaction. `referenceId` (`@unique`) is KEEP and equals `FinancialPayment.gatewayReference` |
| WaafiPayWebhookEvent (`waafipay_webhook_events`) | event | PSEUDO (SCRUB) | Believed to be an event-type name. Scrubbed in case a payload was stored. `eventId` is KEEP |
| EmailTemplate (`email_templates`) | subject | PSEUDO (SCRUB) | Client-written |
| EmailTemplate | htmlBody | PSEUDO (TEXT) | Client-written HTML with names, phones and bank details. Nothing in scope renders it |
| InventoryCategory | description | PSEUDO (SCRUB) | Catalogue text |
| InventoryItem | notes | PSEUDO (TEXT) | Free text. `location` is KEEP (a store room) |
| InventoryStockReceipt | notes | PSEUDO (TEXT) | Free text |
| InventoryStockReceipt | reference | PSEUDO (SCRUB) | Reference |
| InventoryUsage | reason | PSEUDO (TEXT) | Free text, often names a tenant or unit |
| InventoryUsage | projectReference | PSEUDO (SCRUB) | Reference |
| StockBatch | reference | PSEUDO (SCRUB) | Reference |
| StockBatch | notes | PSEUDO (TEXT) | Free text |
| Supplier | name | PSEUDO (ORG) | Often a sole trader. `@@unique([name, companyId])`, so the function is one-to-one and collisions abort |
| Supplier | phone | PSEUDO (PHONE) | Contact |
| Supplier | email | PSEUDO (EMAIL) | Contact |
| Supplier | address | PSEUDO (ADDR) | Location |
| Supplier | notes | PSEUDO (TEXT) | Free text |
| SupplierBill | reference | PSEUDO (SCRUB) | Supplier's invoice number |
| SupplierBill | description | PSEUDO (TEXT) | Free text. Feeds "Supplier Bill SB-…: &lt;supplier&gt; — &lt;description&gt;" memos |
| SupplierBill | notes | PSEUDO (TEXT) | Free text |
| SupplierBill | cancelReason | PSEUDO (TEXT) | Free text |
| SupplierPayment | reference | PSEUDO (SCRUB) | Reference |
| SupplierPayment | notes | PSEUDO (TEXT) | Free text |
| SupplierPayment | cancelReason | PSEUDO (TEXT) | Free text |
| StockAdjustment | note | PSEUDO (TEXT) | Free text |
| SaleProductCategory | description | PSEUDO (SCRUB) | Catalogue text |
| SaleProduct | notes | PSEUDO (TEXT) | Free text |
| SaleProductStockReceipt | notes | PSEUDO (TEXT) | Free text |
| SaleProductStockReceipt | reference | PSEUDO (SCRUB) | Reference |
| PosSale | notes | PSEUDO (TEXT) | Free text |
| PosSale | voidReason | PSEUDO (TEXT) | Free text |
| PosTenantPayment | notes | PSEUDO (TEXT) | Free text |
| LedgerAccount | name | PSEUDO (SCRUB) | Built-in names are unchanged by SCRUB. Cash & Bank mirrors equal `Account.name`, kept equal (trial balance rows). `uniqueKey` is KEEP |
| JournalEntry | memo | PSEUDO (TMPL) | Generated text with owner, staff, supplier, building and account names |
| JournalEntry | reason | PSEUDO (TEXT) | Free text on reversals |
| JournalLine | memo | PSEUDO (TMPL) | As JournalEntry.memo |
| BulkUtilityBill | reference | PSEUDO (SCRUB) | Reference |
| BulkUtilityBill | notes | PSEUDO (TEXT) | Free text |
| BulkUtilityBill | cancelReason | PSEUDO (TEXT) | Free text |
| BulkUtilityBillPayment | reference | PSEUDO (SCRUB) | Reference |
| BulkUtilityBillPayment | notes | PSEUDO (TEXT) | Free text |
| BulkUtilityBillPayment | cancelReason | PSEUDO (TEXT) | Free text |

**Models with no personal data or secrets: KEEP in full (20).** StaffAssignment · UnitType · Ownership · UnitFeeSettings (its `additionalFees` JSON holds fee-catalogue names and rates only) · LeaseTenant · SalaryStructureAllowance · SalaryStructureDeduction · Payroll · PayrollLine and Payslip (amounts and `allowanceBreakdown`/`deductionBreakdown` with catalogue names; pay is pseudonymous once `Employee` is) · SubscriptionPlan · SubscriptionFeatureDefinition · SubscriptionPlanFeature · CompanyMembership · PromoCodeUsage · UnitOfMeasure · StockBatchDraw · PosSaleLineItem (product-name snapshots) · PosSaleCounter · BooksSettings.

**Totals:** 96 models. 76 have at least one entry above, and 20 are KEEP in full. **269 fields get a treatment other than KEEP**: 205 PSEUDO, 59 CONSTANT, 1 TRUNCATE, and 4 dropped with their collection (`ScheduledDemoMessage`, the 1 DROP-COLLECTION). On top of those, 17 personal-adjacent fields are kept on purpose, on 11 KEEP rows. The table has 277 rows.

---

## 4. Rules that preserve golden-master and backfill behaviour

### 4.1 General rules

1. **Never touched:**
   - every `_id` and every `…Id` / `…Ids` reference;
   - every number (money stays `Float` exactly as stored, per ADR-010 Phase 0 does not convert);
   - every `DateTime` except the two `dateOfBirth` fields;
   - every enum value, legacy ones included (`UnitStatus.MAINTENANCE`, `OwnerLedgerType.DEPOSIT`/`WITHDRAWAL`, `AccountType.ASSET…`);
   - every Boolean (`isDeleted`, `isActive`, `isCancelled`, `isHistorical`…);
   - all numbering (`invoiceNumber`, `receiptNumber`, `OSC-`, `OSR-`, `SB-`, `POS-`, `periodKey`, `postingKey`, `uniqueKey`, `dedupeKey`);
   - catalogue names that sit under unique indexes or feed generated text (`UnitType.name`, `Facility.name`, `ExpenseCategory.name`, `PaymentMethod.name`, plan, feature and product names).
2. **Null, missing, empty and whitespace stay as they are.** For every function, `f(null) = null`, a missing field stays missing (it is never written as null), `f("") = ""`, and a whitespace-only string is kept exactly. Leading and trailing whitespace is kept on everything except `TEXT`. ADR-013 rejected the demo seed because it lacks these legacy shapes.
3. **Soft-deleted rows are anonymised exactly like live ones** (ADR-030), and their flags are kept.
4. **No document is replaced, re-created or reordered.** Only `$set`/`$unset` by `_id`, through the raw driver. `updatedAt` never changes, which it would if Prisma were used.
5. **Determinism.** The same input gives the same output everywhere in one run, across fields and collections, so consistency comes for free. The HMAC input is `class ‖ 0x1F ‖ normalised value`, so a name and an email that happen to be the same string don't produce linkable outputs.
6. **One-to-one, or the run stops.** For every function, the run keeps a map from normalised input to output. Two different inputs giving the same output **abort the run** before any write (the dry run catches it), and the operator starts again with a new key. This keeps `Company.email`, `User.email`, `Supplier(name, companyId)` and `PromoCode.code` unique, and keeps distinct counts unchanged.
7. **Case mirroring.** Generated letter strings are at least as long as the original, and character *i* is uppercase exactly when character *i* of the original is. So two values that differ only in case stay different, and their lowercase forms stay equal. Both exact matching (`ensureTenantProfileForOwner` matches `contactEmail: owner.email` exactly) and case-insensitive matching (whatever the step 5 backfill chooses) give the same answer as in production.

### 4.2 Emails: equality and placeholder class are both preserved

ADR-024 condition 3 needs "same email, and that email doesn't match a placeholder pattern". ADR-022 leaves `Person.email` empty for placeholder addresses. So the anonymiser must keep, for every pair of addresses, whether they are equal (exactly, and ignoring case), and for every address, whether it is a placeholder.

`EMAIL(addr)`:
1. Null, empty or whitespace: unchanged. No "@": `nomail_<letters>`, with no "@", so "isn't an email address" is kept.
2. Split at the last "@". `norm = lower(trim(addr))`.
3. **Local part.** Three cases:
   - Configured placeholder pattern (P2): the parts the pattern tests are kept, and only the rest is pseudonymised.
   - All digits, 6 or more (a phone number used as an address, one of the shapes §4.2 of the answers file names): `PHONE` digits, so `local == User.phone` survives if it held.
   - A generic placeholder stem (`/^(no-?e?mail|none|null|na|n\/?a|test|dummy|fake|owner|tenant|user|unknown|x{3,})[._-]?\d*$/i`): the stem is kept and the digits go through `PHONE`. These are not personal, and keeping them means a pattern named later still matches.
   - Otherwise: `max(12, len)` letters from `HMAC("email", norm)`, case mirrored.
4. **Domain.** Three cases:
   - A domain referenced by `PLACEHOLDER_PATTERNS`: **kept exactly**.
   - Common public mailbox (gmail.com, yahoo.com, hotmail.com, outlook.com, live.com, icloud.com, ymail.com, aol.com, protonmail.com): `<provider>.anon.invalid`. The provider class stays readable but can't be reached.
   - Any other domain: `DOMAIN()` → `d<letters>.anon.invalid`. The same function maps `Company.domain`, so "address is at the Company's own domain" survives.
5. **Asserted for every address seen:** `isPlaceholder(orig) === isPlaceholder(anon)`. `isPlaceholder` is the same predicate the step 5 backfill will use (shared module, configured by P2), plus the generic stem rule. One mismatch aborts the run.

### 4.3 Phones (Somali formats)

`PHONE(s)`:
- Fewer than 6 digits: kept (short codes).
- Normalise to a national number: drop non-digits, drop a leading `00`, drop `252` when 11 or more digits remain, drop one leading `0`.
- Keep the first 2 national digits, the operator prefix (61, 62, 63, 65, 68, 69, 71, 77, 90…). Replace the remaining digits with `HMAC("phone", national)` digits of the same count.
- Re-render into the **original layout**: `+`, `252`/`00252`, the leading `0`, spaces, dashes and brackets stay where they were.
- Non-Somali numbers (a leading `+` or `00` other than 252): keep the first 3 digits after it and replace the rest.

The same function covers `User.phone`, `Tenant.contactPhone`, WaafiPay `phone`, `SmsMessage.toPhone`, digit-only email local parts and numbers found inside `SCRUB`/`JSON` text. So every cross-field match on phone (wallet number = tenant phone, local part = phone) is kept.

### 4.4 Names inside generated text, and other predicates the code applies

`TMPL` recognises the generated text the code writes. The code references come from a grep of `Backend/src`. The fixed text is kept, and only the captured part changes:

| Field(s) | Template (regex) | Captured part goes through |
|---|---|---|
| `Tenant.notes` | `Owner-occupied profile for (.*)` (`ownership-creation.service.ts:143`) | `NAME`. **Mandatory, see below** |
| `AccountTransaction.description`, `JournalEntry.memo`, `JournalLine.memo` | `^Owner (Top-up\|Payout): (.*)$` | `NAME` (owner `User.name`) |
| same | `^Salary( payment\| advance)?: (.*)$`, `^Salary advance recovered in payroll: (.*)$` | `NAME` (`Employee.fullName`) |
| same | `^Supplier payout: (.*)$`, `^Supplier payment: (.*) — (SB-\d+)$` | `ORG`, with the number kept |
| same | `^Supplier Bill (SB-\d+): (.*) — (.*)$`, falling back to `^Supplier Bill (SB-\d+): (.*)$` | `ORG` + `TEXT`, or `TEXT` (bill description) |
| same | `^Bulk Utility Bill: (.*), (.*) \((.*)\)$` | `ORG` (provider), `BLDG`, period kept |
| same | `^Opening [Bb]alance: (.*)$`, `^Opening Balance set after the Opening Balances: (.*)$` | `SCRUB` (`Account.name`) |
| same, and `OwnerLedgerTransaction.note` | `^Expense: (.*)$`, `^Owner charge: (.*)$` (but `^Owner charge: (.*) × (.*)$` keeps the item name and quantity) | `TEXT` (`Expense.title`) |
| same | `^Manual Journal MJ-(\d{4})( reversed)?: (.*)$`, `^Shop sale (POS-\d+) voided: (.*)$`, `^Supplier payment cancelled: (.*)$` | `TEXT` (free memo or reason) |
| same | `^Reversal: (.*)$` | the captured memo, through `TMPL` again |
| same | Number-only texts: `Invoice …`, `Payment …`, `Refund …`, `Rent payment …`, `Owner Invoice …`, `Owner invoice payment …`, `Shop sale POS-…`, `Transfer …`, `Owner Service Charge — <unit type>`, `Service fee …`, `<fee name> <money>`, `Opening Stock costed …`, `Kept from partly refunded Payment …` | kept (no personal data; `SCRUB` applied as a safety net) |
| `FinancialPayment.notes` | `^WaafiPay · (.*)$` | kept (gateway reference) |
| `Document.name`, `Document.description` | `^(Cover\|Gallery) image for (.*)$`, `^Logo for (.*)$`, `^(.*) document for (?:company: )?(.*)$` | `BLDG`, `ORG`, `ORG` |
| anything else in a `TMPL` field | — | `TEXT` |

Matching uses the whole value. Only consistency matters to the gate, because both runs read the same anonymised copy, so an unrecognised memo falling back to `TEXT` is harmless. The templates exist so the outputs stay readable for the spot-check, and so that **a name in generated text equals the pseudonym of that person's name elsewhere**. Since `NAME` is deterministic, "Owner Top-up: X" carries the same X as the owner's `User.name`, as long as the memo was written before any rename (as in production).

**ADR-024 label (mandatory).** `ensureTenantProfileForOwner` writes `displayName = owner.name`, `contactEmail = owner.email` and `notes = "Owner-occupied profile for " + owner.name`. The anonymiser finds the prefix anywhere in `notes`. It rewrites that line as the prefix plus `NAME(rest of line)`, with whitespace kept, and turns any other lines into `TEXT`. **Asserted per Tenant, raw against anonymised, and any mismatch aborts:**
- (a) `notes` starts with the prefix;
- (b) the prefix appears anywhere;
- (c) the label name equals `displayName` exactly, and again ignoring case and trimming;
- (d) the label name equals the `name` of some `PROPERTY_OWNER` User in the same Company;
- (e) `contactEmail` equals that owner's `email`, exactly and ignoring case.

**Other predicates the code applies to text, also asserted as raw === anon for every row:**
- `isPhotoDocument` (`utils/tenant-identity-files.ts`): `Document.type === "PASSPORT_PHOTO"`, which is KEEP, or the name contains "tenant photo", "profile photo" or "passport_photo". An uploaded name is replaced by `doc_<letters>`, and any of the three markers it contained are added back.
- `normalizeFileUrl` grouping: `URL` builds its output from the trimmed, lowercased, query-free URL, so the URLs that grouped together in production still group together, and the shared `companies/{type}/{companyId}.ext` keys still collide as they do now.

### 4.5 Free text and JSON blobs that may hide personal data

- **`TEXT`** for every narrative field (notes, reasons, descriptions about people, message bodies, terms). The text is lost, and only equality and null/empty are kept. Nothing the golden master or the backfills read *parses* these fields. Only the `TMPL` fields above are parsed, and only for display.
- **`SCRUB`** only for business vocabulary that keeps a report readable (account names, catalogue descriptions, references). Embedded emails, phones and long ID-like runs are replaced. Names in `SCRUB` fields can't be found by pattern, so the residual-value scan (§5.1) catches them.
- **`JSON` walk** (`InvoiceReminder.channelResults` and `messages`, both WaafiPay `rawResponse` fields). Keys are never renamed. Numbers, booleans and nulls are kept. String leaves are treated by key name, case-insensitively:
  - email, mail, to, from, recipient → `EMAIL` (or `PHONE` if there's no "@");
  - phone, msisdn, mobile, accountNo, accountNumber, payerPhone, customerMobile → `PHONE`;
  - name, firstName, lastName, fullName, customerName, payerName, displayName, userName → `NAME`;
  - body, message, text, html, subject, description, note(s), reason → `TEXT`;
  - error, errorMessage, responseMsg → `SCRUB`;
  - address, street → `ADDR`;
  - ip, ipAddress → `CONSTANT`;
  - token, secret, password, apiKey, key, authorization, signature, hash → `CONSTANT`;
  - any other key: kept if enum-like (`^[A-Z0-9_.:-]{1,64}$`), an ISO date, numeric, a 24-hex id, or a short status word. Otherwise `TEXT` if it contains whitespace and `SCRUB` if not.

  The dry-run JSON key-path census lists every path, without values. The approver reviews it, and new keys get rules before the apply run.
- **Payloads nothing reads** (SMS `providerResponse` and `dlrPayload`; AuditLog `oldData`, `newData` and `metadata`) → `CONSTANT {"anonymised":true}` where set, with null kept.
- **Fields in the data that aren't in the schema** (legacy fields that Prisma ignores). These are found by the census:
  - numbers, booleans, dates, ObjectIds and null are kept;
  - strings, objects and arrays of strings are **removed** (`$unset`) unless the approver classifies them in A2.

  Prisma code can't read them, so removing them can't change a Prisma-built output. The step 2 raw-driver scripts don't read such fields today. If a later backfill needs one, it gets classified then.

### 4.6 Backfill census (taken from the raw copy, recorded as counts only)

The Phase 0 backfills run months after the raw copy is destroyed, so the anonymiser records now, from raw **and** from anonymised, the counts the backfills will reconcile against. **Raw must equal anonymised for every line**, and the numbers go in the run record:
- the number of Tenant ↔ owner-User pairs in the same Company with an exactly equal email, an email equal ignoring case, and an equal non-placeholder email;
- the number meeting all four ADR-024 conditions, as a stand-in until step 5 defines condition 1 exactly (Q-A8);
- the number of addresses matching a placeholder pattern, per field (`User.email`, `Tenant.contactEmail`, `Employee.email`);
- the number of logins with several Tenant profiles (ADR-024 "left unlinked"). Ids are kept, so this always matches, and the count is recorded as a control;
- the number of Building/Unit address groups under exact and normalised comparison (ADR-029 shared Address);
- distinct counts of `User.email`, `Tenant.contactEmail`, `Tenant.displayName`, `User.name`, the normalised phone in `Tenant.contactPhone`, and `Document.url` after normalising;
- per collection, live and deleted row counts (ADR-030).

---

## 5. Verification checklist (step A4: all must pass before export)

### 5.1 Residual-value scan (proves no original value survived)

- While applying, the anonymiser adds `HMAC(ANONYMISE_SCAN_KEY, v)` to an in-memory set for every original value it replaces. This covers whole values, plus the parts that make a value findable: name tokens of 4 or more letters, normalised phone national numbers, email local parts and private domains, ID values.
- After applying, it walks **every string leaf of every document in every collection**, JSON included, and checks the whole value and each token against the set.
- A match in a field the register marked PSEUDO/CONSTANT **fails the run**.
- A match in a KEEP or `SCRUB` field (for example a common word that is also somebody's name) goes on a review list with field path and `_id`, shown on the isolated host only. The approver clears each one or extends the register.

### 5.2 Pattern scan over every string leaf

| Pattern | Pass condition |
|---|---|
| Email `[^\s@]+@[^\s@]+\.[^\s@]+` | Domain is under `.anon.invalid` or in the configured placeholder domains, and the local part has the pseudonym shape (letters, `PHONE` digits, or a generic placeholder stem) |
| Somali phone `(\+?252\|00252)?[\s-]?0?(6[1-9]\|7[0-9]\|90)[\s-]?\d{3}[\s-]?\d{4}` and bare `0?6\d{8}` | Hits only in fields registered as `PHONE`, `IDNUM`, `EMAIL`, `SCRUB` or `JSON` (where they're pseudonyms, as §5.1 proves). A hit anywhere else fails |
| International phone `\+\d{8,15}` | As above |
| ID-like `\b[A-Z]{1,2}\d{6,9}\b`, digit runs of 9 or more | Only in `IDNUM`/`PHONE` fields, or in kept numbering fields (`INV-`, `RCP-`…) |
| IPv4 or IPv6 | Only `0.0.0.0` |
| URL `https?://…` | Host is `*.anon.invalid`. **`digitaloceanspaces.com` appears nowhere** |
| Secrets: `re_[A-Za-z0-9]{16,}` (Resend), `EAA[A-Za-z0-9]{20,}` (Meta), `\$2[aby]\$\d\d\$` (bcrypt), base64 runs of 40+ in secret fields | Only the run's single bcrypt constant and `ANONYMISED-SECRET` |

### 5.3 Shape and count census (pre from A1, post after A3)

- [ ] Document count per collection: equal. The only changes are the excluded collections (absent, and listed) and `_anonymised` (added).
- [ ] `isDeleted` true/false counts per collection: equal.
- [ ] For every registered field: null, missing, `""`, whitespace-only and non-empty counts all equal.
- [ ] For every PSEUDO field: distinct count equal (one-to-one).
- [ ] Every index from production is present, and no unique-index error happened.
- [ ] BSON type per field path is unchanged (a string stays a string, a Date stays a Date, Json keeps its shape).
- [ ] The §4.6 backfill census matches raw line for line.
- [ ] The §4.2 and §4.4 predicate assertions gave zero mismatches.

### 5.4 Behaviour and sign-off

- [ ] **Golden-master harness on the anonymised copy, run twice on unchanged code with the fixed clock:** both runs finish without errors and give byte-identical JSON (ADR-035's stability proof, repeated on this data). The mask register (ADR-016) is unchanged. A field that is only stable because of anonymisation is a finding, not a mask.
- [ ] The harness refuses to start against a copy of the database with `_anonymised` removed (guard check).
- [ ] The step-1a demo-seed run still passes on the same host, so the harness itself is healthy.
- [ ] **Spot-check** by the witness or approver, inside the isolated host, nothing copied out. 25 random documents each from Tenant, User, Employee, Lease, Document, Company, CompanyPdfSettings, Building, Supplier, AuditLog, SmsMessage, OutboundMessage, InvoiceReminder, WaafiPayTransaction, JournalEntry, AccountTransaction and OwnerLedgerTransaction, **including soft-deleted rows**. Also 5 owner-occupier Tenants with their owner User, with the label, `displayName`, `User.name` and both emails side by side. They check:
  - no real name, number, address or link is recognisable;
  - the label prefix is intact;
  - the names and emails line up.

  The sign-off records who checked, when, and the sample sizes.
- [ ] Every result goes in the run record. **The approver authorises E1.**

---

## 6. Anonymiser sketch (pseudocode, for step 1b)

House style, from `docs/conventions/backend-data.md` §8:
- run with `ts-node -r tsconfig-paths/register`;
- npm scripts `db:anonymise-snapshot` and `db:anonymise-snapshot:dry-run`;
- `--dry-run` or `DRY_RUN=1/true`;
- a guard module like `demo-seed-guard.ts`;
- `process.exitCode = 1` on failure, `.finally(disconnect)`.

It uses the **raw MongoDB driver**, the older of the two script styles in the repo (`dedupe-units.ts`, `migrate-owner-ledger-types.ts`), on purpose: it must not touch `@updatedAt`, must see fields outside the schema, and must not let Prisma coerce legacy shapes.

```ts
// Backend/scripts/anonymise-snapshot.ts  (sketch, not runnable)
// Usage (from Backend/, ON THE ISOLATED HOST ONLY):
//   ANONYMISE_KEY=… ANONYMISE_SCAN_KEY=… DATABASE_URL=mongodb://127.0.0.1:27017/snapshot?replicaSet=rs0 \
//   npm run db:anonymise-snapshot:dry-run
//   npm run db:anonymise-snapshot -- --confirm-anonymise
//   npm run db:anonymise-snapshot -- --check-register      (P3; needs no database)

import { REGISTER, PLACEHOLDER_PATTERNS, TEMPLATES, JSON_KEY_RULES } from "./anonymise/register";
import { isPlaceholderEmail } from "@/services/person/placeholder-email"; // shared with the step 5 backfill
import { isPhotoDocument, normalizeFileUrl } from "@/utils/tenant-identity-files";

const DRY = argv.includes("--dry-run") || /^(1|true)$/i.test(env.DRY_RUN ?? "");

async function main() {
  // ---- guards (decideAnonymiseRun, like decideDemoSeedRun) -------------------
  refuseUnless(argv.includes("--check-register") || DRY || argv.includes("--confirm-anonymise"));
  const url = parse(env.DATABASE_URL);
  refuseIf(url.host !== "127.0.0.1" && url.host !== "localhost" && !argv.includes("--allow-isolated-atlas"));
  refuseIf(url.host === productionHostFromEnvFile() || url.dbName === "skyproperty");
  refuseIf(!env.ANONYMISE_KEY || !env.ANONYMISE_SCAN_KEY || PLACEHOLDER_PATTERNS === undefined);

  // ---- P3: register covers every text/json field in schema.prisma ------------
  const dmmf = await getDMMF(readFile("prisma/schema.prisma"));
  for (const model of dmmf.models) for (const f of model.fields)
    if (["String", "Json"].includes(f.type) && f.kind === "scalar" && !REGISTER[model.name]?.[f.name])
      fail(`unregistered field ${model.name}.${f.name}`);   // includes ids? no: ObjectId fields are KEEP by rule
  if (argv.includes("--check-register")) return;

  const db = await MongoClient.connect(env.DATABASE_URL).db();
  refuseIf(await db.listCollections({ name: "_anonymised" }).hasNext());   // never twice (double-hashing)

  const K = b64(env.ANONYMISE_KEY), SK = b64(env.ANONYMISE_SCAN_KEY);
  const fns = makeFunctions(K);              // NAME, ORG, BLDG, EMAIL, PHONE, IDNUM, ADDR, URL, FILE, DOMAIN, DOB, TEXT, SCRUB, TMPL, JSON
  const seen = new Map<string, Map<string, string>>();   // class -> normalisedInput -> output (1-to-1 check)
  const residual = new Set<string>();                     // HMAC(SK, original value / token)
  const pre = await census(db, REGISTER);                 // §5.3 counts, §4.6 backfill census, unknown fields, JSON paths
  const bfPre = await backfillCensus(db, { isPlaceholderEmail });

  // ---- plan: compute every new value in memory, assert, write later ----------
  const plan: Array<{ coll: string; _id: ObjectId; set: object; unset: object }> = [];
  for (const [model, fields] of Object.entries(REGISTER)) {
    const coll = collectionName(model);                   // @@map aware
    if (fields.__dropCollection) continue;                // excluded at the source; assert absent
    for await (const doc of db.collection(coll).find({})) {     // ALL rows, soft-deleted included
      const set = {}, unset = {};
      for (const [field, rule] of Object.entries(fields)) {
        if (!(field in doc)) continue;                    // missing stays missing
        const v = doc[field];
        if (v === null || rule.t === "KEEP") continue;    // null stays null
        const out = apply(rule, v, doc, fns);             // "" -> "", whitespace -> same (inside fns)
        checkOneToOne(seen, rule, v, out);                // throws -> abort
        checkPredicates(model, field, v, out, doc);       // isPlaceholderEmail, ADR-024 label, isPhotoDocument, normalizeFileUrl
        recordResidual(residual, SK, rule, v);
        if (!deepEqual(out, v)) set[field] = out;
      }
      for (const path of unknownStringPaths(doc, model)) // fields not in schema.prisma
        if (!approvedUnknown(model, path)) unset[path] = "";
      if (nonEmpty(set) || nonEmpty(unset)) plan.push({ coll, _id: doc._id, set, unset });
    }
  }
  assertAdr024PerTenant(db, plan, fns);                   // §4.4 (a)–(e), raw vs planned
  report({ pre, bfPre, plannedChangesPerField: countBy(plan), unknownFields: pre.unknown, jsonPaths: pre.jsonPaths });
  if (DRY) { console.log("Dry run: nothing written."); return; }

  // ---- apply: $set/$unset by _id, batches of 500, no updatedAt change --------
  for (const batch of chunk(plan, 500))
    await db.collection(batch[0].coll).bulkWrite(batch.map(p =>
      ({ updateOne: { filter: { _id: p._id }, update: { ...(nonEmpty(p.set) && { $set: p.set }), ...(nonEmpty(p.unset) && { $unset: p.unset }) } } })),
      { ordered: true });                                 // a unique-index error aborts: collision tripwire

  // ---- verify (§5.1–5.3) ----------------------------------------------------
  const post = await census(db, REGISTER);
  assertEqual(pre.counts, post.counts); assertEqual(pre.nullShapes, post.nullShapes);
  assertEqual(pre.distinct, post.distinct); assertEqual(bfPre, await backfillCensus(db, { isPlaceholderEmail }));
  await residualScan(db, residual, SK);                   // every string leaf, every collection
  await patternScan(db, REGISTER);                        // emails, Somali phones, IDs, IPs, URLs, secrets
  await db.collection("_anonymised").insertOne({ runId, finishedAt: new Date(), anonymiserSha, registerSha });
  console.log("Anonymised. Now run the golden-master harness twice (§5.4).");
}

// ---- functions (each: null/"" /whitespace passthrough, then HMAC(K, cls ‖ 0x1F ‖ norm)) ----
//   NAME(s): tokens = split on whitespace (keep separators); per token i -> 5 CV syllables from
//            HMAC("name", lower(collapse(trim(s))) ‖ i), padded to >= token length, case-mirrored.
//   EMAIL(a): §4.2.  PHONE(s): §4.3.  IDNUM(s): per-char class-preserving stream from HMAC("id", upper(nospace(s))).
//   URL(u): §4.4 (built from normalizeFileUrl(u); data: URI -> 1x1 image of same MIME).
//   TMPL(s, templates): first matching regex -> keep literals, map captures by class; else TEXT(s).
//   JSON(v): walk; keys kept; leaves by JSON_KEY_RULES (§4.5).
//   DOB(d): same UTC year and time of day; month/day from HMAC("dob", iso(d)).
//   CONSTANT: "ANONYMISED-SECRET" | "smtp.anon.invalid" | "https://waafipay.anon.invalid" | "0.0.0.0" |
//             {anonymised:true} | one bcrypt(randomBytes(32)) per run, password discarded.

main().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => client?.close());
```

The register lives in `Backend/scripts/anonymise/register.ts`, as a typed map `model → field → { t, fn }` that mirrors §3 one-to-one. A unit test (`register.test.ts`) checks it against this document's table, and against `schema.prisma` through the P3 check. The functions are pure and unit-tested on fake values only:
- null/empty passthrough;
- case mirroring;
- the one-to-one property;
- Somali phone layouts (`+252 61 512 3456`, `00252615123456`, `0615123456`, `615123456`);
- the placeholder-class property;
- the ADR-024 label round-trip.

No test fixture may contain a real value.

---

## 7. Open questions for the human (to paste into the round-2 question list)

| # | Question | Default if unanswered |
|---|---|---|
| Q-A1 | **Which data protection law applies to Sukaan's production data?** Our understanding is that Somalia enacted a national Data Protection Act in 2023 with a Data Protection Authority, but please confirm. Does Somaliland law apply to any client? Are any tenants or owners EU or UK residents (diaspora), which would bring in GDPR? Do Sukaan's contracts with client Companies allow their data to be used for testing, even anonymised, or must clients be told? | Treat the data under the strictest plausible regime: no raw copy outside production and the isolated host, and pseudonymised output handled as confidential. The snapshot waits for your answer on client contracts |
| Q-A2 | **Who is the approver,** and do you, as approver, accept acting for Sukaan as the holder of the data for this purpose? | You are the approver |
| Q-A3 | **Who is the operator, and is there a second person** for the witness/spot-check role? Can a two-person rule be met? | One named Sukaan engineer as operator, and the approver does the spot-check |
| Q-A4 | **Key custody.** The design destroys the HMAC key at the end of the run, so nobody can reverse or recompute pseudonyms, ever. Golden-master diffs are investigated by `_id` (ids are unchanged) through production, by someone authorised. Do you agree that nobody needs to keep the key? | Destroy it, no escrow |
| Q-A5 | **Where may the encrypted anonymised archive be stored, and for how long?** Which bucket or provider, which region, who holds the decryption key? Retention: the default is Phase 0 cutover + 30 days, then delete. May the *anonymised* copy be restored into Docker on an engineer's laptop with full-disk encryption, or only into a throwaway cloud replica set? | One encrypted object in a Sukaan-controlled bucket, decryptable by the approver only. Cutover + 30 days. Cloud replica set only, no laptops |
| Q-A6 | **Where is production hosted** (Atlas or self-managed, which region, which MongoDB version), and **does it have a secondary** to dump from? Who can create a temporary `read`-only database user? | Stream mongodump from a secondary on the isolated host (§2 C2). Atlas snapshot restore as the alternative |
| Q-A7 | **The placeholder-email pattern (answers file §4.2).** This is blocking for the snapshot: the anonymiser must know the pattern to keep it detectable. Is there a shared made-up domain, a phone-number-as-address form, or nothing? | The run doesn't start until you answer, even with "no pattern" |
| Q-A8 | **ADR-024 condition 1** ("created by the system's own owner-occupier flow"). Will the step 5 backfill detect this from the label alone, from `Lease.occupantType = OWNER`, or from the **audit log**? If it's the audit log, `AuditLog` must stay scrub-and-keep (the current default). Otherwise it could be excluded at the source entirely, which is safer | Keep AuditLog, scrubbed |
| Q-A9 | **Exclude, rather than scrub, the message and log collections?** That means `AuditLog`, `SmsMessage`, `SmsBatch`, `OutboundMessage`, `Notification`, `NotificationDelivery`, `InvoiceReminder`, which hold the most personal text. Excluding is safer, but lowers fidelity if any in-scope screen loads them. Separately: **may HR and payroll data** (`Employee`, salaries) be in the snapshot at all, pseudonymised? The payroll postings feed the trial balance through journal entries | Scrub and keep all of them, so the gate sees production as it is |
| Q-A10 | **Should client Company names, domains and contact details be pseudonymised?** They are confidential business data, not always personal data | Yes, pseudonymise (§3) |
| Q-A11 | **Collections in production that aren't in the schema** (for example the legacy `RentPayment` that the purge script still deletes): may they be excluded from the snapshot by default? | Excluded unless you classify them |
| Q-A12 | **Breach handling.** If a raw copy turns up outside the isolated host, or the 24-hour limit is broken, who besides you must be told (clients, the regulator)? | You, the same day. Further steps decided by you |
| Q-A13 | **Can AI agents run the anonymiser?** The procedure says no: only a human with production access runs it, and agents never see raw data or the key | No |
| Q-A14 | **Security observation, out of scope here.** `lib/digitalocean-spaces.ts:295` uploads every file `ACL: 'public-read'`, so tenant ID scans and photos can be fetched by anyone who has the URL. The snapshot replaces the URLs, but production still exposes the files. Add this to the defect triage (ADR-034)? | Logged for triage. Nothing changed here |


## 8. One snapshot for the whole of Phase 0 (ADR-039)

**The constraint.** The HMAC key is destroyed at the end of the run, with no escrow (Q-A4, approved). So **no later snapshot can be made consistent with this one**.
- A second run uses a new key, so the same Person, phone, email or company name gets a different pseudonym.
- Nothing can be joined or compared across two snapshots: not golden-master outputs, not backfill censuses, not per-Owner statements.

**What follows.**
1. **Phase 0 takes exactly one snapshot.** It is taken once and kept, as the encrypted archive (§2 E), for the whole phase. It serves both the step 1b baseline and rehearsal, and the cutover check.
2. **Timing.**
   - **Not before the baseline cutover's bake has ended** (ADR-037). The data must include Book postings and one month-end invoicing run, or the trial balance and owner statements are trivial.
   - **Not after step 3 starts.** Steps 3 to 13 each need it, through the rehearsal.
   - The target is the first working days after the cutover bake closes. They must not fall between the 1st and the 3rd of a month, while Run-now invoicing may be writing.
   - The frozen instant is the snapshot's newest write plus one day (ADR-040 H3).
3. **A failed run before export is not a second snapshot.** If verification fails (§2 A4), everything is destroyed and the run starts again from a fresh copy. Nothing was exported, so nothing is lost. Only an exported, verified archive counts as "the snapshot".
4. **If a second snapshot is ever genuinely needed** (for example, if the archive is lost, or the cutover is delayed so long that the data is unrepresentative), it is a **clean break**:
   - a new key;
   - a new approval;
   - and **every comparison made against the first snapshot is redone** from scratch: the step 1b baseline, the backfill censuses and the rehearsal.

   That is recorded in `PHASE-0-anonymisation-log.md` as a new run, not a continuation.
5. **The archive's retention** (cutover + 30 days, Q-A5) is the life of the only copy. Losing it before the cutover means rule 4 applies.
