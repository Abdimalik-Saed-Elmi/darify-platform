import { Module, type DynamicModule } from "@nestjs/common";
import { createOwner, deleteOwner, getOwnerById, listOwners, updateOwner } from "@/controller/admin/owner/OwnerController";
import { getOwnerLedger, recordOwnerPayout, recordOwnerTopUp } from "@/controller/admin/owner/OwnerFinanceController";
import { getOwnerSummary, listOwnerUnits, setOwnerUnitServiceCharge } from "@/controller/admin/owner/OwnerProfileController";
import { OWNER_HANDLERS, type OwnerHandlers } from "./application/owners";
import { OwnersController } from "./presentation/owners.controller";

/** The handlers, bound to the port by token. */
export const ownerHandlers: OwnerHandlers = {
  listOwners,
  createOwner,
  getOwnerLedger,
  getOwnerSummary,
  listOwnerUnits,
  setOwnerUnitServiceCharge,
  recordOwnerTopUp,
  recordOwnerPayout,
  getOwnerById,
  updateOwner,
  deleteOwner,
} as unknown as OwnerHandlers;

/**
 * PM'S OWNERS MODULE (ADR-060). It registers the routes and nothing in front of them: each mount's guard chain is the
 * composition root's, exactly as the Express mounts owned them.
 */
@Module({})
export class OwnersModule {
  static register(): DynamicModule {
    return {
      module: OwnersModule,
      controllers: [OwnersController],
      providers: [{ provide: OWNER_HANDLERS, useValue: ownerHandlers }],
    };
  }
}
