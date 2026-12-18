/*
 * P2-02 (issue #100): every oracle rule of judge.ts, proved BOTH WAYS on synthetic arms - each rule
 * passes what it must pass and fails what it must fail. The live plants (run-lane.sh `plants`) prove
 * the same against the real arms; these prove the judge in isolation, with no database.
 */
import { describe, expect, it } from "vitest";
import {
  canon,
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

function arm(side: "mongo" | "postgres", opts: { facility?: Partial<Row> | null; audit?: Partial<Row> | null; status?: number; body?: unknown; extra?: Record<string, number>; fired?: string[]; headers?: Record<string, string> } = {}) {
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
  const obs: ArmObservation = { responses: [{ status, body: JSON.parse(JSON.stringify(body)), hooksFired: opts.fired ?? [], headers: { "content-type": "application/json; charset=utf-8", etag: side, ...(opts.headers ?? {}) } }], delta, window: { from: T0, to: T0 + 1000 } };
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

  it("R3 (#205): an id embedded as a colon-separated segment is named, both ways - a wrong embedded id still differs", () => {
    const mongo: IdNames = new Map([[CO.mongo, "Company:6afd5935cb73743928a01de2"], ["6b00000000000000000000d1", "BankDeposit{referenceNumber=\"R1\"}"]]);
    const pg: IdNames = new Map([[CO.postgres, "Company:6afd5935cb73743928a01de2"], ["cdep1", "BankDeposit{referenceNumber=\"R1\"}"], ["cdep2", "BankDeposit{referenceNumber=\"R2\"}"]]);
    expect(canon(`${CO.mongo}:TRANSFER:6b00000000000000000000d1`, mongo)).toBe(canon(`${CO.postgres}:TRANSFER:cdep1`, pg));
    expect(canon(`${CO.mongo}:TRANSFER:6b00000000000000000000d1`, mongo)).not.toBe(canon(`${CO.postgres}:TRANSFER:cdep2`, pg));
    expect(canon(`${CO.postgres}:TRANSFER:cunknown`, pg)).toBe("Company:6afd5935cb73743928a01de2:TRANSFER:cunknown");
    expect(canon("2026-12-01T12:00:00.000Z", pg)).toBe("2026-12-01T12:00:00.000Z");
    // A natural key holding an embedded NEW id waits until that row is named.
    const ids: IdNames = new Map();
    const out = nameNewRows({ JournalEntry: [{ id: "je1", postingKey: "c:TRANSFER:d1" }], BankDeposit: [{ id: "d1", referenceNumber: "R1" }] }, { JournalEntry: ["postingKey"], BankDeposit: ["referenceNumber"] }, ids);
    expect(out.unnamed).toEqual([]);
    expect(ids.get("je1")).toBe('JournalEntry{postingKey="c:TRANSFER:BankDeposit{referenceNumber=\\"R1\\"}"}');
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

  it("R4 (#205): an instant the request SENT, held identically by both arms, stands outside the window; a frozen clock or one arm alone still fails", () => {
    const at = (side: "mongo" | "postgres", iso: string) => {
      const o = arm(side, { facility: { createdAt: iso }, audit: {} });
      (o.delta.declared.AuditLog.inserted[0].newData as Row).createdAt = iso;
      return o;
    };
    const sent = (day: string) => spec({ requests: [{ expect: { status: 201 }, body: { name: "P2 Pool", openingDate: day } }] });
    const r4 = (j: { differences: Array<{ rule: string }> }) => j.differences.filter((d) => d.rule.startsWith("R4"));
    const day = "2026-09-01T00:00:00.000Z";
    expect(r4(judge({ mongo: at("mongo", day), postgres: at("postgres", day) }, sent("2026-09-01")))).toEqual([]);
    expect(r4(judge({ mongo: at("mongo", day), postgres: at("postgres", day) }, sent("2026-09-02")))).toHaveLength(2);
    expect(r4(judge({ mongo: at("mongo", day), postgres: at("postgres", day) }))).toHaveLength(2);
    expect(r4(judge({ mongo: arm("mongo"), postgres: at("postgres", day) }, sent("2026-09-01")))).toHaveLength(1);
  });

  it("R7: a response header on one arm only, or with a different value, fails; a registered one (etag) is not compared", () => {
    expect(judge({ mongo: arm("mongo"), postgres: arm("postgres") }).verdict).toBe("PASS");
    const cookie = judge({ mongo: arm("mongo"), postgres: arm("postgres", { headers: { "set-cookie": "p2_planted=1; Path=/" } }) });
    expect(cookie.differences.map((d) => d.where)).toEqual(["request[0].header.set-cookie"]);
    expect(judge({ mongo: arm("mongo", { headers: { location: "/x" } }), postgres: arm("postgres", { headers: { location: "/y" } }) }).verdict).toBe("FAIL");
  });

  it("R4: the tolerance is small and stated - 90 s of skew fails, 1.5 s does not", () => {
    const at = (iso: string) => {
      const o = arm("postgres", { facility: { createdAt: iso, updatedAt: iso }, audit: {} });
      (o.delta.declared.AuditLog.inserted[0].newData as Row).createdAt = iso;
      (o.delta.declared.AuditLog.inserted[0].newData as Row).updatedAt = iso;
      (o.responses[0].body as { data: Row }).data.createdAt = iso;
      (o.responses[0].body as { data: Row }).data.updatedAt = iso;
      return o;
    };
    const skewed = judge({ mongo: arm("mongo"), postgres: at(new Date(T0 + 1000 + 90_000).toISOString()) });
    expect(skewed.differences.some((d) => d.rule.startsWith("R4"))).toBe(true);
    const near = judge({ mongo: arm("mongo"), postgres: at(new Date(T0 + 1000 + 1500).toISOString()) });
    expect(near.differences.some((d) => d.rule.startsWith("R4"))).toBe(false);
  });

  it("R6: a modified row whose legacyId changed (or was nulled) fails", () => {
    const mod = (side: "mongo" | "postgres", afterLegacy: string | null) => {
      const o = arm(side, { facility: null, audit: null });
      const base: Row = { id: side === "mongo" ? "6afd0000000000000000000f" : "cfixturefacility00000000f", name: "Old", description: null, isActive: true, isDeleted: false, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", companyId: CO[side] };
      const before = side === "postgres" ? { ...base, legacyId: "6afd0000000000000000000f" } : base;
      const after = side === "postgres" ? { ...base, isActive: false, legacyId: afterLegacy } : { ...base, isActive: false };
      o.delta.declared.Facility.modified.push({ before, after });
      o.delta.changedModels.Facility = { inserted: 0, deleted: 0, modified: 1 };
      return o;
    };
    const named = (o: { mongo: ArmObservation; postgres: ArmObservation }) => {
      const ids = idsFor(o);
      ids.mongo.set("6afd0000000000000000000f", "Facility:6afd0000000000000000000f");
      ids.postgres.set("cfixturefacility00000000f", "Facility:6afd0000000000000000000f");
      return judgeScenario(spec({ requests: [{ expect: { status: 500 } }], fault: undefined }), o, ids, SHAPES, DECLARED);
    };
    const kept = named({ mongo: mod("mongo", null), postgres: mod("postgres", "6afd0000000000000000000f") });
    expect(kept.differences.filter((d) => d.where.endsWith(".legacyId"))).toEqual([]);
    const nulled = named({ mongo: mod("mongo", null), postgres: mod("postgres", null) });
    expect(nulled.differences.some((d) => d.rule.startsWith("R6"))).toBe(true);
  });

  it("R5: with an empty declared set (a route that only refuses, #222) no change passes, and any change fails by name", () => {
    const nothing = (side: "mongo" | "postgres", extra?: Record<string, number>) => {
      const o = arm(side, { status: 409, facility: null, audit: null, extra });
      return { ...o, delta: { ...o.delta, declared: {} } };
    };
    const refusal = spec({ covers: [], requests: [{ expect: { status: 409 } }] });
    const run = (o: { mongo: ArmObservation; postgres: ArmObservation }) => judgeScenario(refusal, o, idsFor(o), SHAPES, []);
    expect(run({ mongo: nothing("mongo"), postgres: nothing("postgres") }).verdict).toBe("PASS");
    const j = run({ mongo: nothing("mongo", { Facility: 1 }), postgres: nothing("postgres", { Facility: 1 }) });
    expect(j.verdict).toBe("FAIL");
    expect(j.delta.undeclaredChanged).toEqual(["Facility"]);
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
});

describe("#204 R10: a link list (a MongoDB scalar list PostgreSQL keeps as a join table) is compared as a set", () => {
  const CO2 = { mongo: "6afd5935cb73743928a01de3", postgres: "aaaacompanyderived0000002" };
  const LINKED: Record<string, ModelShape> = { ...SHAPES, Facility: { ...SHAPES.Facility, fields: { ...SHAPES.Facility.fields, mongo: [...SHAPES.Facility.fields.mongo, "companyIds"] }, linkLists: ["companyIds"] } };
  const run = (mongoList: string[], pgList: string[], shapes = LINKED) => {
    const o = { mongo: arm("mongo", { facility: { companyIds: mongoList } }), postgres: arm("postgres", { facility: { companyIds: pgList } }) };
    // the responses carry no list: only the row is under test
    for (const side of ["mongo", "postgres"] as const) (o[side].responses[0].body as { data: Row }).data.companyIds = undefined;
    const ids = idsFor(o);
    ids.mongo.set(CO2.mongo, fixtureName("Company", CO2.mongo));
    ids.postgres.set(CO2.postgres, fixtureName("Company", CO2.mongo));
    return judgeScenario(spec(), o, ids, shapes, DECLARED);
  };
  it("the same set in each arm's own id order passes; without R10 the order alone would fail", () => {
    // MongoDB holds them as written; PostgreSQL reads them in its own id order - the two orders differ.
    expect(run([CO.mongo, CO2.mongo], [CO2.postgres, CO.postgres]).verdict).toBe("PASS");
    expect(run([CO.mongo, CO2.mongo], [CO2.postgres, CO.postgres], SHAPES).verdict).toBe("FAIL");
    expect(run([], []).verdict).toBe("PASS");
  });
  it("one extra company on one arm fails, named on the list", () => {
    const j = run([CO.mongo], [CO2.postgres, CO.postgres]);
    expect(j.verdict).toBe("FAIL");
    expect(j.differences.some((d) => d.where.endsWith(".companyIds"))).toBe(true);
    expect(run([CO.mongo, CO2.mongo], [CO.postgres]).verdict).toBe("FAIL");
    expect(run([], [CO.postgres]).verdict).toBe("FAIL");
  });
});

describe("#204 R11: two new rows sharing a natural key are ordered without the database clock", () => {
  // A deleted code and its live reuse (owner ruling 8) are two new rows with one key; the database stamps createdAt.
  const rows = (deletedAt: string, liveAt: string): Row[] => [
    { id: "row-deleted", name: "P2 Pool", companyId: "c", isDeleted: true, createdAt: deletedAt, updatedAt: deletedAt },
    { id: "row-live", name: "P2 Pool", companyId: "c", isDeleted: false, createdAt: liveAt, updatedAt: liveAt },
  ];
  const names = (r: Row[], clocks?: Record<string, string[]>) => {
    const ids: IdNames = new Map();
    nameNewRows({ Facility: r }, KEYS, ids, clocks);
    return [ids.get("row-deleted"), ids.get("row-live")];
  };
  const instants = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 11, 17, 9, 0, i)).toISOString());

  it("with the clock columns left out, every pair of instants names the two rows the same way", () => {
    const seen = new Set(instants.map((a, i) => JSON.stringify(names(rows(a, instants[(i + 7) % instants.length]), { Facility: ["createdAt", "updatedAt"] }))));
    expect(seen.size).toBe(1);
    expect([...seen][0]).toMatch(/#1.*#2|#2.*#1/);
  });

  it("without R11 (the clock hashed) the same two rows swap ordinals as the instants move - the run-to-run flip it removes", () => {
    const seen = new Set(instants.map((a, i) => JSON.stringify(names(rows(a, instants[(i + 7) % instants.length])))));
    expect(seen.size).toBe(2);
  });
});
