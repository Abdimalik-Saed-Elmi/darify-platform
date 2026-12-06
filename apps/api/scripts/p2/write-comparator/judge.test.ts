/*
 * P2-02 (issue #100): every oracle rule of judge.ts, proved BOTH WAYS on synthetic arms - each rule
 * passes what it must pass and fails what it must fail. The live plants (run-lane.sh `plants`) prove
 * the same against the real arms; these prove the judge in isolation, with no database.
 */
import { describe, expect, it } from "vitest";
import {
  coverageGate,
  fixtureName,
  judgeScenario,
  nameNewRows,
  type ArmDelta,
  type ArmObservation,
  type IdNames,
  type ModelShape,
  type Row,
  type ScenarioSpec,
} from "./judge";

const SHAPES: Record<string, ModelShape> = {
  Facility: {
    name: "Facility",
    fields: { mongo: ["id", "name", "description", "isActive", "isDeleted", "createdAt", "updatedAt", "companyId"], postgres: ["id", "legacyId", "name", "nameFolded", "description", "isActive", "isDeleted", "createdAt", "updatedAt", "companyId"] },
    clockFields: ["createdAt", "updatedAt"],
    translationAdded: ["legacyId", "nameFolded"],
  },
  AuditLog: {
    name: "AuditLog",
    fields: { mongo: ["id", "action", "entityType", "entityId", "newData", "userRole", "companyId", "timestamp", "createdAt", "updatedAt"], postgres: ["id", "legacyId", "action", "entityType", "entityId", "newData", "userRole", "companyId", "timestamp", "createdAt", "updatedAt"] },
    clockFields: ["createdAt", "timestamp", "updatedAt"],
    translationAdded: ["legacyId"],
  },
};
const DECLARED = ["AuditLog", "Facility"];
const KEYS = { Facility: ["companyId", "name"], AuditLog: ["entityType", "entityId", "action"] };
const T0 = Date.parse("2026-12-06T10:00:00.000Z");
const T = "2026-12-06T10:00:00.100Z";
const CO = { mongo: "6afd5935cb73743928a01de2", postgres: "cmongocompanyderived00000" };

function arm(side: "mongo" | "postgres", opts: { facility?: Partial<Row> | null; audit?: Partial<Row> | null; status?: number; body?: unknown; extra?: Record<string, number>; fired?: string[] } = {}) {
  const fid = side === "mongo" ? "6b0000000000000000000001" : "cnewfacility000000000001";
  const aid = side === "mongo" ? "6b0000000000000000000002" : "cnewaudit0000000000000002";
  const facility: Row | null = opts.facility === null ? null : { id: fid, name: "P2 Pool", description: null, isActive: true, isDeleted: false, createdAt: T, updatedAt: T, companyId: CO[side], ...(side === "postgres" ? { legacyId: null, nameFolded: "p2 pool" } : {}), ...(opts.facility ?? {}) };
  const audit: Row | null = opts.audit === null ? null : { id: aid, action: "CREATE", entityType: "FACILITY", entityId: fid, newData: facility ? { id: fid, name: "P2 Pool", companyId: CO[side], createdAt: T, updatedAt: T } : null, userRole: "ADMIN", companyId: CO[side], timestamp: T, createdAt: T, updatedAt: T, ...(side === "postgres" ? { legacyId: null } : {}), ...(opts.audit ?? {}) };
  const delta: ArmDelta = {
    declared: { Facility: { inserted: facility ? [facility] : [], deleted: [], modified: [] }, AuditLog: { inserted: audit ? [audit] : [], deleted: [], modified: [] } },
    changedModels: { ...(facility ? { Facility: { inserted: 1, deleted: 0, modified: 0 } } : {}), ...(audit ? { AuditLog: { inserted: 1, deleted: 0, modified: 0 } } : {}), ...Object.fromEntries(Object.entries(opts.extra ?? {}).map(([m, n]) => [m, { inserted: 0, deleted: 0, modified: n }])) },
  };
  const status = opts.status ?? 201;
  const body = opts.body ?? (status < 300 && facility ? { success: true, data: { ...facility, legacyId: undefined, nameFolded: undefined } } : { success: false, error: "Failed to create facility" });
  const obs: ArmObservation = { responses: [{ status, body: JSON.parse(JSON.stringify(body)), hooksFired: opts.fired ?? [] }], delta, window: { from: T0, to: T0 + 1000 } };
  return obs;
}
function idsFor(obs: { mongo: ArmObservation; postgres: ArmObservation }) {
  const ids = { mongo: new Map([[CO.mongo, fixtureName("Company", CO.mongo)]]) as IdNames, postgres: new Map([[CO.postgres, fixtureName("Company", CO.mongo)]]) as IdNames };
  for (const side of ["mongo", "postgres"] as const) {
    nameNewRows(Object.fromEntries(Object.entries(obs[side].delta.declared).map(([m, d]) => [m, d.inserted])), KEYS, ids[side]);
  }
  return ids;
}
const spec = (s: Partial<ScenarioSpec> = {}): ScenarioSpec => ({ name: "t", covers: ["2xx"], requests: [{ expect: { status: 201 } }], ...s });
const judge = (o: { mongo: ArmObservation; postgres: ArmObservation }, s = spec()) => judgeScenario(s, o, idsFor(o), SHAPES, DECLARED);

