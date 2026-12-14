/*
 * P3-2 (issue #146; docs plans/phase-3/01-first-money-write.md section 3) - THE JUDGE OF OWNER-RULED WRITE
 * DIFFERENCES. PURE: no filesystem, no process, no clock. Everything the verdict depends on is decided here, and
 * ruled-writes-judge.test.ts proves each refusal both ways.
 *
 * Phase 3 changes behaviour on purpose, on PostgreSQL only. For those scenarios the pinned Express arm and the NestJS
 * arm MUST answer differently, and the gate has to tell that apart from a defect. The pin's write comparator (run.ts,
 * judge.ts - frozen) still judges every scenario as "identical or FAIL"; a ruled scenario therefore comes out FAIL,
 * and this judge decides whether that FAIL is exactly the one the owner ruled. A ruled scenario is never counted as
 * identical. The answer has three lines - identical, owner-ruled, unexplained - and unexplained must be 0.
 *
 * The refusals are the golden master's (scripts/golden-master/expected-differences-judge.ts), plus the ruling:
 *   1. UNEXPLAINED   a scenario that differs and has no entry fails - in a ruled file or a preserved one;
 *   2. STALE         an entry whose scenario no longer differs (or was not run) fails, so a revert must remove its
 *                    entries;
 *   3. CHANGED       an entry whose content is not the recorded content fails. "It differs, as expected" is not
 *                    enough: it must differ in exactly the ruled way - each request's two statuses, the head arm's
 *                    whole judged answer and row delta (headSha), and each arm's money-table checksum after the
 *                    route's ruled file (pinChecksum, headChecksum; the arms differ there, so each is compared with
 *                    its own pinned value, never with the other arm's);
 *   4. NO RULING     an entry whose ruling does not name a dated RUN.md entry and an issue item fails.
 *
 * WHAT headSha COVERS. run.ts reports, per scenario, every request's two statuses and its class, every difference
 * between the arms WITH BOTH ARMS' NORMALISED VALUES (ids by natural key, database clocks as tokens), and the
 * declared row delta. Where the arms agree the head answered what the pin answered; where they differ the report
 * carries the head's value. So the sha256 of that judgement (key-sorted JSON) pins the head arm's whole normalised
 * answer and row delta - computed by scenarioContentSha below, and nothing else.
 */
import crypto from "crypto";

/** One owner-ruled write scenario, as scripts/owner-ruled-differences.json `writes` records it. */
export type RuledWrite = {
  /** The dated RUN.md section 4 entry and the issue item, e.g. "7 Dec, #146 item 1, backlog 14: ...". */
  ruling: string;
  /** The registration, as bindings.ts keys it, e.g. "DELETE /api/v1/admin/unit-types/:unitTypeId". */
  route: string;
  /** The scenario's name in the route's ruled scenario file. */
  scenario: string;
  /** Each request's status on the pinned Express arm (MongoDB) and on the head (PostgreSQL). */
  pin: { statuses: number[] };
  head: { statuses: number[] };
  /** scenarioContentSha of the scenario's judgement in the ruled run's report. */
  headSha: string;
  /** Each arm's money-table checksum after the route's ruled file ran (as-run.sh money_checksum). */
  pinChecksum: string;
  headChecksum: string;
};

/** What run.ts reports for one scenario (judge.ts ScenarioJudgement), as far as this judge reads it. */
export type ReportedScenario = {
  name: string;
  verdict: "PASS" | "FAIL";
  requests: Array<{ status: { mongo: number; postgres: number }; response: string }>;
  differences: unknown[];
  delta: unknown;
};

/** One ruled file's run: the route, its report's scenarios, and each arm's money checksum after it. */
export type RuledRun = { route: string; scenarios: ReportedScenario[]; checksum: { mongo: string; postgres: string } };
/** One preserved file's run: every scenario must be identical (PASS). */
export type PreservedRun = { route: string; scenarios: ReportedScenario[] };

export const RULING_FORMAT = /^\d{1,2} [A-Z][a-z]{2}, #\d+ item \d+(, backlog \d+)?: \S/;

function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortDeep((v as Record<string, unknown>)[k])]));
  }
  return v;
}
/** The content an entry pins: every request's two statuses and class, every difference, the declared delta. */
export function scenarioContentSha(s: ReportedScenario): string {
  const content = { requests: s.requests.map((r) => ({ status: r.status, response: r.response })), differences: s.differences, delta: s.delta };
  return crypto.createHash("sha256").update(JSON.stringify(sortDeep(content))).digest("hex");
}

