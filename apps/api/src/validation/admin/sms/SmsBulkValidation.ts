import { z } from "zod";
import { SmsRecipientScope } from "@prisma/client";

export const smsBulkSchema = z
  .object({
    message: z.string().trim().min(1).max(2000),
    recipientScope: z.nativeEnum(SmsRecipientScope),
    buildingId: z.string().trim().optional(),
    manualNumbers: z.array(z.string()).optional(),
    userIds: z.array(z.string().trim()).optional(),
    senderId: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.recipientScope === SmsRecipientScope.BUILDING_TENANTS) {
      if (!data.buildingId?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "buildingId is required for BUILDING_TENANTS",
          path: ["buildingId"],
        });
      }
    }
    if (data.recipientScope === SmsRecipientScope.MANUAL) {
      if (!data.manualNumbers?.some((s) => String(s).trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "manualNumbers is required for MANUAL scope",
          path: ["manualNumbers"],
        });
      }
    }
    if (data.recipientScope === SmsRecipientScope.SELECTED_USERS) {
      if (!data.userIds?.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "userIds is required for SELECTED_USERS scope",
          path: ["userIds"],
        });
      }
    }
  });

export const smsMessagesListSchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  status: z.enum(["PENDING", "SENT", "DELIVERED", "FAILED"]).optional(),
  batchId: z.string().trim().optional(),
});

export const smsAnalyticsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).optional(),
});

export const smsRecipientsQuerySchema = z.object({
  search: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => {
      const s = v == null ? "" : String(v).trim();
      return s === "" ? undefined : s;
    }),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
