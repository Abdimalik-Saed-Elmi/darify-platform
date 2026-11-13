import { z } from "zod";

const optText = z.string().trim().max(500).optional().nullable();
const lat = z.coerce.number().min(-90).max(90).optional().nullable();
const lng = z.coerce.number().min(-180).max(180).optional().nullable();
const precision = z.enum(["DAY", "MONTH", "YEAR"]).optional();

const address = z
  .object({
    locality: optText,
    line: optText,
    street: optText,
    city: optText,
    state: optText,
    postalCode: optText,
    country: optText,
  })
  .optional()
  .nullable();

const identity = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  phone: optText,
  email: optText,
  idType: optText,
  nationalId: optText,
  passportNumber: optText,
  nationality: optText,
  gender: optText,
  dateOfBirth: z.coerce.date().optional().nullable(),
});

/** A Person by id, or the identity of a new one. */
export const personRefSchema = z.union([z.object({ personId: z.string().trim().min(1) }), z.object({ identity })]);

export const titleChainCreateSchema = z.object({
  plotNumber: optText,
  parcelNumber: optText,
  plotDescription: z.string().trim().max(2000).optional().nullable(),
  latitude: lat,
  longitude: lng,
  coordinateAccuracyM: z.coerce.number().min(0).max(100000).optional().nullable(),
  // brief 9 SA (re-check N-1): the decimal places the reading was typed to; omitted, it is read from the values as typed.
  coordinateDecimals: z.coerce.number().int().min(0).max(8).optional().nullable(),
  addressId: z.string().trim().min(1).optional().nullable(),
  address,
});

export const titleChainUpdateSchema = titleChainCreateSchema;

// brief 16 P3-A: a title-chain OWNER may be the Company itself, given as { companySelf: true } INSTEAD
// of a Person id or a name and identity number. A body that sends `companySelf: true` together with
// a Person id or an identity matches none of the three and is refused (400), rather than read as one
// of them; `companySelf: false` beside a Person is the ordinary owner. Owners only: an evidence row's
// `person` stays a personRefSchema.
const notCompanySelf = { companySelf: z.literal(false).optional() };
export const ownerRefSchema = z.union([
  z.object({ companySelf: z.literal(true) }).strict(),
  z.object({ personId: z.string().trim().min(1), ...notCompanySelf }),
  z.object({ identity, ...notCompanySelf }),
]);

export const titleLinkCreateSchema = z.object({
  owner: ownerRefSchema,
  acquiredOn: z.coerce.date().optional().nullable(),
  acquiredOnPrecision: precision,
  relinquishedOn: z.coerce.date().optional().nullable(),
  relinquishedOnPrecision: precision,
  acquiredBy: z.enum(["PURCHASE", "INHERITANCE", "GIFT", "ALLOCATION", "OTHER"]).optional(),
  note: z.string().trim().max(2000).optional().nullable(),
});

export const titleEvidenceCreateSchema = z.object({
  titleLinkId: z.string().trim().min(1).optional().nullable(),
  kind: z.enum(["SALE_DEED", "WITNESS", "ELDERS_APPROVAL", "MUNICIPAL_APPROVAL", "TAX_RECEIPT", "COORDINATE_SURVEY", "IDENTITY_DOCUMENT", "OTHER"]),
  person: personRefSchema.optional().nullable(),
  documentId: z.string().trim().min(1).optional().nullable(),
  issuedOn: z.coerce.date().optional().nullable(),
  reference: optText,
  issuer: optText,
  note: z.string().trim().max(2000).optional().nullable(),
});

export const holdResolveSchema = z.object({
  outcome: z.enum(["CLEARED", "UPHELD"]),
  note: z.string().trim().min(1).max(4000),
  resolvedOn: z.coerce.date(),
  // Brief 9 SA (review A3 H-6): no resolvedByPersonId. The resolver's Person is the signed-in
  // user's own, so a body naming another Person is refused rather than silently ignored.
}).strict();

export const holdListSchema = z.object({
  status: z.enum(["OPEN", "RESOLVED"]).optional(),
  unitId: z.string().trim().min(1).optional(),
  dealId: z.string().trim().min(1).optional(),
});

// ----- brief 16 SA: the building-level title chain (contract 3.1, ruling D3) -----
// The chain fields are those of the unit chain create (no address: each Unit's chain takes its own
// Property); each link is the body of POST /sales/title/chains/:id/links.
export const buildingTitleChainSchema = titleChainCreateSchema
  .omit({ addressId: true, address: true })
  .extend({ links: z.array(titleLinkCreateSchema).max(50).optional() });

// The JSON form of the evidence call: the document already exists (the web uploads the file once).
export const buildingTitleEvidenceSchema = titleEvidenceCreateSchema
  .omit({ titleLinkId: true })
  .extend({
    documentId: z.string().trim().min(1, "documentId is required"),
    linkSequence: z.coerce.number().int().min(1).optional().nullable(),
  });
