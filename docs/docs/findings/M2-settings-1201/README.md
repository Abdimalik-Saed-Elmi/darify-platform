# M2 lane `m2-settings` — 1 December 2026

The 15 GET routes of `global/settings` (9) and `utility/settings` (6), compared on MongoDB and on PostgreSQL by main's comparator (`apps/api/scripts/ab-comparator/run.ts`, at main 514c0aed, which carries `mask-volatile`). The shared comparator is unchanged except for this lane's registration.

## Verdict: PASS

| channel | run 1 | run 2 | artifact |
|---|---|---|---|
| report `verdict` field | `PASS` | `PASS` | `comparator-report-run1.json`, `comparator-report-run2.json` |
| comparator exit code | 0 | 0 | `retake.log` ("comparator run N exit code: 0") |
| the runbook's exit code | 0 | | `retake.log` (`RETAKE EXIT 0`, one invocation from nothing) |

The two channels agree in both runs. In both reports:

- `judgement.unexpected` 0, `stale` 0, `changed` 0, `classesChanged` 0 and `classesStale` 0.
- `staleNormalisationRules` is `[]`, so every rule, including all 8 masks, matched in each run.
- 13 differences, every one declared (`comparator-report-run*.json`).

Run 2 reached run 1's judgement in full (`same-judgement.txt`). That check ignores nothing, and it was proved both ways: exit 0 on the real pair, exit 1 on each of 5 plants (`same-judgement-proved-both-ways.txt`).

## The four numbers (from `route-tally.txt`, computed by `apps/api/scripts/m2/tally-routes-settings.mjs` from each report's `routeTable.readRoutes`, `perRequest`, `coverage` and `judgement.unexpected`; equal in run 1 and run 2)

| | routes | artifact |
|---|---|---|
| read routes enumerated from the running harness | 15 | `route-tally.txt`; `harness-identities.txt` (45 registrations, 17 GET, 2 of them `/__harness`) |
| **compared** (reached by at least one request plan) | **15** | `route-tally.txt`; `coverage.unplanned` = `[]` and `coverage.foreign` = `[]` in both reports, 19 comparisons each |
| **identical** (0 differences after the declared normalisation) | **8** | `route-tally.txt` |
| **declared to a reviewer** (at least 1 difference, every one declared; `judgement.unexpected` = 0) | **7** | `route-tally.txt` |
| **unreached** | **0** | `route-tally.txt` |

Identical: `system`, `health`, `export`, `integrations/email`, `integrations/sms`, `integrations/waafipay`, `integrations/whatsapp`, `email-templates/:id`. `health` and `export` are identical with their 8 volatile values masked on both sides; see below.
Declared: `email-templates` (enum order) and the 6 `utility/settings*` routes (500 on PostgreSQL).

## The 8 volatile masks, measured

`GET /health` returns `process.uptime()`, `process.memoryUsage()` (rss, heapTotal, heapUsed, external, arrayBuffers) and `new Date()`. `GET /export` returns `new Date()` as `exportDate` (`controller/global/settings/SettingsController.ts`). These are properties of the serving process and its clock, not of either database. They are masked on both sides by 8 `mask-volatile` rules in `apps/api/scripts/ab-comparator/rules-m2-settings.ts`, one per route and pointer. None is a money pointer; run.ts refuses a mask on one.

Each mask is measured, not assumed. Before the comparator runs, `apps/api/scripts/m2/measure-volatile-settings.mjs` reads each route 3 times from each side. It then requires that the pointers whose value differs between reads of the SAME side are exactly the declared masks, on both sides:

- `volatility-measure.txt`: `/health` has 13 pointers, and 7 varied on each side (the 7 masked). `/export` has 11 pointers, and 1 varied on each side (`/exportDate`). The three database counts (`/data/stats/*`) did not vary and are compared, not masked.
- **The probe's negative proof** (`volatility-measure-first-run-fail.txt`). Its first run took 3 reads 25 ms apart, and it FAILED because `heapTotal` and `arrayBuffers` did not move. They change as the process allocates, not with the clock. So the reads are now spaced by 40 ordinary GETs of `/email-templates` to the same side, which the drift step proves write nothing. Under that traffic all 8 move on both sides, and nothing else does. A mask on a pointer that was not measured to vary fails the run, and so does a varying pointer without a mask.

The 8 classes these values produced in the earlier FAIL run are removed from `expected-differences-settings.json`, so nothing is declared twice.

## The two declared causes (13 classes, 13 differences: `expected-differences-settings.json`, reasons in `apps/api/scripts/m2/difference-reasons-settings.json`)

