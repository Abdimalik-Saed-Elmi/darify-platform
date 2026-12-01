/*
 * THE DECLARED NORMALISATION ALLOWLIST for M2 lane `m2-settings`, per route and per JSON pointer,
 * in the shape of rules-core-manager.ts. It STARTS EMPTY, and an entry is added only for a pointer
 * this lane's own comparator run produced, with every `model` read back out of the database through
 * legacy_id. A rule that matches nothing in a whole run fails the run.
 *
 * WHAT IS DELIBERATELY NOT HERE: `legacyId`, which is declared as a difference rather than
 * normalised; timestamps, which the migration carries value for value; and the process-volatile
 * fields of GET /health and GET /export (uptime, memory, timestamp, exportDate). main's comparator
 * has no rule kind that masks a volatile value (`resolve-id`, `sort-array` and `ordered-array` are
 * the three), and this lane may not add one to the shared comparator, so those fields are left to
 * the comparator's own judgement and the README says what that judgement is.
 */
import type { NormalisationRule } from "./normalisation";

/*
 * Every rule below was taken from the recording run (1 December 2026), and every `model` was read
 * back out of the database: the PostgreSQL value of each id difference was looked up through
 * legacy_id across the lane's 8 migrated tables, and the model named is the model whose row it IS.
 */
const R_LIST = "/api/v1/global/settings/email-templates";
const R_ONE = "/api/v1/global/settings/email-templates/:id";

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
];
