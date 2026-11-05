/** TEMP — remove later (job-demo). */
import { z } from 'zod';

export const scheduleDemoMessageSchema = z.object({
  scheduledAt: z
    .string()
    .trim()
    .min(1)
    .refine((s) => !Number.isNaN(Date.parse(s)), {
      message: 'Invalid datetime',
    }),
  message: z.string().trim().min(1).max(5000),
  emailTo: z.string().trim().email().max(320),
  whatsappTo: z.string().trim().min(5).max(40),
});

export const listDemoMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
