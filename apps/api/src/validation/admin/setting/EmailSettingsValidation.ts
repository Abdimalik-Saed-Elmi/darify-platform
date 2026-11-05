import { z } from "zod";

export const emailSettingsPutSchema = z.object({
  fromEmail: z.union([z.string().email(), z.literal(""), z.null()]).optional(),
  fromName: z.union([z.string(), z.null()]).optional(),
  /** Resend API key (re_…). Omit or blank to keep existing. */
  apiKey: z.union([z.string(), z.null()]).optional(),
  /** Legacy alias for fromEmail */
  emailAddress: z.union([z.string().email(), z.literal(""), z.null()]).optional(),
});

export const emailSettingsTestSchema = z.object({
  to: z.string().email(),
  subject: z.string().trim().min(1).max(200).default("SkyProperty test email"),
  message: z.string().trim().min(1).max(5000),
  fromEmail: z.string().email().optional(),
  fromName: z.string().optional(),
  apiKey: z.string().optional(),
});
