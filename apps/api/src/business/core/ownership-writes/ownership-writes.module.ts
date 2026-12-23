import { Module, type DynamicModule } from "@nestjs/common";
import { createOwnershipForUnit, deleteOwnership, updateOwnership } from "@/controller/admin/unit/OwnershipController";
import { makeUnitHandoverHandler } from "@/controller/admin/unit/UnitHandoverController";
import type { HandoverPorts } from "@/business/core/unit-handover";
import { OWNERSHIP_WRITE_HANDLERS, type OwnershipWriteHandlers } from "./application/ownership-writes";
import { OwnershipWritesController } from "./presentation/ownership-writes.controller";

/**
 * The handlers, bound to the port by token (the golden master composes the controller from the same function). The
 * handover's Module ports are the composition root's (src/routes/admin/unit/UnitHandover.Routes.ts UNIT_HANDOVER_PORTS,
 * where pm, assoc and sales meet): core does not read them, it is handed them, as its Express router was.
 */
export const ownershipWriteHandlers = (ports: HandoverPorts): OwnershipWriteHandlers =>
  ({
    createOwnershipForUnit,
    updateOwnership,
    deleteOwnership,
    unitHandover: makeUnitHandoverHandler(ports),
  }) as unknown as OwnershipWriteHandlers;

/**
 * CORE'S OWNERSHIP WRITES MODULE (issue #207, P3 M05): POST /units/:unitId/ownerships and PUT, DELETE
 * /ownerships/:ownershipId on both mounts, and POST /units/:unitId/handover on the admin mount. The module registers
 * the routes and nothing in front of them: the guard chains (each mount's, and the handover's Module switch) are the
 * composition root's, exactly as the Express router files - not the controllers - owned them.
 */
@Module({})
export class OwnershipWritesModule {
  static register(ports: HandoverPorts): DynamicModule {
    return {
      module: OwnershipWritesModule,
      controllers: [OwnershipWritesController],
      providers: [{ provide: OWNERSHIP_WRITE_HANDLERS, useValue: ownershipWriteHandlers(ports) }],
    };
  }
}
