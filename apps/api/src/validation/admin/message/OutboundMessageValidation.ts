import { z } from "zod";
import {
  OutboundMessageChannel,
  OutboundMessageStatus,
} from "@prisma/client";

export const outboundMessageListQuerySchema = z.object({
  search: z.string().trim().optional(),
  channel: z.nativeEnum(OutboundMessageChannel).optional(),
  status: z.nativeEnum(OutboundMessageStatus).optional(),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const outboundMessageSendSchema = z
  .object({
    channel: z.nativeEnum(OutboundMessageChannel),
    to: z.string().trim().min(1, "Recipient is required").max(320),
    subject: z.string().trim().max(500).optional().nullable(),
    body: z.string().trim().min(1, "Message body is required").max(10000),
    tenantId: z.string().trim().optional().nullable(),
    relatedType: z.string().trim().max(80).optional().nullable(),
    relatedId: z.string().trim().optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.channel === OutboundMessageChannel.EMAIL) {
      if (!data.subject?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["subject"],
          message: "Subject is required for email",
        });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.to)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["to"],
          message: "Enter a valid email address",
        });
      }
    }
  });

export const outboundMessageIdParamSchema = z.object({
  id: z.string().trim().min(1),
});
