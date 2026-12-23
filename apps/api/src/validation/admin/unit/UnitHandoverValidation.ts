import { z } from "zod";
import { quotaBasisPointsField } from "@/business/core/quota.validation";

/** POST /units/:unitId/handover (brief 8 section I). */
export const unitHandoverSchema = z.object({
  /** The closed sale (a Deal id). */
  saleRef: z.string().trim().min(1, "The closed sale is required"),
  /** "none" (brief 16 P3-A): the buyer becomes the Owner and the Unit enters no other business. */
  to: z.enum(["pm", "assoc", "none"]),
  associationId: z.string().trim().min(1).optional(),
  /** assoc, for a Unit new to the Association: its whole new Participation Quota schedule (section B). */
  // `.min(1)`, 18 November 2026: the third door to a quota, and the one the 17 November lower-bound
  // pass missed - `.int()` and no minimum at all, so -2000 beside 12000 parsed here. The service
  // (`quotaScheduleFailures`, through `changeMembership`) refuses anything below 1 and always has, so
  // this is the same refusal at the edge and the schema now says what the service does. It does not
  // settle whether a Unit may hold no share (the owner's open question): if he rules it may, the
  // service's rule changes first and this follows.
  //
  // THE BOUND IS THE ONE FIELD EVERY DOOR USES, not a copy of it (the review, 18 November 2026): this
  // door first got the `.min(1)` typed out again, three lines from a note in
  // BuildingAttachmentValidation.ts saying a copy is how that door came to say `.min(0)`. The field is
  // in core because core may not read assoc (see src/business/core/quota.validation.ts). Only `basisPoints` is
  // shared: this door's `unitId` stays the looser string it has always accepted (ADR-018).
  quotas: z.array(z.object({ unitId: z.string().trim().min(1), basisPoints: quotaBasisPointsField })).optional(),
  transferDate: z.coerce.date(),
  /** Joint buyers with Owner's Shares in basis points (10000 = 100%); default: the sale's buyer alone. */
  buyers: z
    .array(
      z.object({
        personId: z.string().trim().min(1),
        ownerShare: z.number().int().positive().max(10_000).optional(),
        /** Brief 9 B1 (D8): joint buyers' parts (1:1:1, 2:1); the shares are computed from them. */
        parts: z.number().int().positive().optional(),
      }),
    )
    .min(1)
    .optional(),
  /** Brief 9 B1 (D8): joint buyers only, the buyer (Person id) who carries a leftover basis point. */
  residualShareHolder: z.string().trim().min(1).optional(),
});

export type UnitHandoverBody = z.infer<typeof unitHandoverSchema>;
