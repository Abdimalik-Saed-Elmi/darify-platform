import { describe, expect, it } from "vitest";
import { judgeRuledWrites, scenarioContentSha, type PreservedRun, type ReportedScenario, type RuledRun, type RuledWrite } from "./ruled-writes-judge";

/**
 * #146: the ruled-writes judge, each refusal proven BOTH ways - the clean case passes, and each plant (one field of
 * one input changed) fails with that refusal named and nothing else.
 */
const ROUTE = "DELETE /api/v1/admin/unit-types/:unitTypeId";
const diffScenario = (name: string): ReportedScenario => ({
  name,
  verdict: "FAIL",
  requests: [{ status: { mongo: 200, postgres: 409 }, response: "different" }],
  differences: [{ where: "request[0].status", rule: "response", mongo: 200, postgres: 409 }],
  delta: { declared: { UnitType: { inserted: [], deleted: [], modified: [] } }, undeclaredChanged: [] },
});
const same = (name: string): ReportedScenario => ({ name, verdict: "PASS", requests: [{ status: { mongo: 200, postgres: 200 }, response: "identical" }], differences: [], delta: {} });
const run = (): RuledRun => ({ route: ROUTE, scenarios: [diffScenario("delete-a-type-in-use")], checksum: { mongo: "m".repeat(64), postgres: "p".repeat(64) } });
const entry = (): RuledWrite => ({
  ruling: "7 Dec, #146 item 1, backlog 14: a type live Units use is not deleted",
  route: ROUTE,
  scenario: "delete-a-type-in-use",
  pin: { statuses: [200] },
  head: { statuses: [409] },
  headSha: scenarioContentSha(diffScenario("delete-a-type-in-use")),
  pinChecksum: "m".repeat(64),
  headChecksum: "p".repeat(64),
});
const preserved = (): PreservedRun[] => [{ route: ROUTE, scenarios: [same("refuse-no-token"), same("delete-a-new-type")] }];

const refusals = (j: ReturnType<typeof judgeRuledWrites>) =>
  Object.entries({ unexplained: j.unexplained, stale: j.stale, changed: j.changed, noRuling: j.noRuling, identicalInRuledFile: j.identicalInRuledFile, duplicateEntries: j.duplicateEntries })
    .filter(([, v]) => v.length)
    .map(([k]) => k);

describe("#146 the ruled-writes judge: identical, owner-ruled, unexplained - and four refusals", () => {
  it("clean: every preserved scenario identical, every ruled one exactly as recorded -> PASS, the three lines counted", () => {
    const j = judgeRuledWrites([entry()], [run()], preserved());
    expect(j).toMatchObject({ verdict: "PASS", identical: 2, ownerRuled: 1, unexplained: [] });
    expect(refusals(j)).toEqual([]);
  });

  it("refusal 1, UNEXPLAINED: a ruled-file scenario that differs with no entry fails; so does a preserved one that differs, entry or not", () => {
    const r = run();
    r.scenarios.push(diffScenario("delete-something-else"));
    const a = judgeRuledWrites([entry()], [r], preserved());
    expect(a.verdict).toBe("FAIL");
    expect(refusals(a)).toEqual(["unexplained"]);
    expect(a.unexplained).toEqual([{ route: ROUTE, scenario: "delete-something-else", where: "ruled" }]);
    const p = preserved();
    p[0].scenarios[1] = diffScenario("delete-a-new-type");
    const b = judgeRuledWrites([entry(), { ...entry(), scenario: "delete-a-new-type" }], [run()], p);
    expect(b.verdict).toBe("FAIL");
    expect(b.unexplained).toEqual([{ route: ROUTE, scenario: "delete-a-new-type", where: "preserved" }]);
  });

  it("refusal 2, STALE: an entry whose scenario no longer differs fails (a revert must remove it); so does one never run", () => {
    const r = run();
    r.scenarios[0] = same("delete-a-type-in-use");
    const a = judgeRuledWrites([entry()], [r], preserved());
    expect(a.verdict).toBe("FAIL");
    expect(refusals(a)).toEqual(["stale"]);
    const b = judgeRuledWrites([entry(), { ...entry(), scenario: "never-ran" }], [run()], preserved());
    expect(b.verdict).toBe("FAIL");
    expect(b.stale).toEqual([{ route: ROUTE, scenario: "never-ran", why: "no ruled run reported this scenario" }]);
  });

  it("refusal 3, CHANGED: it differs, but not in exactly the recorded way - a status, the head's content, either arm's checksum", () => {
    const plants: Array<[string, (r: RuledRun) => void]> = [
      ["head.statuses", (r) => (r.scenarios[0].requests[0].status.postgres = 400)],
      ["pin.statuses", (r) => (r.scenarios[0].requests[0].status.mongo = 201)],
      ["headSha", (r) => ((r.scenarios[0].differences[0] as { postgres: unknown }).postgres = { liveUnits: 2 })],
      ["headSha", (r) => ((r.scenarios[0].delta as { declared: { UnitType: { modified: string[] } } }).declared.UnitType.modified = ["UnitType:t-1"])],
      ["pinChecksum", (r) => (r.checksum.mongo = "x".repeat(64))],
      ["headChecksum", (r) => (r.checksum.postgres = "y".repeat(64))],
    ];
    for (const [field, plant] of plants) {
      const r = run();
      plant(r);
      const j = judgeRuledWrites([entry()], [r], preserved());
      expect(j.verdict, field).toBe("FAIL");
      expect(refusals(j), field).toEqual(["changed"]);
      expect(j.changed.map((c) => c.field), field).toContain(field);
      expect(j.ownerRuled, field).toBe(0);
    }
  });

  it("refusal 4, NO RULING: an entry without a dated ruling and an issue item fails", () => {
    for (const ruling of ["", "because", "#146 item 1", undefined as unknown as string]) {
      const j = judgeRuledWrites([{ ...entry(), ruling }], [run()], preserved());
      expect(j.verdict, String(ruling)).toBe("FAIL");
      expect(refusals(j), String(ruling)).toEqual(["noRuling"]);
    }
  });

  it("a ruled file's scenario that does not differ belongs in the preserved file; an entry listed twice fails", () => {
    const r = run();
    r.scenarios.push(same("identical-but-filed-as-ruled"));
    expect(refusals(judgeRuledWrites([entry()], [r], preserved()))).toEqual(["identicalInRuledFile"]);
    expect(refusals(judgeRuledWrites([entry(), entry()], [run()], preserved()))).toEqual(["duplicateEntries"]);
  });

  it("a ruled scenario is never counted as identical", () => {
    const j = judgeRuledWrites([entry()], [run()], []);
    expect([j.identical, j.ownerRuled]).toEqual([0, 1]);
  });
});
