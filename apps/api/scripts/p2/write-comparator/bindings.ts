/*
 * P2-02 (issue #100) - WHAT A ROUTE MUST BE COMPARED ON, PINNED IN CODE, NOT IN ITS SCENARIO FILE.
 *
 * A scenario file says what requests to send. It does NOT get to say what they must cover, which
 * inventory names the route's model set, or which routes it may also call: a file that attested its
 * own coverage could drop a branch by deleting a tag. So, per route, this file pins:
 *
 *   - the scenario file, and the inventory (P2-01's pinned inventory.json, one constant for all routes);
 *   - the REQUIRED COVER TAGS, derived where the code can be read:
 *       guard:authenticate:<CODE>      every `code: '...'` src/middlewares/auth.ts answers from
 *                                      verifyTokenAndLoadActiveUser and authenticate (read from the file)
 *       guard:writable-company:<REASON> every `reason: "..."` src/utils/company-access.ts can make read-only
 *       guard:role:<ROLE>               every UserRole (the generated client's enum) the route's
 *                                      authorize(...) does not admit - the admitted roles are checked
 *                                      against the router file's own text
 *       validation:<field>:missing / :wrong-type / :too-short, validation:body:not-an-object
 *                                      read off the route's zod schema itself
 *     plus the handler's own branches, named here by hand with the line that makes each;
 *   - EXCLUSIONS, each with its reason (and, where a scenario pins the behaviour instead, its name);
 *   - the AUXILIARY requests a scenario may send to another route, each with why.
 *
 * run.ts takes the route's binding from here; a scenario's `covers` tags only count when the scenario
 * was answered as the tag demands (see tagMet in run.ts).
 */
import fs from "fs";
import path from "path";
import { z } from "zod";
import { UserRole } from "@prisma/client";
import { facilityCompanyCreateSchema, facilityUpdateSchema } from "@/validation/admin/building/BuildingValidation";

const API_ROOT = path.resolve(__dirname, "..", "..", "..");
export const INVENTORY = "scripts/p2/core-writes/inventory.json";

export type Exclusion = { reason: string; pinnedBy?: string };
export type Binding = {
  route: string;
  scenarios: string;
  /** The roles the route's authorize(...) admits, and where that is written. */
  admits: { roles: string[]; file: string; text: string };
  /** The route's request-body schema, or null for a route that reads no body (#134: DELETE). */
  zod: z.ZodTypeAny | null;
  handlerBranches: Record<string, string>;
  exclusions: Record<string, Exclusion>;
  auxiliary: Record<string, string>;
};

export const BINDINGS: Record<string, Binding> = {
  "POST /api/v1/admin/facilities": {
    route: "POST /api/v1/admin/facilities",
    scenarios: "scripts/p2/write-comparator/scenarios-admin-facilities.json",
    admits: { roles: ["ADMIN"], file: "src/routes/admin/index.ts", text: "adminRoutes.use(authorize(UserRole.ADMIN));" },
    zod: facilityCompanyCreateSchema,
    handlerBranches: {
      "handler:2xx": "createCompanyFacility answers 201 (FacilityCompanyController.ts)",
      "handler:unique-violation-409": "P2002 on @@unique([companyId, name]) answers 409 (isUniqueConstraintViolation)",
      "handler:audit-write-fails-after-row": "prisma.facility.create, THEN createAuditLog, no transaction: a failing audit write leaves the row and answers 500",
      "handler:text-is-sanitised": "sanitizeAll (legacy-express-app.ts) rewrites HTML-significant characters before the handler stores them",
    },
    exclusions: {
      "guard:authenticate:CONFIG_ERROR": { reason: "answered only when JWT_SECRET_KEY is unset at boot - an arm without a secret cannot mint the tokens every other scenario needs; it is a deployment state, not a request" },
    },
    auxiliary: {
      "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED",
    },
  },
  /*
   * #134: the first :param routes. Their scenario files hold the scenarios that PROVED per-arm :param
   * resolution (evidence-134/); the port of these routes adds the scenarios every remaining cover tag
   * needs, so until then a run of either answers FAIL on coverage, by name, and never PASS.
   */
  "PUT /api/v1/admin/facilities/:facilityId": {
    route: "PUT /api/v1/admin/facilities/:facilityId",
    scenarios: "scripts/p2/write-comparator/scenarios-admin-facilities-put.json",
    admits: { roles: ["ADMIN"], file: "src/routes/admin/index.ts", text: "adminRoutes.use(authorize(UserRole.ADMIN));" },
    zod: facilityUpdateSchema,
    handlerBranches: {
      "handler:2xx": "updateCompanyFacility answers 200 (FacilityCompanyController.ts)",
      "handler:not-found-404": "no live Facility of the actor's company has that id (findFirst with isDeleted: false) answers 404",
      "handler:unique-violation-409": "P2002 on @@unique([companyId, name]) answers 409 (isUniqueConstraintViolation)",
      "handler:audit-write-fails-after-row": "prisma.facility.update, THEN createAuditLog, no transaction: a failing audit write leaves the change and answers 500",
    },
    exclusions: {
      "guard:authenticate:CONFIG_ERROR": { reason: "answered only when JWT_SECRET_KEY is unset at boot - an arm without a secret cannot mint the tokens every other scenario needs; it is a deployment state, not a request" },
    },
    auxiliary: {
      "POST /api/v1/admin/facilities": "creates the Facility the scenario then addresses: the fixture holds none",
      "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED",
    },
  },
  "DELETE /api/v1/admin/facilities/:facilityId": {
    route: "DELETE /api/v1/admin/facilities/:facilityId",
    scenarios: "scripts/p2/write-comparator/scenarios-admin-facilities-delete.json",
    admits: { roles: ["ADMIN"], file: "src/routes/admin/index.ts", text: "adminRoutes.use(authorize(UserRole.ADMIN));" },
    zod: null,
    handlerBranches: {
      "handler:2xx": "deleteCompanyFacility answers 200 after setting isDeleted (FacilityCompanyController.ts)",
      "handler:not-found-404": "no live Facility of the actor's company has that id (findFirst with isDeleted: false) answers 404",
      "handler:audit-write-fails-after-row": "prisma.facility.update (isDeleted), THEN createAuditLog, no transaction: a failing audit write leaves the row deleted and answers 500",
    },
    exclusions: {
      "guard:authenticate:CONFIG_ERROR": { reason: "answered only when JWT_SECRET_KEY is unset at boot - an arm without a secret cannot mint the tokens every other scenario needs; it is a deployment state, not a request" },
    },
    auxiliary: {
      "POST /api/v1/admin/facilities": "creates the Facility the scenario then addresses: the fixture holds none",
      "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED",
    },
  },
};

