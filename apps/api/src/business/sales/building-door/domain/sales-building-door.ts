/**
 * THE REFUSAL OF A SALES DOOR ROUTE (issue #110), as a value the presentation layer answers.
 *
 * The rules are sales' own services (src/business/sales/building-attachment.service.ts, building-title-chain.service.ts)
 * and core's, reused as they are. Each refusal they throw is translated ONCE, by the infrastructure that calls them,
 * into this value - its status and the exact body the Express handler's `fail` answered (sales.controller.ts for the
 * periods and the end, TitleController.ts for the title chain), key for key and in order - so the presentation layer
 * never needs a service's error class, and so never reaches Prisma (ADR-057).
 */
export class SalesBuildingDoorRefusal extends Error {
  constructor(
    readonly statusCode: number,
    readonly body: Readonly<Record<string, unknown>>,
  ) {
    super(typeof body.error === "string" ? body.error : "refused");
    this.name = "SalesBuildingDoorRefusal";
  }
}

/** Who is asking: the user exactly as authenticate left them on the request. */
export type SalesDoorUser = { id?: string; email?: string; role?: string; name?: string | null; companyId?: string; buildingIds?: string[] };
