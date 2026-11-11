# Round 10, item F: the platform console

**Read at:** sukaan-api `phase-0/boundaries` @ `eab3ecb` (worktree `C:\dev\sukaan-wt\b13-p21`), sukaan-web `phase-0/screens` @ `ab1e71a` (worktree `C:\dev\sukaan-wt\b13-land-web`). File references are `API:` or `WEB:` plus a path and line. Read-only; nothing was run.
**Settled and not re-asked:** ADR-019 (platform holds the Company, its settings, branding, the audit log and the messaging machinery), ADR-027 (only platform staff hold the Module switches, and a company admin must never grant their own Company a Module), ADR-043 (Entitlement, the append-only EntitlementChange, six statuses; the AuditLog is not an unchangeable log), ADR-012 (Unit History is not the audit log), ADR-047 (security triage).

## What is there today

### Part 1. The console, area by area

| Area | What exists | What is missing |
|---|---|---|
| **Onboarding a company** | `POST /global/company/setup` (`API:src/routes/global/index.ts:47`), `createCompany` (`API:src/controller/global/company/CompanyController.ts:71`). It creates the Company (`:219`), seeds units of measure (`:224`) and creates one ADMIN User with a password that platform staff type (`:292-300`; `WEB:app/dashboard/global/(pages)/companies/(pages)/new/page.tsx:85,342`). That password is emailed in the "credentials" email (`CompanyController.ts:312-321`; `API:src/services/integration/platform-email-template.service.ts:468`). Web: companies list, new, view and edit pages. | No plan or membership is assigned. **No Entitlement row is written**: ADR-027's PM Entitlement exists only for Companies that were backfilled. `current-use.ts:20` reads no row as "never entitled"; PM still works only because PM is not switched (`catalogue.ts:7,20`). No integrations step. No invite or set-password link (the password goes out in plain text by email). The audit writes a "default building" row for a building that is no longer created (`CompanyController.ts:377-395`, the creation is commented out at `:276`). |
| **Plans and entitlements** | `SubscriptionPlan` with `maxBuildings`, `maxUnits`, `maxStaffUsers` and a feature table (`API:prisma/schema.prisma:2690-2739`), plans CRUD (`API:src/routes/global/plansRoutes.ts:17-26`). `Company.maxBuildings @default(5)` (`schema.prisma:30`). Entitlement and EntitlementChange (`schema.prisma:4622,4644`), the module switch screen (`WEB:app/dashboard/global/(pages)/modules/`). | **No web screen for plans.** `maxUnits` and `maxStaffUsers` are read (`MembershipController.ts:45-47`) and enforced nowhere. Plan features are stored and never checked. A plan never drives an Entitlement: the source `plan` is defined (`current-use.ts:27`) and nothing writes it. The five-unit cap is item E's question. |
| **Per-company integrations** | A **company-admin** screen exists for all four: Settings, Integrations, "SMS, WhatsApp, Email, Payments" (`WEB:app/dashboard/admin/settings/CompanySettingsPage.tsx:92-94,339-340`; `WEB:app/dashboard/_components/settings/IntegrationSetupCards.tsx:63`). Platform staff have a screen for **Sukaan's own** defaults (`WEB:app/dashboard/_components/Settings.tsx:402`; `API:src/routes/global/integrationSettingsRoutes.ts:24-41`). | **No way for platform staff to set a given company's integrations.** The admin routes are ADMIN only (`API:src/routes/admin/index.ts:90`), and the global routes have no company parameter. Part 2 has the detail. |
| **Subscriptions and billing** | `CompanyMembership`, `PlatformPayment`, `PromoCode`, `PlatformWaafiPayTransaction` (`schema.prisma:2741-2858`). Routes for assigning a plan, extending, one-time and subscription payments, mark-paid and paying by WaafiPay (`API:src/routes/global/billingRoutes.ts:17-26`), plus payments and promo codes. | **No web screen** for billing, payments or promo codes (a web search finds no caller). Money is `Float` (`schema.prisma:2766`), against ADR-010. The platform payment webhook is weak; see R10-F13. |
| **Support access** | No impersonation (searches for impersonat, loginAs and actAs find nothing). Platform staff can reset any user's password (`API:src/controller/global/user/UserController.ts:234-262`). That revokes the user's tokens and is audited as a user update. | No consented or time-limited support session. Today the only way in is to know or reset a company admin's password, which locks the real admin out. |
| **Audit** | `AuditLog` (`schema.prisma:2860`), written by company, user, membership, platform payment and entitlement controllers. List, stats and by-entity routes, and a web page (`WEB:app/dashboard/global/(pages)/audit-logs/`). | **Platform staff can delete audit rows** (`API:src/routes/global/auditRoutes.ts:20`). The company on/off toggle writes no audit (`CompanyController.ts:603-620`; ADR-047 C2 deferred this). **No integration change writes any audit** (none of the six integration controllers calls `createAuditLog`). |
| **Per-company branding** | `Company.primaryColor`, `secondaryColor`, `logo` (`schema.prisma:34-36`), `CompanyPdfSettings` (`:302`), logo upload (`API:src/routes/global/index.ts:51`). The web applies the colours at sign-in (`WEB:app/api/auth/[...nextauth]/AuthOptions.ts:396-398`). `Company.domain` (`schema.prisma:23`) is stored, defaulting to `skyport.so` (`API:src/controller/auth/AuthController.ts:26`). | No per-company email sender branding beyond the company's own Resend from-address. The API's own email texts still say SkyProperty (R9-35, item H). |
| **Usage and health** | `GET /health` is a liveness check only (`API:src/index.ts:237-243`). `getCompanyReport` (`CompanyController.ts:622`). | `getCompanyAnalytics` and `getAllCompaniesAnalytics` answer "not implemented" (`CompanyController.ts:662-664,715-717`). No per-company health: last SMS failure, refused webhooks, `PostingFailure` alarms, integration last verified. |

