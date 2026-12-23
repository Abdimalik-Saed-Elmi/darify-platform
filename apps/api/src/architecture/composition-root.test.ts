// ----- brief 9 GU -----
// ARCH-REVIEW-J-F F-2: the composition root may wire Modules together, but it is not a hop, it does
// not re-export another area's code, and it contains no Prisma delegate (contract A8).
import { describe, expect, it } from "vitest";
import { AREA_REGISTER } from "./area-register";
import { checkCode } from "./code-check";
import { CODE_AREA_MAP, CODE_UNCHECKED_GLOBS, makeAreaResolver } from "./code-area-map";
import { compositionRootFailures } from "./composition-root";
import { readSourceFiles } from "./load-repo";

const models = AREA_REGISTER.map((e) => e.model);
const check = (files: { path: string; text: string }[]) => compositionRootFailures({ files, models, rootGlobs: CODE_UNCHECKED_GLOBS });
const files = readSourceFiles();
const real = (path: string) => {
  const f = files.find((x) => x.path === path);
  if (!f) throw new Error(`no such file ${path}`);
  return f;
};
const PM_READER = { path: "src/business/pm/tenancy-encumbrance.ts", text: "export const readTenancyEncumbrance = async () => ({ subjectToTenancy: false, tenancyEndsOn: null });" };

