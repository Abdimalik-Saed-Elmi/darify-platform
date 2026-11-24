import { z } from "zod";

export const smsSettingsPutSchema = z.object({
  username: z.string().trim().min(1).optional(),
  apiPassword: z.string().optional(),
  senderId: z.string().trim().min(1).optional(),
  dlrWebhookSecret: z.union([z.string(), z.null()]).optional(),
});

export const smsSettingsTestSchema = z.object({
  username: z.string().trim().min(1).optional(),
  apiPassword: z.string().optional(),
});

export const smsSettingsSendTestSchema = z.object({
  toPhone: z.string().trim().min(5),
  message: z.string().trim().min(1).max(500),
  username: z.string().trim().min(1).optional(),
  apiPassword: z.string().optional(),
});
