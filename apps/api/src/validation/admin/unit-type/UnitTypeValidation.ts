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

/**
 * THE LARGEST AMOUNT THE STRICT MONEY RULE ACCEPTS (#168 item 2, taken on the recommendation of the #167 review,
 * 15 Dec): 999,999,999.99 in the Company's currency, for every field strictMoneyAround guards. Why this number: it is
 * 99,999,999,999 minor units, far inside Number.MAX_SAFE_INTEGER, so every accepted amount converts exactly to the
 * integer minor units of ADR-010/ADR-056 and x*100 never loses a cent; and it is above any rent or Management Charge
 * a Unit carries. Without it "12345678901234567.89" was accepted and stored rounded (12345678901234568) and 1e306 was
 * accepted. The domain rules state the same number once more (they import nothing): UNIT_TYPE_RATE_MAX,
 * UNIT_MONEY_MAX, AUTO_GENERATE_RENT_MAX.
 */
export const STRICT_MONEY_MAX = 999_999_999.99;
export const STRICT_MONEY_TOO_LARGE = "Must be 999,999,999.99 or less";
const PLAIN_DECIMAL = /^\d+(\.\d{1,2})?$/;

/** True when a finite number has at most two decimals: the nearest double to k/100 round-trips through k. */
export const hasAtMostTwoDecimals = (n: number): boolean => Number.isFinite(n) && Math.round(n * 100) / 100 === n;

/** Within a thousandth of a cent: a floating-point tail (791.6700000000001), not an amount anyone typed. */
const FLOAT_TAIL = 0.00001;

/**
 * A money field on an edit: the figure to save, or null when it is refused (400).
 *
 * An edit form sends back what the record holds, and a figure saved before the two-decimal rule can carry a
 * floating-point tail. A figure in cents is taken as sent. A figure within a thousandth of a cent of the stored
 * one is the unchanged field: the stored figure is kept, so nothing is rounded. Any other figure with more than
 * two decimals is newly typed and is refused. "Equal once rounded to cents" is not enough: 1.005 typed over a
 * stored 1.00 would pass as unchanged.
 */
export function moneyEditValue(sent: number, stored: number | null | undefined): number | null {
  if (hasAtMostTwoDecimals(sent)) return sent;
  if (stored != null && Number.isFinite(stored) && Math.abs(sent - stored) < FLOAT_TAIL) return stored;
  return null;
}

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
 * amount on its face, or (#168 item 2) one above STRICT_MONEY_MAX; and a JSON -0 is handed on as 0. undefined, null
 * and "" are handed to the loose schema untouched, so each keeps the meaning the loose schema gives it ("" clears a rate to null; a Unit's Rent reads "" as null too from #170 - its loose schema in
 * BuildingValidation.ts maps it first). The shared loose schemas themselves are never edited: a route that still
 * uses one keeps its coercion.
 */
export function strictMoneyAround<T extends z.ZodType>(loose: T) {
  return z.preprocess((raw, ctx) => {
    if (raw === undefined || raw === null || raw === "") return raw;
    // #168 item 2: a JSON -0 is the amount 0, and is written as 0 (PostgreSQL's double precision kept -0).
    if (Object.is(raw, -0)) return 0;
    // The loose schema refuses it: let it refuse, in its own words.
    const parsed = loose.safeParse(raw);
    if (!parsed.success) return raw;
    if (!isStrictRateInput(raw)) ctx.issues.push({ code: "custom", message: STRICT_RATE_MESSAGE, input: raw });
    // #168 item 2: above STRICT_MONEY_MAX is refused, never stored rounded.
    else if (typeof parsed.data === "number" && parsed.data > STRICT_MONEY_MAX) ctx.issues.push({ code: "custom", message: STRICT_MONEY_TOO_LARGE, input: raw });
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