// ---- the derivations ------------------------------------------------------------------------------------
const read = (rel: string) => fs.readFileSync(path.join(API_ROOT, rel), "utf8");

export function authenticateCodes(): string[] {
  const src = read("src/middlewares/auth.ts");
  const from = src.indexOf("async function verifyTokenAndLoadActiveUser");
  const to = src.indexOf("export const authorize");
  if (from < 0 || to < 0 || to < from) throw new Error("auth.ts no longer has verifyTokenAndLoadActiveUser before authorize; re-read the guard");
  return [...new Set([...src.slice(from, to).matchAll(/code:\s*'([A-Z_]+)'/g)].map((m) => m[1]))].sort();
}

export function readOnlyReasons(): string[] {
  const src = read("src/utils/company-access.ts");
  return [...new Set([...src.matchAll(/readOnly:\s*true,\s*reason:\s*"([A-Z_]+)"/g)].map((m) => m[1]))].sort();
}

export function refusedRoles(b: Binding): string[] {
  if (!read(b.admits.file).includes(b.admits.text)) throw new Error(`${b.admits.file} no longer contains "${b.admits.text}"; the admitted roles must be re-read`);
  const roles = Object.values(UserRole as unknown as Record<string, string>);
  if (!roles.length) throw new Error("the generated client exposes no UserRole enum");
  return roles.filter((r) => !b.admits.roles.includes(r)).sort();
}

/* zod 4 (the app's version): a schema's kind is _def.type; a check's kind is its _zod.def.check. */
type ZodNode = { _def: { type: string; checks?: Array<{ _zod?: { def?: { check?: string } } }>; innerType?: ZodNode; in?: ZodNode }; isOptional: () => boolean };
export function validationTags(schema: z.ZodTypeAny): string[] {
  const tags = ["validation:body:not-an-object"];
  const obj = schema as unknown as { shape?: Record<string, ZodNode>; _def: { type: string } };
  if (obj._def.type !== "object" || !obj.shape) throw new Error("the route's schema is not a z.object; derive its tags by hand");
  for (const [field, f] of Object.entries(obj.shape)) {
    tags.push(`validation:${field}:wrong-type`);
    if (!f.isOptional()) tags.push(`validation:${field}:missing`);
    let node: ZodNode | undefined = f;
    const seen: ZodNode[] = [];
    while (node && !seen.includes(node)) {
      seen.push(node);
      if (node._def.checks?.some((c) => c._zod?.def?.check === "min_length")) tags.push(`validation:${field}:too-short`);
      node = node._def.innerType ?? node._def.in;
    }
  }
  return [...new Set(tags)].sort();
}

/** Every tag the route must cover, and the exclusions that are stated rather than covered. */
export function requiredCovers(b: Binding): { required: string[]; excluded: Record<string, Exclusion> } {
  const all = [
    ...authenticateCodes().map((c) => `guard:authenticate:${c}`),
    ...readOnlyReasons().map((r) => `guard:writable-company:${r}`),
    ...refusedRoles(b).map((r) => `guard:role:${r}`),
    ...(b.zod ? validationTags(b.zod) : []),
    ...Object.keys(b.handlerBranches),
  ];
  for (const k of Object.keys(b.exclusions)) if (!all.includes(k)) throw new Error(`stale exclusion ${k}: no derivation produces it any more`);
  return { required: all.filter((t) => !b.exclusions[t]).sort(), excluded: b.exclusions };
}
