import { z } from "zod";

export const platformEmailTemplateTypeSchema = z.enum([
  "WELCOME",
  "CREDENTIALS",
]);

export const listPlatformEmailTemplatesQuerySchema = z.object({
  type: platformEmailTemplateTypeSchema.optional(),
});

export const createPlatformEmailTemplateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  type: platformEmailTemplateTypeSchema,
  subject: z.string().min(1).max(300),
  htmlBody: z.string().min(1).max(200_000),
  activate: z.boolean().optional(),
});

export const updatePlatformEmailTemplateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    subject: z.string().min(1).max(300).optional(),
    htmlBody: z.string().min(1).max(200_000).optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.subject !== undefined ||
      data.htmlBody !== undefined,
    { message: "At least one field is required" },
  );

export const previewPlatformEmailTemplateSchema = z.object({
  type: platformEmailTemplateTypeSchema.optional(),
  subject: z.string().min(1).max(300),
  htmlBody: z.string().min(1).max(200_000),
  vars: z
    .record(z.string(), z.union([z.string(), z.number(), z.null()]))
    .optional(),
});

export const testPlatformEmailTemplateSchema = z.object({
  to: z.string().trim().email(),
  type: platformEmailTemplateTypeSchema.optional(),
  subject: z.string().min(1).max(300).optional(),
  htmlBody: z.string().min(1).max(200_000).optional(),
  id: z.string().trim().min(1).optional(),
}).refine(
  (data) =>
    Boolean(data.id) ||
    (Boolean(data.subject?.trim()) && Boolean(data.htmlBody?.trim())),
  { message: "Provide template id or subject + htmlBody" },
);
