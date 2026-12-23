/**
 * THE REFUSAL OF AN ASSOCIATION DOOR ROUTE (issue #110), as a value the presentation layer answers.
 *
 * The rules are the association services' (src/business/assoc/building-attachment.service.ts) and core's, reused as
 * they are. Each refusal they throw is translated ONCE, by the infrastructure that calls them, into this value - its
 * status and the exact body BuildingAttachmentController.ts `fail` answered (key for key, in order) - so the
 * presentation layer never needs a service's error class, and so never reaches Prisma (ADR-057).
 */
export class AssocBuildingDoorRefusal extends Error {
  constructor(
    readonly statusCode: number,
    readonly body: Readonly<Record<string, unknown>>,
  ) {
    super(typeof body.error === "string" ? body.error : "refused");
    this.name = "AssocBuildingDoorRefusal";
  }
}

/**
 * What the legacy AuditLogger (src/lib/audit-logger.ts) read off the request, taken when the request arrived: the
 * user as authenticate left them, the three headers it reads (the client's address and its User-Agent) and the
 * socket's remote address. The audit rows of these routes are that logger's, so it is handed this, not a request.
 */
export type AssocAuditRequest = {
  user?: { id?: string; email?: string; name?: string | null; role?: string; companyId?: string; buildingId?: string };
  headers: { "x-forwarded-for"?: string | string[]; "x-real-ip"?: string | string[]; "user-agent"?: string };
  connection: { remoteAddress?: string };
  socket: { remoteAddress?: string };
};
