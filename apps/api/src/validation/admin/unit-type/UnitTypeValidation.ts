import { z } from "zod";

const optionalTrimmed = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined) return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  });

const optionalNonNegInt = z.coerce.number().int().min(0).optional().nullable();
const optionalPositiveFloat = z.coerce.number().positive().optional().nullable();

/** Money rate: >= 0; empty string / null clears it (null). */
export const optionalNonNegRate = z.preprocess(
  (v) => (v === "" || v === null ? null : v),
  z.coerce.number().min(0, "Must be 0 or more").nullable().optional(),
);

/**
 * THE MANAGEMENT CHARGE RATE OF A UNIT TYPE, STRICT (#146 item 2, ruled 7 Dec; RUN.md backlog row 15): null, or a
 * finite number from 0 with at most two decimals. Anything else is 400.
 *
 * A NEW schema, not an edit of `optionalNonNegRate` above: that one is also imported by the unit schemas
 * (BuildingValidation.ts) and by the owner service-charge route still on Express (OwnerFinanceValidation.ts), and
 * editing it would change those routes silently. Unit rents and overrides get the same rule in their own slice (#155).
 *
 * It is built AROUND `optionalNonNegRate`, never beside it:
 *   - a value the loose schema refuses is handed to it unchanged, so it is refused with the loose schema's own words
 *     ("Must be 0 or more" for -1, zod's own for an object) - those answers do not move;
 *   - a value the loose schema accepts is accepted here only when it is a rate on its face: a JSON number, or a
 *     plain decimal numeral string (a form body carries strings: "7.5"), with at most two decimals. `true`, `[5]`,
 *     `[]`, `"0x10"`, `"1e2"`, `"   "` and `"12.345"` - each of which the loose schema coerces to a number - are
 *     refused with STRICT_RATE_MESSAGE by this schema. Over HTTP `"   "` never reaches it: the request sanitiser
 *     trims it to `""` first, which means null on both stacks (#167 review);
 *   - what is accepted is then parsed by `optionalNonNegRate` itself, so `""` and null still mean null ("enter
 *     manually"), 0 still means 0 ("charge nothing"), and an absent key stays absent (#146: "0 and null keep their
 *     two meanings").
 *
 * The rate is still stored as a Float (ADR-056: the conversion to integer minor units is its own phase, tickets
 * 34-39); this rule makes every rate accepted from now on exact in cents.
 */
export const STRICT_RATE_MESSAGE = "Must be a number from 0 with at most two decimals";
const PLAIN_DECIMAL = /^\d+(\.\d{1,2})?$/;

/** True when a finite number has at most two decimals: the nearest double to k/100 round-trips through k. */
export const hasAtMostTwoDecimals = (n: number): boolean => Number.isFinite(n) && Math.round(n * 100) / 100 === n;

/** A rate on its face: a JSON number with at most two decimals, or a plain decimal numeral string. */
function isStrictRateInput(raw: unknown): boolean {
  if (typeof raw === "number") return hasAtMostTwoDecimals(raw);
  if (typeof raw === "string") return PLAIN_DECIMAL.test(raw.trim());
  return false;
}

/**
 * THE STRICT MONEY RULE AROUND A LOOSE SCHEMA (#146 item 2; extended to the Unit by #155, RUN.md backlog row 15):
 * the rule above, built around ANY loose money schema - the schema it wraps keeps every answer it gave for what it
 * accepted or refused before, and the only new refusal is a value it would have COERCED that is not a two-decimal
 * amount on its face. undefined, null and "" are handed to the loose schema untouched, so each keeps the meaning the
 * loose schema gives it ("" clears a rate to null; a Unit's Rent reads "" as null too from #170 - its loose schema in
 * BuildingValidation.ts maps it first). The shared loose schemas themselves are never edited: a route that still
 * uses one keeps its coercion.
 */
export function strictMoneyAround<T extends z.ZodType>(loose: T) {
  return z.preprocess((raw, ctx) => {
    if (raw === undefined || raw === null || raw === "") return raw;
    // The loose schema refuses it: let it refuse, in its own words.
    if (!loose.safeParse(raw).success) return raw;
    if (!isStrictRateInput(raw)) ctx.issues.push({ code: "custom", message: STRICT_RATE_MESSAGE, input: raw });
    return raw;
  }, loose);
}

export const strictServiceChargeRate = strictMoneyAround(optionalNonNegRate);

export const unitTypeListQuerySchema = z.object({
  search: optionalTrimmed,
  isActive: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "true")),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const unitTypeCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  rooms: optionalNonNegInt,
  bathrooms: optionalNonNegInt,
  laundryRooms: optionalNonNegInt,
  kitchens: optionalNonNegInt,
  unitSizeSm: optionalPositiveFloat,
  serviceChargeRate: strictServiceChargeRate,
  isActive: z.boolean().optional(),
});

export const unitTypeBulkCreateSchema = z.object({
  items: z
    .array(unitTypeCreateSchema)
    .min(1, "Add at least one unit type")
    .max(50, "You can create at most 50 unit types at once"),
});

export const unitTypeUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    rooms: optionalNonNegInt,
    bathrooms: optionalNonNegInt,
    laundryRooms: optionalNonNegInt,
    kitchens: optionalNonNegInt,
    unitSizeSm: optionalPositiveFloat,
    serviceChargeRate: strictServiceChargeRate,
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

export const bulkAssignUnitTypeSchema = z.object({
  unitIds: z
    .array(z.string().trim().min(1))
    .min(1, "Select at least one unit")
    .max(500),
  unitTypeId: z.string().trim().min(1, "Unit type is required"),
});
