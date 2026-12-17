import { Module, type DynamicModule } from "@nestjs/common";
import { DESIGNATIONS, STAFF } from "./application/people";
import { PrismaDesignations, PrismaStaff } from "./infrastructure/prisma-people";
import { HrPeopleController } from "./presentation/people.controller";

/**
 * HRM PEOPLE MODULE (hr, issue #214, P2-17): every designation and staff route of the admin mount's /hrm. The
 * controller gets each port by token, never an infrastructure class; the ports are bound here to the infrastructure
 * that implements them (the #163 shape: domain, application ports, a Prisma repository, the Nest controller).
 *
 * The module registers the routes and nothing in front of them: the guard chain (the admin mount's) is the
 * composition root's, exactly as the Express router files - not the controllers - owned it.
 */
@Module({})
export class HrPeopleModule {
  static register(): DynamicModule {
    return {
      module: HrPeopleModule,
      controllers: [HrPeopleController],
      providers: [
        { provide: DESIGNATIONS, useClass: PrismaDesignations },
        { provide: STAFF, useClass: PrismaStaff },
      ],
    };
  }
}
