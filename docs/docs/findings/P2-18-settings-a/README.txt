P2-18 (issue #221) - Company settings A on NestJS: e-mail, e-mail templates, SMS, WhatsApp. Fifteen no-money writes and
five reads, on the admin mount's /settings. Evidence index.

SCOPE (plan 03, slice 7 "Company settings A"; 15 write registrations), all under /api/v1/admin/settings:
  e-mail     GET, PUT /email; POST /email/test
  templates  GET, POST /email-templates; POST /email-templates/preview; GET, PUT, DELETE /email-templates/:id;
             POST /email-templates/:id/activate; POST /email-templates/:id/restore-default
  SMS        GET, PUT /sms; POST /sms/test; POST /sms/send-test
  WhatsApp   GET, PUT /whatsapp; POST /whatsapp/web/connect; POST /whatsapp/web/disconnect; POST /whatsapp/send-test
  guards     admin mount only (routes/admin/index.ts: adminRoutes.use("/settings", settingsRoutes)): authenticate,
             requireWritableCompany, authorize(ADMIN). No pm write gate, no manager mount.
  stay on Express: /settings/company-profile, /notifications, /automation, /lease-terms, /pdf, /waafipay, /job-demo, and
             the same-named settings of the global and utility mounts.

MONEY, CONFIRMED AT THE PIN before the port (the STOP rule: "stop if a write turns out to touch money"):
  core-writes observation (observe.ts set "settings-a", Express on MongoDB, 15 steps, exit 0, 0 unstated outcomes; every
  collection is snapshotted around each step; gates/pin/observe.*, observations.json): the fifteen writes change only
  CompanySettings, EmailTemplate, CompanySmsSettings, CompanyWhatsAppSettings and OutboundMessage. No money model and no
  AuditLog. /email-templates/preview, /sms/test and /sms/send-test write nothing.
  CompanySettings also holds the automatic-invoice settings. No route here writes them, but GET /settings/email MAKES the
  row when a Company has none, so its defaults are pinned: the observation's control, the handover recording (MongoDB) and
  the real-PostgreSQL test (DEFAULT_ROW) hold the same values - automatic invoicing off, day 1, hour 2, due day 5.

A HARD DELETE, PORTED AS IT IS. DELETE /email-templates/:id removes the row. The coordinator of this work decided (its
  decision on the recommendation, not an owner ruling) to port it unchanged: both 400 refusals are kept (a default
  template, the active one), the screen warns "cannot be undone", and the row is the Company's own draft.
  Follow-up: a soft delete or an audit row for e-mail templates.

EXPRESS BEHAVIOUR KEPT ON PURPOSE, each pinned by the handover test:
  - PUT /email SAVES the row before it verifies the key: a refused key is a 400 with the row already changed.
  - GET /email makes the CompanySettings row; GET /email-templates makes the three default templates.
  - PUT /sms answers 500, not 400, when the provider refuses the credentials.
  - POST /sms/send-test logs no OutboundMessage; POST /whatsapp/send-test logs SENT or FAILED, not awaited.
  - every URL under /admin/settings/ is skipped by the rate limiter (src/legacy-express-app.ts), so none has a 429.
  - three fields are returned as Express does: dlrWebhookUrlHint (SMS), webhookVerifyToken and qrCode (WhatsApp).

SECRETS. Every credential in the tests, scenarios and fakes is made up and says FAKE. The masking rule
  (scripts/p2/fake-providers/fake-providers.cjs SECRET_FIELDS, maskSecrets) replaces a secret field's value by its NAME in
  the recording and the observations; a handover test fails if a made-up secret reaches the recording. The comparator's
  reports hold row names and column names, no values.

PROVIDERS. scripts/p2/fake-providers/fake-providers.cjs answers Hormuud and Resend in process (no server, no socket) and
  replaces the whole WhatsApp session service: no Chromium, no process kill, no session folder. The harness's network guard
  stays on over it. Nothing was sent.

COVERAGE SPLIT - what proves which write:
  write comparator (pin against head, both engines)  the refusals of all fifteen routes, and the successful writes whose
      rows are the same bytes on two arms: PUT /email without a key, POST /email/test, the templates.
  handover test (Express's recorded answers, rows and sends, replayed on NestJS)  all twenty routes, and alone: a stored
      credential (random IV), a made webhook secret, the WhatsApp row (its webClientId names the Company inside a string,
      which the frozen judge cannot match), undeclared 500s, and the defaults made on a read.
  real PostgreSQL  src/areas/platform/company-settings/infrastructure/prisma-company-settings.postgres.test.ts: those same
      successful writes through the real client, with a row count of every other table before and after.
  bindings.ts settingsABindings() names each excluded comparator tag and where it is held.

PIN DRY RUN (Express against Express, DRY=1 RUNS=1):
  dry-attempt1-opaque-ids-undeclared/  CANNOT ANSWER on the first lane: the fixture loader refuses an undeclared column
      whose name ends in Id. The six of these models (the SMS sender's name, the WhatsApp account ids, the message log's)
      are declared in opaque-ids.json as scripts/m2/messaging-webhooks-opaque-ids.json already had them.
  dry/  one folder per route.
  dry-attempt2-delete-made-and-removed/, dry-attempt3-delete-in-two-scenarios/  templates-delete FAIL, the routes'
      behaviour identical: the judge names a new row's id and stamps through the row that is left, and a deleted row's
      stamps are compared as they are, each arm's own clock. So the lane deletes a draft both arms were loaded with
      (seed-deletable-template.mjs, into the lane's scratch source copy; the precedent is P2-12's as-run.sh).

HANDOVER RECORDING: apps/api/src/gateway/company-settings-a-handover.test.ts, recording
  src/gateway/__recordings__/company-settings-a.json, written at the pin with P2_RECORD_SETTINGS_A=1
  (handover-record-at-pin.vitest.json). A first recording run failed on one test, which looked for a 429 these routes never
  answer; the test now pins the limiter's exemption instead, and the recording was made again at the pin.

PORT (src/areas/platform/company-settings, bound by routes/nest/binders/company-settings.ts). Merged with origin/main
  0e49703e before the gates and the run of record.

RUN OF RECORD (reports/, one folder per route; RUNS=1): pin ecc5593b (Express on MongoDB) against head affe9ad3 (NestJS on
  PostgreSQL). All fifteen lanes PASS, 331 scenarios, 0 failed, no coverage missing. Commits after affe9ad3 on this branch
  add evidence only, unless the pull request says otherwise.

GATES AT THE HEAD (gates/port/): tsc, the lanes, golden-master and backfills projects, route inventory, core-writes gate
  (0 writes left to list on the walked routers, byteIdentical), suite reach: each exit 0.
  handover-replay.vitest.json  Express's recorded answers replayed on NestJS: 8 passed, 1 skipped (the recording step).
  targeted-before-the-router-assertion-fix.vitest.json  the architecture, fall-through, read-sweep and characterisation
      suites passed. One handover assertion failed: it expected each route once on the router, and Nest puts two layers
      there (guard chain, handler). The assertion now counts two, and handover-replay is the run after it.
  pg-settings.vitest.json  the real-PostgreSQL test: 6 passed (run before the merge with main; CI runs it again).

PLANT (plants/credential-stored-as-sent/): the cipher returns the credential as sent. The real-PostgreSQL test goes red
  (2 failed, 4 passed); restored by hash (hashes.txt), 6 passed. FAKE strings in the red output are made up.