1. **ENUM ORDER on `GET /email-templates`.** 1 class, `/data/templates/(order)`. The list is ordered by `type asc` first. MongoDB sorts the stored enum string (CREDENTIALS before WELCOME). PostgreSQL sorts a native enum by declaration order, `{WELCOME,CREDENTIALS}`, read back from `m2_settings_pg` with `enum_range`. The unfiltered list comes back reversed, which is a frozen-response change under ADR-018. The members, compared after `sort-array` by resolved identity, are identical field for field.
2. **Unknown field `utilityCompanyIds`: all 6 `utility/settings*` GETs answer 500 on PostgreSQL**, against 403 on MongoDB. 12 classes: `/(http status)` and `/error` per route. `resolveUtilityContext` (`controller/utility/utility.helpers.ts:114`) selects `User.utilityCompanyIds`, which ADR-055 / ticket 18 replaced with the `user_utility_company` join table. The PostgreSQL client rejects the query before it reads a row (`utility-500-cause.txt`: 12 requests, 12 `Unknown field` lines). **This is a product defect on the PostgreSQL path, and it does not depend on the fixture**: a real UTILITY_ADMIN would get the same 500. It is not fixed here; product source is out of scope.

**No money difference.** 0 money-tagged differences in either run; `money.comparedExactly` true and `money.epsilonUsed` false in both reports. No route of this lane returns a money field. `GET /system`'s commission rates are constants in the handler.

## What was decided, and why

- **Principal, global routes:** the fixture's own GLOBAL_ADMIN user, read from the MongoDB side's User rows and mounted behind the application's own `authorize(GLOBAL_ADMIN)`.
- **Principal, utility routes: a declared reduction.** The source holds no UTILITY_ADMIN user: TENANT 3, PROPERTY_OWNER 7, MANAGER 2, ADMIN 1, GLOBAL_ADMIN 1, read from `sukaan_b23_test`. As the m2-core-manager lane does, the principal is the fixture's ADMIN user carrying the UTILITY_ADMIN role. The application's own `checkRole` admits the request, and the handler's own lookup answers. What these 6 routes can compare is the refusal. On PostgreSQL they 500 before reaching it (cause 2), so **no utility settings body was compared, and under this fixture none could have been.**
- **Harness mounts** (`apps/api/scripts/postgres-boot/lane-mounts.ts`). `integrationSettingsRoutes`, `email-templates.Routes`, `settings-integration.Routes` and `pdf.Routes` are the application's own routers, imported whole. `settingsRoutes.ts` calls the real JWT `authenticate` on its own router, so its 3 GET handlers are registered by import at its own paths behind its own `authorize(GLOBAL_ADMIN)`. `GET /utility/settings` is the application's own `getUtilitySettings`.
- **Model set** (`apps/api/scripts/m2/model-set-settings.json`, 8 tables). The set is the models these routes reach: PlatformIntegrationSettings, PlatformEmailTemplate, and Company, User and Ownership (counted by `/health`), closed under required foreign keys (Unit, UnitType, Building). The utility-scoped settings tables are left out because every utility handler refuses before reading them. Five PlatformIntegrationSettings `*Id` columns are external provider identifiers; they are declared "carried untouched", which the migration found by refusing to run.
- **Normalisation** (`rules-m2-settings.ts`, 11 rules, each produced by this lane's run):
  - resolve-id on `/data/templates/[]/id` and `/data/id` (PlatformEmailTemplate);
  - `sort-array` with `reportOrder` on `/data/templates`, so the order is reported and declared, not hidden;
  - the 8 measured `mask-volatile` rules.
- **The runbook** (`apps/api/scripts/m2/retake-settings.sh`) is retake-inventory.sh with this lane's constants, plus three changes:
  - a `volatile` step, the mask measurement, which fails the run if it disagrees with the masks;
  - a comparator or drift FAIL is recorded, and the remaining steps still run before exit 1, so a FAIL's stability and side effects are always measured;
  - a `tally` step. CANNOT ANSWER still exits 2 at once.
- **The drift probe's correction** (`reads-wrote-nothing-settings.mjs`). The inventory copy digested `collection(<model name>)`, which reads an empty collection for a model mapped elsewhere (`platform_email_templates`) and would print "same". The copy here takes the collection name from the generated client.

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
| the 8 masks measured volatile, and nothing else varied | `volatility-measure.txt`, `volatility-measure-first-run-fail.txt` |
| run 2 reached run 1's judgement in full; check proved both ways | `same-judgement.txt`, `same-judgement-proved-both-ways.txt` |
| the comparator's reads wrote nothing: PostgreSQL `cmp` exit 0; MongoDB 0 of 8 collections moved (each digested by its real collection name) | `reads-wrote-nothing.txt`, `measure-after-comparator.txt` |
| everything above from ONE invocation of `retake-settings.sh` from nothing | `retake.log` |

`expected-differences-settings.json` was recorded against an earlier load of the same source. Its 13 remaining classes held against this load from nothing, so the derived ids and contents reproduce across a full rebuild.

## What a reviewer should look at

1. **Cause 2**: every `utility/settings*` GET answers 500 on PostgreSQL because `User.utilityCompanyIds` no longer exists. This is a product fix, outside this lane.
2. **Cause 1**: the email-template list order reverses on PostgreSQL because of native enum ordering. This is a product decision (order by a text cast, or accept the change under ADR-018).
3. **The 8 masks and their measurement.** The traffic spacing is the one judgement call: heapTotal and arrayBuffers move only as the process allocates.
4. The utility principal is a declared reduction: the fixture has no UTILITY_ADMIN, so utility bodies were never compared.
