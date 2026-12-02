# M2 lane `m2-messaging-webhooks` (ticket 50): 19 read routes, 2 December 2026

**Verdict: comparator PASS on two runs (exit 0 both, the report verdicts agree), 70 requests each, 0 declared differences, stable.**
**One verbatim-record FAIL is open at TABLE level and is not hidden by that PASS.** See "Stored gateway payloads" below.

Resources: mongod 27381, replica set m2msg, dbpath C:/dev/m2-msg-mongo, PostgreSQL `m2_messaging_pg`, harness 4781/4782.
Runbook: `apps/api/scripts/m2/retake-messaging-webhooks.sh`, copied from `retake-owner-tenant-financials.sh` (ticket 48) with this lane's resources substituted.

## The 19 routes: 13 identical on data, 6 on an empty premise (`route-summary.txt`)
- **Identical on data (13):** admin/sms/messages, admin/sms/analytics, admin/sms/recipients, manager/sms/analytics, manager/sms/recipients, admin/communication/alerts, admin/communication/monitor, manager/communication, admin/messages, admin/messages/:id. Three more read no table and are identical: admin/automation/jobs (the in-process job registry), and global/notifications/messages and /messages/:threadId (static handlers).
- **Empty premise (6): differences predicted, not measured.**
  - admin/sms/batches and manager/sms/batches: the source holds 0 SmsBatch rows.
  - manager/sms/messages: the one SmsMessage has no buildingId, so no manager's scope reaches it. Both sides answer `[]`.
  - webhooks/hormuud/dlr: only the no-token (400) and unknown-token (403) branches. The valid-token branches are deliberately not requested (see Decisions).
  - webhooks/waafipay/callback: 0 CompanyWaafiPaySettings rows, so only 403.
  - webhooks/waafipay/platform: the PlatformIntegrationSettings row holds no webhookSecret, so only 401.

## Money (`money-tables.json`, `money-plant/`)
- **Where the money is.** No lane ROUTE returns money. The loaded tables carry it: `money-verdicts.json` lists 16 MONEY Float columns (`grep -c "|MONEY|" money-verdicts.json`), including Lease.rentAmount and RentSchedule.expectedAmount and paidAmount. Those tables are compared row by row.
- **The `moneytables` step.** `compare-money-tables.mjs` was run over all 19 models (the exact command is in `money-tables-command.txt`). Result: **PASS, exit 0, 1861 numeric values compared exactly, 0 different, 0 unpaired**. Nothing is declared.
- **Proved both ways.**
  - Planted `rent_schedule.paid_amount` 350 → 350.01 on row 6afd593acb73743928a01f5c. The step answered **FAIL, exit 1**, naming RentSchedule.paidAmount, Mongo 350 vs PostgreSQL 350.01 (`money-plant/`).
  - Reverted to the literal 350. The in-PostgreSQL measurement then matched `measure-run2.txt` (`cmp` exit 0).

## Opening proof: the comparator bites (`plant/`)
- **The plant landed.** `UPDATE sms_message SET sender_id='DEMO-PLANT'` returned the row, and the value read back. Exactly one table checksum moved (`sms_message`), shown in `plant/plant-landed.txt`.
- **The comparator caught it.** It answered **FAIL with exit 1**, and the report verdict agreed. It named `/data/0/senderId` on `GET /api/v1/admin/sms/messages`, on both requests that return the message (`plant/comparator-report-planted.json`, `plant/planted-retake.log`).
- **The plant was reverted.** The value was set back to the literal `DEMO`. The in-PostgreSQL measurement then matched `measure-run2.txt` byte for byte (`cmp` exit 0, `plant/plant-reverted.txt`).

## The load
- **Idempotent.** Both loads give byte-identical row counts and sha256 over `to_jsonb(row)`, computed inside PostgreSQL (`measure-run1.txt`, `measure-run2.txt`, `byte-identical-cmp.txt`). Every row carries its legacyId: the second column equals the first in every line.
- **Source.** 19 collections were copied from `sukaan_b23_test`, with counts read back (`source-copy.txt`).
- **Derived column.** `LeaseTenant.companyId` is derived from the row's own Lease. This is the m2-leases rule, unchanged.
- **Carried columns.** `OutboundMessage.relatedId` names a reservation-link row that is outside the model set. It is carried unchanged, declared polymorphic.

