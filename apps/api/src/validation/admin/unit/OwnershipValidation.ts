import { z } from "zod";

export const ownershipCreateSchema = z.object({
  ownerId: z.string().trim().min(1, "Owner is required"),
  startDate: z.coerce.date(),
  endDate: z.coerce.date().optional().nullable(),
  isActive: z.boolean().optional(),
  /** Ignored: Occupancy is derived from the Unit's active Lease. */
  occupancyType: z.enum(["OWNER_OCCUPIED", "RENTAL", "VACANT"]).optional(),
});

export const ownershipUpdateSchema = z
  .object({
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional().nullable(),
    isActive: z.boolean().optional(),
    /** Ignored: Occupancy is derived from the Unit's active Lease. */
    occupancyType: z.enum(["OWNER_OCCUPIED", "RENTAL", "VACANT"]).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });
