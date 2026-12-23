import { z } from "zod";
import { buildingOwnerFields } from "@/business/core/building-owner.validation";
import { quotaBasisSchema, quotaLineSchema } from "./AssociationValidation";
import { recordIdPattern } from "@/utils/record-id";

/**
 * Brief 16 item 4: the bodies of the association building-attachment routes (BRIEF-16-contracts.md
 * 3.2). Every date is `YYYY-MM-DD` and becomes that day's UTC midnight (the association day key).
 */

const objectId = (label: string) => z.string().trim().regex(recordIdPattern(/^[a-f0-9]{24}$/i), `${label} must be a valid id`);

const day = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Dates are written YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "Not a valid date")
  .transform((s) => new Date(`${s}T00:00:00.000Z`));

const votingRule = z.enum(["BY_QUOTA", "ONE_PER_UNIT"]);
const sharedPartKind = z.enum(["LIFT", "STAIRS", "ROOF", "WATER_PUMP", "GENERATOR", "GUARD_HOUSE", "GROUNDS", "OTHER"]);
const office = z.enum(["CHAIR", "TREASURER", "SECRETARY", "MEMBER"]);
const quorum = z.number().int("The quorum must be a whole number of basis points").min(1).max(10_000);

const sharedPart = z.object({
  kind: sharedPartKind,
  name: z.string().trim().min(1, "A shared part needs a name").max(200),
  note: z.string().trim().max(2000).nullable().optional(),
  /** Defaults to the attachment's start. */
  effectiveFrom: day.optional(),
  effectiveTo: day.nullable().optional(),
});

const committeeMember = z.object({
  personId: objectId("Person"),
  office,
  effectiveFrom: day.optional(),
  effectiveTo: day.nullable().optional(),
});

const endRow = z.object({ id: objectId("Row"), effectiveTo: day });

/** An unknown key is refused, never ignored: a mistyped field must not look saved. */
export const attachAssocBuildingSchema = z
  .object({
    effectiveFrom: day,
    // The HEAD OWNER, core's own field, typed once for all three doors (building-owner.validation.ts):
    // either the Person the form chose (`ownerPersonId`) or `companyOwnsIt: true`. DECLARED here so
    // that `.strict()` below takes them - it is not loosened, and every other unknown key is still
    // refused. Both are optional in the request because which is required, and that both at once is
    // refused, is the rule's (`resolveBuildingOwner`, then the service again), which answers in this
    // door's own word, "head owner". The owner's ruling of 23 November 2026, 17:00 section 2: "a
    // building registered through the association door must capture its owner like every other door".
    ...buildingOwnerFields,
    associationId: objectId("Association").optional(),
    association: z
      .object({
        name: z.string().trim().min(1).max(200).optional(),
        periodApportionment: z.enum(["WHOLE_PERIOD", "PRO_RATA"]).optional(),
      })
      .strict()
      .optional(),
    foundedOn: day.nullable().optional(),
    bylawsDatedOn: day.nullable().optional(),
    bylawsDocumentId: objectId("Bylaws document").nullable().optional(),
    votingRule,
    quorumBasisPoints: quorum.nullable().optional(),
    sharedParts: z.array(sharedPart).default([]),
    committee: z.array(committeeMember).default([]),
    /** May be empty here: the service refuses it with BUILDING_HAS_NO_UNITS. */
    // `.min(0)` for the same reason as AssociationValidation's quota: a negative share of the
    // association's money passes the sum check (-2000 with 12000 sums to 10000) and leaves one owner
    // credited by every levy. His ruling of 17 November 2026, 01:20.
    // 18 November 2026: the line IS AssociationValidation's (`.min(1)`, the service's own bound), not
    // a copy of it - the copy is how this one came to say `.min(0)` while the service refused zero.
    quotas: z.array(quotaLineSchema).default([]),
    /** The quota tool, stage one: the same schedule by its basis (AREA, EQUAL, VALUE) instead of as figures. */
    quotaBasis: quotaBasisSchema.optional(),
  })
  .strict()
  .refine((b) => !(b.quotas.length && b.quotaBasis), { message: "Give the quota schedule by a basis (quotaBasis) or as figures (quotas): one of the two", path: ["quotas"] })
  .refine((b) => !(b.associationId && b.association), { message: "Name an existing Association or describe a new one, not both", path: ["association"] });

export const updateAssocBuildingAttachmentSchema = z
  .object({
    foundedOn: day.nullable().optional(),
    bylawsDatedOn: day.nullable().optional(),
    bylawsDocumentId: objectId("Bylaws document").nullable().optional(),
    votingRule: votingRule.optional(),
    quorumBasisPoints: quorum.nullable().optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, { message: "At least one field is required" });

export const changeSharedPartsSchema = z
  .object({ add: z.array(sharedPart).optional(), end: z.array(endRow).optional() })
  .strict()
  .refine((d) => (d.add?.length ?? 0) + (d.end?.length ?? 0) > 0, { message: "Add or end at least one shared part" });

export const changeCommitteeSchema = z
  .object({ add: z.array(committeeMember).optional(), end: z.array(endRow).optional() })
  .strict()
  .refine((d) => (d.add?.length ?? 0) + (d.end?.length ?? 0) > 0, { message: "Add or end at least one committee term" });

export const endAssocBuildingSchema = z.object({ effectiveTo: day }).strict();