describe("brief 9 GU: the composition root wires, and is never a hop (F-2, A8)", { timeout: 120_000 }, () => {
  it("passes on today's repository", () => {
    const failures = check(files);
    expect(failures, failures.join("\n")).toEqual([]);
  });

  it("the review's one-line laundering file fails twice: the re-export, and the sales file importing it", () => {
    const hop = { path: "src/routes/admin/sales/archrev-hop.ts", text: 'export { readTenancyEncumbrance as archRevReader } from "@/business/pm/tenancy-encumbrance";' };
    const sales = { path: "src/business/sales/archrev-probe.ts", text: 'import { archRevReader } from "@/routes/admin/sales/archrev-hop";\nexport const r = archRevReader;' };
    // The hole it closes: the area check alone sees nothing (the routes file is unchecked).
    const areaOfModel = new Map(AREA_REGISTER.map((e) => [e.model, e.area]));
    expect(checkCode({ files: [hop, sales, PM_READER], areaOfFile: makeAreaResolver(CODE_AREA_MAP), areaOfModel, coreMirrors: {}, allowlist: [] }).failures).toEqual([]);
    expect(check([hop, sales, PM_READER])).toEqual([
      expect.stringMatching(/^src\/routes\/admin\/sales\/archrev-hop\.ts:1 re-exports names from src\/business\/pm\/tenancy-encumbrance\.ts/),
      expect.stringMatching(/^src\/business\/sales\/archrev-probe\.ts:1 imports src\/routes\/admin\/sales\/archrev-hop\.ts, a composition root/),
    ]);
  });

  it("R1: any checked file importing a routes file fails, by a relative path, require or dynamic import too", () => {
    const route = { path: "src/routes/admin/x/X.Routes.ts", text: "export default 1;" };
    expect(check([route, { path: "src/business/assoc/a.ts", text: 'import r from "../../routes/admin/x/X.Routes";\nexport const a = r;' }])).toHaveLength(1);
    expect(check([route, { path: "src/services/s.ts", text: 'export const a = () => require("@/routes/admin/x/X.Routes");' }])).toHaveLength(1);
    expect(check([route, { path: "src/utils/u.ts", text: 'export const a = () => import("@/routes/admin/x/X.Routes");' }])).toHaveLength(1);
    // And src/index.ts, the other composition root.
    expect(check([{ path: "src/index.ts", text: "export const app = 1;" }, { path: "src/lib/l.ts", text: 'import { app } from "../index";\nexport const a = app;' }])).toHaveLength(1);
  });

  it("R1: the composition roots themselves may import routes (index.ts mounts them; a route table mounts another)", () => {
    const route = { path: "src/routes/admin/x/X.Routes.ts", text: "export default 1;" };
    expect(check([route, { path: "src/index.ts", text: 'import r from "./routes/admin/x/X.Routes";\nexport const a = r;' }])).toEqual([]);
    expect(check([route, { path: "src/routes/admin/index.ts", text: 'import r from "./x/X.Routes";\nexport const a = r;' }])).toEqual([]);
  });

  it("R2: a routes file re-exporting another area's code fails, in each form", () => {
    const forms = [
      'export * from "@/business/pm/tenancy-encumbrance";',
      'import { readTenancyEncumbrance } from "@/business/pm/tenancy-encumbrance";\nexport { readTenancyEncumbrance };',
      'import { readTenancyEncumbrance as r } from "@/business/pm/tenancy-encumbrance";\nexport { r as reader };',
      'import { readTenancyEncumbrance } from "@/business/pm/tenancy-encumbrance";\nexport default readTenancyEncumbrance;',
      'import * as pm from "@/business/pm/tenancy-encumbrance";\nexport const reader = pm.readTenancyEncumbrance;',
    ];
    for (const text of forms) {
      expect(check([{ path: "src/routes/admin/sales/hop.ts", text }, PM_READER]), text).toEqual([expect.stringMatching(/re-exports .* from src\/business\/pm\/tenancy-encumbrance\.ts/)]);
    }
  });

  it("R2: wiring an import, and re-exporting another routes file, pass (Sales.Routes.ts and Branch.Routes.ts shapes)", () => {
    const wiring = 'import { readTenancyEncumbrance } from "@/business/pm/tenancy-encumbrance";\nconst make = (x: unknown) => x;\nexport const controller = make({ readEncumbrance: (u: unknown) => readTenancyEncumbrance() });\nexport default controller;';
    expect(check([{ path: "src/routes/admin/sales/Sales.Routes.ts", text: wiring }, PM_READER])).toEqual([]);
    const alias = 'export { branchCoreRoutes as default } from "../building/Building.Routes";\n';
    const routes = 'import { Router } from "express";\nimport { getAllBuildings } from "@/controller/admin/building/BuildingController";\nexport const branchCoreRoutes = Router();\nbranchCoreRoutes.get("/", getAllBuildings);\n';
    expect(check([{ path: "src/routes/admin/branch/Branch.Routes.ts", text: alias }, { path: "src/routes/admin/building/Building.Routes.ts", text: routes }])).toEqual([]);
  });

  it("R3 (A8): a Prisma delegate, the client, PrismaClient or $transaction in a routes file fails; an enum import passes", () => {
    const at = (text: string) => check([{ path: "src/routes/admin/x/X.Routes.ts", text }, { path: "src/lib/prisma.ts", text: "export default {};" }]);
    expect(at('import prisma from "@/lib/prisma";\nexport const r = () => prisma.unit.findMany({});')).toEqual([
      expect.stringMatching(/:2 uses the Unit model's Prisma delegate/),
      expect.stringMatching(/:1 imports the Prisma client/),
    ]);
    expect(at("export const r = (db: any) => db.lease.count({});")).toEqual([expect.stringMatching(/uses the Lease model's Prisma delegate/)]);
    expect(at('import { PrismaClient } from "@prisma/client";\nexport const c = new PrismaClient();')).toEqual([expect.stringMatching(/imports PrismaClient/)]);
    expect(at("export const r = (prisma: any) => prisma.$transaction(async () => 1);")).toEqual([expect.stringMatching(/calls \$transaction/)]);
    expect(at("export const r = (db: any, m: string) => db[m];")).toEqual([expect.stringMatching(/reaches a Prisma delegate by key/)]);
    expect(at('import { UserRole } from "@prisma/client";\nexport const roles = [UserRole.ADMIN];')).toEqual([]);
  });
});
// ----- end brief 9 GU -----