export type RuledJudgement = {
  verdict: "PASS" | "FAIL";
  identical: number;
  ownerRuled: number;
  unexplained: Array<{ route: string; scenario: string; where: "preserved" | "ruled" }>;
  stale: Array<{ route: string; scenario: string; why: string }>;
  changed: Array<{ route: string; scenario: string; field: string; recorded: unknown; found: unknown }>;
  noRuling: Array<{ route: string; scenario: string; ruling: unknown }>;
  /** A scenario in a RULED file that does not differ and has no entry: it belongs in the preserved file. */
  identicalInRuledFile: Array<{ route: string; scenario: string }>;
  duplicateEntries: Array<{ route: string; scenario: string }>;
};

const key = (route: string, scenario: string) => `${route}\u0000${scenario}`;

/** Pure: everything the gate decides, decided here. */
export function judgeRuledWrites(writes: RuledWrite[], ruled: RuledRun[], preserved: PreservedRun[]): RuledJudgement {
  const j: RuledJudgement = { verdict: "FAIL", identical: 0, ownerRuled: 0, unexplained: [], stale: [], changed: [], noRuling: [], identicalInRuledFile: [], duplicateEntries: [] };

  // Preserved files: every scenario identical, or it is unexplained (an entry never excuses a preserved scenario).
  for (const run of preserved) {
    for (const s of run.scenarios) {
      if (s.verdict === "PASS") j.identical += 1;
      else j.unexplained.push({ route: run.route, scenario: s.name, where: "preserved" });
    }
  }

  const entries = new Map<string, RuledWrite>();
  for (const w of writes) {
    const k = key(w.route, w.scenario);
    if (entries.has(k)) j.duplicateEntries.push({ route: w.route, scenario: w.scenario });
    entries.set(k, w);
    // Refusal 4: no ruling.
    if (typeof w.ruling !== "string" || !RULING_FORMAT.test(w.ruling)) j.noRuling.push({ route: w.route, scenario: w.scenario, ruling: w.ruling ?? null });
  }

  const seen = new Set<string>();
  for (const run of ruled) {
    for (const s of run.scenarios) {
      const k = key(run.route, s.name);
      seen.add(k);
      const w = entries.get(k);
      if (!w) {
        // Refusal 1: differs with no entry. A ruled file's identical scenario belongs in the preserved file.
        if (s.verdict === "FAIL") j.unexplained.push({ route: run.route, scenario: s.name, where: "ruled" });
        else j.identicalInRuledFile.push({ route: run.route, scenario: s.name });
        continue;
      }
      // Refusal 2: the entry no longer differs.
      if (s.verdict !== "FAIL") {
        j.stale.push({ route: run.route, scenario: s.name, why: "no longer differs: the arms answered identically" });
        continue;
      }
      // Refusal 3: it differs, but not in exactly the recorded way.
      const found = {
        "pin.statuses": s.requests.map((r) => r.status.mongo),
        "head.statuses": s.requests.map((r) => r.status.postgres),
        headSha: scenarioContentSha(s),
        pinChecksum: run.checksum.mongo,
        headChecksum: run.checksum.postgres,
      };
      const recorded = { "pin.statuses": w.pin?.statuses, "head.statuses": w.head?.statuses, headSha: w.headSha, pinChecksum: w.pinChecksum, headChecksum: w.headChecksum };
      let changed = false;
      for (const field of Object.keys(found) as Array<keyof typeof found>) {
        if (JSON.stringify(found[field]) !== JSON.stringify(recorded[field])) {
          j.changed.push({ route: run.route, scenario: s.name, field, recorded: recorded[field] ?? null, found: found[field] });
          changed = true;
        }
      }
      if (!changed) j.ownerRuled += 1;
    }
  }
  // Refusal 2, the other half: an entry whose scenario was not run at all.
  for (const w of writes) if (!seen.has(key(w.route, w.scenario))) j.stale.push({ route: w.route, scenario: w.scenario, why: "no ruled run reported this scenario" });

  const pass =
    j.unexplained.length === 0 &&
    j.stale.length === 0 &&
    j.changed.length === 0 &&
    j.noRuling.length === 0 &&
    j.identicalInRuledFile.length === 0 &&
    j.duplicateEntries.length === 0;
  j.verdict = pass ? "PASS" : "FAIL";
  return j;
}
