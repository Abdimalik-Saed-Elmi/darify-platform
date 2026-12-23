/**
 * THE REFUSAL OF A SALES TITLE-CHAIN OR INVENTORY-ITEM ROUTE (issue #194), as a value the presentation layer answers.
 *
 * The rules are sales' own services (src/business/sales/title/title-chain.service.ts, inventory-item.service.ts) and core's,
 * reused as they are. Each refusal they throw is translated ONCE, by the infrastructure that calls them, into this
 * value - its status and the exact body the Express handler answered (TitleController.ts `fail` for the title chain,
 * sales.controller.ts `fail` for the inventory items), key for key and in order - so the presentation layer never needs
 * a service's error class, and so never reaches Prisma (ADR-057).
 */
export class SalesTitleRefusal extends Error {
  constructor(
    readonly statusCode: number,
    readonly body: Readonly<Record<string, unknown>>,
  ) {
    super(typeof body.error === "string" ? body.error : "refused");
    this.name = "SalesTitleRefusal";
  }
}

/** Who is asking: the user exactly as authenticate left them on the request. */
export type SalesTitleUser = { id?: string; email?: string; role?: string; name?: string | null; companyId?: string; buildingIds?: string[] };

/** An uploaded file as multer (singleFileUpload) left it on the request. */
export type UploadedEvidenceFile = Express.Multer.File;
