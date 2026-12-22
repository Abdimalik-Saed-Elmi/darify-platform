import { registerAssocCompanyRecordsPort } from "@/areas/assoc/company-records.port";
import { registerSalesCompanyRecordsPort } from "@/areas/sales/company-records.port";
import { registerBooksCompanyRecordsPort } from "@/services/books/company-records.port";
import { registerBooksJobFailuresPort } from "@/services/books/job-failures.port";
import { registerPmBooksPorts } from "@/services/financial/pm-books-adapter";
import { registerHrBooksPorts } from "@/services/hrm/hr-books-adapter";
import { registerShopBooksPorts } from "@/services/shop/shop-books-adapter";
import { registerStockBooksPorts } from "@/services/stock/stock-books-adapter";
import { registerUtilityBooksPorts } from "@/services/utility/utility-books-adapter";

/**
 * The composition root for the books' module ports (P2-1, ADR-009): the one
 * place that knows every module the books hand work to. The books never
 * import a module; each module plugs into `services/books/ports` here.
 *
 * Called by the app (`src/index.ts`), the golden-master harness, the demo
 * seed and any test that runs the catch-up, the Opening Balances or the
 * health check. Idempotent. Lives under `src/routes/` because that is the
 * code-area map's composition root (unchecked by the architecture test).
 */
export function registerBooksModulePorts(): void {
  // And the one port that points the other way (16 November 2026): the platform dashboard asks
  // platform for the scheduled-job failures, and the books are the ones who can answer.
  registerBooksJobFailuresPort();
  // The same direction: a Company's delete asks platform what still names the Company, and the books, Association
  // Management and Sales answer for their own records (src/areas/platform/ports/company-records.ts).
  registerBooksCompanyRecordsPort();
  registerAssocCompanyRecordsPort();
  registerSalesCompanyRecordsPort();
  registerStockBooksPorts();
  registerShopBooksPorts();
  registerHrBooksPorts();
  registerUtilityBooksPorts();
  registerPmBooksPorts();
}
