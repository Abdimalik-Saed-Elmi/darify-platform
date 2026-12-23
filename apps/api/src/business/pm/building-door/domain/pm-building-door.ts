/**
 * THE REFUSAL OF A PROPERTY MANAGEMENT DOOR ROUTE (issue #110), as a value the presentation layer answers.
 *
 * The rules are pm's own services' (src/business/pm/building-attachment.service.ts) and core's owner rules
 * (src/business/core/building-owner.ts), reused as they are: the NestJS module moves the HTTP edge, not the rules.
 * Each refusal those rules throw is translated ONCE, by the infrastructure that calls them, into this value -
 * its status and the exact body the Express handler (building-attachment.controller.ts `fail`, now deleted for
 * these two routes) answered, key for key and in the same order - so the presentation layer never needs a
 * service's error class, and so never reaches Prisma (ADR-057).
 */
export class PmBuildingDoorRefusal extends Error {
  constructor(
    readonly statusCode: number,
    readonly body: Readonly<Record<string, unknown>>,
  ) {
    super(typeof body.error === "string" ? body.error : "refused");
    this.name = "PmBuildingDoorRefusal";
  }
}

/** The owner the body chose: a Person, or "This company owns it" (core's building-owner.validation.ts fields). */
export type PmOwnerChoice = { ownerPersonId?: string; companyOwnsIt?: true };

/** Who is asking: the user exactly as authenticate left them on the request (each field as it was, absent included). */
export type PmDoorActor = { id?: string; email?: string; role?: string; name?: string | null };
