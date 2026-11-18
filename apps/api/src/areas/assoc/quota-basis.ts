/**
 * The quota tool, stage one (the owner, 18 November 2026, section 4 of 14:00 and of 15:25). Pure.
 *
 *   "Never ask a person for a percentage. Ask for the thing the percentage is computed from."
 *
 * Three bases, and this file does the arithmetic:
 *   - AREA:  each Unit's size over the total size;
 *   - EQUAL: every Unit the same;
 *   - VALUE: each Unit's typed value over the total value.
 *
 * It returns a whole schedule in integer basis points summing to exactly QUOTA_WHOLE (10000), and
 * WHICH Unit took the rounding remainder, so the screen can name him before anybody saves.
 *
 * THE REMAINDER RULE (his words are "the largest unit, or the first"; this file picks one):
 *
 *     Every Unit gets floor(10000 x its number / the total). Whatever is left over - the points the
 *     flooring dropped, always fewer than the number of Units - goes, ALL of it, to THE LARGEST UNIT,
 *     and to THE FIRST AMONG EQUALS in the order the Units were given.
 *
 *   So three equal Units are 3333 x 3 = 9999 and the first of them is given the one point: 3334, 3333,
 *   3333. "Largest" is by the number the basis is computed from (the area, the value), so on an EQUAL
 *   schedule every Unit ties and the first takes it. The caller decides what "first" means by the order
 *   it passes; `association.service.ts` passes Units by unit number, so the holder does not depend on
 *   the order a screen happened to send them in.
 *
 *   ONE holder, never several: `ParticipationQuota.tookRemainder` is true on a single row, because the
 *   ruling is that the screen says WHO, and "these forty-one Units" is not a who. This is why core's
 *   `standingSharesWithDesignatedHolder` (largest remainder: one point each to the largest fractional
 *   parts) is NOT used here - on seven equal Units it hands a point to four of them. The cost of one
 *   holder is stated, not hidden: he carries up to (Units - 1) points, and `remainder.points` returns
 *   how many, so the screen can show the size of it as well as the name.
 *
 * A REFUSAL IS BY NAME. An AREA schedule with a Unit that has no size is refused, naming the Unit: a
 * silent zero would hand that owner a free ride paid for by his neighbours. A VALUE that is missing,
 * zero or negative is refused the same way.
 *
 * THIS IS A CONVENIENCE, NEVER A BYPASS. What it returns is still put through `quotaScheduleFailures`
 * (quota-rules.ts) and the post-write re-proof in `changeMembership`, exactly as a hand-typed schedule
 * is. In particular a Unit so small that its floor is 0 basis points comes out of here as 0 and is
 * refused THERE: whether a Unit may hold no share is the owner's open question, and it is not settled
 * in this file by quietly bumping the figure to 1.
 *
 * Integers only once the inputs are scaled (thousandths; BigInt for the products), for ADR-010's reason.
 *
 * WHAT IS KEPT IS THE INTEGER (`basisInputThousandths`), never the float a person typed or a Unit
 * recorded. On the VALUE basis the input is a Unit's worth, which is money, and ADR-010 holds no new
 * money as a float; and the integer is EXACTLY the number the apportionment divided, so an audit can
 * re-derive every figure of a schedule from its stored rows alone: floor(10000 x thousandths / sum of
 * thousandths), plus the remainder on the one row marked. An equal share is 1.000, stored as 1000.
 */

import { QUOTA_WHOLE, type UnitLabel } from "@/areas/assoc/quota-rules";

export const QUOTA_BASES = ["AREA", "EQUAL", "VALUE"] as const;
export type QuotaBasis = (typeof QUOTA_BASES)[number];

/** The rule above, as a code the API returns beside the holder so a screen can word it. */
export const QUOTA_REMAINDER_RULE = "LARGEST_UNIT_FIRST_AMONG_TIES" as const;

/**
 * One Unit and the number its share is computed from: its area (AREA), its typed value (VALUE).
 * Ignored for EQUAL. Null or undefined means "there is none", which AREA and VALUE refuse by name.
 */
export type QuotaBasisUnit = { unitId: string; input?: number | null };

export type ComputedQuota = {
  unitId: string;
  basisPoints: number;
  /**
   * The number this Unit's share was computed from, in THOUSANDTHS, as a whole number: 85.5 square
   * metres is 85500, a value of 250000 is 250000000, an equal share is 1000. It is the weight the
   * apportionment used, to the digit. Stored on the row.
   */
  basisInputThousandths: number;
  /** True on the one Unit that absorbed the remainder; false everywhere when the split was exact. */
  tookRemainder: boolean;
};

