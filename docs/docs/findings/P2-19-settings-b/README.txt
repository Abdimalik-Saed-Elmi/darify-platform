P2-19 (issue #233) - Company settings B and the utility portal's settings on NestJS. Sixteen writes and eleven reads.
Evidence index.

SCOPE (plan 03, slice 8):
  admin mount, /api/v1/admin/settings
    GET, PUT /notifications; GET, PUT /pdf; GET /pdf/context; GET, POST /job-demo; POST /company-profile/logo (multipart)
    guards: authenticate, requireWritableCompany, authorize(ADMIN); the logo adds the upload and file-content steps
  utility mount, /api/v1/utility - ITS FIRST PORT
    GET /my-companies; PUT /active-company; GET, PUT /settings
    GET, PUT /settings/email; POST /settings/email/test
    GET, PUT /settings/sms; POST /settings/sms/test, /settings/sms/send-test
    GET, PUT /settings/whatsapp; POST /settings/whatsapp/web/connect, /web/disconnect, /send-test
    GET, PUT /settings/pdf; GET /settings/pdf/context
    guards: authenticate, requireWritableCompany, checkRole(UTILITY_ADMIN)
  stay on Express: /admin/settings/company-profile (GET, PUT, /timezones), /lease-terms, /automation, /waafipay (money,
    slices M04 and M14), and the portal's dashboard, buildings, Units and bills.

MONEY, OBSERVED AT THE PIN before the port (gates/pin/observe.*, observations.json, set "settings-b": 16 steps, exit 0,
  0 unstated outcomes, every collection snapshotted around each step). The sixteen writes change only CompanySettings,
  CompanyPdfSettings, ScheduledDemoMessage, Company (logo), Document, AuditLog, UtilityCompany, User (the active provider)
  and the four UtilityCompany*Settings. /sms/test, /sms/send-test and /whatsapp/send-test write nothing.
  PUT /utility/settings stores a provider's RATE and FIXED FEE on UtilityCompany. They are terms a later bill is computed
  from (class TERM in classes.json); no bill, invoice or ledger row is written here.

HARD DELETES, PORTED AS THEY ARE. { useCompanyDefaults: true } on the portal's e-mail, SMS and WhatsApp settings removes the
  provider's own row, credentials included. Only a Company's "own service" may ask; an outside provider is refused 400.

EXPRESS BEHAVIOUR KEPT ON PURPOSE, each pinned by the handover test:
  - reads that write: GET /settings/notifications and the portal's GET /settings/email make the CompanySettings row; every
    portal request writes a legacy one-provider user's missing utilityCompanyIds.
  - PUT /utility/settings/email SAVES the row before it verifies the key: a refused key is a 400 with the row changed.
  - PUT /utility/settings/sms answers 500 when the provider refuses the credentials.
  - the logo is stored, then Document, Company and AuditLog are written, with no transaction.
  - the portal's WhatsApp test logs no OutboundMessage.
  - the rate limiter counts the portal's URLs and skips those under /admin/settings/.
  - a GET with a disabled Company is answered 200; requireWritableCompany stops only writes.
  - three fields are returned as Express does: dlrWebhookUrlHint, webhookVerifyToken and qrCode.

SECRETS. Every credential in the tests, scenarios, seed and fakes is made up and says so. Secret fields are masked by NAME in
  the recording and the observations (scripts/p2/fake-providers/fake-providers.cjs maskSecrets).

PROVIDERS AND PORTAL USERS. Outside providers are the in-process fakes of P2-18; the network guard stays on and nothing was
  sent. The shared fixture has no UTILITY_ADMIN: scripts/p2/utility-portal-seed.cjs puts four providers and their users into a
  lane's scratch SOURCE COPY, never into the shared fixture.

COVERAGE SPLIT: bindings.ts settingsBBindings() names each case the write comparator cannot judge and the test that sends it.

DRY RUN AT THE PIN (Express against Express, the calibration of the harness). Six lanes ran and all six PASS: dry/.
  The other ten did NOT pass a dry run. The plan changed on 18 Dec (one comparator run per lane), so their first run is the run
  of record itself, which uses the same scenarios.
  dry-attempt1/  what the dry run found, each corrected before the pin was committed:
    undeclared-column/  CANNOT ANSWER: the two pdfTaxId columns (a tax number, not a key) were missing in opaque-ids.json.
    pdf-put/            FAIL: the scenario called an accent colour unreadable that the rule accepts; it sends a brand colour now.
    company-logo-post/  CANNOT ANSWER: Company.legacyId (a PostgreSQL-only column) was missing in translation-added.json.

HANDOVER RECORDING: apps/api/src/gateway/company-settings-b-handover.test.ts, recording
  src/gateway/__recordings__/company-settings-b.json, written at the pin with P2_RECORD_SETTINGS_B=1
  (handover-record-at-pin.vitest.json). A first recording held this machine's path inside an error's stack frame; the injected
  fault has a fixed stack now, and the recording was made again at the pin.

RUN OF RECORD, 20 Dec 2026: pin 4a7e8850 (Express, MongoDB) against head 018cadd0 (NestJS, PostgreSQL). Sixteen routes, 376 scenarios,
  ALL PASS, every report with exit code 0 and both trees clean. One run per lane, the rule for non-money slices since 18 Dec.
  reports/half-a and reports/half-b: eight routes each, run as two processes on their own MongoDB ports and PostgreSQL databases. Per half:
  trees.txt (both SHAs), verdicts.json, as-run.log; per route run1/report-run1.json.
  The pin is tagged p2-pin/settings-b/2026-12-20.
