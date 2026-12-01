# M2 lane `m2-settings` — 1 December 2026

The 15 GET routes of `global/settings` (9) and `utility/settings` (6), compared on MongoDB and on PostgreSQL by main's comparator (`apps/api/scripts/ab-comparator/run.ts`), with nothing in the shared comparator changed except this lane's registration.

## Verdict: FAIL (honest), and exactly why

| channel | run 1 | run 2 | artifact |
|---|---|---|---|
| report `verdict` field | `FAIL` | `FAIL` | `comparator-report-run1.json`, `comparator-report-run2.json` |
| comparator exit code | 1 | 1 | `retake.log` ("comparator run N exit code: 1") |
| the runbook's exit code | 1 | | `retake.log` (`RETAKE EXIT 1`) |

The two channels agree in both runs. **The whole FAIL is 8 classes, all of them process-volatile values on 2 routes.** Every other class held in both runs:

- `judgement.unexpected` 0, `judgement.stale` 0, `judgement.changed` 0, `judgement.classesStale` 0, `staleNormalisationRules` 0, in both runs (`comparator-report-run1.json`, `comparator-report-run2.json`).
- `judgement.classesChanged` holds 8 in each run. All 8 are classes declared `VOLATILE` in `apps/api/scripts/m2/difference-reasons-settings.json`, and 0 are not (`same-judgement.txt`).
- The 13 non-volatile differences have the same `contentSha` in both runs (`same-judgement.txt`).

The 8 moved classes are `/data/uptime`, `/data/timestamp` and the five `/data/memory/*` fields of `GET /api/v1/global/settings/health`, plus `/exportDate` of `GET /api/v1/global/settings/export`. Each comes from `process.uptime()`, `process.memoryUsage()` or `new Date()` in `controller/global/settings/SettingsController.ts`. They describe the serving process and its clock, not either database. They differ between two reads of the same side, so no recorded `contentSha` can hold for them.

main's comparator has three rule kinds (`resolve-id`, `sort-array`, `ordered-array`), and none masks a volatile value. A `mask-volatile` rule exists on the unmerged `m2-accounting` / `m2-pos` branches. This lane may not change the shared comparator, so the comparator's answer for these two routes is FAIL, and that is the answer committed here. **A reviewer decides whether main takes `mask-volatile`.** With it, the same evidence would read as 6 identical routes plus 9 declared ones.

