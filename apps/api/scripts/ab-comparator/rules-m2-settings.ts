/*
 * THE DECLARED NORMALISATION ALLOWLIST for M2 lane `m2-settings`, per route and per JSON pointer,
 * in the shape of rules-core-manager.ts. It STARTS EMPTY, and an entry is added only for a pointer
 * this lane's own comparator run produced, with every `model` read back out of the database through
 * legacy_id. A rule that matches nothing in a whole run fails the run.
 *
 * WHAT IS DELIBERATELY NOT HERE: `legacyId`, which is declared as a difference rather than
 * normalised; timestamps that are DATA, which the migration carries value for value; and money,
 * which is never masked (run.ts refuses a mask on a money pointer).
 *
 * THE 8 VOLATILE MASKS (mask-volatile, on main since 514c0aed). Each masks a value that is a
 * property of the SERVING PROCESS or its clock, not of either database, and each was MEASURED
 * volatile rather than assumed: scripts/m2/measure-volatile-settings.mjs reads GET /health and
 * GET /export three times from EACH side before the comparator runs, and the pointers whose value
 * differs between reads of the SAME side are exactly these 8 and no others
 * (docs/docs/findings/M2-settings-1201/volatility-measure.txt; the step fails if the measured set
 * and this list differ). A mask that replaces nothing in a run fails that run as stale.
 */
import type { NormalisationRule } from "./normalisation";

/*
 * Every rule below was taken from the recording run (1 December 2026), and every `model` was read
 * back out of the database: the PostgreSQL value of each id difference was looked up through
 * legacy_id across the lane's 8 migrated tables, and the model named is the model whose row it IS.
 */
const R_LIST = "/api/v1/global/settings/email-templates";
const R_ONE = "/api/v1/global/settings/email-templates/:id";
const R_HEALTH = "/api/v1/global/settings/health";
const R_EXPORT = "/api/v1/global/settings/export";
const MEASURED = "Measured volatile: it differs between three consecutive reads of the SAME side, on both sides (volatility-measure.txt).";

export const SETTINGS_RULES: NormalisationRule[] = [
  { kind: "resolve-id", route: R_LIST, pointer: "/data/templates/[]/id", model: "PlatformEmailTemplate", reason: "6 id(s) on this route in the recording run (2 on the unfiltered list, 1 on each type filter, across 4 plans); the PostgreSQL value resolves to a PlatformEmailTemplate row through legacy_id and equals the MongoDB id." },
  {
    kind: "sort-array",
    route: R_LIST,
    pointer: "/data/templates",
    by: "id",
    reportOrder: true,
    reason:
      "The list is ordered EXPLICITLY - listPlatformEmailTemplates orders by [{ type: asc }, { isActive: desc }, { createdAt: asc }] (services/integration/platform-email-template.service.ts:229) - so the order is part of the answer ADR-018 freezes and is NOT sorted away silently: reportOrder emits it at /data/templates/(order), where it is declared. The recording run found the two sides in opposite orders (MongoDB CREDENTIALS then WELCOME, PostgreSQL WELCOME then CREDENTIALS) and therefore every field of both elements compared against the wrong template. Sorted by RESOLVED identity, the members are then compared element-for-element, so a wrong member still shows.",
  },
  { kind: "resolve-id", route: R_ONE, pointer: "/data/id", model: "PlatformEmailTemplate", reason: "2 id(s) on this route in the recording run, one per template in the fixture; the PostgreSQL value resolves to a PlatformEmailTemplate row through legacy_id and equals the MongoDB id." },
  { kind: "mask-volatile", route: R_HEALTH, pointer: "/data/uptime", reason: `process.uptime() of the serving process (SettingsController.ts getSystemHealth): seconds since that harness started, not data. ${MEASURED}` },
  { kind: "mask-volatile", route: R_HEALTH, pointer: "/data/timestamp", reason: `new Date().toISOString() at the moment of the request (getSystemHealth), the server clock, not data. ${MEASURED}` },
  { kind: "mask-volatile", route: R_HEALTH, pointer: "/data/memory/rss", reason: `process.memoryUsage().rss of the serving process (getSystemHealth), not data. ${MEASURED}` },
  { kind: "mask-volatile", route: R_HEALTH, pointer: "/data/memory/heapTotal", reason: `process.memoryUsage().heapTotal of the serving process (getSystemHealth), not data. ${MEASURED}` },
  { kind: "mask-volatile", route: R_HEALTH, pointer: "/data/memory/heapUsed", reason: `process.memoryUsage().heapUsed of the serving process (getSystemHealth), not data. ${MEASURED}` },
  { kind: "mask-volatile", route: R_HEALTH, pointer: "/data/memory/external", reason: `process.memoryUsage().external of the serving process (getSystemHealth), not data. ${MEASURED}` },
  { kind: "mask-volatile", route: R_HEALTH, pointer: "/data/memory/arrayBuffers", reason: `process.memoryUsage().arrayBuffers of the serving process (getSystemHealth), not data. ${MEASURED}` },
  { kind: "mask-volatile", route: R_EXPORT, pointer: "/exportDate", reason: `new Date().toISOString() at the moment of the export (SettingsController.ts exportSystemConfig), the server clock, not data. ${MEASURED}` },
];
