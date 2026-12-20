import { Module, type DynamicModule } from "@nestjs/common";
import { INVOICE_REGISTER } from "./application/invoice-register";
import { ServiceInvoiceRegister } from "./infrastructure/service.invoice-register";
import { InvoicesController } from "./presentation/invoices.controller";

/**
 * PM'S INVOICES MODULE (issue #222, P3 M02): registers the routes and nothing in front of them; the guard chains are the
 * composition root's (src/routes/nest/binders/invoices.ts), as the Express router files owned them.
 */
@Module({})
export class InvoicesModule {
  static register(): DynamicModule {
    return {
      module: InvoicesModule,
      controllers: [InvoicesController],
      providers: [{ provide: INVOICE_REGISTER, useClass: ServiceInvoiceRegister }],
    };
  }
}
