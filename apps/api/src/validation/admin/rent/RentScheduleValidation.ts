import { z } from "zod";
import { RentScheduleStatus } from "@prisma/client";

const optionalTrimmed = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined) return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  });

export const rentScheduleRegenerateSchema = z.object({
  scope: z.enum(["unpaid", "future", "all"]),
});

export const PERIOD_ENDS_BEFORE_IT_STARTS = "The period cannot end before it starts";

export const rentScheduleCreateSchema = z
  .object({
    periodStartDate: z.coerce.date(),
    periodEndDate: z.coerce.date(),
    dueDate: z.coerce.date(),
    expectedAmount: z.coerce.number().positive(),
    notes: optionalTrimmed,
  })
  .refine((data) => data.periodEndDate.getTime() >= data.periodStartDate.getTime(), {
    message: PERIOD_ENDS_BEFORE_IT_STARTS,
    path: ["periodEndDate"],
  });

export const rentScheduleUpdateSchema = z
  .object({
    periodStartDate: z.coerce.date().optional(),
    periodEndDate: z.coerce.date().optional(),
    dueDate: z.coerce.date().optional(),
    expectedAmount: z.coerce.number().positive().optional(),
    status: z.nativeEnum(RentScheduleStatus).optional(),
    notes: optionalTrimmed,
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

/** Query params for scoped schedule lists (e.g. manager portal). */
export const rentScheduleListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  status: z.nativeEnum(RentScheduleStatus).optional(),
});
