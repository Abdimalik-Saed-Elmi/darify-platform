import { z } from "zod";
import { RECORD_ID_PATTERN } from "@/utils/record-id";

/**
 * THE REQUEST SCHEMAS OF /admin/persons (issue #106), moved verbatim out of the Express controller
 * (src/business/core/person-directory.controller.ts, brief 15 B) so the write comparator's binding can derive the
 * route's validation tags from the schema itself (scripts/p2/write-comparator/bindings.ts) and the NestJS
 * controller answers with the very same zod bytes. Nothing in them changed.
 */

// The id shape of THIS process's database (utils/record-id.ts): MongoDB's ObjectId regex unchanged,
// PostgreSQL's cuid() - the ObjectId regex refused every real row there (M2 m2-tenancy-people).
export const personIdSchema = z.string().regex(RECORD_ID_PATTERN, "must be an id");
const optionalText = z.string().trim().max(200).nullable().optional();

/** GET /admin/persons?q=&kind=&limit= */
export const personSearchQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  kind: z.enum(["INDIVIDUAL", "ORGANISATION"]).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

/** POST /admin/persons: an individual or an organisation, with no login. */
export const personRecordSchema = z.object({
  kind: z.enum(["INDIVIDUAL", "ORGANISATION"]).optional(),
  name: z.string().trim().min(1, "Name is required").max(200),
  phone: optionalText,
  email: z.union([z.string().trim().email("Valid email is required"), z.literal(""), z.null()]).optional(),
  title: optionalText,
  gender: optionalText,
  idType: optionalText,
  nationalId: optionalText,
  passportNumber: optionalText,
  nationality: optionalText,
});