### Part 2. Per-company integrations: how each credential is held today

**The one key.** Every stored integration secret, for every company, every utility provider and the platform itself, is encrypted with **AES-256-GCM** under **one key**. The key is SHA-256 of the env var **`SMS_CREDENTIALS_KEY`** (`API:src/utils/sms-credentials-crypto.ts:3-13`). There is no salt and no key derivation function. The stored blob is iv, tag, ciphertext with no key version (`:21`). `integration-credentials-crypto.ts:1-5` is an alias of the same functions. The var is **not required at boot** (`API:src/lib/env-validation.ts:146-150`). Without it every PUT answers 503 (`WaafiIntegrarion.ts:190-196`), and sending fails quietly: SMS returns null (`API:src/services/sms/sms-outbound.service.ts:56-59`) and email returns null (`API:src/services/integration/company-email.ts:49`). The key lives in the server's environment (`.env.example:38-39`). The golden master pins a fixed test key (`API:scripts/golden-master/run.ts:62`).

| Credential | Where | Stored as | Read on use by |
|---|---|---|---|
| WaafiPay merchant UID, API user ID | `CompanyWaafiPaySettings` (`schema.prisma:2892-2924`) | plain (identifiers) | `waafipay.service.ts:70-85` |
| **WaafiPay API key** | `apiKeyEncrypted` (`:2896`) | **encrypted** (`WaafiIntegrarion.ts:223`) | purchase `waafipay.service.ts:206`, refund `:331` |
| WaafiPay HPP signing secret | `webhookSigningSecretEncrypted` (`:2914`) | encrypted (`waafipay-webhook.service.ts:147`) | webhook check `WaafiPayWebhookController.ts:162-182` |
| WaafiPay webhook routing token | `webhookSecret` (`:2910`) | **plain**. It is the token query parameter in the callback URL (`WaafiIntegrarion.ts:113`) and is looked up by equality (`waafipay-webhook.service.ts:155-158`) | webhook routing |
| Hormuud SMS username, **sender ID** | `CompanySmsSettings` (`schema.prisma:1170-1182`) | plain (identifiers) | `sms-outbound.service.ts:75-86` |
| Hormuud SMS password | `apiPasswordEncrypted` | **encrypted** (`SmsSettingsController.ts:147`). Round 9's note is correct | same |
| SMS delivery-report secret | `dlrWebhookSecret` (`:1175`) | **plain** | DLR webhook |
| Email (Resend) API key | `CompanySettings.resendApiKeyEncrypted` (`:289`) | **encrypted** (`EmailSettingsController.ts:124`) | `company-email.ts:46-56` |
| Email legacy SMTP password | `CompanySettings.emailPassword` (`:280`), `UtilityCompanyIntegrationSettings.emailPassword` (`:1244`) | **plain column**. No writer in `src`, only a type (`src/types/companySettings.ts:6,12`). Whether production rows hold values is unknown | nothing |
| WhatsApp (company) | `CompanyWhatsAppSettings` (`:1184-1202`). Only **WhatsApp Web by QR** works for a company (`WhatsAppSettingsController.ts:79-84`); nothing writes `accessTokenEncrypted` | the linked session is **an unencrypted browser profile on the API server's disk**, `.wwebjs_auth/session-company_<id>` (`API:src/services/integration/whatsapp-web.service.ts:55-74,457-459`); `webhookVerifyToken` is plain (`:1191`) | the live session |
| Platform WaafiPay (Sukaan's own subscription billing) | `PlatformIntegrationSettings` (`:1294-1302`) | API key encrypted. **`webhookSecret` plain and returned in full** to platform staff (`PlatformWaafiPaySettingsController.ts:34`) | `PlatformWaafiPayWebhookController.ts:29` |

**No merchant API key is stored in plain text today.** The plain secrets are the webhook tokens (WaafiPay routing, platform WaafiPay, SMS delivery reports, WhatsApp verify), the dormant `emailPassword` columns, and the WhatsApp Web session files. There is one more leak. The request logger redacts body fields named password, secret or apiKey, but **logs `req.query` unredacted** (`API:src/middlewares/api-logger.ts:97`). It runs before the webhook routes (`index.ts:234` and `:251`), so every WaafiPay callback writes its token into the logs.

**Who can read and write today.**
- **Company admin** (any User with role ADMIN in that Company): reads the non-secret fields, plus "is set" flags for the secrets. Writes and tests all four (`API:src/routes/admin/index.ts:86-90`, `routes/admin/setting/index.ts:18-24`). No GET returns a decrypted secret (`WaafiIntegrarion.ts:100`, `SmsSettingsController.ts:73`, `EmailSettingsController.ts:44`, `whatsapp-settings.helper.ts:441`). **Write-only fields already exist.**
- **A read-only Company** cannot write at all (`requireWritableCompany`, `API:src/middlewares/company-access.ts:12`), so it cannot replace a leaked key.
- **Managers and every other role:** nothing.
- **Platform staff:** nothing per company. They hold only Sukaan's own defaults.
- **Companies never fall back to Sukaan's credentials** for SMS (`sms-outbound.service.ts:75-79`) or email (`company-email.ts:46-56`). A company without its own credentials sends nothing.

**Verification today.**
- WaafiPay: verifies before saving and refuses to save on failure (`WaafiIntegrarion.ts:263`).
- SMS: checks the Hormuud login before saving (`SmsSettingsController.ts:145`), but **not the sender ID**.
- Email: **saves the key first, then verifies** (`EmailSettingsController.ts:127` then `:141-149`), so a failing key stays saved.
- Every channel has a test-send endpoint.
- The only record of who changed anything is `CompanyWaafiPaySettings.updatedByUserId`, which holds the last writer and no history.

**In-flight WaafiPay payments.**
- `WaafiPayTransaction` records **neither the merchant nor the environment** it was made under (`schema.prisma:2949-2975`).
- Refunds use **whatever credentials are current** (`waafipay.service.ts:331`).
- The routing token is kept across saves (`WaafiIntegrarion.ts:242-245`). A new signing secret replaces the old one at once (`:247-250`), so a signed approval for a payment started before the change is refused with 400 **before any alarm row** (`WaafiPayWebhookController.ts:166-182`).
- The merchant UID is not unique across companies. The webhook falls back to the first company with that UID (`waafipay-webhook.service.ts:162-168`).

**What the client was told.** "Each integration shows its status (Configured or Not configured) and has a test button. Credentials are stored encrypted and belong to your company only" (`docs/spec/features-guide/content.md:340-341`), and "Each company's data, users, branding and integrations are private to that company" (`:54`).

**Contradiction with the request.** "There is no screen for them today" is not quite right. A company-admin screen exists for all four and the client has seen it. What is missing is the **platform-staff path**: entering a named company's credentials during onboarding. Today that needs the company admin's login.

---

## Questions

### R10-F1. Who enters a company's integration credentials: Sukaan's platform staff, the company admin, or both?
- **Evidence:** today only the company admin can (`routes/admin/index.ts:90`). The Features Guide promised "private to you" (`content.md:341`, `:54`). ADR-027 splits what Sukaan decides (what is bought) from what the admin decides (who enters).
- **Options:**
  - (a) Company admin only, as today. Onboarding then waits on the client.
  - (b) Platform staff only.
  - (c) Both. Platform staff may enter or replace a company's credentials during onboarding and support. The admin keeps their screen. Every change shows who made it.
- **Default proposed:** (c). The company admin is told by email whenever platform staff change their integrations.
- **If wrong:** moving to (a) later removes a route. Moving to (b) takes the admin's screen away from a client who has been shown it. Neither touches data.
- *Blocks F.*

### R10-F2. Once a secret is saved, is it ever shown again, to anyone?
- **Evidence:** the API key, SMS password, email key and signing secret are already write-only (see "Who can read and write today"). The exceptions: the platform WaafiPay `webhookSecret` is returned in full (`PlatformWaafiPaySettingsController.ts:34`), and the company's routing token appears inside the webhook URL the admin copies to WaafiPay (`WaafiIntegrarion.ts:113`).
- **Options:**
  - (a) Never. A secret can only be replaced. The screen shows "set on <date> by <name>".
  - (b) Show the last 4 characters.
  - (c) Platform staff can reveal it.
- **Default proposed:** (a), for platform staff and company admins alike. The webhook URL stays copyable, because WaafiPay needs it; it is a routing address, not a password. The platform `webhookSecret` stops being returned.
- **If wrong:** (b) is a one-field addition. (c) breaks the promise made in the Features Guide.
- *Blocks F.*

### R10-F3. One server key for every company's secrets, or a key per company?
- **Evidence:** one env var, `SMS_CREDENTIALS_KEY`, hashed with SHA-256 and no salt. It encrypts every company's, every utility provider's and the platform's secrets. It is not required at boot, and the blob carries no key version (`sms-credentials-crypto.ts:5-21`, `env-validation.ts:146-150`).
- **Options:**
  - (a) Keep one key. Rename it (it is not about SMS). Make it required at boot whenever any encrypted row exists. Add a version tag to every blob.
  - (b) Envelope encryption: a data key per company, wrapped by one master key in the environment.
  - (c) An external key service.
- **Default proposed:** (a) now, with the blob format leaving room for (b).
- **If wrong:** cheap now, because the demo holds a handful of rows and production holds the predecessor's. After many companies have onboarded, moving to (b) is a re-encrypt migration of every row, under a live key.
- *Blocks F.*

### R10-F4. When is the key rotated, and what must keep working while it is?
- **Evidence:** a changed or lost key fails quietly today:
  - SMS and email stop sending (`sms-outbound.service.ts:56-59`, `company-email.ts:49`);
  - WaafiPay payments fail to start (`waafipay.service.ts:81`);
  - **every signed WaafiPay approval is refused before an alarm is written** (`WaafiPayWebhookController.ts:162-171`), so tenant payments go unrecorded.
- **Options:**
  - (a) Rotate only on suspicion of compromise or when someone with server access leaves. During rotation the server holds the current and the previous key, a job re-encrypts every row, and a check proves every row decrypts before the old key is removed.
  - (b) Rotate on a calendar, using the same mechanism.
  - (c) No rotation mechanism.
- **Default proposed:** (a). The server refuses to start if any encrypted row fails to decrypt.
- **If wrong:** adding calendar rotation to (a) later is a schedule only. Without the two-key window, any rotation is a payment outage.
- *Blocks F.*

### R10-F5. Who may hold the key?
- **Evidence:** it lives in the server environment (`.env.example:38-39`). ADR-047(a) shows how database credentials leaked into the predecessor's history.
- **Options:**
  - (a) The owner and one named engineer, never in a repository, never in a chat.
  - (b) Anyone with deploy access.
- **Default proposed:** (a).
- **If wrong:** an operating rule, with no code cost. A leak means rotation (R10-F4).
- *Does not block the build; blocks go-live.*

### R10-F6. How are changes to integrations recorded?
- **Evidence:**
  - None of the six integration controllers writes an audit row. The only trace is `CompanyWaafiPaySettings.updatedByUserId`, which holds the last writer and no history.
  - Platform staff can delete audit rows (`auditRoutes.ts:20`).
  - ADR-043 already ruled that the AuditLog is not an unchangeable log, and gave Entitlements their own append-only log.
- **Options:**
  - (a) An append-only integration change log, the EntitlementChange pattern. Each row holds the company, the channel, who, when, and **the names of the fields changed, never their values**. A reason is required when platform staff make the change.
  - (b) AuditLog rows.
  - (c) Nothing.
- **Default proposed:** (a).
- **If wrong:** (b) can be deleted, so it cannot answer "who changed the merchant key before the money went missing". Retrofitting (a) later loses the history in between.
- *Blocks F.*

### R10-F7. What does "Configured" mean, and must a save verify before it is kept?
- **Evidence:**
  - WaafiPay verifies first (`WaafiIntegrarion.ts:263`).
  - SMS checks the login but not the sender ID (`SmsSettingsController.ts:145`).
  - Email saves the key first, then verifies, so a bad key is kept (`EmailSettingsController.ts:127,141-149`).
  - WhatsApp counts as configured while its QR session is live (`whatsapp-settings.helper.ts:433`).
  - The client was shown a status and a test button (`content.md:340`).
- **Options:**
  - (a) Every save verifies first and refuses to save on failure. "Configured" means saved and verified. The screen shows the last verified date. A separate test-send goes to a number or address the person types. The sender ID is proved by the first test-send.
  - (b) Save, then verify, as email does now.
- **Default proposed:** (a), with no automatic re-checking for now.
- **If wrong:** a small change in each controller either way.
- *Blocks F.*

### R10-F8. Can a company's WaafiPay merchant details be changed while payments are in flight?
- **Evidence:** a transaction records neither its merchant nor its environment (`schema.prisma:2949-2975`). A new signing secret replaces the old one at once, so approvals for earlier payments are refused with no alarm (`WaafiIntegrarion.ts:247-250`, `WaafiPayWebhookController.ts:166-182`). Today nothing stops the change.
- **Options:**
  - (a) Refuse a change of merchant, environment or signing secret while any of the company's transactions is pending or processing. The refusal says how many there are and when the oldest started.
  - (b) Allow it, keep the old signing secret valid for a set time, and stamp each transaction with its merchant.
  - (c) Allow it with a warning.
- **Default proposed:** (a), and from now on each new transaction records its merchant UID and environment. This is money, so the build gets a ledger review.
- **If wrong:** (b) can replace (a) later. (c) loses tenant payments without trace.
- *Blocks F.*

### R10-F9. A refund for a payment taken under the old merchant, after the merchant has changed: allowed?
- **Evidence:** the refund uses the current credentials (`waafipay.service.ts:331`), so it would go to the new merchant account.
- **Options:**
  - (a) Refuse the automatic refund when the payment was taken under a different merchant, and tell staff to refund it by hand.
  - (b) Keep the old credentials for refunds.
- **Default proposed:** (a). It needs the stamp from R10-F8. Older payments, which carry no stamp, count as the current merchant's.
- **If wrong:** (b) means keeping retired secrets alive, which R10-F4 makes harder.
- *Blocks F (the WaafiPay card).*

### R10-F10. WhatsApp: keep the QR-code (WhatsApp Web) link, or move to Meta's business API?
- **Evidence:**
  - The QR link is the only mode a company can use (`WhatsAppSettingsController.ts:79-84`); nothing writes the Meta token.
  - The "WhatsApp number" is whichever phone scans the QR.
  - The session is an unencrypted browser profile on one API server's disk (`whatsapp-web.service.ts:55-74`). It is lost on redeploy or on a second server, and it is a full login to that WhatsApp account.
  - Platform staff cannot set it up without the client's phone in hand.
- **Options:**
  - (a) Keep the QR link. The client scans during the onboarding call. The session files are treated as a secret: kept off backups and off laptops, with a re-scan after any redeploy.
  - (b) Meta's business API (a phone number ID and an access token, encrypted like the rest). Platform staff can enter it, but it needs Meta's business verification.
  - (c) Both.
- **Default proposed:** (a) for go-live. (b) waits until a client asks for it.
- **If wrong:** (b) is new provider work, about engineer-days.
- *Blocks F (the WhatsApp card only).*

### R10-F11. SMS: must every company bring its own Hormuud account and sender ID?
- **Evidence:** companies never fall back to Sukaan's SMS (`sms-outbound.service.ts:75-79`). The sender ID is free text and is never checked against Hormuud.
- **Options:**
  - (a) Every company brings its own. No fallback.
  - (b) Sukaan's own sender, as a fallback.
  - (c) Sukaan's sender, as a paid option.
- **Default proposed:** (a).
- **If wrong:** (b) and (c) are a fallback branch plus a billing line.
- *Does not block.*

### R10-F12. Email: may a company without its own sending domain send from a Sukaan address?
- **Evidence:** companies have no email fallback (`company-email.ts:46-56`). Only Sukaan's onboarding emails use the platform key (`:88-95`).
- **Options:**
  - (a) Yes. The email comes from a Sukaan address "on behalf of" the Company, with the company's reply-to, until the company verifies its own domain.
  - (b) No. A company without its own domain sends no email.
- **Default proposed:** (a), so onboarding never waits on DNS.
- **If wrong:** it is one fallback branch. Under (a), the platform domain's reputation carries every company's mail.
- *Does not block.*

### R10-F13. Are the plain-text webhook tokens fixed before the console ships?
- **Evidence:**
  - The platform subscription webhook is checked only by a plain URL token (`PlatformWaafiPayWebhookController.ts:29`). That token is returned in full to platform staff (`PlatformWaafiPaySettingsController.ts:34`) and written to the request logs (`api-logger.ts:97`).
  - That webhook trusts the `responseCode` in the request body (`PlatformWaafiPayController.ts:150-159`), so anyone holding the token can mark a subscription paid.
  - The company webhook tokens are logged in the same way.
- **Options:**
  - (a) Fix in this build: redact query strings in the logs, stop returning the token, and require WaafiPay's signature on the platform webhook as the company webhook already does.
  - (b) Defer to Phase 1.
- **Default proposed:** (a).
- **If wrong:** under (b), subscription payments can be forged by anyone who reads a log.
- *Blocks F.*

### R10-F14. May two companies use the same WaafiPay merchant UID?
- **Evidence:** the webhook falls back to the first company found with that UID (`waafipay-webhook.service.ts:162-168`), and nothing prevents a duplicate.
- **Options:**
  - (a) Refuse a save whose merchant UID belongs to another company.
  - (b) Allow it.
- **Default proposed:** (a).
- **If wrong:** under (b), one company's payments can be recorded in another's books.
- *Does not block.*

### R10-F15. May a read-only (switched-off) company still replace its integration credentials?
- **Evidence:** `requireWritableCompany` blocks every admin write (`company-access.ts:12`; `routes/admin/index.ts:87`), so a company in wind-down cannot replace a leaked key. ADR-008's wind-down still allows settling existing money.
- **Options:**
  - (a) Yes. Integrations are machinery, not new business.
  - (b) No, as today.
- **Default proposed:** (a), and platform staff can always do it under R10-F1 (c).
- **If wrong:** a one-route exemption either way.
- *Does not block.*

### R10-F16. Onboarding: what order of steps, and should the admin's password stop being emailed?
- **Evidence:**
  - Platform staff type the admin's password, and it is emailed in plain text (`CompanyController.ts:312-321`).
  - No Entitlement row is written for a new company, contrary to ADR-027's "every active Company".
  - No plan is assigned.
  - A phantom building audit row is written (`:377-395`).
- **Options:**
  - (a) A guided sequence: company, then plan, then entitlements, then integrations, then an invitation by which the admin sets their own password. A PM Entitlement is written at creation.
  - (b) Keep today's single form.
- **Default proposed:** (a). The PM Entitlement is written with source `manual_override` until plans drive entitlements.
- **If wrong:** under (b), platform staff keep knowing every company admin's first password.
- *Does not block the integrations build; blocks the onboarding wizard.*

### R10-F17. Support access: should Sukaan staff be able to see a company's screens, and how?
- **Evidence:** there is no impersonation. The only way in is to reset a company user's password (`UserController.ts:234-262`), which locks the real user out.
- **Options:**
  - (a) A read-only support session the company admin grants, ending after 24 hours. Each session is logged, and a banner shows on screen.
  - (b) Full impersonation by platform staff, without the company's consent.
  - (c) None.
- **Default proposed:** (a). There is no write access in support mode.
- **If wrong:** (b) contradicts "private to that company" (`content.md:54`).
- *Does not block.*

### R10-F18. Billing: does a plan decide what a company may use, or do platform staff set it by hand?
- **Evidence:**
  - The plan, membership, payment and promo APIs exist with no screen.
  - Plan limits and features are not enforced, except `Company.maxBuildings`.
  - No code writes the Entitlement source `plan`.
  - Money is held as `Float` (ADR-010 says integer minor units).
- **Options:**
  - (a) For go-live, platform staff set Entitlements by hand and billing screens come later, with money moved to integer minor units first.
  - (b) Plans drive Entitlements now.
- **Default proposed:** (a).
- **If wrong:** (b) brings the money-format move forward, as ledger work.
- *Does not block.*

### R10-F19. May platform staff delete audit rows?
- **Evidence:** `DELETE /global/audit-logs/:id` (`auditRoutes.ts:20`).
- **Options:**
  - (a) No. Remove the route.
  - (b) Keep it.
- **Default proposed:** (a).
- **If wrong:** restoring a route is trivial. The rows already deleted cannot be restored.
- *Does not block.*
