import type { Handler } from "./handler";

/**
 * #108: the unit list and unit detail screens are NestJS's (src/business/core/unit); the Express handlers are deleted. They are
 * answered by the NestJS UnitController, composed as the composition root composes it (kernel split K-C6: platform's
 * currency lookup handed in) - see ../unit-screens.ts.
 */
export async function unitScreenHandlers() {
  const m = await import("../unit-screens");
  return {
    listCompanyUnits: m.listCompanyUnits as Handler,
    getCompanyUnitById: m.getCompanyUnitById as Handler,
  };
}