describe("the write comparator's judge", () => {
  it("clean: the same write on both arms, different raw ids and clocks' tokens agree -> PASS, with a non-empty delta", () => {
    const j = judge({ mongo: arm("mongo"), postgres: arm("postgres") });
    expect(j.differences).toEqual([]);
    expect(j.verdict).toBe("PASS");
    expect(j.twoXxWithDelta).toBe(true);
    expect(j.delta.declared.Facility.inserted).toEqual(['Facility{companyId="Company:6afd5935cb73743928a01de2",name="P2 Pool"}']);
  });

  it("R1: a 5xx on both arms with identical bodies is never identical", () => {
    const j = judge({ mongo: arm("mongo", { status: 500 }), postgres: arm("postgres", { status: 500 }) }, spec({ requests: [{ expect: { status: 500 } }] }));
    expect(j.verdict).toBe("FAIL");
    expect(j.requests[0].response).toBe("5xx-on-both");
    expect(j.differences.some((d) => d.rule.startsWith("R1"))).toBe(true);
  });

  it("R1: a DECLARED fault proven fired on both arms is classed declared-fault-5xx and its state compared; unfired on one arm it fails", () => {
    const s = spec({ fault: "AuditLog.create", requests: [{ expect: { status: 500 } }] });
    const ok = judge({ mongo: arm("mongo", { status: 500, audit: null, fired: ["fault:AuditLog.create"] }), postgres: arm("postgres", { status: 500, audit: null, fired: ["fault:AuditLog.create"] }) }, s);
    expect(ok.differences).toEqual([]);
    expect(ok.requests[0].response).toBe("declared-fault-5xx");
    const unfired = judge({ mongo: arm("mongo", { status: 500, audit: null, fired: ["fault:AuditLog.create"] }), postgres: arm("postgres", { status: 500, audit: null }) }, s);
    expect(unfired.verdict).toBe("FAIL");
    const partialDiffers = judge({ mongo: arm("mongo", { status: 500, audit: null, fired: ["fault:AuditLog.create"] }), postgres: arm("postgres", { status: 500, audit: null, facility: null, fired: ["fault:AuditLog.create"] }) }, s);
    expect(partialDiffers.verdict).toBe("FAIL");
    expect(partialDiffers.differences.some((d) => d.rule === "inserted on one arm only")).toBe(true);
  });

  it("R2: absent equals null in the row translation, and a real value against null is a difference", () => {
    const absent = arm("mongo");
    delete (absent.delta.declared.Facility.inserted[0] as Row).description;
    expect(judge({ mongo: absent, postgres: arm("postgres") }).verdict).toBe("PASS");
    const j = judge({ mongo: arm("mongo"), postgres: arm("postgres", { facility: { description: "x" } }) });
    expect(j.verdict).toBe("FAIL");
  });

  it("a one-field difference in a column no response returns turns it red (the response is identical)", () => {
    const j = judge({ mongo: arm("mongo"), postgres: arm("postgres", { audit: { userRole: "PLANTED" } }) });
    expect(j.differences.map((d) => d.where)).toEqual(['row AuditLog{entityType="FACILITY",entityId="Facility{companyId=\\"Company:6afd5935cb73743928a01de2\\",name=\\"P2 Pool\\"}",action="CREATE"}.userRole']);
  });

  it("R3: ids are named by natural key, not creation order - also inside the AuditLog's Json image", () => {
    const m = arm("mongo");
    const p = arm("postgres");
    const second = (side: "mongo" | "postgres", id: string, name: string): Row => ({ ...(side === "mongo" ? m : p).delta.declared.Facility.inserted[0], id, name });
    m.delta.declared.Facility.inserted.push(second("mongo", "6b0000000000000000000009", "Gym"));
    p.delta.declared.Facility.inserted.unshift(second("postgres", "caaaa00000000000000000009", "Gym"));
    expect(judge({ mongo: m, postgres: p }).verdict).toBe("PASS");
    const wrongImage = arm("postgres", { audit: { newData: { id: "cnewfacility000000000001", name: "P2 Pool", companyId: CO.postgres, createdAt: T, updatedAt: T, extra: 1 } } });
    expect(judge({ mongo: arm("mongo"), postgres: wrongImage }).differences.some((d) => d.where.endsWith(".newData.extra"))).toBe(true);
    const imageNamesAnotherRow = arm("postgres", { audit: { newData: { id: "cunknown", name: "P2 Pool", companyId: CO.postgres, createdAt: T, updatedAt: T } } });
    expect(judge({ mongo: arm("mongo"), postgres: imageNamesAnotherRow }).verdict).toBe("FAIL");
  });

  it("R4: database-side instants are masked by the named rule, keep their equalities, and must lie in the window", () => {
    expect(judge({ mongo: arm("mongo"), postgres: arm("postgres", { facility: { createdAt: "2026-12-06T10:00:00.200Z", updatedAt: "2026-12-06T10:00:00.200Z" }, audit: {} }) }).verdict).toBe("FAIL");
    const shifted = (side: "mongo" | "postgres", iso: string) => {
      const o = arm(side, { facility: { createdAt: iso, updatedAt: iso }, audit: { timestamp: iso, createdAt: iso, updatedAt: iso } });
      (o.delta.declared.AuditLog.inserted[0].newData as Row).createdAt = iso;
      (o.delta.declared.AuditLog.inserted[0].newData as Row).updatedAt = iso;
      (o.responses[0].body as { data: Row }).data.createdAt = iso;
      (o.responses[0].body as { data: Row }).data.updatedAt = iso;
      return o;
    };
    expect(judge({ mongo: arm("mongo"), postgres: shifted("postgres", "2026-12-06T10:00:00.777Z") }).verdict).toBe("PASS");
    const frozen = judge({ mongo: shifted("mongo", "2026-12-01T12:00:00.000Z"), postgres: shifted("postgres", "2026-12-01T12:00:00.000Z") });
    expect(frozen.verdict).toBe("FAIL");
    expect(frozen.differences.every((d) => d.rule.startsWith("R4"))).toBe(true);
    const split = arm("postgres", { facility: { updatedAt: "2026-12-06T10:00:00.101Z" } });
    expect(judge({ mongo: arm("mongo"), postgres: split }).verdict).toBe("FAIL");
  });

  it("R5: a change to a model outside the declared set fails by name", () => {
    const j = judge({ mongo: arm("mongo"), postgres: arm("postgres", { extra: { Company: 1 } }) });
    expect(j.differences.map((d) => d.where)).toEqual(["scope Company"]);
  });

  it("R6: a created row carrying legacyId fails; translation-added columns are otherwise not compared", () => {
    expect(judge({ mongo: arm("mongo"), postgres: arm("postgres", { facility: { nameFolded: "anything" } }) }).verdict).toBe("PASS");
    expect(judge({ mongo: arm("mongo"), postgres: arm("postgres", { facility: { legacyId: "6b00" } }) }).verdict).toBe("FAIL");
  });

  it("a dropped AuditLog row and a refusal that does not match its stated status both fail", () => {
    expect(judge({ mongo: arm("mongo"), postgres: arm("postgres", { audit: null }) }).verdict).toBe("FAIL");
    const refused = judge({ mongo: arm("mongo", { status: 400, facility: null, audit: null, body: { success: false, error: { name: ["Required"] } } }), postgres: arm("postgres", { status: 400, facility: null, audit: null, body: { success: false, error: { name: ["Required"] } } }) }, spec({ covers: ["validation:name-missing"], requests: [{ expect: { status: 403 } }] }));
    expect(refused.verdict).toBe("FAIL");
  });

  it("the coverage gate names what the scenario set did not reach", () => {
    const refusal = judge({ mongo: arm("mongo", { status: 401, facility: null, audit: null, body: { code: "NO_TOKEN" } }), postgres: arm("postgres", { status: 401, facility: null, audit: null, body: { code: "NO_TOKEN" } }) }, spec({ covers: ["guard:authenticate:no-token"], requests: [{ expect: { status: 401, code: "NO_TOKEN" } }] }));
    expect(coverageGate([refusal], ["guard:authenticate:no-token", "validation:name-missing"]).missing).toEqual(["validation:name-missing", "2xx-with-non-empty-delta"]);
    const ok = judge({ mongo: arm("mongo"), postgres: arm("postgres") });
    expect(coverageGate([refusal, ok], ["guard:authenticate:no-token", "2xx"]).missing).toEqual([]);
  });
});