## The port fix this lane needed: `isSet` in hidden-traces (`isset/`)
- **What failed.** `GET admin/sms/messages`, `manager/sms/messages`, `admin/messages` and `admin/messages/:id` answered **500 on PostgreSQL** on the first run. The cause was `Unknown argument isSet`. `hidden-traces.ts optionalFieldNotIn` wrote `{ isSet: false }` itself, which is the case `mongo-filters.ts` says it cannot see.
- **The fix.** `optionalFieldNotIn` now takes the Prisma model and gets its null-or-absent arms from `nullOrUnsetArms(field, model)`. On MongoDB it emits the same three arms as before (OR is order-free). On PostgreSQL it emits `{ field: null }`, backed by a committed measurement.
- **The measurement.** `isset/isset-sms-outbound.json` (`measure-isset-fields.mjs`, exit 0, CLEAN). The lane's source copy was planted with one ABSENT, one explicit-NULL and one value document each for `SmsMessage.relatedEntityType` and `OutboundMessage.relatedType` (`isset/plant-source.txt`). It was loaded and read back: ABSENT became NULL, NULL stayed NULL, and the value was kept. The source was then dropped and re-copied. The post-restore checksums equal the pre-plant ones.
- **The pins.** `mongo-filters.test.ts` pins every `optionalFieldNotIn` call to its model. It was proved both ways: pass, and **fail (exit 1)** with a wrong model planted (`isset/vitest-call-site-pin-*.log`).
- **The table rows.** The two new map rows are also in that test's `NULL_COLUMNS` (the lane-46 pattern). Proved both ways: pass, exit 0 (`isset/vitest-null-columns-pass.log`). Then the `SmsMessage.relatedEntityType` row was deleted from `mongo-filters.ts`, and the run **failed, exit 1**, on `nullOrUnset SmsMessage.relatedEntityType is { relatedEntityType: null } alone` (`isset/vitest-null-columns-planted-row-deleted.log`). With the row restored it passed again, exit 0 (`isset/vitest-null-columns-restored.log`).

## Stored gateway payloads: a verbatim-record FAIL (`verbatim-records-full.txt`)
- **Webhook responses are byte-identical.** All 6 webhook responses match on both sides: Hormuud 400 "missing token" and 403 "forbidden", WaafiPay 403 "forbidden" ×2, platform 401 JSON ×2.
- **`SmsMessage.providerResponse` differs in bytes on PostgreSQL.** The column is `jsonb`, which reorders object keys:
  - MongoDB: `{"ResponseCode":…,"ResponseMessage":…,"Data":{…}}`
  - PostgreSQL: `{"Data": {…}, "ResponseCode": …, "ResponseMessage": …}`
- **The values are equal.** No lane route returns this column, so the comparator could not see it; this was measured at table level.
- **It is not declared.** Under ticket 50 a byte difference in a stored gateway payload is a FAIL to investigate. The likely fix is `@db.Json` (or text) for verbatim provider payloads in `schema.postgres.prisma`. That is a schema decision across lanes (WaafiPayTransaction.rawResponse is the same shape), so it is **parked to ticket 62**, where the verbatim-record rule already decides the fix. It was not fixed here.

## Security
- **Redaction kept.** The reservation-token redaction `reservation-link/[one-time link, not kept in this log]` comes back exactly as stored: 16 occurrences across the 70 dumped bodies, and no other reservation-link form (`bodies-dump/redaction-scan.txt`, computed from the committed `bodies-dump/dump/`).
- **No token leaked.** No raw token appears anywhere.
- **No secret committed.** The stored DLR secret appears in no committed file. It was checked by value.

## Decisions
- **Webhooks: only non-writing branches.** The webhook GETs write on success. A Hormuud DLR updates `SmsMessage.dlrPayload`; a WaafiPay callback updates the transaction.
- **Valid-token Hormuud branches not requested.** These are "missing MessageID", "unknown message" and success. The only valid token is the stored `dlrWebhookSecret`, and every request URL is written into the committed report. **A reviewer should challenge this.**
- **No valid WaafiPay token exists.** The source holds 0 CompanyWaafiPaySettings rows, and the PlatformIntegrationSettings row has no webhookSecret.
- **PlatformIntegrationSettings is loaded.** That way `getOrCreatePlatformIntegrationSettings` finds its row and does not create one on a GET. `drift` proves that 0 of 19 collections moved and PostgreSQL `cmp` exit 0 (`reads-wrote-nothing.txt`).
- **global/notifications handlers.** That router calls the real JWT `authenticate`. The harness therefore takes the application's own two handlers out of that router's route table, and `src/` is not edited for it.
- **Rules.** 13 resolve-id rules were derived from the first undeclared run (`comparator-report-undeclared.json`, 56 differences, all id spellings). `derived-rules.txt` holds them. None was written by hand.

## Future work (endorsed by the PR #34 review, not in this PR)
- The webhook positive branches: plant a throwaway `dlrWebhookSecret` in the lane copy, so the valid-token branches can be requested without committing a real secret.
