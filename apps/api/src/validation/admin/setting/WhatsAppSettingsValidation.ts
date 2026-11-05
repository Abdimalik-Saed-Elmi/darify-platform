import { z } from "zod";

export const whatsAppWebEnabledSchema = z.object({
  enabled: z.boolean(),
});

export const whatsAppSettingsSendTestSchema = z.object({
  toPhone: z.string().trim().min(5),
  message: z.string().trim().min(1).max(1000),
});
