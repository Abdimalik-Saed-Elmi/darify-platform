import { describe, expect, it } from "vitest";
import type { IncomingMessage, ServerResponse } from "http";
import { undecodableParamOf } from "./undecodable-param";

/**
 * #107: the step that refuses an undecodable :param AFTER the mount's chain, as Express 4 did. Pure apart
 * from the chain it is given, so each half is proved here without a server.
 */
const TEMPLATES = ["api/v1/admin/buildings/:buildingId/toggle-status", "api/v1/admin/branches/:branchId/toggle-status"];

function drive(url: string, chainAnswers = false) {
  const seen: string[] = [];
  const chain = (_req: IncomingMessage, _res: ServerResponse, next: (err?: unknown) => void) => {
    seen.push("chain");
    if (!chainAnswers) next();
  };
  let handed: unknown = "not called";
  undecodableParamOf(chain, TEMPLATES)({ url, originalUrl: url } as unknown as IncomingMessage, {} as ServerResponse, (err) => {
    handed = err;
  });
  return { seen, handed };
}

describe("#107 undecodableParamOf", () => {
  it("a template's path whose :param does not decode: the chain runs, then Express 4's decode error (status 400) is handed on", () => {
    const { seen, handed } = drive("/api/v1/admin/buildings/%E0%A4%A/toggle-status");
    expect(seen).toEqual(["chain"]);
    expect(handed).toBeInstanceOf(URIError);
    expect(handed).toMatchObject({ message: "Failed to decode param '%E0%A4%A'", status: 400, statusCode: 400 });
  });

  it("matches as Express 4 matched: any case, one trailing slash, the query string ignored, the alias too", () => {
    for (const url of ["/API/v1/Admin/Buildings/%E0%A4%A/Toggle-Status/", "/api/v1/admin/branches/%E0%A4%A/toggle-status?x=1"]) {
      expect(drive(url).handed, url).toBeInstanceOf(URIError);
    }
  });

  it("#104's shape too: /facilities/:facilityId, for any method's path, and nothing deeper", () => {
    const step = (url: string) => {
      let handed: unknown = "not called";
      undecodableParamOf((_q, _s, next) => next(), ["api/v1/admin/facilities/:facilityId"])({ url, originalUrl: url } as unknown as IncomingMessage, {} as ServerResponse, (err) => {
        handed = err;
      });
      return handed;
    };
    expect(step("/api/v1/admin/facilities/%E0%A4%A")).toMatchObject({ message: "Failed to decode param '%E0%A4%A'", status: 400 });
    expect(step("/api/v1/admin/facilities/%E0%A4%A/")).toBeInstanceOf(URIError);
    expect(step("/api/v1/admin/facilities")).toBeUndefined();
    expect(step("/api/v1/admin/facilities/%E0%A4%A/more")).toBeUndefined();
  });

  it("a chain that answers (a guard's refusal) ends the request there: no error is handed on", () => {
    const { seen, handed } = drive("/api/v1/admin/buildings/%E0%A4%A/toggle-status", true);
    expect(seen).toEqual(["chain"]);
    expect(handed).toBe("not called");
  });

  it("does nothing at all - no chain - for a param that decodes, another path, or another shape", () => {
    for (const url of [
      "/api/v1/admin/buildings/665f0000000000000000b001/toggle-status",
      "/api/v1/admin/buildings/%62%31/toggle-status",
      "/api/v1/admin/buildings/%E0%A4%A",
      "/api/v1/admin/buildings/%E0%A4%A/toggle-status/more",
      "/api/v1/manager/buildings/%E0%A4%A/toggle-status",
    ]) {
      const { seen, handed } = drive(url);
      expect(seen, url).toEqual([]);
      expect(handed, url).toBeUndefined();
    }
  });
});
