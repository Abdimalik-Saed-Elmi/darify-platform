import { z } from "zod";

export const emailTemplateTypeSchema = z.enum(["INVOICE", "RECEIPT", "OTHER"]);

export const listEmailTemplatesQuerySchema = z.object({
  type: emailTemplateTypeSchema.optional(),
});

export const createEmailTemplateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  type: emailTemplateTypeSchema,
  subject: z.string().min(1).max(300),
  htmlBody: z.string().min(1).max(200_000),
  activate: z.boolean().optional(),
});

export const updateEmailTemplateSchema = z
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

export const previewEmailTemplateSchema = z.object({
  type: emailTemplateTypeSchema.optional(),
  subject: z.string().min(1).max(300),
  htmlBody: z.string().min(1).max(200_000),
  vars: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).optional(),
});