export type ComputedQuotaSchedule = {
  basis: QuotaBasis;
  /** In the order the Units were given. */
  quotas: ComputedQuota[];
  /** Who took the leftover and how many points it was; null when the split was exact. */
  remainder: { unitId: string; points: number } | null;
};

/** The inputs cannot be turned into a schedule. One sentence per reason, each naming its Unit. */
export class QuotaBasisError extends Error {
  constructor(public readonly failures: string[]) {
    super(failures.join(" "));
    this.name = "QuotaBasisError";
  }
}

/** Inputs are held to three decimals (a thousandth of a square metre, a tenth of a cent). */
const SCALE = 1000;
/**
 * The largest input the arithmetic is EXACT for: its thousandths must be a whole number a JavaScript
 * number holds exactly (below 2^53), and the read side hands the kept figure back as a plain number.
 * 1e12 leaves room to spare: a million million of the typed currency for one Unit. This is about the
 * figure being representable at all, not about the column (`basisInputThousandths` is a BigInt; the
 * 32-bit ceiling it had for an afternoon, which refused a 57,000,000-shilling flat, is gone).
 */
const MAX_INPUT = 1e12;

const byId: UnitLabel = (id) => id;
const WORD: Record<Exclude<QuotaBasis, "EQUAL">, string> = { AREA: "size", VALUE: "value" };

/** The whole-number weight of each Unit, or the reasons there is none. */
function weights(basis: QuotaBasis, units: readonly QuotaBasisUnit[], unitLabel: UnitLabel): { parts: number[]; failures: string[] } {
  const failures: string[] = [];
  const parts: number[] = [];
  const seen = new Set<string>();
  if (!units.length) failures.push("An Association's quota schedule needs at least one Unit.");
  for (const u of units) {
    const name = `Unit ${unitLabel(u.unitId)}`;
    if (seen.has(u.unitId)) failures.push(`${name} is on the schedule twice. Give it one line.`);
    seen.add(u.unitId);
    if (basis === "EQUAL") {
      parts.push(SCALE); // one equal share, 1.000
      continue;
    }
    const word = WORD[basis];
    const n = u.input;
    let part = 0;
    if (n === null || n === undefined) {
      failures.push(
        basis === "AREA"
          ? `${name} has no size recorded, so its share by area cannot be worked out. Record its size, or choose another basis.`
          : `${name} has no value. Type a value for every Unit, or choose another basis.`,
      );
    } else if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) {
      failures.push(`${name}'s ${word} must be more than zero.`);
    } else if (n > MAX_INPUT) {
      failures.push(`${name}'s ${word} is too large to work with.`);
    } else {
      part = Math.round(n * SCALE);
      if (part < 1) failures.push(`${name}'s ${word} is too small to work with: the smallest is ${1 / SCALE}.`);
    }
    parts.push(part);
  }
  return { parts, failures };
}

/** Why these inputs cannot be turned into a schedule; empty when they can. */
export function quotaBasisFailures(basis: QuotaBasis, units: readonly QuotaBasisUnit[], unitLabel: UnitLabel = byId): string[] {
  return weights(basis, units, unitLabel).failures;
}

/**
 * The schedule for a basis: integer basis points summing to exactly 10000, and who took the remainder.
 * Throws `QuotaBasisError` (naming each Unit) when a Unit has no usable number.
 */
export function computeQuotaSchedule(basis: QuotaBasis, units: readonly QuotaBasisUnit[], unitLabel: UnitLabel = byId): ComputedQuotaSchedule {
  const { parts, failures } = weights(basis, units, unitLabel);
  if (failures.length) throw new QuotaBasisError(failures);

  const whole = BigInt(QUOTA_WHOLE);
  const total = parts.reduce((sum, p) => sum + BigInt(p), 0n);
  const floors = parts.map((p) => Number((whole * BigInt(p)) / total));
  const left = QUOTA_WHOLE - floors.reduce((sum, f) => sum + f, 0);

  // THE REMAINDER RULE: the largest Unit, and the first among equals (strictly greater, so an earlier
  // Unit is never displaced by a later one of the same size).
  let holder = 0;
  for (let i = 1; i < parts.length; i += 1) if (parts[i] > parts[holder]) holder = i;

  const quotas = units.map((u, i) => {
    const took = left > 0 && i === holder;
    return { unitId: u.unitId, basisPoints: floors[i] + (took ? left : 0), basisInputThousandths: parts[i], tookRemainder: took };
  });
  return { basis, quotas, remainder: left > 0 ? { unitId: units[holder].unitId, points: left } : null };
}
