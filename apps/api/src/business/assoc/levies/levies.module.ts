import { Module, type DynamicModule } from "@nestjs/common";
import {
  getBudgets,
  getLevies,
  getLevyExclusions,
  getLevyNoticeHandler,
  postBudget,
  postBudgetCancellation,
  postLevyExclusion,
  postLevyRun,
} from "@/controller/admin/assoc/LevyController";
import {
  correctLevyPayment,
  createLevyPayment,
  getAssociationArrears,
  getLevyPaymentReceipt,
  listAssociationLevyPayments,
  sendAssociationArrearsReminders,
} from "../levy-payment.controller";
import { LEVIES_HANDLERS, type LeviesHandlers } from "./application/levies";
import { LeviesController } from "./presentation/levies.controller";

/** The handlers, bound to the port by token. */
export const leviesHandlers: LeviesHandlers = {
  postBudget,
  getBudgets,
  postBudgetCancellation,
  postLevyRun,
  getLevies,
  postLevyExclusion,
  getLevyExclusions,
  getLevyNoticeHandler,
  listAssociationLevyPayments,
  createLevyPayment,
  correctLevyPayment,
  getLevyPaymentReceipt,
  getAssociationArrears,
  sendAssociationArrearsReminders,
} as unknown as LeviesHandlers;

/** THE BUDGETS, LEVY RUNS, LEVY PAYMENTS AND ARREARS OF AN ASSOCIATION (ADR-060). It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class LeviesModule {
  static register(): DynamicModule {
    return {
      module: LeviesModule,
      controllers: [LeviesController],
      providers: [{ provide: LEVIES_HANDLERS, useValue: leviesHandlers }],
    };
  }
}
