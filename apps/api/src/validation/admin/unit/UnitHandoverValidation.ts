import { z } from "zod";

/** POST /units/:unitId/handover (brief 8 section I). */
export const unitHandoverSchema = z.object({
  /** The closed sale (a Deal id). */
  saleRef: z.string().trim().min(1, "The closed sale is required"),
  /** "none" (brief 16 P3-A): the buyer becomes the Owner and the Unit enters no other business. */
  to: z.enum(["pm", "assoc", "none"]),
  associationId: z.string().trim().min(1).optional(),
  /** assoc, for a Unit new to the Association: its whole new Participation Quota schedule (section B). */
  quotas: z.array(z.object({ unitId: z.string().trim().min(1), basisPoints: z.number().int() })).optional(),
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