Found by a run from nothing, not predicted: a volatile class does not even fail reliably. In an earlier full run (its artifacts were replaced by this run's, so it is reported here and not committed), both sides' `/health` `timestamp` landed in the same millisecond, so that class was stale in one run and moved in the other. That is why `same-judgement-settings.mjs` compares run 1 with run 2 outside the declared-volatile classes and prints those per run. The committed run moved all 8 in both runs (`same-judgement.txt`).

## The four numbers (from `route-tally.txt`, computed by `apps/api/scripts/m2/tally-routes-settings.mjs` from each report's `routeTable.readRoutes`, `perRequest`, `coverage` and `judgement.unexpected`; equal in run 1 and run 2)

| | routes | artifact |
|---|---|---|
| read routes enumerated from the running harness | 15 | `route-tally.txt`; `harness-identities.txt` (45 registrations, 17 GET, 2 of them `/__harness`) |
| **compared** (reached by at least one request plan) | **15** | `route-tally.txt`; `coverage.unplanned` = `[]` and `coverage.foreign` = `[]` in both reports, 19 comparisons each |
| **identical** (0 differences after the declared normalisation) | **6** | `route-tally.txt` |
| **declared to a reviewer** (at least 1 difference, every one declared; `judgement.unexpected` = 0) | **9** | `route-tally.txt` |
| **unreached** | **0** | `route-tally.txt` |

Identical: `system`, `integrations/email`, `integrations/sms`, `integrations/waafipay`, `integrations/whatsapp`, `email-templates/:id`.
Declared: `health`, `export` (volatile; the cause of the FAIL), `email-templates` (enum order), and the 6 `utility/settings*` routes (500 on PostgreSQL).

## The four causes (21 classes, 21 differences: `expected-differences-settings.json`, reasons in `apps/api/scripts/m2/difference-reasons-settings.json`)

1. **VOLATILE `/health`.** 7 classes. The three database counts on the same route (`/data/stats/companies`, `/users`, `/ownerships`) compare identical.
2. **VOLATILE `/export`.** 1 class, `/exportDate`.
3. **ENUM ORDER on `GET /email-templates`.** 1 class, `/data/templates/(order)`. The list is ordered by `type asc` first. MongoDB sorts the stored enum string (CREDENTIALS before WELCOME). PostgreSQL sorts a native enum by declaration order, `{WELCOME,CREDENTIALS}`, read back from `m2_settings_pg` with `enum_range`. The unfiltered list comes back reversed, which is a frozen-response change under ADR-018. The members, compared after `sort-array` by resolved identity, are identical field for field.
4. **Unknown field `utilityCompanyIds`: all 6 `utility/settings*` GETs answer 500 on PostgreSQL**, against 403 on MongoDB. 12 classes: `/(http status)` and `/error` per route. `resolveUtilityContext` (`controller/utility/utility.helpers.ts:114`) selects `User.utilityCompanyIds`, which ADR-055 / ticket 18 replaced with the `user_utility_company` join table. The PostgreSQL client rejects the query before it reads a row (`utility-500-cause.txt`: 12 requests, 12 `Unknown field` lines). **This is a product defect on the PostgreSQL path, and it does not depend on the fixture**: a real UTILITY_ADMIN would get the same 500. It is not fixed here; product source is out of scope.

**No money difference.** 0 money-tagged differences in either run; `money.comparedExactly` true and `money.epsilonUsed` false in both reports. No route of this lane returns a money field. `GET /system`'s commission rates are constants in the handler.

## What was decided, and why

- **Principal, global routes:** the fixture's own GLOBAL_ADMIN user, read from the MongoDB side's User rows and mounted behind the application's own `authorize(GLOBAL_ADMIN)`.
- **Principal, utility routes: a declared reduction.** The source holds no UTILITY_ADMIN user: TENANT 3, PROPERTY_OWNER 7, MANAGER 2, ADMIN 1, GLOBAL_ADMIN 1, read from `sukaan_b23_test`. As the m2-core-manager lane does, the principal is the fixture's ADMIN user carrying the UTILITY_ADMIN role. The application's own `checkRole` admits the request, and the handler's own lookup answers. What these 6 routes can compare is the refusal. On PostgreSQL they 500 before reaching it (cause 4), so **no utility settings body was compared, and under this fixture none could have been.**
- **Harness mounts** (`apps/api/scripts/postgres-boot/lane-mounts.ts`). `integrationSettingsRoutes`, `email-templates.Routes`, `settings-integration.Routes` and `pdf.Routes` are the application's own routers, imported whole. `settingsRoutes.ts` calls the real JWT `authenticate` on its own router, so its 3 GET handlers are registered by import at its own paths behind its own `authorize(GLOBAL_ADMIN)`. `GET /utility/settings` is the application's own `getUtilitySettings`.
- **Model set** (`apps/api/scripts/m2/model-set-settings.json`, 8 tables). The set is the models these routes reach: PlatformIntegrationSettings, PlatformEmailTemplate, and Company, User and Ownership (counted by `/health`), closed under required foreign keys (Unit, UnitType, Building). The utility-scoped settings tables are left out because every utility handler refuses before reading them. Five PlatformIntegrationSettings `*Id` columns are external provider identifiers; they are declared "carried untouched", which the migration found by refusing to run.
- **Normalisation** (`apps/api/scripts/ab-comparator/rules-m2-settings.ts`, 3 rules, each produced by this lane's run): resolve-id `/data/templates/[]/id` and `/data/id` (PlatformEmailTemplate), and `sort-array` with `reportOrder` on `/data/templates`, so the order is reported and declared, not hidden.
- **The runbook's one change from retake-inventory.sh** (`apps/api/scripts/m2/retake-settings.sh`). A comparator FAIL is recorded and the remaining steps still run (run 2, stability, tally, drift, stop), and the script still exits 1. retake-inventory.sh exits on the first FAIL, which would have left this FAIL's stability and side effects unmeasured. CANNOT ANSWER still exits 2 at once.
- **The drift probe's one correction** (`reads-wrote-nothing-settings.mjs`). The inventory copy digested `collection(<model name>)`, which reads an empty collection for a model mapped elsewhere (`platform_email_templates`) and would print "same". The copy here takes the collection name from the generated client.

## Secrets

The fixture's PlatformIntegrationSettings row holds no secret field (no API key, password, webhook secret or access token). The one route body that can carry a secret (`webhookSecret` on `/integrations/waafipay`) compared identical, so no body of it is in any artifact. A report holds bodies only where they differ. A scan of every committed artifact for `secret|password|apikey|token` matched nothing. CompanySmsSettings (which holds an encrypted password and a webhook secret) is outside the model set and was never loaded. **Nothing was redacted, because nothing needed to be.**

## The rest of the evidence

| claim | artifact |
|---|---|
| source copied from `sukaan_b23_test`: 8 collections, counts read back (Company 1, User 14, UnitType 4, Building 4, Unit 48, Ownership 48, PlatformIntegrationSettings 1, platform_email_templates 2) | `source-copy.txt` |
| PostgreSQL `m2_settings_pg` dropped and created from empty, baseline and raw DDL applied | `retake.log`, `raw-ddl.json` |
| money gate: 10 Float fields across the 8 models each carry a verdict | `money-verdicts.json` |
| load twice, byte-identical: row counts and in-PostgreSQL sha256 over `to_jsonb(row)` per table; `cmp` exit 0, 0 bytes of diff | `measure-run1.txt`, `measure-run2.txt`, `byte-identical-cmp.txt` |
| `legacy_id` covers every source row in all 8 tables | `legacy-id-coverage.txt` |
| foreign keys nulled because their target is outside the set: Building.addressId 1, Building.propertyId 1, Company.currentMembershipId 1, Company.currentPlanId 1, Ownership.personId 48, Unit.propertyId 6; no route of this lane returns any of them | `migrate-run2.json` (`nulledForeignKeys`) |
| each harness side's identity read from its live connection before any request (MongoDB 8.2.5 `m2_settings_mongo` on 27321; PostgreSQL 16.16 `m2_settings_pg`) | `harness-identities.txt` |
| the starting point read back from both databases and equal | `comparator-report-run1.json` (`startingPoint`) |
| run 2 reached run 1's judgement outside the volatile classes | `same-judgement.txt` |
| that check proved both ways: exit 0 on the real pair, exit 1 on each of 5 plants | `same-judgement-proved-both-ways.txt` |
| the comparator's reads wrote nothing: PostgreSQL `cmp` exit 0; MongoDB 0 of 8 collections moved (each digested by its real collection name) | `reads-wrote-nothing.txt`, `measure-after-comparator.txt` |
| everything above from ONE invocation of `retake-settings.sh` from nothing; then the pure `tally` step was rerun alone after a display fix (it reads only the two report files) | `retake.log`, `retake-tally.log` |

`expected-differences-settings.json` was recorded against an earlier load of the same source and committed unchanged. Every non-volatile class held against this load from nothing, so the derived ids and contents reproduce across a full rebuild.

## What a reviewer should look at

1. Whether main takes `mask-volatile` (from m2-accounting / m2-pos) for the 8 volatile classes. Without it, `/health` and `/export` can never PASS on any lane.
2. **Cause 4**: every `utility/settings*` GET answers 500 on PostgreSQL because `User.utilityCompanyIds` no longer exists. This is a product fix, outside this lane.
3. **Cause 3**: the email-template list order reverses on PostgreSQL because of native enum ordering. This is a product decision (order by a text cast, or accept the change under ADR-018).
4. The utility principal is a declared reduction: the fixture has no UTILITY_ADMIN, so utility bodies were never compared.
