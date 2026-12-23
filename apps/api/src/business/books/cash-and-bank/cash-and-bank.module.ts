import { Module, type DynamicModule } from "@nestjs/common";
import { CASH_AND_BANK_BOOKS } from "./application/cash-and-bank-books";
import { ServiceCashAndBankBooks } from "./infrastructure/service.cash-and-bank-books";
import { CashAndBankController } from "./presentation/cash-and-bank.controller";

/**
 * THE BOOKS AREA'S CASH & BANK CORE MODULE (books, issue #205, P3 M01): every route of /financial/accounts,
 * /financial/payment-methods and /financial/bank-deposits, on both mounts. The controller gets its port by token,
 * never an infrastructure class; the port is bound here to the infrastructure that wraps the books' own services.
 *
 * The module registers the routes and nothing in front of them: the guard chains are the composition root's
 * (src/routes/nest/binders/cash-and-bank.ts), exactly as the Express router files - not the controllers - owned them.
 */
@Module({})
export class CashAndBankModule {
  static register(): DynamicModule {
    return {
      module: CashAndBankModule,
      controllers: [CashAndBankController],
      providers: [{ provide: CASH_AND_BANK_BOOKS, useClass: ServiceCashAndBankBooks }],
    };
  }
}
