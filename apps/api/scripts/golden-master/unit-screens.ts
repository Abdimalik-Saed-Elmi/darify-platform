import type { Request, Response } from "express";
import { activeCompanyCurrency } from "../../src/services/company-currency";
import { GetCompanyUnit, ListCompanyUnits } from "../../src/business/core/unit/application/read-units";
import { PrismaUnitRepository } from "../../src/business/core/unit/infrastructure/prisma-unit.repository";
import { UnitController } from "../../src/business/core/unit/presentation/unit.controller";
import { pmUnitFacts } from "../../src/business/pm/unit-facts";

/**
 * #108: THE GOLDEN MASTER'S UNIT LIST AND UNIT DETAIL SCREENS, ON THE NESTJS ROUTES. The owner's ruling on #108:
 * "the golden master's unit list and unit detail screens are re-pointed at the NestJS routes IN THE SAME PR that
 * deletes the Express unit reads, so the screen check never goes dark". GET /admin/units and GET /admin/units/:unitId
 * are answered by the NestJS UnitController (src/business/core/unit); here it is built with exactly the services and
 * ports the module and the composition root bind for those two routes (src/business/core/unit/unit.module.ts,
 * src/routes/nest/ported-routes.ts: pm's unit facts, platform's currency lookup), and called as the golden master
 * calls every handler. It runs on whichever Prisma client is active - MongoDB for the golden master.
 */
const repository = new PrismaUnitRepository(pmUnitFacts);
const unused = undefined as never; // the write services: these two screens never reach them
const controller = new UnitController(
  unused, unused, unused, unused, unused, unused,
  new ListCompanyUnits(repository, pmUnitFacts),
  new GetCompanyUnit(repository, pmUnitFacts, activeCompanyCurrency),
  unused, unused, unused,
);

export const listCompanyUnits = (req: Request, res: Response) => controller.listCompany(req as never, res);
export const getCompanyUnitById = (req: Request, res: Response) => controller.getCompany(req as never, res);
